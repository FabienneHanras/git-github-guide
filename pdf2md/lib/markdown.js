/**
 * markdown.js — mise en forme finale.
 *
 * Principe directeur : ne jamais réécrire le texte. L'échappement se limite aux
 * caractères qui changeraient la structure du document ; tout retrait est consigné
 * dans le rapport de conversion, de sorte que l'exhaustivité reste vérifiable.
 */

import { tableauEnMarkdown } from './tables.js';

export function rendreDocument({ nomSource, pages, rapport, options }) {
  const morceaux = [enTete(nomSource, pages, options)];

  for (const page of pages) {
    if (options.marqueursDePage !== false) {
      morceaux.push(`<!-- page ${page.numero} -->`);
    }
    const corps = assembler(page.blocs, options);
    if (corps.length) morceaux.push(corps.join('\n\n'));
    else if (options.marqueursDePage !== false) morceaux.push('_(page sans contenu textuel)_');
  }

  morceaux.push(rendreRapport(rapport));
  return morceaux.join('\n\n').replace(/\n{4,}/g, '\n\n\n').trimEnd() + '\n';
}

function enTete(nomSource, pages, options) {
  const champs = [
    `source: ${yaml(nomSource)}`,
    `pages: ${pages.length}`,
    `extrait_le: ${new Date().toISOString().slice(0, 10)}`,
    'outil: pdf2md — conversion locale, sans envoi de données',
  ];
  if (options.titreDetecte) champs.splice(1, 0, `titre: ${yaml(options.titreDetecte)}`);
  return '---\n' + champs.join('\n') + '\n---';
}

const yaml = (v) => JSON.stringify(String(v ?? ''));

/**
 * Rend les blocs d'une page. Les éléments de liste consécutifs sont collés entre eux
 * pour former une liste compacte plutôt qu'une suite de listes d'un seul élément.
 */
function assembler(blocs, options) {
  const sortie = [];
  let liste = null;

  for (const bloc of blocs) {
    const rendu = rendreBloc(bloc, options);
    if (!rendu) continue;
    if (bloc.type === 'liste') {
      if (liste) liste.push(rendu);
      else { liste = [rendu]; sortie.push(liste); }
    } else {
      liste = null;
      sortie.push(rendu);
    }
  }

  return sortie.map((e) => (Array.isArray(e) ? e.join('\n') : e));
}

function rendreBloc(bloc, options) {
  switch (bloc.type) {
    case 'titre':
      return '#'.repeat(Math.min(6, bloc.niveau)) + ' ' + echapperTexte(bloc.texte);

    case 'paragraphe': {
      const texte = echapperTexte(bloc.texte);
      return bloc.gras && texte.length < 200 ? `**${texte}**` : texte;
    }

    case 'liste': {
      const retrait = '  '.repeat(Math.min(3, bloc.profondeur || 0));
      const marqueur = bloc.ordonnee ? `${bloc.marqueur} ` : '- ';
      return retrait + marqueur + echapperTexte(bloc.texte);
    }

    case 'tableau':
      return tableauEnMarkdown(bloc, options);

    case 'figure':
      return rendreFigure(bloc, options);

    case 'pageImage':
      return `![Page ${bloc.numero} — page non textuelle](${bloc.fichier})`;

    default:
      return '';
  }
}

function rendreFigure(figure, options) {
  if (!figure.fichier) {
    return `<!-- visuel page ${figure.page} non extrait (extraction des images désactivée) -->` +
      (figure.legende ? `\n\n> **Texte du visuel** — ${echapperTexte(figure.legende)}` : '');
  }
  const titre = `Figure ${figure.rang} — page ${figure.page}`;
  const image = `![${titre}](${figure.fichier})`;
  if (!figure.legende || options.legendesDeFigure === false) return image;
  return `${image}\n\n> **Texte de la figure ${figure.rang}** — ${echapperTexte(figure.legende)}`;
}

/**
 * Échappe le strict nécessaire : les caractères qui, laissés bruts, changeraient
 * la structure Markdown. Le texte reste lisible tel quel.
 */
export function echapperTexte(texte) {
  let sortie = String(texte)
    .replace(/\\/g, '\\\\')
    .replace(/`/g, '\\`')
    .replace(/\|/g, '\\|')
    .replace(/</g, '&lt;');

  // * et _ ne sont ambigus que par paire : on n'échappe donc que dans ce cas.
  if ((sortie.match(/\*/g) || []).length >= 2) sortie = sortie.replace(/\*/g, '\\*');
  if ((sortie.match(/_/g) || []).length >= 2) sortie = sortie.replace(/_/g, '\\_');

  // Début de ligne : éviter qu'un texte ordinaire ne devienne titre, citation ou liste.
  return sortie.replace(/^(\s*)([#>]|[-+*](?=\s)|\d{1,3}[.)](?=\s))/, '$1\\$2');
}

function rendreRapport(rapport) {
  const l = ['---', '', '## Rapport de conversion', ''];
  l.push(`- Pages traitées : ${rapport.pages}`);
  l.push(`- Tableaux reconstruits : ${rapport.tableaux}` +
    (rapport.tableauxAVerifier ? ` (dont ${rapport.tableauxAVerifier} à vérifier)` : ''));
  l.push(`- Visuels extraits : ${rapport.figures}`);

  if (rapport.pagesSansTexte.length) {
    l.push(`- **Pages sans couche texte** (scan probable, non converties en texte) : ` +
      rapport.pagesSansTexte.join(', '));
  }
  if (rapport.pagesVerticales.length) {
    l.push(`- Pages contenant du texte vertical, non repris dans le flux : ` +
      rapport.pagesVerticales.join(', '));
  }

  if (rapport.entetesRetires.length) {
    l.push('', '### Éléments retirés comme en-têtes ou pieds de page répétés', '');
    for (const e of rapport.entetesRetires) {
      l.push(`- \`${e.texte.replace(/`/g, "'")}\` — ${e.pages} occurrence(s)`);
    }
    l.push('', 'Ces éléments ont été retirés du flux de lecture, pas du document d\'origine.');
  }

  l.push('', `Conversion réalisée localement sur l'appareil, sans transmission du document.`);
  return l.join('\n');
}
