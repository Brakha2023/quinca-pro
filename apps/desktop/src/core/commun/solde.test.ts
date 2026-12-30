import { describe, expect, it } from 'vitest';
import { formaterSolde, sensSolde, soldeDepuisSigneEcran } from './solde';

/** L'espace des milliers de fr-FR est insécable ; on le ramène à une espace simple pour lire les attentes. */
const lisible = (s: string) => s.replace(/[\u202f\u00a0]/g, ' ');

describe('formaterSolde', () => {
  it('écrit ce que le client nous doit avec le signe moins, suivi de « dû »', () => {
    expect(lisible(formaterSolde(150000, 'client'))).toBe('-150 000 F dû');
  });

  it('écrit l’avance d’un client avec le signe plus, suivie de « avoir »', () => {
    expect(lisible(formaterSolde(-25000, 'client'))).toBe('+25 000 F avoir');
  });

  it('écrit ce que la maison doit à un fournisseur « -… à payer », et une avance chez lui « +… avoir »', () => {
    expect(lisible(formaterSolde(425000, 'fournisseur'))).toBe('-425 000 F à payer');
    expect(lisible(formaterSolde(-50000, 'fournisseur'))).toBe('+50 000 F avoir');
  });

  it('arrondit au franc avant de choisir le signe', () => {
    expect(lisible(formaterSolde(-1234.6, 'client'))).toBe('+1 235 F avoir');
    expect(lisible(formaterSolde(0.6, 'fournisseur'))).toBe('-1 F à payer');
  });

  it('écrit un compte soldé sans signe ni mot, et sans « -0 »', () => {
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

describe('soldeDepuisSigneEcran', () => {
  it('ramène le signe de l’écran à celui de la base, sans « -0 »', () => {
    expect(soldeDepuisSigneEcran(-150000)).toBe(150000);
    expect(soldeDepuisSigneEcran(25000)).toBe(-25000);
    expect(Object.is(soldeDepuisSigneEcran(0), 0)).toBe(true);
  });
});
