#!/usr/bin/env python3
"""Génère les PDF de contrôle utilisés pour vérifier le convertisseur.

    python3 make_fixtures.py <dossier_de_sortie>

Produit trois fichiers qui couvrent les cas difficiles :
  01-texte-colonnes.pdf : en-tête et pied répétés, deux colonnes, titres, listes,
                          mots coupés en fin de ligne
  02-tableaux.pdf       : un tableau réglé (traits) et un tableau non réglé (alignement)
  03-figures.pdf        : un graphique vectoriel, une image matricielle, une infographie
"""

import io
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.platypus import Paragraph, Table, TableStyle

W, H = A4

CORPS = (
    "La cession d'une entreprise familiale ne se resume jamais a une operation "
    "financiere. Elle engage un patrimoine constitue sur plusieurs decennies, une "
    "equipe qui a grandi avec le dirigeant, et une clientele qui a noue sa confiance "
    "avec une personne autant qu'avec une marque. Le conseil doit donc articuler "
    "trois temporalites distinctes."
)


def entete_pied(c, page):
    c.setFont("Helvetica", 8)
    c.setFillColor(colors.grey)
    c.drawString(20 * mm, H - 12 * mm, "EURALLIA FINANCE — DOCUMENT CONFIDENTIEL")
    c.drawRightString(W - 20 * mm, H - 12 * mm, "Rapport annuel 2025")
    c.drawCentredString(W / 2, 12 * mm, str(page))
    c.setFillColor(colors.black)


def fixture_texte(path):
    c = rl_canvas.Canvas(str(path), pagesize=A4)
    for page in range(1, 4):
        entete_pied(c, page)

        c.setFont("Helvetica-Bold", 20)
        c.drawString(20 * mm, H - 30 * mm, f"Chapitre {page} — La preparation")

        c.setFont("Helvetica-Bold", 13)
        c.drawString(20 * mm, H - 42 * mm, "Le calendrier de l'operation")

        col_w = (W - 45 * mm) / 2
        style = ParagraphStyle("c", fontName="Helvetica", fontSize=10, leading=14)
        for i, x in enumerate((20 * mm, 25 * mm + col_w)):
            texte = CORPS if i == 0 else CORPS.replace("cession", "transmission")
            p = Paragraph(texte + " " + texte, style)
            p.wrapOn(c, col_w, 120 * mm)
            p.drawOn(c, x, H - 130 * mm)

        c.setFont("Helvetica-Bold", 13)
        c.drawString(20 * mm, H - 145 * mm, "Les points de vigilance")
        c.setFont("Helvetica", 10)
        for i, item in enumerate(
            [
                "Verifier la qualite des comptes sur trois exercices",
                "Identifier les dependances clients et fournisseurs",
                "Securiser les hommes cles avant l'entree en negociation",
            ]
        ):
            c.drawString(24 * mm, H - (155 + i * 6) * mm, "•  " + item)

        c.showPage()
    c.save()


def fixture_tableaux(path):
    c = rl_canvas.Canvas(str(path), pagesize=A4)
    entete_pied(c, 1)

    c.setFont("Helvetica-Bold", 16)
    c.drawString(20 * mm, H - 30 * mm, "Elements financiers")

    c.setFont("Helvetica-Bold", 12)
    c.drawString(20 * mm, H - 45 * mm, "Tableau regle")

    donnees = [
        ["Exercice", "Chiffre d'affaires", "EBE", "Resultat net"],
        ["2022", "4 210 000", "512 000", "298 000"],
        ["2023", "4 780 000", "604 000", "351 000"],
        ["2024", "5 120 000", "689 000", "402 000"],
    ]
    t = Table(donnees, colWidths=[35 * mm, 45 * mm, 35 * mm, 35 * mm])
    t.setStyle(
        TableStyle(
            [
                ("GRID", (0, 0), (-1, -1), 0.6, colors.black),
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#DDDDDD")),
                ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 9),
                ("FONT", (0, 1), (-1, -1), "Helvetica", 9),
                ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
                ("PADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    t.wrapOn(c, W, H)
    t.drawOn(c, 20 * mm, H - 80 * mm)

    c.setFont("Helvetica-Bold", 12)
    c.drawString(20 * mm, H - 100 * mm, "Tableau non regle")

    colonnes = [20 * mm, 70 * mm, 110 * mm, 150 * mm]
    lignes = [
        ["Segment", "Poids", "Marge", "Tendance"],
        ["Industrie", "42 %", "18,4 %", "hausse"],
        ["Distribution", "31 %", "11,2 %", "stable"],
        ["Services", "27 %", "24,6 %", "hausse"],
    ]
    for r, ligne in enumerate(lignes):
        c.setFont("Helvetica-Bold" if r == 0 else "Helvetica", 9)
        for x, cellule in zip(colonnes, ligne):
            c.drawString(x, H - (110 + r * 7) * mm, cellule)

    c.setFont("Helvetica", 10)
    c.drawString(20 * mm, H - 150 * mm, "Commentaire de synthese apres les tableaux.")
    c.showPage()
    c.save()


def fixture_figures(path):
    graphe = io.BytesIO()
    fig, ax = plt.subplots(figsize=(5, 3))
    ax.bar(["2022", "2023", "2024"], [4.21, 4.78, 5.12], color="#2b6cb0")
    ax.set_ylabel("CA (M EUR)")
    ax.set_title("Evolution du chiffre d'affaires")
    fig.tight_layout()
    fig.savefig(graphe, format="pdf")  # vectoriel
    plt.close(fig)

    bitmap = io.BytesIO()
    fig, ax = plt.subplots(figsize=(4, 2.4))
    ax.pie([42, 31, 27], labels=["Industrie", "Distribution", "Services"])
    fig.tight_layout()
    fig.savefig(bitmap, format="png", dpi=110)
    plt.close(fig)
    bitmap.seek(0)

    c = rl_canvas.Canvas(str(path), pagesize=A4)
    entete_pied(c, 1)
    c.setFont("Helvetica-Bold", 16)
    c.drawString(20 * mm, H - 30 * mm, "Analyse graphique")
    c.setFont("Helvetica", 10)
    c.drawString(20 * mm, H - 40 * mm, "Le graphique ci-dessous est vectoriel.")

    from pdfrw import PageMerge, PdfReader
    from pdfrw.buildxobj import pagexobj
    from pdfrw.toreportlab import makerl

    graphe.seek(0)
    xobj = pagexobj(PdfReader(graphe).pages[0])
    c.saveState()
    c.translate(20 * mm, H - 140 * mm)
    c.scale(0.85, 0.85)
    c.doForm(makerl(c, xobj))
    c.restoreState()

    c.setFont("Helvetica", 10)
    c.drawString(20 * mm, H - 150 * mm, "Le camembert ci-dessous est une image matricielle.")

    from reportlab.lib.utils import ImageReader

    c.drawImage(ImageReader(bitmap), 20 * mm, H - 215 * mm, width=105 * mm, height=63 * mm)

    c.setFont("Helvetica", 10)
    c.drawString(20 * mm, H - 225 * mm, "Conclusion apres les deux visuels.")
    c.showPage()
    c.save()


def fixture_scan(path):
    """Page sans aucune couche texte : simule un document numerise."""
    bitmap = io.BytesIO()
    fig, ax = plt.subplots(figsize=(6.2, 8.8))
    ax.axis("off")
    ax.text(0.05, 0.95, "PROTOCOLE D'ACCORD", fontsize=18, weight="bold", va="top")
    ax.text(0.05, 0.86, "Entre les soussignes, il a ete convenu ce qui suit.",
            fontsize=11, va="top")
    fig.savefig(bitmap, format="png", dpi=120)
    plt.close(fig)
    bitmap.seek(0)

    from reportlab.lib.utils import ImageReader

    c = rl_canvas.Canvas(str(path), pagesize=A4)
    c.drawImage(ImageReader(bitmap), 0, 0, width=W, height=H)
    c.showPage()
    c.save()


def main():
    out = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    out.mkdir(parents=True, exist_ok=True)
    fixture_texte(out / "01-texte-colonnes.pdf")
    fixture_tableaux(out / "02-tableaux.pdf")
    fixture_figures(out / "03-figures.pdf")
    fixture_scan(out / "04-scan.pdf")
    for f in sorted(out.glob("*.pdf")):
        print(f, f.stat().st_size, "octets")


if __name__ == "__main__":
    main()
