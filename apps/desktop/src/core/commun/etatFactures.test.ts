import { describe, expect, it } from 'vitest';
import { avecPartDuCompte, filtrerEtats, libellePaiement, repartirDetteCompte, statutReglement, totauxEtats, type EtatFacture } from './etatFactures';

describe('repartirDetteCompte', () => {
  it('porte la dette du compte sur les factures les plus récentes', () => {
    const restes = repartirDetteCompte(
      [{ id: 'a', date: '2026-01-01', aCredit: 30000 }, { id: 'b', date: '2026-02-01', aCredit: 20000 }],
      25000,
    );
    expect(restes.get('b')).toBe(20000);
    expect(restes.get('a')).toBe(5000);
  });

  it('ne fait rien devoir à un compte en avoir', () => {
    const restes = repartirDetteCompte([{ id: 'a', date: '2026-01-01', aCredit: 30000 }], -5000);
    expect(restes.get('a')).toBe(0);
  });
});

describe('statutReglement', () => {
  it('distingue réglée, en partie, pas du tout, au franc près', () => {
    expect(statutReglement(50000, 0.4)).toBe('REGLEE');
    expect(statutReglement(50000, 10000)).toBe('PARTIELLE');
    expect(statutReglement(50000, 50000)).toBe('NON_REGLEE');
  });
});

describe('avecPartDuCompte', () => {
  it('ajoute ce que le compte a payé sans désigner la facture', () => {
    const paiements = avecPartDuCompte([{ origine: 'VERSEMENT', piece: 'REG-1', date: '2026-03-01', montant: 10000 }], 50000, 15000);
    expect(paiements.at(-1)).toEqual({ origine: 'COMPTE', piece: '', date: '', montant: 25000 });
  });

  it('n’ajoute rien quand tout est désigné', () => {
    expect(avecPartDuCompte([{ origine: 'IMMEDIAT', piece: '', date: '', montant: 50000 }], 50000, 0)).toHaveLength(1);
  });
});

describe('filtrerEtats et totauxEtats', () => {
  const etat = (id: string, statut: EtatFacture['statut'], montant: number, reste: number): EtatFacture => ({ id, numero: id, date: '', montant, regle: montant - reste, reste_du: reste, statut, paiements: [] });
  const etats = [etat('a', 'REGLEE', 10000, 0), etat('b', 'PARTIELLE', 20000, 5000), etat('c', 'NON_REGLEE', 8000, 8000), etat('d', 'ANNULEE', 9000, 0)];

  it('filtre ce qui reste à régler et ce qui est réglé', () => {
    expect(filtrerEtats(etats, 'A_REGLER').map((e) => e.id)).toEqual(['b', 'c']);
    expect(filtrerEtats(etats, 'REGLEES').map((e) => e.id)).toEqual(['a']);
    expect(filtrerEtats(etats, 'TOUTES')).toHaveLength(4);
  });

  it('totalise sans les annulées', () => {
    expect(totauxEtats(etats)).toEqual({ montant: 38000, regle: 25000, reste_du: 13000 });
  });
});

describe('libellePaiement', () => {
  it('dit le paiement à la manière du tiers', () => {
    expect(libellePaiement({ origine: 'VERSEMENT', piece: 'REG-5', date: '', montant: 1 }, 'client')).toBe('Versement REG-5');
    expect(libellePaiement({ origine: 'VERSEMENT', piece: 'RGF-1', date: '', montant: 1 }, 'fournisseur')).toBe('Règlement RGF-1');
    expect(libellePaiement({ origine: 'IMMEDIAT', piece: '', date: '', montant: 1 }, 'client')).toBe('Payé au comptoir');
    expect(libellePaiement({ origine: 'COMPTE', piece: '', date: '', montant: 1 }, 'client')).toBe('Avances et versements du compte');
  });
});
