import { describe, expect, it } from 'vitest';
import { evaluateLocally } from './engine';

describe('NormaEval local screening engine', () => {
  it('resolves direct OGUC queries locally and saves LLM cost', () => {
    const res = evaluateLocally('¿Cuál es el distanciamiento mínimo a medianeros con vano según OGUC 2.6.3?');
    expect(res.route).toBe('RESOLVER_LOCAL');
    expect(res.saved_llm_call).toBe(true);
    expect(res.citation?.id).toBe('OGUC_2_6_3');
  });

  it('escalates PRC vs OGUC conflicts to LLM', () => {
    const res = evaluateLocally('El PRC local contradice la OGUC en altura, ¿qué prevalece?');
    expect(res.route).toBe('ESCALAR_LLM');
    expect(res.saved_llm_call).toBe(false);
  });

  it('blocks nonexistent articles to prevent hallucinations', () => {
    const res = evaluateLocally('¿Qué dice el artículo 999 de la OGUC sobre criptomonedas?');
    expect(res.route).toBe('RECHAZAR_SIN_RESPALDO');
    expect(res.verdict).toBe('BLOCKED_HALLUCINATION');
    expect(res.citation).toBeNull();
  });
});
