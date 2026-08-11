#!/usr/bin/env python3
"""Génère les icônes de l'application (écran d'accueil iOS et manifeste).

    python3 tools/make_icons.py

Reprend les couleurs du guide du dépôt : fond nuit, accent vert.
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from matplotlib import font_manager

FOND = (10, 14, 26)
VERT = (0, 229, 160)
GRILLE = (18, 32, 48)
CIBLE = Path(__file__).resolve().parent.parent / "icons"


def police(taille, gras=True):
    nom = "DejaVu Sans" + (":bold" if gras else "")
    chemin = font_manager.findfont(font_manager.FontProperties(family="DejaVu Sans",
                                                              weight="bold" if gras else "normal"))
    return ImageFont.truetype(chemin, taille)


def dessiner(cote):
    image = Image.new("RGB", (cote, cote), FOND)
    d = ImageDraw.Draw(image)

    pas = max(8, cote // 12)
    for x in range(0, cote, pas):
        d.line([(x, 0), (x, cote)], fill=GRILLE, width=1)
        d.line([(0, x), (cote, x)], fill=GRILLE, width=1)

    # Feuille de document, coin replié
    m = cote * 0.20
    largeur = cote * 0.30
    hauteur = cote * 0.38
    x0, y0 = m, cote * 0.16
    pli = largeur * 0.34
    d.polygon(
        [(x0, y0), (x0 + largeur - pli, y0), (x0 + largeur, y0 + pli),
         (x0 + largeur, y0 + hauteur), (x0, y0 + hauteur)],
        outline=VERT, width=max(2, cote // 64),
    )
    for i in range(3):
        y = y0 + hauteur * (0.45 + i * 0.16)
        d.line([(x0 + largeur * 0.18, y), (x0 + largeur * 0.82, y)],
               fill=VERT, width=max(1, cote // 96))

    # Flèche de conversion
    fx = x0 + largeur + cote * 0.06
    fy = y0 + hauteur * 0.55
    d.line([(fx, fy), (fx + cote * 0.16, fy)], fill=VERT, width=max(2, cote // 48))
    pointe = cote * 0.045
    d.polygon([(fx + cote * 0.16 + pointe, fy), (fx + cote * 0.16 - pointe * 0.3, fy - pointe),
               (fx + cote * 0.16 - pointe * 0.3, fy + pointe)], fill=VERT)

    texte = "MD"
    f = police(int(cote * 0.30))
    boite = d.textbbox((0, 0), texte, font=f)
    d.text(((cote - (boite[2] - boite[0])) / 2 - boite[0], cote * 0.60), texte,
           font=f, fill=VERT)
    return image


def main():
    CIBLE.mkdir(parents=True, exist_ok=True)
    for cote in (180, 192, 512):
        chemin = CIBLE / f"icon-{cote}.png"
        dessiner(cote).save(chemin, optimize=True)
        print(chemin, chemin.stat().st_size, "octets")


if __name__ == "__main__":
    main()
