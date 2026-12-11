"""Cliente estructural en vivo para BCN LeyChile (OGUC 8201, LGUC 13560 y Código de Aguas 5605).

Busca encabezados reales de artículos (^Artículo X) en el árbol JSON oficial de BCN
para evitar capturar referencias cruzadas dentro de otros artículos.
"""

from __future__ import annotations

import html
import json
import re
import time
import urllib.request
from dataclasses import dataclass

BCN_URL_TEMPLATE = "https://nuevo.leychile.cl/servicios/Navegar/get_norma_json?idNorma={norm_id}"
USER_AGENT = "NormaEval/2.0 (+https://github.com/jdecore/norma-eval)"


@dataclass
class LiveArticle:
    id: str
    norm_id: str
    domain: str  # "DOM_OGUC" | "DGA_AGUAS" | "LGUC"
    source: str
    article: str
    hierarchy: str
    vigencia: str
    full_text: str
    highlight: str
    url: str
    fetched_live: bool


_CACHE: dict[str, tuple[float, list[LiveArticle]]] = {}
_CACHE_TTL_SECONDS = 3600


def _clean_html(raw: str) -> str:
    text = re.sub(r"<[^>]+>", " ", raw)
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def _find_article_node(nodes: list[dict], heading_regex: str, max_len: int = 460) -> str | None:
    pattern = re.compile(heading_regex, flags=re.IGNORECASE)
    stack = list(reversed(nodes))
    while stack:
        node = stack.pop()
        raw_t = node.get("t")
        if raw_t:
            cleaned = _clean_html(raw_t)
            m = pattern.search(cleaned)
            if m and m.start() < 90:
                body = cleaned[m.start() :].strip()
                body = re.sub(r"\s+Decreto\s+\d+,\s*VIVIENDA.*$", "", body).strip()
                if len(body) > max_len:
                    body = body[:max_len].rsplit(" ", 1)[0] + "..."
                return body
        children = node.get("h")
        if isinstance(children, list) and children:
            stack.extend(reversed(children))
    return None


def fetch_norma_live(norm_id: str) -> dict:
    url = BCN_URL_TEMPLATE.format(norm_id=norm_id)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=14) as resp:
        return json.loads(resp.read().decode("utf-8"))


def get_live_bcn_articles() -> list[LiveArticle]:
    now = time.time()
    cached = _CACHE.get("all")
    if cached and (now - cached[0]) < _CACHE_TTL_SECONDS:
        return cached[1]

    articles: list[LiveArticle] = []

    # 1. OGUC — Decreto 47 (idNorma=8201)
    try:
        oguc = fetch_norma_live("8201")
        vigencias = oguc.get("metadatos", {}).get("vigencias", [])
        vigencia = vigencias[0].get("desde", "vigente") if vigencias else "vigente"
        nodes = oguc.get("html", [])

        art_263 = _find_article_node(nodes, r"Art[ií]culo\s+2\.6\.3\b")
        if art_263:
            articles.append(
                LiveArticle(
                    id="OGUC_2_6_3",
                    norm_id="8201",
                    domain="DOM_OGUC",
                    source="OGUC — Decreto 47 (BCN LeyChile en vivo)",
                    article="Artículo 2.6.3 (Distanciamientos y rasantes)",
                    hierarchy="ordenanza",
                    vigencia=vigencia,
                    full_text=art_263,
                    highlight=art_263[:170],
                    url="https://www.bcn.cl/leychile/navegar?idNorma=8201",
                    fetched_live=True,
                )
            )

        art_516 = _find_article_node(nodes, r"Art[ií]culo\s+5\.1\.6\b")
        if art_516:
            articles.append(
                LiveArticle(
                    id="OGUC_5_1_6",
                    norm_id="8201",
                    domain="DOM_OGUC",
                    source="OGUC — Decreto 47 (BCN LeyChile en vivo)",
                    article="Artículo 5.1.6 (Antecedentes permiso de edificación)",
                    hierarchy="ordenanza",
                    vigencia=vigencia,
                    full_text=art_516,
                    highlight=art_516[:170],
                    url="https://www.bcn.cl/leychile/navegar?idNorma=8201",
                    fetched_live=True,
                )
            )
    except Exception:
        pass

    # 2. Código de Aguas — DFL 1122 (idNorma=5605) para DGA / Celeste
    try:
        aguas = fetch_norma_live("5605")
        vigencias = aguas.get("metadatos", {}).get("vigencias", [])
        vigencia = vigencias[0].get("desde", "vigente") if vigencias else "vigente"
        nodes = aguas.get("html", [])

        art_163 = _find_article_node(nodes, r"Art[ií]culo\s+163[°º]?\b") or _find_article_node(
            nodes, r"Art[ií]culo\s+5[°º]?\b"
        )
        if art_163:
            articles.append(
                LiveArticle(
                    id="AGUAS_DGA_163",
                    norm_id="5605",
                    domain="DGA_AGUAS",
                    source="Código de Aguas — DFL 1122 (BCN LeyChile en vivo)",
                    article="Artículo 163 (Traslado del ejercicio de derechos de agua — DGA)",
                    hierarchy="ley",
                    vigencia=vigencia,
                    full_text=art_163,
                    highlight=art_163[:170],
                    url="https://www.bcn.cl/leychile/navegar?idNorma=5605",
                    fetched_live=True,
                )
            )
    except Exception:
        pass

    if articles:
        _CACHE["all"] = (now, articles)
    return articles
