import { describe, expect, it } from 'vitest';
import { evaluateLocally } from './engine';

describe('NormaEval v2 hierarchical tool router', () => {
  it('routes OGUC queries to DOM_OGUC (10 tools) and saves LLM', () => {
    const res = evaluateLocally('¿Cuál es el distanciamiento mínimo a medianeros con vano según OGUC 2.6.3?');
    expect(res.domain).toBe('DOM_OGUC');
    expect(res.tools_before).toBe(50);
    expect(res.tools_after).toBe(10);
    expect(res.route).toBe('RESOLVER_LOCAL');
  });

  it('routes DGA water-rights queries to DGA_AGUAS (not OGUC)', () => {
    const res = evaluateLocally('¿Qué requisitos exige la DGA para el traslado de un derecho de aprovechamiento de aguas?');
    expect(res.domain).toBe('DGA_AGUAS');
    expect(res.citation?.id).toBe('AGUAS_DGA_163');
  });

  it('abstains cleanly on out-of-domain mining law queries (0 false positives)', () => {
    const res = evaluateLocally('¿Cuál es el plazo de caducidad de una concesión minera?');
    expect(res.domain).toBe('FUERA_DE_DOMINIO');
    expect(res.verdict).toBe('OUT_OF_SCOPE');
    expect(res.citation).toBeNull();
  });
});
