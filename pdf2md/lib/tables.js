/**
 * tables.js — reconstruction des tableaux.
 *
 * Deux détecteurs complémentaires :
 *   - « réglé » : les filets tracés dans le PDF forment une grille, on lit les cellules
 *     par appartenance géométrique. C'est le cas le plus fiable ;
 *   - « aligné » : aucun filet, mais des colonnes de texte régulières sur plusieurs
 *     lignes consécutives. Plus fragile, donc signalé comme tel dans le rapport.
 */

import { regrouperEnLignes, medianeCorps } from './layout.js';

const TOL = 2.2; // tolérance de regroupement des filets, en points

/* ------------------------------------------------------------------ */
/* Tableaux réglés                                                     */
/* ------------------------------------------------------------------ */

/** Au-delà, la page relève du dessin technique, pas du tableau : on renonce
 *  plutôt que de faire ramer l'iPhone sur une recherche de grille quadratique. */
const MAX_FILETS = 300;

export function detecterTableauxRegles(page) {
  const utiles = page.segments.filter((s) => s.b - s.a >= 6);
  const horizontaux = fusionner(utiles.filter((s) => !s.vertical));
  const verticaux = fusionner(utiles.filter((s) => s.vertical));
  if (horizontaux.length < 2 || verticaux.length < 2) return [];
  if (horizontaux.length > MAX_FILETS || verticaux.length > MAX_FILETS) return [];

  const tableaux = [];
  for (const groupe of grouperEnGrilles(horizontaux, verticaux)) {
    const tableau = construireGrille(groupe, page);
    if (tableau) tableaux.push(tableau);
  }
  return tableaux;
}

/** Fusionne les filets colinéaires qui se touchent ou se recouvrent. */
function fusionner(segments) {
  const parPosition = new Map();
  for (const s of segments) {
    const cle = Math.round(s.x / TOL);
    if (!parPosition.has(cle)) parPosition.set(cle, []);
    parPosition.get(cle).push(s);
  }

  const sortie = [];
  for (const groupe of parPosition.values()) {
    groupe.sort((p, q) => p.a - q.a);
    let courant = { ...groupe[0] };
    for (let i = 1; i < groupe.length; i++) {
      const s = groupe[i];
      if (s.a <= courant.b + TOL) {
        courant.b = Math.max(courant.b, s.b);
        courant.x = (courant.x + s.x) / 2;
      } else {
        sortie.push(courant);
        courant = { ...s };
      }
    }
    sortie.push(courant);
  }
  return sortie;
}

/**
 * Regroupe les filets en grilles connexes : deux filets appartiennent à la même
 * grille s'ils se croisent (ou se frôlent).
 */
function grouperEnGrilles(horizontaux, verticaux) {
  const noeuds = [...horizontaux.map((s) => ({ s, h: true })), ...verticaux.map((s) => ({ s, h: false }))];
  const parent = noeuds.map((_, i) => i);
  const trouver = (i) => (parent[i] === i ? i : (parent[i] = trouver(parent[i])));
  const unir = (i, j) => { parent[trouver(i)] = trouver(j); };

  for (let i = 0; i < noeuds.length; i++) {
    for (let j = i + 1; j < noeuds.length; j++) {
      if (noeuds[i].h === noeuds[j].h) continue;
      const h = noeuds[i].h ? noeuds[i].s : noeuds[j].s;
      const v = noeuds[i].h ? noeuds[j].s : noeuds[i].s;
      const croise = v.x >= h.a - TOL * 2 && v.x <= h.b + TOL * 2 &&
        h.x >= v.a - TOL * 2 && h.x <= v.b + TOL * 2;
      if (croise) unir(i, j);
    }
  }

  const grilles = new Map();
  noeuds.forEach((n, i) => {
    const r = trouver(i);
    if (!grilles.has(r)) grilles.set(r, { horizontaux: [], verticaux: [] });
    (n.h ? grilles.get(r).horizontaux : grilles.get(r).verticaux).push(n.s);
  });

  return [...grilles.values()].filter((g) => g.horizontaux.length >= 3 && g.verticaux.length >= 2);
}

function construireGrille({ horizontaux, verticaux }, page) {
  const ys = positions(horizontaux);
  const xs = positions(verticaux);
  if (ys.length < 3 || xs.length < 2) return null;

  const zone = { x0: xs[0], y0: ys[0], x1: xs[xs.length - 1], y1: ys[ys.length - 1] };
  if (zone.x1 - zone.x0 < 40 || zone.y1 - zone.y0 < 16) return null;

  const nbCol = xs.length - 1;
  const nbLig = ys.length - 1;
  if (nbCol < 1 || nbLig < 2) return null;

  // Un séparateur vertical peut manquer : la cellule est alors fusionnée avec la suivante.
  const separateur = (x, y0, y1) => verticaux.some((v) =>
    Math.abs(v.x - x) <= TOL * 2 && v.a <= y0 + TOL * 3 && v.b >= y1 - TOL * 3);

  const lignes = [];
  let fusionDetectee = false;

  for (let r = 0; r < nbLig; r++) {
    const cellules = [];
    let c = 0;
    while (c < nbCol) {
      let portee = 1;
      while (c + portee < nbCol && !separateur(xs[c + portee], ys[r], ys[r + 1])) {
        portee++;
        fusionDetectee = true;
      }
      cellules.push({
        texte: texteDansRectangle(page, xs[c], ys[r], xs[c + portee], ys[r + 1]),
        portee,
      });
      c += portee;
    }
    lignes.push(cellules);
  }

  if (lignes.every((l) => l.every((c) => c.texte === ''))) return null;

  return {
    type: 'tableau',
    origine: 'filets',
    ...zone,
    lignes,
    fusionDetectee,
    confiance: fusionDetectee ? 'moyenne' : 'haute',
  };
}

function positions(segments) {
  const vals = segments.map((s) => s.x).sort((a, b) => a - b);
  const sortie = [];
  for (const v of vals) {
    if (!sortie.length || v - sortie[sortie.length - 1] > TOL * 1.6) sortie.push(v);
    else sortie[sortie.length - 1] = (sortie[sortie.length - 1] + v) / 2;
  }
  return sortie;
}

/** Texte contenu dans un rectangle, lignes internes recollées. */
function texteDansRectangle(page, x0, y0, x1, y1) {
  const dedans = page.items.filter((i) => {
    const cx = i.x + i.largeur / 2;
    const cy = i.y - i.corps * 0.35; // centre approximatif du glyphe
    return cx > x0 - 1 && cx < x1 + 1 && cy > y0 - 1 && cy < y1 + 1;
  });
  if (!dedans.length) return '';
  return regrouperEnLignes(dedans).map((l) => l.texte.trim()).filter(Boolean).join(' ');
}

/* ------------------------------------------------------------------ */
/* Tableaux alignés (sans filets)                                      */
/* ------------------------------------------------------------------ */

/**
 * Cherche, dans une suite de lignes, des séquences d'au moins trois lignes
 * découpées en colonnes cohérentes.
 */
export function detecterTableauxAlignes(lignes, corpsDocument) {
  const tableaux = [];
  const corps = corpsDocument || medianeCorps(lignes.flatMap((l) => l.items)) || 10;
  const decoupes = lignes.map((l) => ({ ligne: l, cellules: decouperEnCellules(l, corps) }));

  let i = 0;
  while (i < decoupes.length) {
    if (decoupes[i].cellules.length < 2) { i++; continue; }

    let j = i + 1;
    while (j < decoupes.length &&
           decoupes[j].cellules.length >= 2 &&
           colonnesCompatibles(decoupes[i].cellules, decoupes[j].cellules, corps) &&
           decoupes[j].ligne.y - decoupes[j - 1].ligne.y < corps * 3.2) {
      j++;
    }

    const bloc = decoupes.slice(i, j);
    if (bloc.length >= 3 && coherent(bloc)) {
      tableaux.push(assemblerAligne(bloc));
      i = j;
    } else {
      i++;
    }
  }
  return tableaux;
}

/** Découpe une ligne en cellules là où l'espace entre mots devient anormalement large. */
function decouperEnCellules(ligne, corps) {
  const seuil = Math.max(corps * 1.15, 7);
  const cellules = [];
  let courante = null;
  let precedent = null;

  for (const item of ligne.items) {
    if (!item.texte.trim()) { precedent = item; continue; }
    const ecart = precedent ? item.x - (precedent.x + precedent.largeur) : Infinity;
    if (!courante || ecart > seuil) {
      courante = { x0: item.x, x1: item.x + item.largeur, texte: item.texte };
      cellules.push(courante);
    } else {
      courante.texte += (ecart > corps * 0.18 && !/\s$/.test(courante.texte) ? ' ' : '') + item.texte;
      courante.x1 = item.x + item.largeur;
    }
    precedent = item;
  }

  return cellules.map((c) => ({ ...c, texte: c.texte.trim() })).filter((c) => c.texte);
}

function colonnesCompatibles(a, b, corps) {
  if (Math.abs(a.length - b.length) > 1) return false;
  // Au moins deux débuts de colonne doivent coïncider d'une ligne à l'autre.
  let alignes = 0;
  for (const c of b) {
    if (a.some((d) => Math.abs(d.x0 - c.x0) < corps * 0.9 || Math.abs(d.x1 - c.x1) < corps * 0.9)) {
      alignes++;
    }
  }
  return alignes >= Math.min(2, b.length);
}

function coherent(bloc) {
  const tailles = bloc.map((b) => b.cellules.length);
  const max = Math.max(...tailles);
  const pleines = tailles.filter((t) => t === max).length;
  if (max < 2 || pleines < Math.ceil(bloc.length * 0.6)) return false;

  // Garde-fou décisif : une cellule de tableau est courte. Deux colonnes de prose
  // produisent exactement la même géométrie qu'un tableau à deux colonnes ; ce qui
  // les distingue, c'est la longueur du contenu.
  const cellules = bloc.flatMap((b) => b.cellules.map((c) => c.texte));
  const mots = cellules.map((t) => t.split(/\s+/).filter(Boolean).length);
  const moyenne = mots.reduce((a, b) => a + b, 0) / Math.max(1, mots.length);
  const bavardes = mots.filter((m) => m > 6).length / Math.max(1, mots.length);
  if (moyenne > 4.5 || bavardes > 0.25) return false;

  // Une vraie ligne de tableau se termine rarement par une virgule ou un mot coupé.
  const continuations = cellules.filter((t) => /[,;]$|[a-zà-ÿ]-$/.test(t)).length;
  return continuations / Math.max(1, cellules.length) < 0.3;
}

function assemblerAligne(bloc) {
  const ancres = [...new Set(bloc.flatMap((b) => b.cellules.map((c) => Math.round(c.x0))))]
    .sort((a, b) => a - b);
  const corps = bloc[0].ligne.corps || 10;
  const colonnes = [];
  for (const a of ancres) {
    if (!colonnes.length || a - colonnes[colonnes.length - 1] > corps * 0.9) colonnes.push(a);
  }

  const lignes = bloc.map((b) => {
    const cellules = colonnes.map(() => '');
    for (const c of b.cellules) {
      let meilleure = 0;
      let ecart = Infinity;
      colonnes.forEach((x, k) => {
        const d = Math.abs(c.x0 - x);
        if (d < ecart) { ecart = d; meilleure = k; }
      });
      cellules[meilleure] = (cellules[meilleure] ? cellules[meilleure] + ' ' : '') + c.texte;
    }
    return cellules.map((texte) => ({ texte, portee: 1 }));
  });

  const xs = bloc.flatMap((b) => b.cellules);
  return {
    type: 'tableau',
    origine: 'alignement',
    x0: Math.min(...xs.map((c) => c.x0)),
    x1: Math.max(...xs.map((c) => c.x1)),
    y0: bloc[0].ligne.y - bloc[0].ligne.corps,
    y1: bloc[bloc.length - 1].ligne.y + bloc[bloc.length - 1].ligne.corps * 0.3,
    lignes,
    fusionDetectee: false,
    confiance: 'moyenne',
  };
}

/* ------------------------------------------------------------------ */
/* Rendu Markdown                                                      */
/* ------------------------------------------------------------------ */

export function tableauEnMarkdown(tableau, options = {}) {
  const lignes = tableau.lignes;
  const reguliere = !tableau.fusionDetectee &&
    lignes.every((l) => l.length === lignes[0].length) && lignes[0].length >= 2;

  const entete = [];
  if (tableau.confiance !== 'haute' || tableau.origine === 'alignement') {
    entete.push(`<!-- tableau reconstruit automatiquement (${tableau.origine}), à vérifier -->`);
  }

  if (!reguliere && options.tableauxIrreguliersEnHtml !== false) {
    return [...entete, tableauEnHtml(lignes)].join('\n');
  }

  const largeur = Math.max(...lignes.map((l) => l.length));
  const rendu = lignes.map((l) => {
    const cellules = [];
    for (let i = 0; i < largeur; i++) cellules.push(echapper(l[i]?.texte ?? ''));
    return '| ' + cellules.join(' | ') + ' |';
  });
  rendu.splice(1, 0, '| ' + Array(largeur).fill('---').join(' | ') + ' |');
  return [...entete, ...rendu].join('\n');
}

function tableauEnHtml(lignes) {
  const corps = lignes.map((l, i) => {
    const balise = i === 0 ? 'th' : 'td';
    const cellules = l.map((c) => {
      const portee = c.portee > 1 ? ` colspan="${c.portee}"` : '';
      return `<${balise}${portee}>${echapperHtml(c.texte)}</${balise}>`;
    });
    return '  <tr>' + cellules.join('') + '</tr>';
  });
  return '<table>\n' + corps.join('\n') + '\n</table>';
}

const echapper = (t) => t.replace(/\|/g, '\\|').replace(/\n+/g, '<br>');
const echapperHtml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
