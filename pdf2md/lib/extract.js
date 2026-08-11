/**
 * extract.js — transforme une page PDF en modèle géométrique exploitable.
 *
 * Tout est ramené dans un repère unique : origine en haut à gauche, y vers le bas,
 * en points PDF (1/72"). Le viewport de pdf.js absorbe la rotation éventuelle de la page,
 * ce qui évite de la gérer partout ailleurs.
 */

import { OPS, Util } from '../vendor/pdf.min.mjs';

/** Boîte vide, prête à être agrandie par Util.axialAlignedBoundingBox. */
const boiteVide = () => new Float32Array([Infinity, Infinity, -Infinity, -Infinity]);

const estFinie = (b) => Number.isFinite(b[0]) && Number.isFinite(b[1]) &&
  Number.isFinite(b[2]) && Number.isFinite(b[3]);

/**
 * Extrait le contenu géométrique d'une page.
 * @returns {{numero:number,largeur:number,hauteur:number,items:Array,traces:Array,
 *            images:Array,formes:Array,texteDetecte:boolean}}
 */
export async function extraireePage(doc, numero) {
  const page = await doc.getPage(numero);
  const viewport = page.getViewport({ scale: 1 });

  const items = lireTexte(await page.getTextContent(), viewport);
  const { traces, segments, images, formes } = await lireGraphiques(page, viewport);

  // Volontairement pas de page.cleanup() ici : l'appelant rend encore la page pour
  // découper les visuels, et vider le cache l'obligerait à tout relire.
  return {
    numero,
    largeur: viewport.width,
    hauteur: viewport.height,
    items,
    traces,
    segments,
    images,
    formes,
    // Une page sans aucun caractère lisible est très probablement un scan.
    texteDetecte: items.some((i) => i.texte.trim().length > 0),
  };
}

/** Convertit les items de texte de pdf.js en items positionnés dans le repère page. */
function lireTexte(contenu, viewport) {
  const items = [];
  for (const brut of contenu.items) {
    if (brut.type) continue; // marqueurs de contenu structuré, sans géométrie
    const texte = brut.str;
    if (!texte) continue;

    const m = Util.transform(viewport.transform, brut.transform);
    const corps = Math.hypot(m[2], m[3]) || brut.height || 0;
    const angle = Math.atan2(m[1], m[0]);
    const style = contenu.styles?.[brut.fontName];
    const nomPolice = style?.fontFamily || brut.fontName || '';

    items.push({
      texte,
      x: m[4],
      y: m[5], // ligne de base, mesurée depuis le haut de la page
      largeur: brut.width || 0,
      corps,
      angle,
      horizontal: Math.abs(angle) < 0.05,
      police: brut.fontName || '',
      nomPolice,
      gras: /bold|black|heavy|semibold|demi/i.test(nomPolice) || /bold/i.test(brut.fontName || ''),
      italique: /italic|oblique/i.test(nomPolice),
      finDeLigne: !!brut.hasEOL,
    });
  }
  return items;
}

/**
 * Parcourt la liste d'opérateurs en suivant la matrice courante (CTM) pour situer
 * les tracés vectoriels, les images et les XObjects de formulaire.
 *
 * C'est le seul moyen de localiser un graphique vectoriel : contrairement à une image,
 * il ne laisse aucune trace dans les ressources de la page.
 */
async function lireGraphiques(page, viewport) {
  const liste = await page.getOperatorList();
  const traces = [];
  const segments = [];
  const images = [];
  const formes = [];

  let ctm = viewport.transform.slice();
  const pile = [];
  let epaisseur = 1;

  const carreUnite = new Float32Array([0, 0, 1, 1]);

  for (let i = 0; i < liste.fnArray.length; i++) {
    const op = liste.fnArray[i];
    const args = liste.argsArray[i];

    switch (op) {
      case OPS.save:
      case OPS.beginGroup:
        pile.push(ctm.slice());
        break;

      case OPS.restore:
      case OPS.endGroup:
        if (pile.length) ctm = pile.pop();
        break;

      case OPS.transform:
        ctm = Util.transform(ctm, args);
        break;

      case OPS.setLineWidth:
        epaisseur = Math.abs(args[0]) || 0;
        break;

      case OPS.constructPath: {
        // args = [opération de peinture, [données du chemin], boîte englobante]
        const bbox = args[2];
        if (!bbox || bbox.length < 4) break;
        const boite = boiteVide();
        Util.axialAlignedBoundingBox(bbox, ctm, boite);
        if (!estFinie(boite)) break;

        const peinture = args[0];
        const rempli = peinture === OPS.fill || peinture === OPS.eoFill ||
          peinture === OPS.fillStroke || peinture === OPS.eoFillStroke;

        // Les données du chemin sont un flux plat d'opcodes (0 moveTo, 1 lineTo,
        // 2 courbe cubique, 3 courbe quadratique, 4 fermeture). Les décoder permet
        // d'isoler les filets d'un tableau des vrais dessins.
        // Attention : pdf.js remplace ce tableau par un Path2D au premier rendu,
        // d'où la lecture systématique avant tout rendu de page.
        const donnees = args[1]?.[0];
        const sousChemins = donnees instanceof Float32Array ? decoderChemin(donnees) : [];

        const trace = {
          ...enBoite(boite),
          rempli,
          epaisseur: epaisseur * echelle(ctm),
          filetsSeulement: sousChemins.length > 0,
        };

        for (const sc of sousChemins) {
          // Util.applyTransform modifie le point sur place et ne renvoie rien.
          const points = sc.points.map((p) => {
            const q = [p[0], p[1]];
            Util.applyTransform(q, ctm);
            return q;
          });
          const boiteSc = boiteVide();
          for (const p of points) Util.pointBoundingBox(p[0], p[1], boiteSc);
          const b = enBoite(boiteSc);
          const aplati = Math.min(b.largeur, b.hauteur) <= 2.5 &&
            Math.max(b.largeur, b.hauteur) >= 4;

          if (rempli) {
            // Un aplat plein n'est un filet que s'il est très mince. Une surface
            // pleine de bonne taille est un dessin : les barres d'un graphique,
            // par exemple, sont des rectangles parfaitement alignés sur les axes.
            if (aplati) segments.push(enSegment(b));
            else trace.filetsSeulement = false;
            continue;
          }

          let queDesFilets = !sc.courbe;
          const bords = [...paires(points, sc.ferme)];
          for (const [a, z] of bords) {
            const seg = segmentAxial(a, z, trace.epaisseur);
            if (seg) segments.push(seg);
            else queDesFilets = false;
          }
          if (!queDesFilets || !bords.length) trace.filetsSeulement = false;
        }

        traces.push(trace);
        break;
      }

      case OPS.paintFormXObjectBegin: {
        pile.push(ctm.slice());
        if (args[0]) ctm = Util.transform(ctm, args[0]);
        const bbox = args[1];
        if (bbox && bbox.length >= 4) {
          const boite = boiteVide();
          Util.axialAlignedBoundingBox(bbox, ctm, boite);
          if (estFinie(boite)) formes.push(enBoite(boite));
        }
        break;
      }

      case OPS.paintFormXObjectEnd:
        if (pile.length) ctm = pile.pop();
        break;

      case OPS.paintImageXObject:
      case OPS.paintImageXObjectRepeat:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject: {
        // Une image occupe toujours le carré unité du repère courant.
        const boite = boiteVide();
        Util.axialAlignedBoundingBox(carreUnite, ctm, boite);
        if (estFinie(boite)) images.push(enBoite(boite));
        break;
      }

      default:
        break;
    }
  }

  return {
    traces: traces.filter((t) => dansLaPage(t, viewport)),
    segments: segments.filter((s) => segmentDansLaPage(s, viewport)),
    images: images.filter((t) => dansLaPage(t, viewport)),
    formes: formes.filter((t) => dansLaPage(t, viewport)),
  };
}

/** Décode le flux plat d'opcodes de chemin en sous-chemins de points. */
function decoderChemin(donnees) {
  const sousChemins = [];
  let courant = null;
  const ouvrir = (x, y) => {
    courant = { points: [[x, y]], ferme: false, courbe: false };
    sousChemins.push(courant);
  };

  for (let i = 0; i < donnees.length;) {
    switch (donnees[i++]) {
      case 0: // moveTo
        ouvrir(donnees[i++], donnees[i++]);
        break;
      case 1: // lineTo
        if (!courant) { i += 2; break; }
        courant.points.push([donnees[i++], donnees[i++]]);
        break;
      case 2: // courbe cubique — les points de contrôle suffisent pour la boîte
        if (!courant) { i += 6; break; }
        courant.courbe = true;
        courant.points.push([donnees[i++], donnees[i++]], [donnees[i++], donnees[i++]],
          [donnees[i++], donnees[i++]]);
        break;
      case 3: // courbe quadratique
        if (!courant) { i += 4; break; }
        courant.courbe = true;
        courant.points.push([donnees[i++], donnees[i++]], [donnees[i++], donnees[i++]]);
        break;
      case 4: // closePath
        if (courant) courant.ferme = true;
        break;
      default:
        return sousChemins; // opcode inattendu : on s'arrête plutôt que de désynchroniser
    }
  }
  return sousChemins;
}

/** Paires de points consécutifs d'un sous-chemin, arête de fermeture incluse. */
function* paires(points, ferme) {
  for (let i = 1; i < points.length; i++) yield [points[i - 1], points[i]];
  if (ferme && points.length > 2) yield [points[points.length - 1], points[0]];
}

/** Ne retient que les segments strictement horizontaux ou verticaux. */
function segmentAxial(a, z, epaisseur) {
  const dx = Math.abs(a[0] - z[0]);
  const dy = Math.abs(a[1] - z[1]);
  if (dx < 0.7 && dy >= 4) {
    return { vertical: true, x: (a[0] + z[0]) / 2, a: Math.min(a[1], z[1]), b: Math.max(a[1], z[1]), epaisseur };
  }
  if (dy < 0.7 && dx >= 4) {
    return { vertical: false, x: (a[1] + z[1]) / 2, a: Math.min(a[0], z[0]), b: Math.max(a[0], z[0]), epaisseur };
  }
  return null;
}

/** Convertit un filet plein (rectangle très aplati) en segment. */
function enSegment(b) {
  const vertical = b.largeur < b.hauteur;
  return vertical
    ? { vertical: true, x: (b.x0 + b.x1) / 2, a: b.y0, b: b.y1, epaisseur: b.largeur }
    : { vertical: false, x: (b.y0 + b.y1) / 2, a: b.x0, b: b.x1, epaisseur: b.hauteur };
}

/** Facteur d'échelle moyen d'une matrice, pour convertir une épaisseur de trait. */
function echelle(m) {
  return (Math.hypot(m[0], m[1]) + Math.hypot(m[2], m[3])) / 2;
}

function enBoite(b) {
  return {
    x0: b[0], y0: b[1], x1: b[2], y1: b[3],
    largeur: b[2] - b[0], hauteur: b[3] - b[1],
  };
}

/** Écarte les objets entièrement hors page (fréquents avec les motifs de fond). */
function dansLaPage(b, viewport) {
  const marge = 4;
  return b.x1 > -marge && b.y1 > -marge &&
    b.x0 < viewport.width + marge && b.y0 < viewport.height + marge;
}

function segmentDansLaPage(s, viewport) {
  const boite = s.vertical
    ? { x0: s.x, y0: s.a, x1: s.x, y1: s.b }
    : { x0: s.a, y0: s.x, x1: s.b, y1: s.x };
  return dansLaPage(boite, viewport);
}
