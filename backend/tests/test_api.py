from fastapi.testclient import TestClient
from main import app

client = TestClient(app)


def test_health_endpoint():
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert "vela3.1-fast" in body["model"]


def test_direct_oguc_resolves_locally_and_saves_llm():
    res = client.post(
        "/api/evaluate",
        json={"query": "¿Cuál es el distanciamiento mínimo a medianeros con vano según OGUC 2.6.3?"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["route"] == "RESOLVER_LOCAL"
    assert body["saved_llm_call"] is True
    assert body["verdict"] == "PASS"
    assert body["citation"]["id"] == "OGUC_2_6_3"


def test_prc_oguc_conflict_escalates_to_llm():
    res = client.post(
        "/api/evaluate",
        json={"query": "El PRC local contradice la OGUC en altura y distanciamiento, ¿qué prevalece?"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["route"] == "ESCALAR_LLM"
    assert body["saved_llm_call"] is False
    assert body["verdict"] == "ESCALATED"


def test_nonexistent_article_blocks_hallucination():
    res = client.post(
        "/api/evaluate",
        json={"query": "¿Qué dice el artículo 999 de la OGUC sobre permisos de criptomonedas?"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["route"] == "RECHAZAR_SIN_RESPALDO"
    assert body["verdict"] == "BLOCKED_HALLUCINATION"
    assert body["citation"] is None
