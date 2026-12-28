import { describe, expect, it } from 'vitest';
import { aUneLigneSansQuantite, formaterQuantite, lireQuantite, type LignePanier } from './panier';

const ligne = (quantite: number): LignePanier => ({
  article_id: `a-${quantite}`, code: 'A', designation: 'Article', unite: 'u',
  prix_unitaire_ttc: 1000, tva_percent: 18, quantite, remise_percent: 0,
});

describe('lireQuantite', () => {
  it('lit les entiers et les décimales, virgule ou point', () => {
    expect(lireQuantite('3')).toBe(3);
    expect(lireQuantite('1,5')).toBe(1.5);
    expect(lireQuantite('1.5')).toBe(1.5);
    expect(lireQuantite(' 2 ')).toBe(2);
  });

  it('un champ vidé vaut zéro : on efface pour retaper', () => {
    expect(lireQuantite('')).toBe(0);
    expect(lireQuantite('0')).toBe(0);
    expect(lireQuantite(',')).toBe(0);
  });

  it('accepte une frappe inachevée', () => {
    expect(lireQuantite('1,')).toBe(1);
    expect(lireQuantite('0,')).toBe(0);
  });

  it('refuse ce qui n’est pas une quantité', () => {
    expect(lireQuantite('abc')).toBeNull();
    expect(lireQuantite('-2')).toBeNull();
    expect(lireQuantite('1,2,3')).toBeNull();
  });
});

describe('formaterQuantite', () => {
  it('écrit à la française, sans zéros inutiles', () => {
    expect(formaterQuantite(3)).toBe('3');
    expect(formaterQuantite(1.5)).toBe('1,5');
    expect(formaterQuantite(1250)).toBe('1250');
  });
});

describe('aUneLigneSansQuantite', () => {
  it('repère une ligne restée à zéro', () => {
    expect(aUneLigneSansQuantite([ligne(2), ligne(0)])).toBe(true);
    expect(aUneLigneSansQuantite([ligne(2), ligne(0.5)])).toBe(false);
    expect(aUneLigneSansQuantite([])).toBe(false);
  });
});
