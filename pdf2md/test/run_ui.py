#!/usr/bin/env python3
"""Parcours complet de l'interface dans Chromium, comme sur un iPhone.

    python3 run_ui.py <fichier.pdf> [dossier_captures]

Simule le viewport et le tactile d'un iPhone, dépose un PDF, attend le résultat,
déclenche le téléchargement et vérifie le fichier obtenu.
"""

import functools
import http.server
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

RACINE = Path(__file__).resolve().parents[2]
PORT = 8766
CHROME = "/opt/pw-browsers/chromium-1194/chrome-linux/chrome"
IPHONE = {"width": 393, "height": 852}  # iPhone 15/16, points CSS


def servir():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(RACINE))
    handler.log_message = lambda *a, **k: None

    class Serveur(socketserver.TCPServer):
        allow_reuse_address = True

    srv = Serveur(("127.0.0.1", PORT), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def main():
    pdf = Path(sys.argv[1])
    captures = Path(sys.argv[2] if len(sys.argv) > 2 else "captures")
    captures.mkdir(parents=True, exist_ok=True)

    srv = servir()
    problemes = []
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        ctx = nav.new_context(viewport=IPHONE, device_scale_factor=3, is_mobile=True,
                              has_touch=True, locale="fr-FR",
                              accept_downloads=True)
        page = ctx.new_page()
        page.on("pageerror", lambda e: problemes.append(f"erreur JS : {str(e)[:200]}"))
        page.on("console", lambda m: problemes.append(f"console {m.type} : {m.text[:200]}")
                if m.type == "error" else None)

        page.goto(f"http://127.0.0.1:{PORT}/pdf2md/")
        page.wait_for_selector("#ecran-depot")
        page.screenshot(path=captures / "1-accueil.png")

        # Réglages : ouverture, bascule, fermeture
        page.click("#ouvrir-reglages")
        page.wait_for_selector("#voile-reglages:not([hidden])")
        page.screenshot(path=captures / "2-reglages.png")
        page.click("#fermer-reglages")

        page.set_input_files("#fichier", str(pdf))
        page.wait_for_selector("#ecran-resultat:not([hidden])", timeout=90000)
        page.screenshot(path=captures / "3-resultat.png", full_page=True)

        titre = page.text_content("#resultat-nom")
        bilan = page.text_content("#bilan")
        apercu = page.text_content("#apercu")
        print("fichier proposé :", titre)
        print("bilan :", " / ".join(bilan.split()))
        if not apercu.startswith("---"):
            problemes.append("l'aperçu ne commence pas par le front-matter")

        # Téléchargement : navigator.share n'existe pas sous Chromium de bureau,
        # le bouton retombe donc sur le téléchargement classique.
        with page.expect_download(timeout=30000) as attente:
            page.click("#partager")
        fichier = attente.value
        cible = captures / fichier.suggested_filename
        fichier.save_as(cible)
        print("téléchargé :", cible.name, cible.stat().st_size, "octets")
        if cible.stat().st_size < 200:
            problemes.append("le fichier téléchargé est vide ou presque")

        page.click("#recommencer")
        page.wait_for_selector("#ecran-depot:not([hidden])")

        ctx.close()
        nav.close()
    srv.shutdown()

    for p_ in problemes:
        print("PROBLÈME :", p_)
    print("parcours complet sans erreur" if not problemes else f"{len(problemes)} problème(s)")
    return 1 if problemes else 0


if __name__ == "__main__":
    raise SystemExit(main())
