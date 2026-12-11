"""API FastAPI de NormaEval conectada en vivo a BCN LeyChile (OGUC 8201 y LGUC 13560)."""

from dataclasses import asdict
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from bcn_client import get_live_bcn_articles
from classifier import MODEL_ID, evaluate_query

app = FastAPI(
    title="NormaEval API",
    description="Router semántico normativo conectado en vivo a BCN LeyChile (OGUC/LGUC).",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


class EvaluateRequest(BaseModel):
    query: str = Field(..., min_length=5, max_length=600)


@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "model": MODEL_ID,
        "bcn_source": "https://nuevo.leychile.cl/servicios/Navegar/get_norma_json",
    }


@app.get("/api/bcn-live")
def bcn_live() -> dict:
    articles = get_live_bcn_articles()
    return {
        "source": "Biblioteca del Congreso Nacional de Chile (BCN LeyChile)",
        "fetched_live": len(articles) > 0,
        "count": len(articles),
        "articles": [asdict(a) for a in articles],
    }


@app.post("/api/evaluate")
def evaluate(payload: EvaluateRequest) -> dict:
    text = payload.query.strip()
    if len(text) < 5:
        raise HTTPException(status_code=422, detail="La consulta debe tener al menos 5 caracteres.")
    result = evaluate_query(text)
    data = asdict(result)

    # Enriquecer la cita con el texto legal real en vivo desde BCN LeyChile si coincide el artículo
    live_articles = get_live_bcn_articles()
    if data.get("citation") and live_articles:
        cid = data["citation"]["id"]
        for art in live_articles:
            if art.id == cid:
                data["citation"]["source"] = art.source
                data["citation"]["full_text"] = art.full_text
                data["citation"]["highlight"] = art.highlight
                data["citation"]["vigencia"] = art.vigencia
                data["citation"]["fetched_live"] = True
                break
    return data
