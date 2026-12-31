import { describe, expect, it } from 'vitest';
import { etatFacturesClient } from './etatFactures';

describe('etatFacturesClient', () => {
  // F-1 : 30 000 à crédit ; F-2 : 50 000 dont 20 000 au comptoir ; F-3 annulée.
  const factures = [
    { id: 'v1', numero: 'F-1', date_vente: '2026-01-10', total_ttc: 30000, reste_a_payer: 30000, statut: 'EN_ATTENTE' },
    { id: 'v2', numero: 'F-2', date_vente: '2026-02-10', total_ttc: 50000, reste_a_payer: 30000, statut: 'VALIDEE' },
    { id: 'v3', numero: 'F-3', date_vente: '2026-02-20', total_ttc: 9000, reste_a_payer: 9000, statut: 'ANNULEE' },
  ];
  const reglements = [
    { id: 'b2', numero: 'REG-2', date_reglement: '2026-02-10', montant: 20000, vente_id: 'v2' },
    { id: 'r1', numero: 'REG-5', date_reglement: '2026-03-01', montant: 30000, vente_id: null },
  ];

  it('dit qu’une facture est réglée par le versement qui la désigne', () => {
    // Solde : 30 000 + 50 000 − 20 000 − 30 000 = 30 000, tout sur F-2.
    const etats = etatFacturesClient(factures, reglements, [{ reglement_id: 'r1', vente_id: 'v1', montant: 30000 }], 30000);
    const f1 = etats.find((e) => e.id === 'v1');
    expect(f1).toMatchObject({ statut: 'REGLEE', regle: 30000, reste_du: 0 });
    expect(f1?.paiements).toEqual([{ origine: 'VERSEMENT', piece: 'REG-5', date: '2026-03-01', montant: 30000 }]);
    const f2 = etats.find((e) => e.id === 'v2');
    expect(f2).toMatchObject({ statut: 'PARTIELLE', regle: 20000, reste_du: 30000 });
    expect(f2?.paiements).toEqual([{ origine: 'IMMEDIAT', piece: 'REG-2', date: '2026-02-10', montant: 20000 }]);
    expect(etats.find((e) => e.id === 'v3')).toMatchObject({ statut: 'ANNULEE', reste_du: 0 });
  });

  it('attribue une avance libre aux plus anciennes factures, au titre du compte', () => {
    const etats = etatFacturesClient(factures, reglements, [], 30000);
    expect(etats.find((e) => e.id === 'v1')).toMatchObject({ statut: 'REGLEE', paiements: [{ origine: 'COMPTE', montant: 30000 }] });
    expect(etats.find((e) => e.id === 'v2')).toMatchObject({ statut: 'PARTIELLE', reste_du: 30000 });
  });

  it('range les factures des plus récentes aux plus anciennes', () => {
    expect(etatFacturesClient(factures, reglements, [], 0).map((e) => e.numero)).toEqual(['F-3', 'F-2', 'F-1']);
  });

  it('lit la part payée au comptoir sur la vente quand elle n’a pas de bon', () => {
    const [etat] = etatFacturesClient([factures[1]], [], [], 30000);
    expect(etat.paiements).toEqual([{ origine: 'IMMEDIAT', piece: '', date: '2026-02-10', montant: 20000 }]);
  });
});
