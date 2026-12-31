import { describe, expect, it } from 'vitest';
import { etatFacturesFournisseur } from './etatFactures';

describe('etatFacturesFournisseur', () => {
  const commandes = [
    { id: 'c1', numero: 'ACH-1', date_commande: '2026-01-05', date_reception: '2026-01-05', total_recu_ttc: 100000, montant_paye: 100000 },
    { id: 'c2', numero: 'BC-2', date_commande: '2026-02-01', date_reception: '2026-02-10', total_recu_ttc: 40000, montant_paye: 0 },
    { id: 'c3', numero: 'ACH-3', date_commande: '2026-03-01', date_reception: '2026-03-01', total_recu_ttc: 60000, montant_paye: 10000 },
    // Bon pas encore livré : ce n'est pas une facture.
    { id: 'c4', numero: 'BC-4', date_commande: '2026-03-05', date_reception: null, total_recu_ttc: 0, montant_paye: 0 },
  ];
  const reglements = [
    { numero: 'RGF-1', date_reglement: '2026-01-06', montant: 100000, commande_id: 'c1' },
    { numero: 'RGF-2', date_reglement: '2026-03-02', montant: 10000, commande_id: 'c3' },
    { numero: 'RGF-3', date_reglement: '2026-03-03', montant: 40000, commande_id: null },
  ];

  it('suit les règlements désignés, puis les acomptes sur les plus anciennes', () => {
    // Dette : 200 000 reçus − 150 000 payés = 50 000, portée par ACH-3.
    const etats = etatFacturesFournisseur(commandes, reglements, 50000);
    expect(etats.map((e) => e.numero)).toEqual(['ACH-3', 'BC-2', 'ACH-1']);
    expect(etats[0]).toMatchObject({ statut: 'PARTIELLE', regle: 10000, reste_du: 50000 });
    expect(etats[1]).toMatchObject({ statut: 'REGLEE', paiements: [{ origine: 'COMPTE', montant: 40000 }] });
    expect(etats[2]).toMatchObject({ statut: 'REGLEE', paiements: [{ origine: 'VERSEMENT', piece: 'RGF-1', montant: 100000 }] });
  });

  it('date la facture du jour de la réception', () => {
    expect(etatFacturesFournisseur(commandes, [], 0).find((e) => e.id === 'c2')?.date).toBe('2026-02-10');
  });
});
