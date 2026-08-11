# PDF → Markdown

Une application web à installer sur l'écran d'accueil de l'iPhone, qui transforme un PDF
en fichier `.md` propre, exploitable par Claude : **texte intégral, verbatim**, tableaux
reconstruits, graphiques et images extraits, en-têtes et pieds de page répétés écartés.

**Le document ne quitte jamais l'appareil.** Tout se passe dans le navigateur : pas de
serveur, pas de clé d'API, pas de compte. L'application fonctionne même sans réseau une
fois installée — ce qui compte quand le PDF est un dossier client confidentiel.

---

## 1. Mettre l'application en ligne (une seule fois)

L'application est une page web : elle a besoin d'une adresse. GitHub Pages la publie
gratuitement depuis ce dépôt.

1. Sur GitHub, ouvrir le dépôt `git-github-guide`.
2. Onglet **Settings** → menu de gauche **Pages**.
3. Dans **Build and deployment → Source**, choisir **Deploy from a branch**.
4. Dans **Branch**, choisir `main` et le dossier `/ (root)`, puis **Save**.
5. Attendre une à deux minutes. L'adresse s'affiche en haut de la même page.

L'application est alors à l'adresse :

```
https://fabiennehanras.github.io/git-github-guide/pdf2md/
```

Le guide Git & GitHub reste à son adresse habituelle, à la racine : rien n'est déplacé.

> Le code de l'application vit sur la branche `claude/pdf-markdown-iphone-app-ds4fba`.
> Elle ne sera en ligne qu'une fois cette branche fusionnée dans `main`.

## 2. L'installer sur l'iPhone

1. Ouvrir l'adresse ci-dessus dans **Safari** (Chrome fonctionne aussi, mais Safari donne
   le vrai comportement d'application : plein écran et fonctionnement hors ligne).
2. Toucher le bouton **Partager** (le carré avec la flèche vers le haut).
3. Faire défiler et choisir **Sur l'écran d'accueil**.
4. Toucher **Ajouter**.

Une icône « PDF → MD » apparaît sur l'écran d'accueil. Le premier lancement met environ
3 Mo en cache ; ensuite, l'application démarre sans réseau.

## 3. Convertir un PDF et l'envoyer dans Dropbox

1. Ouvrir l'application, toucher **Choisir un PDF**.
2. Choisir le fichier — depuis Dropbox, Fichiers, iCloud ou une pièce jointe enregistrée.
3. Laisser la conversion se dérouler ; la progression s'affiche page par page.
4. Toucher **Envoyer vers Dropbox** : la feuille de partage iOS s'ouvre.
   Choisir **Dropbox**, ou **Enregistrer dans Fichiers** puis le dossier Dropbox.

Le bouton **Télécharger le .md seul** sert quand seul le texte compte. Quand le document
contient des visuels, l'envoi produit une archive `.zip` :

```
mon-rapport.zip
├── mon-rapport.md
└── images/
    ├── p003-fig01.png
    └── p007-fig01.png
```

Pour donner le document à Claude, déposer les deux éléments ensemble : le `.md` référence
les images par leur chemin relatif.

## 4. Ce que contient le fichier produit

```markdown
---
source: "rapport-2024.pdf"
titre: "Rapport annuel 2024"
pages: 42
extrait_le: 2026-08-11
outil: pdf2md — conversion locale, sans envoi de données
---

<!-- page 1 -->

# Rapport annuel 2024

Le texte est repris mot pour mot, dans l'ordre de lecture réel : sur une page
en deux colonnes, la colonne de gauche en entier, puis celle de droite.

| Exercice | Chiffre d'affaires | EBE |
| --- | --- | --- |
| 2023 | 4 780 000 | 604 000 |

![Figure 1 — page 3](images/p003-fig01.png)

> **Texte de la figure 1** — Evolution du chiffre d'affaires · 2022 · 2023 · 2024
```

Le fichier se termine par un **rapport de conversion** : nombre de pages, tableaux
reconstruits, visuels extraits, pages sans couche texte, et **la liste de tout ce qui a
été retiré**. Rien ne disparaît sans être consigné — l'exhaustivité reste vérifiable.

Les marqueurs `<!-- page 3 -->` permettent à Claude de citer une page précise.

## 5. Réglages

| Réglage | Par défaut | À quoi ça sert |
| --- | --- | --- |
| Extraire les visuels | activé | Découpe graphiques, images et infographies en PNG |
| Finesse des visuels | 2× | 1× pour alléger, 3× pour lire les petits caractères d'un graphique |
| Retirer en-têtes et pieds | activé | Écarte les mentions répétées de page en page |
| Marquer les numéros de page | activé | Insère `<!-- page 3 -->` |
| Recoller les mots coupés | activé | « déve- loppement » redevient « développement » |
| Tableaux irréguliers en HTML | activé | Conserve les cellules fusionnées |
| Restituer le texte des visuels | activé | Reprend les libellés d'axes sous l'image |
| Joindre les pages scannées | activé | Une page sans texte est jointe en image |

Les réglages sont mémorisés sur l'appareil.

## 6. Limites connues

- **PDF scannés** : sans couche texte, il n'y a rien à extraire. L'application le détecte,
  le signale et joint la page en image — mais ne fait pas de reconnaissance de caractères.
  Un outil plus complet sur Mac (avec OCR) reste à faire.
- **Mises en page très libres** (plaquettes, magazines) : l'ordre de lecture peut être
  imparfait sur les compositions les plus créatives. Le texte, lui, reste intégral.
- **Tableaux sans filets** : reconstruits par alignement des colonnes, donc signalés par
  un commentaire `<!-- tableau reconstruit automatiquement -->` invitant à vérifier.
- **Documents en écriture non latine** (chinois, japonais, coréen) : les tables de
  correspondance ne sont pas embarquées, le texte peut ressortir incomplet.
- **Très gros documents illustrés** : plusieurs centaines de pages avec beaucoup de
  visuels peuvent saturer la mémoire de l'iPhone. Désactiver l'extraction des visuels
  ou scinder le PDF.

---

## Pour la maintenance

### Organisation

```
pdf2md/
  index.html app.css app.js     interface, réglages, partage iOS
  lib/extract.js                pdf.js → géométrie de la page (texte, tracés, images)
  lib/layout.js                 lignes, colonnes, en-têtes répétés, titres, listes
  lib/tables.js                 tableaux réglés (filets) et non réglés (alignement)
  lib/figures.js                zones visuelles → découpe PNG depuis le rendu de page
  lib/markdown.js               assemblage, échappement, rapport de conversion
  lib/zip.js                    écriture ZIP « stored », sans dépendance
  lib/convert.js                orchestration des deux passes
  vendor/                       pdf.js 6.2.108 et polices de substitution, figés ici
  sw.js manifest.webmanifest    installation sur l'écran d'accueil, hors ligne
  test/ tools/                  jeu d'essai et génération des icônes
```

L'ordre de lecture repose sur une **découpe XY récursive** appliquée aux mots, jamais aux
lignes : sur une page à deux colonnes, les deux colonnes partagent les mêmes lignes de
base, un regroupement en lignes fait trop tôt les fusionnerait irrémédiablement.

Les graphiques vectoriels sont localisés en suivant la matrice de transformation courante
le long de la liste d'opérateurs de pdf.js, puis découpés dans le rendu de la page. C'est
le seul moyen de les récupérer : contrairement à une image, un graphique vectoriel ne
laisse aucune ressource repérable dans le PDF.

### Jeu d'essai

```bash
pip install reportlab matplotlib pdfrw playwright pillow
cd pdf2md/test
python3 make_fixtures.py fixtures      # quatre PDF de contrôle
python3 run.py fixtures sorties        # conversion dans Chromium
python3 verifier.py sorties            # 21 contrôles sur le résultat
python3 run_ui.py fixtures/03-figures.pdf captures   # parcours complet de l'interface
```

`verifier.py` contrôle des propriétés, pas des chaînes exactes : exhaustivité du texte,
non-entrelacement des colonnes, exactitude des tableaux, ordre des visuels, signalement
des pages scannées.

### Mettre pdf.js à jour

```bash
npm pack pdfjs-dist@<version> && tar xzf pdfjs-dist-*.tgz
cp package/legacy/build/pdf.min.mjs package/legacy/build/pdf.worker.min.mjs pdf2md/vendor/
cp -r package/standard_fonts pdf2md/vendor/
```

La variante `legacy` est retenue pour couvrir les versions d'iOS les plus anciennes.
Après toute modification de fichier, **incrémenter `VERSION` dans `sw.js`**, sans quoi les
iPhone déjà équipés continueront de servir l'ancienne version depuis leur cache.

`lib/extract.js` dépend de deux détails internes de pdf.js : la forme des arguments de
`constructPath` (`[opération, [chemin], boîte]`) et l'encodage plat du chemin
(`0` moveTo, `1` lineTo, `2` courbe cubique, `3` courbe quadratique, `4` fermeture).
Les vérifier après une montée de version majeure ; le jeu d'essai le signalera de toute
façon, la détection des figures et des tableaux s'effondrant aussitôt.
