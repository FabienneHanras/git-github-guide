/**
 * zip.js — écriture d'archives ZIP sans compression (méthode « stored »).
 *
 * Les PNG sont déjà compressés et le Markdown pèse peu : renoncer à la compression
 * évite toute dépendance externe, garde le code lisible et reste instantané sur iPhone.
 */

const TABLE_CRC = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(octets) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < octets.length; i++) c = TABLE_CRC[(c ^ octets[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/** Date et heure au format MS-DOS attendu par le format ZIP. */
function horodatageDos(date) {
  const annee = Math.max(1980, date.getFullYear());
  return {
    heure: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((annee - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

async function enOctets(donnees) {
  if (donnees instanceof Uint8Array) return donnees;
  if (typeof donnees === 'string') return new TextEncoder().encode(donnees);
  if (donnees instanceof ArrayBuffer) return new Uint8Array(donnees);
  return new Uint8Array(await donnees.arrayBuffer()); // Blob
}

/**
 * Construit l'archive.
 * @param {Array<{nom:string, donnees:Blob|Uint8Array|string}>} entrees
 * @returns {Promise<Blob>}
 */
export async function creerZip(entrees, date = new Date()) {
  const { heure, date: jour } = horodatageDos(date);
  const encodeur = new TextEncoder();
  const morceaux = [];
  const central = [];
  let offset = 0;

  for (const entree of entrees) {
    const nom = encodeur.encode(entree.nom);
    const contenu = await enOctets(entree.donnees);
    const somme = crc32(contenu);

    const entete = new DataView(new ArrayBuffer(30));
    entete.setUint32(0, 0x04034b50, true); // signature d'en-tête local
    entete.setUint16(4, 20, true);         // version minimale
    entete.setUint16(6, 0x0800, true);     // noms de fichiers en UTF-8
    entete.setUint16(8, 0, true);          // méthode : stocké
    entete.setUint16(10, heure, true);
    entete.setUint16(12, jour, true);
    entete.setUint32(14, somme, true);
    entete.setUint32(18, contenu.length, true);
    entete.setUint32(22, contenu.length, true);
    entete.setUint16(26, nom.length, true);
    entete.setUint16(28, 0, true);

    morceaux.push(new Uint8Array(entete.buffer), nom, contenu);

    const fiche = new DataView(new ArrayBuffer(46));
    fiche.setUint32(0, 0x02014b50, true);  // signature de répertoire central
    fiche.setUint16(4, 20, true);
    fiche.setUint16(6, 20, true);
    fiche.setUint16(8, 0x0800, true);
    fiche.setUint16(10, 0, true);
    fiche.setUint16(12, heure, true);
    fiche.setUint16(14, jour, true);
    fiche.setUint32(16, somme, true);
    fiche.setUint32(20, contenu.length, true);
    fiche.setUint32(24, contenu.length, true);
    fiche.setUint16(28, nom.length, true);
    fiche.setUint32(42, offset, true);
    central.push(new Uint8Array(fiche.buffer), nom);

    offset += 30 + nom.length + contenu.length;
  }

  const tailleCentral = central.reduce((total, m) => total + m.length, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true);      // signature de fin de répertoire
  fin.setUint16(8, entrees.length, true);
  fin.setUint16(10, entrees.length, true);
  fin.setUint32(12, tailleCentral, true);
  fin.setUint32(16, offset, true);

  return new Blob([...morceaux, ...central, new Uint8Array(fin.buffer)],
    { type: 'application/zip' });
}
