/**
 * layout.js — reconstruit la structure de lecture à partir des items positionnés.
 *
 * Trois étapes successives :
 *   1. les items deviennent des lignes ;
 *   2. les lignes sont ordonnées par découpe XY récursive (gère les colonnes) ;
 *   3. les lignes deviennent des blocs (titre, paragraphe, liste).
 *
 * Les zones de tableau et de figure sont fournies en entrée comme « zones atomiques » :
 * la découpe ne les traverse jamais, ce qui évite qu'une gouttière interne à un tableau
 * soit prise pour une séparation de colonnes.
 */

/** Regroupe des items en lignes de texte, triées de haut en bas. */
export function regrouperEnLignes(items) {
  const horizontaux = items.filter((i) => i.horizontal && i.texte.trim() !== '');
  if (!horizontaux.length) return [];

  const corps = medianeCorps(horizontaux);
  const tolerance = Math.max(1.5, corps * 0.45);

  const parY = [...horizontaux].sort((a, b) => a.y - b.y || a.x - b.x);
  const lignes = [];
  let courante = null;

  for (const item of parY) {
    if (!courante || Math.abs(item.y - courante.y) > tolerance) {
      courante = { y: item.y, items: [item] };
      lignes.push(courante);
    } else {
      courante.items.push(item);
      // La ligne de base retenue est la moyenne pondérée, plus stable que le premier item.
      courante.y = (courante.y * (courante.items.length - 1) + item.y) / courante.items.length;
    }
  }

  return lignes.map(finaliserLigne).sort((a, b) => a.y - b.y);
}

function finaliserLigne(ligne) {
  const items = ligne.items.sort((a, b) => a.x - b.x);
  const corps = medianeCorps(items);
  let texte = '';
  let precedent = null;

  for (const item of items) {
    if (precedent) {
      const ecart = item.x - (precedent.x + precedent.largeur);
      const besoinEspace = ecart > corps * 0.18 &&
        !/\s$/.test(texte) && !/^\s/.test(item.texte);
      if (besoinEspace) texte += ' ';
    }
    texte += item.texte;
    precedent = item;
  }

  const x0 = items[0].x;
  const dernier = items[items.length - 1];
  return {
    y: ligne.y,
    x0,
    x1: dernier.x + dernier.largeur,
    corps,
    texte: texte.replace(/\s+$/, ''),
    items,
    gras: items.every((i) => i.gras),
    italique: items.every((i) => i.italique),
  };
}

export function medianeCorps(items) {
  if (!items.length) return 10;
  // Pondération par nombre de caractères : le corps du texte doit l'emporter
  // sur les rares mentions en petits caractères ou les gros titres.
  const poids = new Map();
  for (const i of items) {
    const taille = Math.round((i.corps || 10) * 4) / 4;
    poids.set(taille, (poids.get(taille) || 0) + Math.max(1, i.texte.trim().length));
  }
  const total = [...poids.values()].reduce((a, b) => a + b, 0);
  let cumul = 0;
  for (const [taille, p] of [...poids.entries()].sort((a, b) => a[0] - b[0])) {
    cumul += p;
    if (cumul >= total / 2) return taille;
  }
  return 10;
}

/* ------------------------------------------------------------------ */
/* Ordre de lecture : découpe XY récursive                             */
/* ------------------------------------------------------------------ */

/**
 * Ordonne le contenu d'une page dans l'ordre de lecture.
 *
 * La découpe travaille sur les items, pas sur les lignes : sur une page à deux
 * colonnes, les deux colonnes partagent les mêmes lignes de base, si bien qu'un
 * regroupement en lignes fait d'emblée avant la découpe fusionnerait les colonnes.
 *
 * @param {Array} items  items de texte (hors zones atomiques)
 * @param {Array} zones  zones atomiques {x0,y0,x1,y1}
 * @returns {Array} suite d'éléments {type:'lignes'|'zone', ...}
 */
export function ordonnerLecture(items, zones, page, corpsPage) {
  const noeuds = [
    ...items.map((i) => ({
      x0: i.x, y0: i.y - i.corps * 0.8, x1: i.x + i.largeur, y1: i.y + i.corps * 0.25, item: i,
    })),
    ...zones.map((z) => ({ x0: z.x0, y0: z.y0, x1: z.x1, y1: z.y1, zone: z })),
  ];
  const suite = [];
  decouper(noeuds, suite, page, corpsPage, 0);
  return suite.map((e) => (e.type === 'items'
    ? { type: 'lignes', lignes: regrouperEnLignes(e.items) }
    : e));
}

function decouper(noeuds, sortie, page, corps, profondeur) {
  if (!noeuds.length) return;
  if (noeuds.length === 1 || profondeur > 6) {
    emettre(noeuds, sortie);
    return;
  }

  // 1) Coupe horizontale : une bande de blanc sur toute la largeur de la région.
  const bandes = couperHorizontalement(noeuds, corps);
  if (bandes.length > 1) {
    for (const bande of bandes) decouper(bande, sortie, page, corps, profondeur + 1);
    return;
  }

  // 2) Coupe verticale : une gouttière sur toute la hauteur de la région.
  //    Réservée aux régions hautes et fournies, pour ne pas casser un petit bloc
  //    dont les mots seraient simplement espacés.
  const hauteur = Math.max(...noeuds.map((n) => n.y1)) - Math.min(...noeuds.map((n) => n.y0));
  const nbLignes = new Set(noeuds.map((n) => Math.round(n.y0 / Math.max(1, corps)))).size;
  if (hauteur > page.hauteur * 0.12 && nbLignes >= 5) {
    const colonnes = couperVerticalement(noeuds, corps);
    if (colonnes.length > 1) {
      for (const colonne of colonnes) decouper(colonne, sortie, page, corps, profondeur + 1);
      return;
    }
  }

  emettre(noeuds, sortie);
}

/**
 * Écrit une région terminale dans la suite de sortie.
 *
 * Chaque appel ouvre un nouveau paquet : c'est ce qui empêche deux colonnes
 * voisines de se retrouver recollées, puisque leurs items ne sont jamais
 * regroupés en lignes ensemble.
 */
function emettre(noeuds, sortie) {
  let courant = null;
  for (const n of trierNaturel(noeuds)) {
    if (n.zone) {
      sortie.push({ type: 'zone', zone: n.zone });
      courant = null;
    } else {
      if (!courant) {
        courant = { type: 'items', items: [] };
        sortie.push(courant);
      }
      courant.items.push(n.item);
    }
  }
}

function couperHorizontalement(noeuds, corps) {
  const tries = [...noeuds].sort((a, b) => a.y0 - b.y0);
  const seuil = corps * 1.8;
  const bandes = [];
  let bande = [tries[0]];
  let bas = tries[0].y1;

  for (let i = 1; i < tries.length; i++) {
    const n = tries[i];
    if (n.y0 - bas > seuil) {
      bandes.push(bande);
      bande = [n];
    } else {
      bande.push(n);
    }
    bas = Math.max(bas, n.y1);
  }
  bandes.push(bande);
  return bandes;
}

function couperVerticalement(noeuds, corps) {
  const tries = [...noeuds].sort((a, b) => a.x0 - b.x0);
  const seuil = Math.max(8, corps * 0.9);
  const groupes = [];
  let groupe = [tries[0]];
  let droite = tries[0].x1;

  for (let i = 1; i < tries.length; i++) {
    const n = tries[i];
    if (n.x0 - droite > seuil) {
      groupes.push(groupe);
      groupe = [n];
    } else {
      groupe.push(n);
    }
    droite = Math.max(droite, n.x1);
  }
  groupes.push(groupe);
  if (groupes.length < 2) return [groupes[0]];

  // Une colonne, c'est plusieurs lignes empilées sur la même hauteur que sa voisine.
  // Sans ces deux conditions, un simple mot isolé à droite d'un paragraphe
  // suffirait à déclencher une découpe.
  const profils = groupes.map((g) => ({
    lignes: new Set(g.map((n) => Math.round(n.y0 / Math.max(1, corps)))).size,
    haut: Math.min(...g.map((n) => n.y0)),
    bas: Math.max(...g.map((n) => n.y1)),
  }));
  if (profils.some((p) => p.lignes < 3)) return [noeuds];

  for (let i = 1; i < profils.length; i++) {
    const a = profils[i - 1];
    const b = profils[i];
    const commun = Math.min(a.bas, b.bas) - Math.max(a.haut, b.haut);
    const plusPetit = Math.min(a.bas - a.haut, b.bas - b.haut);
    if (commun < plusPetit * 0.5) return [noeuds];
  }
  return groupes;
}

function trierNaturel(noeuds) {
  return [...noeuds].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

/* ------------------------------------------------------------------ */
/* En-têtes et pieds de page répétés                                   */
/* ------------------------------------------------------------------ */

/**
 * Repère les lignes qui se répètent en haut ou en bas de page.
 * @returns {{aRetirer:Function, rapport:Array}}
 */
export function detecterEntetesPieds(pagesLignes, pages, corpsDocument = 10) {
  const nbPages = pages.length;
  const occurrences = new Map();

  const candidates = [];
  pagesLignes.forEach((lignes, idx) => {
    const H = pages[idx].hauteur;
    for (const ligne of lignes) {
      // Un titre de chapitre peut se trouver très haut sur la page : la taille de
      // police le distingue d'une mention de service répétée en haut de chaque page.
      const cle = cleMarge(ligne, H, corpsDocument);
      if (cle === null) continue;
      if (!occurrences.has(cle)) occurrences.set(cle, new Set());
      occurrences.get(cle).add(idx);
      candidates.push({ page: idx, ligne, cle, zone: cle.split('|')[0] });
    }
  });

  const seuil = nbPages >= 3 ? Math.max(2, Math.ceil(nbPages * 0.5)) : 2;
  const retirees = new Set();
  const rapport = new Map();

  for (const c of candidates) {
    const vues = occurrences.get(c.cle).size;
    const numeroSeul = /^[\s\dIVXLCDM.\-–—\/]+$/i.test(c.ligne.texte.trim()) &&
      c.ligne.texte.trim().length <= 12;
    if (vues >= seuil || (numeroSeul && vues >= Math.min(2, nbPages))) {
      retirees.add(c.cle);
      // Les numéros de page sont tous différents : les lister un par un noierait
      // le rapport, une seule ligne suffit.
      const cle = c.zone + ' : ' + (numeroSeul ? 'numéros de page' : c.ligne.texte.trim());
      rapport.set(cle, (rapport.get(cle) || 0) + 1);
    }
  }

  // Le filtre est réappliqué après la mise en ordre de lecture, sur des lignes
  // reconstruites : il s'appuie donc sur le contenu et la position, pas sur
  // l'identité des objets.
  return {
    aRetirer(ligne, hauteurPage) {
      const cle = cleMarge(ligne, hauteurPage, corpsDocument);
      return cle !== null && retirees.has(cle);
    },
    rapport: [...rapport.entries()].map(([texte, pages]) => ({ texte, pages })),
  };
}

function cleMarge(ligne, hauteurPage, corpsDocument) {
  const zone = ligne.y < hauteurPage * 0.085
    ? 'entete'
    : (ligne.y > hauteurPage * 0.92 ? 'pied' : null);
  if (!zone) return null;
  if (ligne.corps > corpsDocument * 1.15) return null;
  return zone + '|' + normaliser(ligne.texte);
}

const normaliser = (t) => t.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();

/* ------------------------------------------------------------------ */
/* Blocs : titres, paragraphes, listes                                 */
/* ------------------------------------------------------------------ */

const PUCES = /^([•▪◦●·○∙‣⁃]|[-–—](?=\s))\s*/;
const NUM = /^(\d{1,3})[.)]\s+/;
const ALPHA = /^([a-zA-Z]|[ivxIVX]{1,4})[.)]\s+/;

/**
 * Construit l'échelle des titres : les tailles nettement supérieures au corps
 * deviennent des niveaux #, ##, ###…
 */
export function echelleTitres(toutesLesLignes, corpsPage) {
  const tailles = new Map();
  for (const l of toutesLesLignes) {
    const t = Math.round(l.corps * 2) / 2;
    if (t > corpsPage * 1.12) tailles.set(t, (tailles.get(t) || 0) + 1);
  }
  // Une taille vue une seule fois dans tout le document reste un titre, mais les
  // tailles trop rares (bruit de rendu) sont ignorées.
  const niveaux = new Map();
  [...tailles.keys()].sort((a, b) => b - a).slice(0, 5)
    .forEach((taille, i) => niveaux.set(taille, i + 1));
  return niveaux;
}

/** Transforme une suite de lignes en blocs sémantiques. */
export function construireBlocs(lignes, ctx) {
  const blocs = [];
  let paragraphe = null;

  const interligne = medianeInterligne(lignes);

  lignes.forEach((ligne, i) => {
    const precedente = lignes[i - 1];
    const texte = ligne.texte.trim();
    if (!texte) return;

    const niveau = niveauTitre(ligne, ctx);
    const puce = detecterPuce(texte);

    const saut = precedente ? ligne.y - precedente.y : 0;
    const nouveauBloc = !precedente ||
      niveau > 0 ||
      puce ||
      saut > interligne * 1.55 ||
      changementDeCorps(ligne, precedente) ||
      (precedente && detecterPuce(precedente.texte.trim()) && !puce &&
        ligne.x0 <= precedente.x0 + 1);

    if (niveau > 0) {
      paragraphe = null;
      blocs.push({ type: 'titre', niveau, texte, ligne });
      return;
    }

    if (puce) {
      paragraphe = null;
      blocs.push({
        type: 'liste',
        ordonnee: puce.ordonnee,
        marqueur: puce.marqueur,
        retrait: ligne.x0,
        texte: puce.reste,
        ligne,
        lignes: [ligne],
      });
      return;
    }

    // Continuation d'un élément de liste : ligne indentée sous une puce.
    const dernier = blocs[blocs.length - 1];
    if (!nouveauBloc && dernier && dernier.type === 'liste' &&
        ligne.x0 > dernier.retrait + ligne.corps * 0.4) {
      dernier.texte = recoller(dernier.texte, texte, ctx);
      dernier.lignes.push(ligne);
      return;
    }

    if (nouveauBloc || !paragraphe) {
      paragraphe = { type: 'paragraphe', texte, ligne, lignes: [ligne], gras: ligne.gras };
      blocs.push(paragraphe);
    } else {
      paragraphe.texte = recoller(paragraphe.texte, texte, ctx);
      paragraphe.lignes.push(ligne);
      paragraphe.gras = paragraphe.gras && ligne.gras;
    }
  });

  return blocs;
}

function medianeInterligne(lignes) {
  const ecarts = [];
  for (let i = 1; i < lignes.length; i++) {
    const e = lignes[i].y - lignes[i - 1].y;
    if (e > 0.5 && e < 100) ecarts.push(e);
  }
  if (!ecarts.length) return lignes[0]?.corps * 1.2 || 12;
  ecarts.sort((a, b) => a - b);
  return ecarts[Math.floor(ecarts.length / 2)];
}

function changementDeCorps(a, b) {
  return Math.abs(a.corps - b.corps) > Math.max(a.corps, b.corps) * 0.18;
}

function niveauTitre(ligne, ctx) {
  const taille = Math.round(ligne.corps * 2) / 2;
  const niveau = ctx.niveaux.get(taille);
  if (niveau) return niveau;

  // Ligne entièrement en gras, courte, sans ponctuation finale : titre de dernier rang.
  const texte = ligne.texte.trim();
  if (ligne.gras && texte.length > 0 && texte.length < 90 && !/[.;:!?]$/.test(texte) &&
      !detecterPuce(texte)) {
    return Math.min(6, (ctx.niveauMax || 2) + 1);
  }
  return 0;
}

function detecterPuce(texte) {
  let m = texte.match(PUCES);
  if (m) return { ordonnee: false, marqueur: m[0].trim(), reste: texte.slice(m[0].length).trim() };
  m = texte.match(NUM);
  if (m) return { ordonnee: true, marqueur: m[1] + '.', reste: texte.slice(m[0].length).trim() };
  m = texte.match(ALPHA);
  if (m && texte.length > m[0].length + 2) {
    return { ordonnee: true, marqueur: m[1] + '.', reste: texte.slice(m[0].length).trim() };
  }
  return null;
}

/** Recolle deux lignes d'un même paragraphe, en gérant les mots coupés. */
function recoller(avant, apres, ctx) {
  if (ctx.recollerMotsCoupes !== false && /[a-zà-öø-ÿ]-$/.test(avant) && /^[a-zà-öø-ÿ]/.test(apres)) {
    return avant.slice(0, -1) + apres;
  }
  return avant + ' ' + apres;
}
