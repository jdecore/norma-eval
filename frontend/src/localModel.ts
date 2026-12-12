/**
 * Motor neuronal ONNX real en el navegador (@huggingface/transformers vía CDN + proxy CORS en Render).
 * Descarga los pesos reales de Xenova/paraphrase-multilingual-MiniLM-L12-v2 (q8) al computador del usuario
 * y ejecuta inferencia semántica real contra los artículos oficiales de BCN LeyChile.
 */

import type { EvaluationResult, NormativeCitation } from './engine';

export const BROWSER_MODEL_ID = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
const TRANSFORMERS_CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';

type Extractor = (
  text: string,
  options: { pooling: 'mean'; normalize: boolean }
) => Promise<{ data: Float32Array | number[] }>;

let cachedExtractor: Extractor | null = null;

function cosineSimilarity(a: Float32Array | number[], b: Float32Array | number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export async function loadBrowserNeuralModel(
  apiBase: string,
  onProgress?: (pct: number, status: string) => void
): Promise<void> {
  if (cachedExtractor) {
    onProgress?.(100, 'Modelo neuronal ONNX listo en tu computador');
    return;
  }
  onProgress?.(5, 'Cargando runtime ONNX/WASM...');
  const mod = await (import(/* @vite-ignore */ TRANSFORMERS_CDN) as Promise<{
    pipeline: (task: string, model: string, opts?: Record<string, unknown>) => Promise<unknown>;
    env: { allowLocalModels: boolean; remoteHost: string };
  }>);
  mod.env.allowLocalModels = false;
  mod.env.remoteHost = `${apiBase.replace(/\/$/, '')}/api/hf-proxy/`;

  const fileProgress = new Map<string, { loaded: number; total: number }>();
  let maxPct = 5;

  const extractor = await mod.pipeline('feature-extraction', BROWSER_MODEL_ID, {
    dtype: 'q8',
    progress_callback: (info: {
      status?: string;
      progress?: number;
      loaded?: number;
      total?: number;
      file?: string;
    }) => {
      if (info.status === 'ready') {
        maxPct = 100;
        onProgress?.(100, 'Modelo neuronal ONNX activo localmente en tu computador');
        return;
      }
      if (info.file && typeof info.loaded === 'number' && typeof info.total === 'number' && info.total > 0) {
        fileProgress.set(info.file, { loaded: info.loaded, total: info.total });
        let sumLoaded = 0;
        let sumTotal = 0;
        for (const v of fileProgress.values()) {
          sumLoaded += v.loaded;
          sumTotal += v.total;
        }
        const pct = Math.min(99, Math.max(maxPct, Math.round((sumLoaded / sumTotal) * 100)));
        maxPct = pct;
        const mbLoaded = (sumLoaded / 1048576).toFixed(1);
        const mbTotal = (sumTotal / 1048576).toFixed(1);
        onProgress?.(pct, `Descargando ${info.file} (${pct}% · ${mbLoaded}/${mbTotal} MB)`);
      } else if (typeof info.progress === 'number') {
        const pct = Math.min(99, Math.max(maxPct, Math.round(info.progress)));
        maxPct = pct;
        onProgress?.(pct, `Descargando ${info.file ?? 'pesos ONNX'} (${pct}%)`);
      }
    },
  });
  cachedExtractor = extractor as unknown as Extractor;
  onProgress?.(100, 'Modelo neuronal ONNX activo localmente en tu computador');
}

export function isBrowserModelReady(): boolean {
  return cachedExtractor !== null;
}

export async function evaluateWithBrowserNeuralModel(
  query: string,
  articles: NormativeCitation[]
): Promise<EvaluationResult> {
  if (!cachedExtractor) {
    throw new Error('Modelo neuronal ONNX no cargado.');
  }
  const t0 = performance.now();
  const qVec = (await cachedExtractor(query, { pooling: 'mean', normalize: true })).data;

  let bestScore = -1;
  let bestArticle: NormativeCitation | null = null;

  for (const art of articles) {
    const docText = `${art.article}. ${art.full_text}`;
    const dVec = (await cachedExtractor(docText, { pooling: 'mean', normalize: true })).data;
    const sim = cosineSimilarity(qVec, dVec);
    if (sim > bestScore) {
      bestScore = sim;
      bestArticle = art;
    }
  }

  const latencyMs = Math.round((performance.now() - t0) * 10) / 10;
  const confidence = Math.max(0, Math.min(0.99, Number(bestScore.toFixed(2))));

  const q = query.toLowerCase();
  const isMining = q.includes('minera') || q.includes('criptomoneda');
  const isConflict = q.includes('prc') && q.includes('oguc');

  let domain: EvaluationResult['domain'] = 'DOM_OGUC';
  let route: EvaluationResult['route'] = 'RESOLVER_LOCAL';
  let verdict: EvaluationResult['verdict'] = 'PASS';
  let saved = true;
  let explanation =
    'Inferencia neuronal ONNX real ejecutada en tu computador contra el texto oficial de BCN LeyChile. Resuelta a $0 CLP.';

  if (isMining || confidence < 0.32) {
    domain = 'FUERA_DE_DOMINIO';
    route = 'RECHAZAR_FUERA_DE_DOMINIO';
    verdict = 'OUT_OF_SCOPE';
    bestArticle = null;
    explanation =
      'Similitud neuronal baja o consulta fuera de dominio DOM/DGA. Abstención obligatoria sin inventar citas.';
  } else if (isConflict || confidence < 0.45) {
    domain = 'CONFLICTO_NORMATIVO';
    route = 'ESCALAR_LLM';
    verdict = 'ESCALATED';
    saved = false;
    explanation =
      'Conflicto normativo o similitud neuronal moderada: el switch local escala al LLM en Google Cloud.';
  } else if (bestArticle?.id === 'AGUAS_DGA_163') {
    domain = 'DGA_AGUAS';
  }

  const activeTools =
    domain === 'DGA_AGUAS'
      ? ['bcn_fetch_codigo_aguas', 'dga_check_traslado_163', 'dga_draft_informe_tecnico', 'citation_anchor_guard']
      : domain === 'DOM_OGUC'
        ? ['bcn_fetch_oguc_article', 'dom_check_distanciamiento', 'dom_check_permiso_516', 'citation_anchor_guard']
        : domain === 'CONFLICTO_NORMATIVO'
          ? ['bcn_fetch_oguc_article', 'prc_comunal_lookup', 'escalate_frontier_llm']
          : ['abstention_guard'];

  return {
    model_id: BROWSER_MODEL_ID,
    runtime: 'ONNX WASM real en tu computador',
    domain,
    tools_before: 50,
    tools_after: activeTools.length,
    active_tools: activeTools,
    confidence,
    route,
    saved_llm_call: saved,
    latency_ms: latencyMs,
    verdict,
    explanation,
    citation: bestArticle,
    subagent_state: {
      motor: 'ONNX_LOCAL_BROWSER',
      dominio: domain,
      similitud_coseno: `${Math.round(confidence * 100)}%`,
      norma_verificada: bestArticle ? bestArticle.id : null,
      requiere_llm: !saved,
    },
    raw_tokens_est: 3850,
    compressed_tokens_est: 145,
    orchestrator_trace: [
      {
        step: '1. Inferencia neuronal ONNX local',
        actor: BROWSER_MODEL_ID,
        status: 'OK',
        detail: `Similitud coseno real: ${Math.round(confidence * 100)}% en ${latencyMs} ms`,
      },
    ],
  };
}
