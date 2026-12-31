import { describe, expect, it } from 'vitest';
import {
  annulationReglementSchema, dateReglementCorrigee, ecritureAnnulationReglement, ecrituresCorrectionReglement,
  motifAnnulationValide, motifNonCorrigeable,
} from './correctionReglement';

const ESPECES_C1 = { montant: 50000, type_reglement: 'ESPECES' as const, caisse_id: 'c1' };

describe('motifNonCorrigeable', () => {
  it('un versement libre se corrige', () => {
    expect(motifNonCorrigeable({ numero: 'REG-1', annule_le: null, vente_id: null })).toBeNull();
  });

  it('une annulation est définitive', () => {
    expect(motifNonCorrigeable({ numero: 'REG-1', annule_le: '2026-12-31T10:00:00Z' })).toBe('Le règlement REG-1 est annulé : il ne se modifie plus.');
  });

  it('le paiement du comptoir se corrige par la vente', () => {
    expect(motifNonCorrigeable({ numero: 'REG-2', annule_le: null, vente_id: 'v1' }))
      .toBe('Le règlement REG-2 a été payé au comptoir avec sa vente : il se corrige par la vente.');
  });
});

describe('ecrituresCorrectionReglement', () => {
  it('même caisse, même nature : une seule ligne, l’écart', () => {
    const [e, ...reste] = ecrituresCorrectionReglement('RECETTE', 'REG-1', ESPECES_C1, { ...ESPECES_C1, montant: 5000 });
    expect(reste).toEqual([]);
    expect(e).toMatchObject({ caisseId: 'c1', sens: 'DEPENSE', montant: 45000, type_reglement: 'ESPECES' });
    expect(e!.description).toContain('REG-1');
  });

  it('un versement augmenté fait entrer la différence', () => {
    expect(ecrituresCorrectionReglement('RECETTE', 'REG-1', ESPECES_C1, { ...ESPECES_C1, montant: 60000 }))
      .toMatchObject([{ sens: 'RECETTE', montant: 10000 }]);
  });

  it('côté fournisseur, le sens s’inverse : payer moins fait rentrer l’argent', () => {
    expect(ecrituresCorrectionReglement('DEPENSE', 'RGF-1', ESPECES_C1, { ...ESPECES_C1, montant: 30000 }))
      .toMatchObject([{ sens: 'RECETTE', montant: 20000 }]);
  });

  it('rien ne change à la caisse : aucune ligne (date ou référence corrigée)', () => {
    expect(ecrituresCorrectionReglement('RECETTE', 'REG-1', ESPECES_C1, { ...ESPECES_C1 })).toEqual([]);
    expect(ecrituresCorrectionReglement('RECETTE', 'REG-1', ESPECES_C1, { ...ESPECES_C1, type_reglement: 'MOBILE_MONEY' })).toEqual([]);
  });

  it('autre caisse : l’ancien repris de l’ancienne, le nouveau porté à la nouvelle', () => {
    expect(ecrituresCorrectionReglement('RECETTE', 'REG-1', ESPECES_C1, { ...ESPECES_C1, caisse_id: 'c2', montant: 40000 })).toMatchObject([
      { caisseId: 'c1', sens: 'DEPENSE', montant: 50000, type_reglement: 'ESPECES' },
      { caisseId: 'c2', sens: 'RECETTE', montant: 40000, type_reglement: 'ESPECES' },
    ]);
  });

  it('les espèces devenues chèque : deux lignes, pour que chacune garde sa projection', () => {
    expect(ecrituresCorrectionReglement('RECETTE', 'REG-1', ESPECES_C1, { ...ESPECES_C1, type_reglement: 'CHEQUE' })).toMatchObject([
      { sens: 'DEPENSE', montant: 50000, type_reglement: 'ESPECES' },
      { sens: 'RECETTE', montant: 50000, type_reglement: 'CHEQUE' },
    ]);
  });
});

describe('ecritureAnnulationReglement', () => {
  it('reprend le montant en sens inverse, avec le motif', () => {
    expect(ecritureAnnulationReglement('RECETTE', 'REG-1', ESPECES_C1, '  Saisi deux fois ')).toEqual({
      caisseId: 'c1', sens: 'DEPENSE', montant: 50000, type_reglement: 'ESPECES', description: 'Annulation du règlement REG-1 : Saisi deux fois',
    });
    expect(ecritureAnnulationReglement('DEPENSE', 'RGF-1', ESPECES_C1, 'Virement rejeté').sens).toBe('RECETTE');
  });
});

describe('motif d’annulation', () => {
  it('se donne, en trois caractères au moins', () => {
    expect(annulationReglementSchema.safeParse({ motif: '  ' }).success).toBe(false);
    expect(() => motifAnnulationValide('ok')).toThrow('Dites pourquoi');
    expect(motifAnnulationValide('  Doublon  ')).toBe('Doublon');
  });
});

describe('dateReglementCorrigee', () => {
  it('le même jour garde l’heure d’origine', () => {
    expect(dateReglementCorrigee('2026-12-31T09:17:00.000Z', '2026-12-31')).toBe('2026-12-31T09:17:00.000Z');
    expect(dateReglementCorrigee('2026-12-31T09:17:00.000Z', '')).toBe('2026-12-31T09:17:00.000Z');
  });

  it('un autre jour prend la date saisie', () => {
    expect(dateReglementCorrigee('2026-12-31T09:17:00.000Z', '2026-12-28')).toBe('2026-12-28T00:00:00.000Z');
  });
});
