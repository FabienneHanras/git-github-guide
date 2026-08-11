/**
 * app.js — interface et enchaînement des écrans.
 *
 * La conversion vit dans lib/convert.js ; ce fichier ne fait que l'appeler,
 * afficher l'avancement et proposer le partage vers Dropbox.
 */

import { convertir, REGLAGES_PAR_DEFAUT } from './lib/convert.js';

const $ = (id) => document.getElementById(id);
const CLE_REGLAGES = 'pdf2md.reglages';

const ecrans = {
  depot: $('ecran-depot'),
  travail: $('ecran-travail'),
  resultat: $('ecran-resultat'),
  erreur: $('ecran-erreur'),
};

let reglages = chargerReglages();
let dernier = null;      // résultat de la dernière conversion
let controleur = null;   // AbortController de la conversion en cours

/* ------------------------------------------------------------------ */
/* Réglages                                                            */
/* ------------------------------------------------------------------ */

function chargerReglages() {
  try {
    return { ...REGLAGES_PAR_DEFAUT, ...JSON.parse(localStorage.getItem(CLE_REGLAGES) || '{}') };
  } catch {
    return { ...REGLAGES_PAR_DEFAUT };
  }
}

function enregistrerReglages() {
  try {
    localStorage.setItem(CLE_REGLAGES, JSON.stringify(reglages));
  } catch {
    /* mode privé : on continue avec les réglages en mémoire */
  }
}

function appliquerReglagesAuFormulaire() {
  for (const champ of document.querySelectorAll('[data-reglage]')) {
    const cle = champ.dataset.reglage;
    if (champ.type === 'checkbox') champ.checked = !!reglages[cle];
    else champ.value = String(reglages[cle]);
  }
}

for (const champ of document.querySelectorAll('[data-reglage]')) {
  champ.addEventListener('change', () => {
    const cle = champ.dataset.reglage;
    reglages[cle] = champ.type === 'checkbox' ? champ.checked : Number(champ.value);
    enregistrerReglages();
  });
}

$('ouvrir-reglages').addEventListener('click', () => {
  appliquerReglagesAuFormulaire();
  $('voile-reglages').hidden = false;
});
$('fermer-reglages').addEventListener('click', () => { $('voile-reglages').hidden = true; });
$('voile-reglages').addEventListener('click', (e) => {
  if (e.target === $('voile-reglages')) $('voile-reglages').hidden = true;
});

/* ------------------------------------------------------------------ */
/* Enchaînement des écrans                                             */
/* ------------------------------------------------------------------ */

function montrer(nom) {
  for (const [cle, element] of Object.entries(ecrans)) element.hidden = cle !== nom;
}

$('fichier').addEventListener('change', (e) => {
  const fichier = e.target.files?.[0];
  e.target.value = ''; // permet de reprendre le même fichier après coup
  if (fichier) lancer(fichier);
});

// Glisser-déposer, utile depuis un Mac ; sans effet sur iPhone.
const depot = document.querySelector('.depot');
for (const type of ['dragenter', 'dragover']) {
  depot.addEventListener(type, (e) => { e.preventDefault(); depot.classList.add('survol'); });
}
for (const type of ['dragleave', 'drop']) {
  depot.addEventListener(type, (e) => { e.preventDefault(); depot.classList.remove('survol'); });
}
depot.addEventListener('drop', (e) => {
  const fichier = e.dataTransfer?.files?.[0];
  if (fichier) lancer(fichier);
});

$('annuler').addEventListener('click', () => {
  controleur?.abort();
  montrer('depot');
});
$('recommencer').addEventListener('click', () => montrer('depot'));
$('reessayer').addEventListener('click', () => montrer('depot'));

/* ------------------------------------------------------------------ */
/* Conversion                                                          */
/* ------------------------------------------------------------------ */

const LIBELLES = {
  analyse: 'Lecture de la page',
  visuels: 'Découpe des visuels de la page',
  assemblage: 'Assemblage du Markdown',
};

async function lancer(fichier) {
  if (!/\.pdf$/i.test(fichier.name) && fichier.type !== 'application/pdf') {
    return echouer(new Error('Ce fichier n\'est pas un PDF.'));
  }

  controleur?.abort();
  controleur = new AbortController();
  const signal = controleur.signal;

  dernier = null;
  $('travail-nom').textContent = fichier.name;
  $('jauge').style.width = '0%';
  $('travail-etat').textContent = 'Ouverture du document…';
  montrer('travail');

  try {
    const resultat = await convertir(fichier, { ...reglages, signal }, ({ page, total, etape }) => {
      $('jauge').style.width = `${Math.round((page / total) * 100)}%`;
      $('travail-etat').textContent = etape === 'assemblage'
        ? LIBELLES.assemblage
        : `${LIBELLES[etape]} ${page} sur ${total}`;
    });

    if (signal.aborted) return;
    dernier = resultat;
    afficherResultat(fichier, resultat);
  } catch (erreur) {
    if (erreur?.name !== 'AbortError') echouer(erreur);
  }
}

function afficherResultat(fichier, resultat) {
  const { rapport } = resultat;
  $('resultat-nom').textContent = `${resultat.nomBase}.md`;

  const bilan = $('bilan');
  bilan.innerHTML = '';
  ajouterLigne(bilan, 'Pages converties', rapport.pages);
  ajouterLigne(bilan, 'Signes de texte', resultat.markdown.length.toLocaleString('fr-FR'));
  if (rapport.tableaux) ajouterLigne(bilan, 'Tableaux reconstruits', rapport.tableaux);
  if (rapport.figures) ajouterLigne(bilan, 'Visuels extraits', rapport.figures);

  const avertissements = [];
  if (rapport.pagesSansTexte.length) {
    avertissements.push(`Aucun texte lisible sur ${phrasePages(rapport.pagesSansTexte)} : ` +
      `il s'agit probablement d'un scan. ${reglages.pagesScanneesEnImage
        ? 'Ces pages sont jointes en image.'
        : 'Ces pages ne figurent pas dans le Markdown.'}`);
  }
  if (rapport.tableauxAVerifier) {
    avertissements.push(`${rapport.tableauxAVerifier} tableau(x) reconstruit(s) sans filets : ` +
      'un coup d\'œil est conseillé.');
  }
  $('alerte').hidden = !avertissements.length;
  $('alerte').textContent = avertissements.join(' ');

  $('apercu').textContent = resultat.markdown.slice(0, 4000) +
    (resultat.markdown.length > 4000 ? '\n\n[…]' : '');

  const avecImages = resultat.images.length > 0;
  $('telecharger-zip').hidden = !avecImages;
  $('partager').textContent = avecImages
    ? 'Envoyer l\'archive vers Dropbox'
    : 'Envoyer le Markdown vers Dropbox';

  montrer('resultat');
}

function ajouterLigne(liste, libelle, valeur) {
  const dt = document.createElement('dt');
  dt.textContent = libelle;
  const dd = document.createElement('dd');
  dd.textContent = valeur;
  liste.append(dt, dd);
}

const phrasePages = (pages) => pages.length === 1
  ? `la page ${pages[0]}`
  : `les pages ${pages.slice(0, 8).join(', ')}${pages.length > 8 ? '…' : ''}`;

function echouer(erreur) {
  const nom = erreur?.name || '';
  const brut = erreur?.message || 'Erreur inconnue.';
  let message = brut;

  if (nom === 'PasswordException' || /password/i.test(brut)) {
    message = 'Ce PDF est protégé par un mot de passe. Retirez la protection, ' +
      'puis relancez la conversion.';
  } else if (nom === 'InvalidPDFException' || /invalid pdf/i.test(brut)) {
    message = 'Ce fichier n\'est pas un PDF lisible : il est peut-être incomplet ' +
      'ou endommagé.';
  } else if (/memory|allocation/i.test(brut)) {
    message = 'Le document est trop lourd pour la mémoire disponible. Essayez de ' +
      'désactiver l\'extraction des visuels dans les réglages, ou de le scinder.';
  }

  $('message-erreur').textContent = message;
  montrer('erreur');
}

/* ------------------------------------------------------------------ */
/* Sortie : partage iOS et téléchargement                              */
/* ------------------------------------------------------------------ */

$('partager').addEventListener('click', async () => {
  if (!dernier) return;
  const fichier = await fichierASortir();
  const bouton = $('partager');

  // navigator.share ouvre la feuille de partage iOS, d'où « Enregistrer dans
  // Fichiers » puis Dropbox. Le partage de fichiers n'est pas disponible partout,
  // d'où le repli en téléchargement classique.
  if (navigator.canShare?.({ files: [fichier] })) {
    try {
      await navigator.share({ files: [fichier], title: fichier.name });
      return;
    } catch (erreur) {
      if (erreur?.name === 'AbortError') return; // partage annulé par l'utilisatrice
    }
  }

  telecharger(fichier);
  bouton.textContent = 'Enregistré dans Téléchargements';
  setTimeout(() => { bouton.textContent = 'Envoyer vers Dropbox'; }, 2600);
});

$('telecharger-md').addEventListener('click', () => {
  if (!dernier) return;
  telecharger(new File([dernier.markdown], `${dernier.nomBase}.md`,
    { type: 'text/markdown' }));
});

$('telecharger-zip').addEventListener('click', async () => {
  if (!dernier) return;
  telecharger(new File([await dernier.archive()], `${dernier.nomBase}.zip`,
    { type: 'application/zip' }));
});

async function fichierASortir() {
  if (dernier.images.length) {
    return new File([await dernier.archive()], `${dernier.nomBase}.zip`,
      { type: 'application/zip' });
  }
  return new File([dernier.markdown], `${dernier.nomBase}.md`, { type: 'text/markdown' });
}

function telecharger(fichier) {
  const url = URL.createObjectURL(fichier);
  const lien = document.createElement('a');
  lien.href = url;
  lien.download = fichier.name;
  document.body.append(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/* ------------------------------------------------------------------ */

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {
      /* hors ligne indisponible : l'application reste utilisable en ligne */
    });
  });
}

appliquerReglagesAuFormulaire();
