import { describe, expect, it } from 'vitest';
import { tonSolde } from './useFormatage';

describe('tonSolde', () => {
  it('donne rouge pour un dû, bleu pour un avoir, vert pour un compte soldé', () => {
    expect(tonSolde(10)).toBe('text-red-600');
    expect(tonSolde(-10)).toBe('text-blue-700');
    expect(tonSolde(0)).toBe('text-green-700');
    expect(tonSolde(-0.2)).toBe('text-green-700');
  });
});
