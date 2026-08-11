/**
 * figures.js — repérage et découpe des visuels.
 *
 * Dans un document financier, la plupart des graphiques sont vectoriels : ils
 * n'existent pas comme image dans le PDF et sont donc invisibles à une extraction
 * d'images classique. On les localise par leurs tracés, puis on découpe la zone
 * correspondante dans le rendu de la page. La même mécanique capture aussi bien
 * les photos, les logos, les graphiques et les infographies.
 */

import { regrouperEnLignes } from './layout.js';

const MARGE = 2;

/** Repère les zones visuelles d'une page. */
export function detecterFigures(page, zonesExclues = [], options = {}) {
  const airePage = page.largeur * page.hauteur;
  const candidats = [];

  for (const img of page.images) candidats.push({ ...img, source: 'image' });

  for (const t of page.traces) {
    if (t.filetsSeulement) continue; // filets de tableau ou soulignements
    if (t.largeur < 12 || t.hauteur < 12) continue;
    candidats.push({ x0: t.x0, y0: t.y0, x1: t.x1, y1: t.y1, source: 'vectoriel' });
  }

  const utiles = candidats
    .map((c) => borner(c, page))
    .filter((c) => aire(c) > 0 && aire(c) < airePage * 0.94)
    .filter((c) => !zonesExclues.some((z) => recouvrement(c, z) > 0.6));

  if (!utiles.length) return [];

  let zones = fusionnerProches(utiles, options.ecartFusion ?? 10);

  // Un XObject de formulaire enveloppe souvent un graphique entier : on aligne la
  // zone sur ses bords pour ne pas rogner les axes ni la légende.
  for (const forme of page.formes) {
    if (aire(forme) > airePage * 0.94) continue;
    for (const zone of zones) {
      if (recouvrement(zone, forme) > 0.3) {
        zone.x0 = Math.min(zone.x0, forme.x0);
        zone.y0 = Math.min(zone.y0, forme.y0);
        zone.x1 = Math.max(zone.x1, forme.x1);
        zone.y1 = Math.max(zone.y1, forme.y1);
      }
    }
  }

  zones = fusionnerProches(zones, options.ecartFusion ?? 10)
    .map((z) => borner(etendre(z, MARGE), page))
    .filter((z) => (z.x1 - z.x0) >= 34 && (z.y1 - z.y0) >= 26)
    .filter((z) => aire(z) < airePage * 0.94)
    .filter((z) => !zonesExclues.some((e) => recouvrement(z, e) > 0.6))
    .sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);

  // Le texte enfermé dans un visuel (axes, légendes) est sorti du flux : il serait
  // illisible en prose. Il est restitué sous l'image, donc rien n'est perdu.
  for (const zone of zones) {
    const items = page.items.filter((i) => centreDedans(i, zone));
    zone.items = items;
    zone.legende = regrouperEnLignes(items)
      .map((l) => l.texte.trim())
      .filter(Boolean)
      .join(' · ');
    zone.type = 'figure';
  }

  return zones;
}

/**
 * Rend les zones en PNG. Une seule rasterisation de page sert à toutes les découpes.
 * @returns {Promise<Array<{nom:string, blob:Blob, largeur:number, hauteur:number}>>}
 */
export async function rendreFigures(pdfPage, page, zones, options = {}) {
  if (!zones.length) return [];
  const echelle = options.echelleFigures || 2;
  const rendu = await rendrePage(pdfPage, echelle);

  const sorties = [];
  for (let i = 0; i < zones.length; i++) {
    const zone = zones[i];
    const nom = `images/p${String(page.numero).padStart(3, '0')}-fig${String(i + 1).padStart(2, '0')}.png`;
    const blob = await decouper(rendu, zone, echelle);
    if (!blob) continue;
    zone.fichier = nom;
    zone.rang = i + 1;
    sorties.push({ nom, blob });
  }
  liberer(rendu);
  return sorties;
}

/** Rend une page entière en PNG (pages scannées, ou repli). */
export async function rendrePageEntiere(pdfPage, page, options = {}) {
  const echelle = options.echelleFigures || 2;
  const rendu = await rendrePage(pdfPage, echelle);
  const blob = await versBlob(rendu.canvas);
  liberer(rendu);
  return {
    nom: `images/p${String(page.numero).padStart(3, '0')}-page.png`,
    blob,
  };
}

async function rendrePage(pdfPage, echelle) {
  const viewport = pdfPage.getViewport({ scale: echelle });
  const canvas = creerCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await pdfPage.render({ canvasContext: ctx, viewport, background: '#ffffff' }).promise;
  return { canvas, ctx, echelle };
}

async function decouper(rendu, zone, echelle) {
  const x = Math.max(0, Math.floor(zone.x0 * echelle));
  const y = Math.max(0, Math.floor(zone.y0 * echelle));
  const w = Math.min(rendu.canvas.width - x, Math.ceil((zone.x1 - zone.x0) * echelle));
  const h = Math.min(rendu.canvas.height - y, Math.ceil((zone.y1 - zone.y0) * echelle));
  if (w < 4 || h < 4) return null;

  const cible = creerCanvas(w, h);
  const ctx = cible.getContext('2d', { alpha: false });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(rendu.canvas, x, y, w, h, 0, 0, w, h);
  const blob = await versBlob(cible);
  liberer({ canvas: cible });
  return blob;
}

function creerCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function versBlob(canvas) {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type: 'image/png' });
  return new Promise((res) => canvas.toBlob(res, 'image/png'));
}

/** Libère la mémoire du canvas : indispensable sur iPhone pour les longs documents. */
function liberer(rendu) {
  if (!rendu?.canvas) return;
  rendu.canvas.width = 0;
  rendu.canvas.height = 0;
}

/* ------------------------------------------------------------------ */

const aire = (b) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);

function borner(b, page) {
  return {
    ...b,
    x0: Math.max(0, b.x0),
    y0: Math.max(0, b.y0),
    x1: Math.min(page.largeur, b.x1),
    y1: Math.min(page.hauteur, b.y1),
  };
}

const etendre = (b, m) => ({ ...b, x0: b.x0 - m, y0: b.y0 - m, x1: b.x1 + m, y1: b.y1 + m });

/** Part de `a` couverte par `b`. */
function recouvrement(a, b) {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / Math.max(1e-6, aire(a));
}

function centreDedans(item, zone) {
  const cx = item.x + item.largeur / 2;
  const cy = item.y - item.corps * 0.35;
  return cx >= zone.x0 && cx <= zone.x1 && cy >= zone.y0 && cy <= zone.y1;
}

/** Fusionne itérativement les boîtes qui se touchent ou se chevauchent. */
function fusionnerProches(boites, ecart) {
  let zones = boites.map((b) => ({ ...b }));
  let change = true;
  let tours = 0;

  while (change && tours++ < 12) {
    change = false;
    for (let i = 0; i < zones.length; i++) {
      for (let j = i + 1; j < zones.length; j++) {
        if (!proches(zones[i], zones[j], ecart)) continue;
        zones[i] = {
          x0: Math.min(zones[i].x0, zones[j].x0),
          y0: Math.min(zones[i].y0, zones[j].y0),
          x1: Math.max(zones[i].x1, zones[j].x1),
          y1: Math.max(zones[i].y1, zones[j].y1),
          source: zones[i].source === zones[j].source ? zones[i].source : 'mixte',
        };
        zones.splice(j, 1);
        j--;
        change = true;
      }
    }
  }
  return zones;
}

function proches(a, b, ecart) {
  return a.x0 - ecart < b.x1 && b.x0 - ecart < a.x1 &&
    a.y0 - ecart < b.y1 && b.y0 - ecart < a.y1;
}
