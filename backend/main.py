"""API FastAPI de NormaEval para despliegue gratuito en Hugging Face Spaces o local."""

from dataclasses import asdict
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from classifier import MODEL_ID, evaluate_query

app = FastAPI(
    title="NormaEval API",
    description="Screening local con modelo de decisión (<=500M) y verificación de citas RAG.",
    version="1.0.0",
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
    return {"status": "ok", "model": MODEL_ID, "max_params": "380M (<=500M)"}


@app.post("/api/evaluate")
def evaluate(payload: EvaluateRequest) -> dict:
    text = payload.query.strip()
    if len(text) < 5:
        raise HTTPException(status_code=422, detail="La consulta debe tener al menos 5 caracteres.")
    result = evaluate_query(text)
    return asdict(result)
