"""Corpus normativo mínimo verificable (OGUC y PRC) para pruebas de evaluación RAG."""

from dataclasses import dataclass


@dataclass(frozen=True)
class NormativePassage:
    id: str
    source: str
    article: str
    hierarchy: str  # "nacional" | "local"
    full_text: str
    highlight: str
    url: str


NORMATIVE_CORPUS: dict[str, NormativePassage] = {
    "OGUC_2_6_3": NormativePassage(
        id="OGUC_2_6_3",
        source="OGUC — Ordenanza General de Urbanismo y Construcciones",
        article="Art. 2.6.3 (Distanciamientos mínimos)",
        hierarchy="nacional",
        full_text=(
            "Las edificaciones aisladas deberán cumplir con un distanciamiento mínimo "
            "a los medianeros de 3,0 m para fachadas sin vano y de 4,0 m para fachadas "
            "con vano cuando la altura de la edificación no supere los 10,5 m."
        ),
        highlight="distanciamiento mínimo a los medianeros de 3,0 m para fachadas sin vano y de 4,0 m para fachadas con vano",
        url="https://www.bcn.cl/leychile/navegar?idNorma=8201",
    ),
    "PRC_ZH2": NormativePassage(
        id="PRC_ZH2",
        source="PRC Comunal — Zona Habitacional Mixta ZH-2",
        article="Art. 42 PRC (Coeficiente de constructibilidad y altura)",
        hierarchy="local",
        full_text=(
            "En la Zona ZH-2 la altura máxima de edificación será de 14,0 m (4 pisos) "
            "y el coeficiente de constructibilidad máximo será de 1,8. En materias de "
            "distanciamiento prevalecerá siempre la norma general de la OGUC cuando el PRC sea menos exigente."
        ),
        highlight="altura máxima de edificación será de 14,0 m (4 pisos) y el coeficiente de constructibilidad máximo será de 1,8",
        url="https://www.bcn.cl/leychile/navegar?idNorma=13560",
    ),
    "OGUC_5_1_6": NormativePassage(
        id="OGUC_5_1_6",
        source="OGUC — Ordenanza General de Urbanismo y Construcciones",
        article="Art. 5.1.6 (Antecedentes para permiso de edificación)",
        hierarchy="nacional",
        full_text=(
            "Para la obtención del permiso de edificación de obra nueva se deberán "
            "presentar ante la Dirección de Obras Municipales: solicitud firmada por "
            "propietario y arquitecto, certificado de informaciones previas vigente, "
            "y cuadro de superficies."
        ),
        highlight="solicitud firmada por propietario y arquitecto, certificado de informaciones previas vigente, y cuadro de superficies",
        url="https://www.bcn.cl/leychile/navegar?idNorma=8201",
    ),
}
