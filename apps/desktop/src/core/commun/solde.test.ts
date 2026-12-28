import { describe, expect, it } from 'vitest';
import { formaterSolde, sensSolde } from './solde';

/** L'espace des milliers de fr-FR est insécable ; on le ramène à une espace simple pour lire les attentes. */
const lisible = (s: string) => s.replace(/[\u202f\u00a0]/g, ' ');

describe('formaterSolde', () => {
  it('écrit une créance client sans signe, suivie de « dû »', () => {
    expect(lisible(formaterSolde(150000, 'client'))).toBe('150 000 F dû');
  });

  it('écrit un avoir client sans signe moins, suivi de « avoir »', () => {
    expect(lisible(formaterSolde(-25000, 'client'))).toBe('25 000 F avoir');
  });

  it('écrit ce que la maison doit à un fournisseur « à payer », et une avance chez lui « avoir »', () => {
    expect(lisible(formaterSolde(425000, 'fournisseur'))).toBe('425 000 F à payer');
    expect(lisible(formaterSolde(-50000, 'fournisseur'))).toBe('50 000 F avoir');
  });

  it('écrit un compte soldé sans mot, et sans « -0 »', () => {
    expect(formaterSolde(0, 'client')).toBe('0 F');
    expect(formaterSolde(-0.3, 'client')).toBe('0 F');
    expect(formaterSolde(null, 'fournisseur')).toBe('0 F');
  });
});

describe('sensSolde', () => {
  it('lit le sens au franc près', () => {
    expect(sensSolde(1)).toBe('du');
    expect(sensSolde(-1)).toBe('avoir');
    expect(sensSolde(0.4)).toBe('solde');
    expect(sensSolde(undefined)).toBe('solde');
  });
});
