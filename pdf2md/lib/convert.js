/**
 * convert.js — orchestration de la conversion PDF → Markdown.
 *
 * Deux temps :
 *   1. une passe par page, qui a besoin du PDF (texte, tableaux, découpe des visuels) ;
 *   2. une passe globale, sans le PDF, qui a besoin de voir tout le document
 *      (en-têtes répétés, échelle des titres).
 */

import * as pdfjs from '../vendor/pdf.min.mjs';
import { extraireePage } from './extract.js';
import {
  regrouperEnLignes, ordonnerLecture, detecterEntetesPieds,
  construireBlocs, echelleTitres, medianeCorps,
} from './layout.js';
import { detecterTableauxRegles, detecterTableauxAlignes } from './tables.js';
import { detecterFigures, rendreFigures, rendrePageEntiere } from './figures.js';
import { rendreDocument } from './markdown.js';
import { creerZip } from './zip.js';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;

export const REGLAGES_PAR_DEFAUT = {
  extraireImages: true,
  echelleFigures: 2,
  retirerEntetesPieds: true,
  marqueursDePage: true,
  tableauxIrreguliersEnHtml: true,
  recollerMotsCoupes: true,
  legendesDeFigure: true,
  pagesScanneesEnImage: true,
};

/**
 * @param {File|ArrayBuffer} fichier
 * @param {object} reglages          réglages, plus éventuellement `signal` (AbortSignal)
 * @param {(avancement:{page:number,total:number,etape:string})=>void} surAvancement
 */
export async function convertir(fichier, reglages = {}, surAvancement = () => {}) {
  const options = { ...REGLAGES_PAR_DEFAUT, ...reglages };
  const signal = reglages.signal;
  const verifierArret = () => {
    if (signal?.aborted) throw new DOMException('Conversion annulée', 'AbortError');
  };
  const nomSource = fichier.name || 'document.pdf';
  const donnees = fichier instanceof ArrayBuffer ? fichier : await fichier.arrayBuffer();

  const doc = await pdfjs.getDocument({
    data: new Uint8Array(donnees),
    // Les polices standard sont servies depuis le dépôt : aucune requête ne sort
    // de l'appareil, y compris pour un PDF qui n'embarque pas ses polices.
    standardFontDataUrl: new URL('../vendor/standard_fonts/', import.meta.url).href,
    isEvalSupported: false,
    useSystemFonts: false,
  }).promise;

  const total = doc.numPages;
  const pages = [];
  const images = [];
  const rapport = {
    pages: total,
    tableaux: 0,
    tableauxAVerifier: 0,
    figures: 0,
    pagesSansTexte: [],
    pagesVerticales: [],
    entetesRetires: [],
  };

  for (let n = 1; n <= total; n++) {
    verifierArret();
    surAvancement({ page: n, total, etape: 'analyse' });
    const modele = await extraireePage(doc, n);
    const pdfPage = await doc.getPage(n);

    if (modele.items.some((i) => !i.horizontal && i.texte.trim())) {
      rapport.pagesVerticales.push(n);
    }

    // --- tableaux -------------------------------------------------------
    const tableaux = detecterTableauxRegles(modele);
    const zonesTableau = tableaux.map((t) => ({ x0: t.x0, y0: t.y0, x1: t.x1, y1: t.y1 }));

    // --- figures --------------------------------------------------------
    let figures = [];
    if (options.extraireImages) {
      figures = detecterFigures(modele, zonesTableau, options);
      if (figures.length) {
        surAvancement({ page: n, total, etape: 'visuels' });
        const fichiers = await rendreFigures(pdfPage, modele, figures, options);
        images.push(...fichiers);
        rapport.figures += fichiers.length;
      }
    }

    const zonesOccupees = [...zonesTableau, ...figures];

    // --- texte restant --------------------------------------------------
    const itemsLibres = modele.items.filter((i) =>
      i.horizontal && !zonesOccupees.some((z) => centreDedans(i, z)));
    // Regroupement à l'échelle de la page : sert uniquement au repérage des
    // en-têtes et pieds répétés, qui occupent toute la largeur.
    const lignesMarges = regrouperEnLignes(itemsLibres);

    rapport.tableaux += tableaux.length;
    rapport.tableauxAVerifier += tableaux.filter((t) => t.confiance !== 'haute').length;

    // --- page scannée ---------------------------------------------------
    let pageImage = null;
    if (!modele.texteDetecte) {
      rapport.pagesSansTexte.push(n);
      if (options.pagesScanneesEnImage && options.extraireImages) {
        const rendu = await rendrePageEntiere(pdfPage, modele, options);
        images.push(rendu);
        pageImage = rendu.nom;
      }
    }

    pages.push({
      numero: n,
      largeur: modele.largeur,
      hauteur: modele.hauteur,
      items: itemsLibres,
      lignesMarges,
      zones: [
        ...tableaux,
        ...figures.map((f) => ({ ...f, page: n })),
      ],
      pageImage,
    });

    pdfPage.cleanup();
  }

  // --- passe globale ----------------------------------------------------
  verifierArret();
  surAvancement({ page: total, total, etape: 'assemblage' });

  const corpsDocument = medianeCorps(pages.flatMap((p) => p.items));
  const niveaux = echelleTitres(pages.flatMap((p) => p.lignesMarges), corpsDocument);
  const niveauMax = Math.max(0, ...niveaux.values());

  let filtre = { aRetirer: () => false, rapport: [] };
  if (options.retirerEntetesPieds) {
    filtre = detecterEntetesPieds(pages.map((p) => p.lignesMarges), pages, corpsDocument);
    rapport.entetesRetires = filtre.rapport;
  }

  const ctx = { niveaux, niveauMax, corpsDocument, recollerMotsCoupes: options.recollerMotsCoupes };

  for (const page of pages) {
    const suite = ordonnerLecture(page.items, page.zones, page, corpsDocument);

    const blocs = [];
    if (page.pageImage) {
      blocs.push({ type: 'pageImage', numero: page.numero, fichier: page.pageImage });
    }
    for (const element of suite) {
      if (element.type === 'zone') {
        blocs.push(element.zone);
      } else {
        const lignes = element.lignes.filter((l) => !filtre.aRetirer(l, page.hauteur));
        if (!lignes.length) continue;
        // Les tableaux sans filets sont cherchés colonne par colonne, une fois
        // l'ordre de lecture établi : sur une page entière, deux colonnes de texte
        // se feraient passer pour un tableau à deux colonnes.
        const alignes = detecterTableauxAlignes(lignes, corpsDocument);
        rapport.tableaux += alignes.length;
        rapport.tableauxAVerifier += alignes.length;
        blocs.push(...intercaler(lignes, alignes, ctx));
      }
    }
    page.blocs = numeroterListes(blocs);
  }

  const titreDetecte = trouverTitre(pages);
  const markdown = rendreDocument({
    nomSource,
    pages,
    rapport,
    options: { ...options, titreDetecte },
  });

  const base = nomSource.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, '-') || 'document';
  return {
    nomBase: base,
    markdown,
    images: options.extraireImages ? images : [],
    rapport,
    async archive() {
      return creerZip([
        { nom: `${base}.md`, donnees: markdown },
        ...images.map((i) => ({ nom: i.nom, donnees: i.blob })),
      ]);
    },
  };
}

/**
 * Insère les tableaux sans filets à leur place dans la suite des lignes,
 * les lignes qu'ils absorbent étant retirées du texte courant.
 */
function intercaler(lignes, tableaux, ctx) {
  if (!tableaux.length) return construireBlocs(lignes, ctx);

  const blocs = [];
  let tampon = [];
  const restants = [...tableaux].sort((a, b) => a.y0 - b.y0);
  const vider = () => {
    if (tampon.length) blocs.push(...construireBlocs(tampon, ctx));
    tampon = [];
  };

  for (const ligne of lignes) {
    const tableau = restants.find((t) => ligneDedans(ligne, t));
    if (!tableau) {
      tampon.push(ligne);
      continue;
    }
    if (!tableau.place) {
      vider();
      blocs.push(tableau);
      tableau.place = true;
    }
  }
  vider();
  return blocs;
}

/**
 * Imbrique les listes selon le retrait horizontal des puces.
 *
 * Le calcul est refait pour chaque suite d'éléments consécutifs : sur une page à
 * deux colonnes, la liste de droite est simplement plus à droite, ce qui ne veut
 * pas dire qu'elle est imbriquée sous celle de gauche.
 */
function numeroterListes(blocs) {
  let debut = null;
  const traiter = (fin) => {
    if (debut === null) return;
    const suite = blocs.slice(debut, fin);
    const retraits = [...new Set(suite.map((b) => Math.round(b.retrait)))].sort((a, b) => a - b);
    const niveaux = new Map();
    let niveau = 0;
    retraits.forEach((r, i) => {
      if (i > 0 && r - retraits[i - 1] > 6) niveau++;
      niveaux.set(r, Math.min(3, niveau));
    });
    for (const b of suite) b.profondeur = niveaux.get(Math.round(b.retrait)) || 0;
    debut = null;
  };

  blocs.forEach((b, i) => {
    if (b.type === 'liste') debut ??= i;
    else traiter(i);
  });
  traiter(blocs.length);
  return blocs;
}

/** Le titre du document : le plus gros texte de la première page. */
function trouverTitre(pages) {
  const premiere = pages[0];
  if (!premiere) return '';
  const titres = premiere.blocs?.filter((b) => b.type === 'titre') || [];
  if (!titres.length) return '';
  return titres.sort((a, b) => a.niveau - b.niveau || a.ligne.y - b.ligne.y)[0].texte;
}

function centreDedans(item, zone) {
  const cx = item.x + item.largeur / 2;
  const cy = item.y - item.corps * 0.35;
  return cx >= zone.x0 && cx <= zone.x1 && cy >= zone.y0 && cy <= zone.y1;
}

function ligneDedans(ligne, zone) {
  const cy = ligne.y - ligne.corps * 0.35;
  return cy >= zone.y0 - 1 && cy <= zone.y1 + 1 &&
    ligne.x1 > zone.x0 - 2 && ligne.x0 < zone.x1 + 2;
}

function chevauche(a, b) {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}
