#!/usr/bin/env python3
"""Vérifie le résultat de la conversion des PDF de contrôle.

    python3 make_fixtures.py fixtures
    python3 run.py fixtures sorties
    python3 verifier.py sorties

Chaque contrôle porte sur une propriété que la conversion doit garantir :
exhaustivité du texte, ordre de lecture, tableaux, visuels, pages scannées.
"""

import json
import sys
import zipfile
from pathlib import Path

CORPS_FIN = "trois temporalites distinctes."


def lire(dossier, nom):
    chemin = dossier / nom
    if not chemin.exists():
        raise SystemExit(f"fichier manquant : {chemin} (lancer run.py d'abord)")
    return chemin.read_text(encoding="utf-8")


def controles(dossier):
    md1 = lire(dossier, "01-texte-colonnes.md")
    corps1, _, rapport1 = md1.partition("## Rapport de conversion")

    yield "01 · les trois titres de chapitre sont des titres de niveau 1", all(
        f"# Chapitre {n} — La preparation" in corps1 for n in (1, 2, 3)
    )
    yield "01 · l'en-tête répété est retiré du corps", "EURALLIA FINANCE" not in corps1
    yield "01 · l'en-tête retiré est consigné dans le rapport", "EURALLIA FINANCE" in rapport1
    yield "01 · le numéro de page n'apparaît pas seul dans le corps", "\n1\n" not in corps1
    yield "01 · les colonnes ne sont pas entrelacées", "resume La transmission" not in corps1
    yield "01 · le texte des deux colonnes est intégralement présent", (
        corps1.count(CORPS_FIN) == 12
    )
    yield "01 · les puces deviennent une liste Markdown", (
        corps1.count("\n- Verifier la qualite") == 3
    )
    yield "01 · aucun faux tableau détecté", "|" not in corps1

    md2 = lire(dossier, "02-tableaux.md")
    yield "02 · le tableau réglé est rendu en Markdown", (
        "| 2022 | 4 210 000 | 512 000 | 298 000 |" in md2
        and "| Exercice | Chiffre d'affaires | EBE | Resultat net |" in md2
    )
    yield "02 · le tableau sans filets est reconstruit", (
        "| Industrie | 42 % | 18,4 % | hausse |" in md2
    )
    yield "02 · le tableau reconstruit est signalé", (
        "tableau reconstruit automatiquement (alignement)" in md2
    )
    yield "02 · le texte qui suit les tableaux est conservé", (
        "Commentaire de synthese apres les tableaux." in md2
    )
    r2 = json.loads(lire(dossier, "02-tableaux.rapport.json"))
    yield "02 · le rapport compte deux tableaux", r2["rapport"]["tableaux"] == 2

    md3 = lire(dossier, "03-figures.md")
    yield "03 · le graphique vectoriel est extrait en image", (
        "![Figure 1 — page 1](images/p001-fig01.png)" in md3
    )
    yield "03 · l'image matricielle est extraite", (
        "![Figure 2 — page 1](images/p001-fig02.png)" in md3
    )
    yield "03 · le texte du graphique est restitué sous l'image", (
        "Evolution du chiffre d'affaires" in md3.split("![Figure 1")[1]
    )
    yield "03 · l'ordre de lecture est respecté", (
        md3.index("Le graphique ci-dessous")
        < md3.index("![Figure 1")
        < md3.index("Le camembert ci-dessous")
        < md3.index("![Figure 2")
        < md3.index("Conclusion apres les deux visuels")
    )
    with zipfile.ZipFile(dossier / "03-figures.zip") as z:
        noms = set(z.namelist())
        yield "03 · l'archive contient le Markdown et les deux images", noms == {
            "03-figures.md", "images/p001-fig01.png", "images/p001-fig02.png"
        }
        yield "03 · l'archive est valide et les images non vides", all(
            z.getinfo(n).file_size > 1000 for n in noms if n.endswith(".png")
        )

    md4 = lire(dossier, "04-scan.md")
    r4 = json.loads(lire(dossier, "04-scan.rapport.json"))
    yield "04 · la page scannée est signalée dans le rapport", (
        r4["rapport"]["pagesSansTexte"] == [1]
        and "Pages sans couche texte" in md4
    )
    yield "04 · la page scannée est jointe en image", (
        "![Page 1 — page non textuelle](images/p001-page.png)" in md4
    )


def main():
    dossier = Path(sys.argv[1] if len(sys.argv) > 1 else "sorties")
    echecs = 0
    for libelle, ok in controles(dossier):
        print(("  OK   " if ok else "ÉCHEC  ") + libelle)
        echecs += not ok
    print(f"\n{'tous les contrôles passent' if not echecs else str(echecs) + ' contrôle(s) en échec'}")
    return 1 if echecs else 0


if __name__ == "__main__":
    raise SystemExit(main())
