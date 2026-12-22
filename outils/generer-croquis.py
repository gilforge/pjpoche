"""Dessine les traits « à la main » de la page téléphone.

Écrit relais/public/croquis.css : des cadres au trait tremblé (border-image),
un bouclier et un grain de papier, dans les couleurs de chaque thème.
À relancer seulement pour changer le dessin :  python outils/generer-croquis.py
"""
import random
from pathlib import Path
from urllib.parse import quote

SORTIE = Path(__file__).parent.parent / "relais" / "public" / "croquis.css"
THEMES = {
    "papier": {"encre": "#3a2f28", "rouge": "#a5352b", "vert": "#3f6b35", "ocre": "#9a6a16", "grain": "0.25 0 0 0 0.3  0 0.2 0 0 0.2  0 0 0.1 0 0.1  0 0 0 0.10 0"},
    "sombre": {"encre": "#d8d1c2", "rouge": "#e0817a", "vert": "#93c286", "ocre": "#e3b863", "grain": "0 0 0 0 0.9  0 0 0 0 0.88  0 0 0 0 0.8  0 0 0 0.05 0"},
}


def url(svg):
    return f'url("data:image/svg+xml,{quote(svg, safe=" =:/()#,.-").replace("#", "%23")}")'


def trait(rng, x1, y1, x2, y2, tremble):
    """Une ligne presque droite, en quatre petites courbes."""
    n = 4
    pts = [(x1 + (x2 - x1) * i / n + rng.uniform(-tremble, tremble),
            y1 + (y2 - y1) * i / n + rng.uniform(-tremble, tremble)) for i in range(n + 1)]
    d = f"M{pts[0][0]:.1f} {pts[0][1]:.1f}"
    for (ax, ay), (bx, by) in zip(pts, pts[1:]):
        cx, cy = (ax + bx) / 2 + rng.uniform(-tremble, tremble), (ay + by) / 2 + rng.uniform(-tremble, tremble)
        d += f"Q{cx:.1f} {cy:.1f} {bx:.1f} {by:.1f}"
    return d


def cadre(graine, couleur, double=True):
    """Quatre traits qui se croisent un peu aux coins, repassés une seconde fois plus légèrement."""
    rng = random.Random(graine)
    a, b = 6, 114
    chemins = []
    for passe in range(2 if double else 1):
        t = 0.9 + passe * 0.5
        e = [rng.uniform(1, 5) for _ in range(8)]  # dépassement des coins
        d = (trait(rng, a - e[0], a, b + e[1], a, t) + trait(rng, b, a - e[2], b, b + e[3], t)
             + trait(rng, b + e[4], b, a - e[5], b, t) + trait(rng, a, b + e[6], a, a - e[7], t))
        chemins.append(f'<path d="{d}" stroke-width="{2.1 - passe * 0.9:.1f}" opacity="{1 - passe * 0.4:.1f}"/>')
    return url(f'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" fill="none" stroke="{couleur}" '
               f'stroke-linecap="round">{"".join(chemins)}</svg>')


def bouclier(couleur):
    return url(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 90" fill="none" stroke="{couleur}" stroke-linecap="round" stroke-linejoin="round">'
               '<path stroke-width="2.4" d="M40 4.5C31 10 19 12.500 7.500 12 6 38 8 66 40.500 85.500 72 67 74.500 39 72.500 11.500 60 12 49 10.500 39.500 4"/>'
               '<path stroke-width="1.100" opacity=".6" d="M40.500 9C31 14 21 16 11.500 16 10.500 40 13 62 40 80.500 67 63 70 40 68.500 15.500 58 16 49 14 41 8.500"/></svg>')


def coeur(couleur):
    return url(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 56" fill="none" stroke="{couleur}" stroke-linecap="round" stroke-linejoin="round">'
               '<path stroke-width="2.400" d="M30 51C12 38 3.500 28 4.500 16.500 5.500 5 22 1.500 30 15 37 2 54 4 55.500 16 56.500 28 47 39 29 51.500"/>'
               '<path stroke-width="1.100" opacity=".7" d="M12 20l8-9M12 28 27 13M17 34 32 20M22 39 45 15M28 43 50 20"/></svg>')


def grain(matrice):
    return url('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><filter id="g"><feTurbulence type="fractalNoise" '
               f'baseFrequency=".75" numOctaves="3" seed="4" stitchTiles="stitch"/><feColorMatrix values="{matrice}"/></filter>'
               '<rect width="240" height="240" filter="url(#g)"/></svg>')


lignes = ["/* Fichier généré par outils/generer-croquis.py : ne pas modifier à la main. */"]
for nom, c in THEMES.items():
    lignes += [f':root[data-theme="{nom}"] {{',
               *[f"  --cadre-{i + 1}: {cadre(11 + i * 7, c['encre'])};" for i in range(4)],
               f"  --cadre-rouge: {cadre(51, c['rouge'])};",
               f"  --cadre-vert: {cadre(52, c['vert'])};",
               f"  --cadre-ocre: {cadre(53, c['ocre'])};",
               f"  --bouclier: {bouclier(c['encre'])};",
               f"  --coeur: {coeur(c['rouge'])};",
               f"  --grain: {grain(c['grain'])};",
               "}"]
SORTIE.write_text("\n".join(lignes) + "\n", encoding="utf-8", newline="\n")
print(SORTIE, SORTIE.stat().st_size, "octets")
