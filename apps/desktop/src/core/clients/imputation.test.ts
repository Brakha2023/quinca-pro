import { describe, expect, it } from 'vitest';
import { facturesOuvertes, facturesOuvertesSansVersement, motifImputationsInvalides, repartirVersement, restesDusFactures } from './imputation';

const facture = (id: string, date_vente: string, reste_a_payer: number, statut = 'EN_ATTENTE') => ({ id, numero: `F-${id}`, date_vente, reste_a_payer, statut });

describe('restesDusFactures', () => {
  const f1 = facture('1', '2026-10-01', 30000);
  const f2 = facture('2', '2026-11-01', 20000);

  it('retire de chaque facture ce que les versements lui ont imputé', () => {
    const restes = restesDusFactures([f1, f2], [{ reglement_id: 'r1', vente_id: '2', montant: 15000 }], 35000);
    expect(restes.get('1')).toBe(30000);
    expect(restes.get('2')).toBe(5000);
  });

  it('fait payer les plus anciennes par ce qui a été versé sans désigner de facture', () => {
    // 50 000 à crédit, avance libre de 40 000 : il reste 10 000, sur la plus récente.
    const restes = restesDusFactures([f1, f2], [], 10000);
    expect(restes.get('1')).toBe(0);
    expect(restes.get('2')).toBe(10000);
  });

  it('ne doit rien à un client en avoir, ni sur une facture annulée', () => {
    expect([...restesDusFactures([f1, f2], [], -5000).values()]).toEqual([0, 0]);
    expect(restesDusFactures([facture('3', '2026-12-01', 9000, 'ANNULEE')], [], 9000).get('3')).toBe(0);
  });

  it('garde la dette d’ouverture pour elle : les factures ne reçoivent que leur part à crédit', () => {
    // Solde 80 000 = 30 000 d'ouverture + 50 000 de factures.
    const restes = restesDusFactures([f1, f2], [], 80000);
    expect(restes.get('1')).toBe(30000);
    expect(restes.get('2')).toBe(20000);
  });

  it('liste les factures ouvertes de la plus ancienne à la plus récente', () => {
    expect(facturesOuvertes([f2, f1], [], 50000).map((f) => [f.id, f.reste_du])).toEqual([['1', 30000], ['2', 20000]]);
  });
});

describe('repartirVersement', () => {
  const ouvertes = [
    { id: '2', date_vente: '2026-11-01', reste_du: 20000 },
    { id: '1', date_vente: '2026-10-01', reste_du: 30000 },
  ];

  it('solde la plus ancienne d’abord, puis entame la suivante', () => {
    expect([...repartirVersement(40000, ouvertes)]).toEqual([['1', 30000], ['2', 10000]]);
  });

  it('n’impute pas au-delà des restes : le surplus reste une avance', () => {
    expect([...repartirVersement(80000, ouvertes)]).toEqual([['1', 30000], ['2', 20000]]);
  });

  it('n’impute rien quand le montant est nul', () => {
    expect(repartirVersement(0, ouvertes).size).toBe(0);
  });
});

describe('motifImputationsInvalides', () => {
  const ouvertes = [{ id: '1', numero: 'F-1', reste_du: 30000 }, { id: '2', numero: 'F-2', reste_du: 20000 }];

  it('accepte une répartition dans les restes et dans le versement, lignes à zéro ignorées', () => {
    expect(motifImputationsInvalides(50000, [{ vente_id: '1', montant: 30000 }, { vente_id: '2', montant: 0 }], ouvertes)).toBeNull();
  });

  it('refuse plus que le reste dû d’une facture', () => {
    expect(motifImputationsInvalides(50000, [{ vente_id: '2', montant: 25000 }], ouvertes)).toMatch(/F-2 ne doit plus que 20\s000 F/);
  });

  it('refuse plus que le versement', () => {
    expect(motifImputationsInvalides(40000, [{ vente_id: '1', montant: 30000 }, { vente_id: '2', montant: 20000 }], ouvertes)).toMatch(/plus que le versement/);
  });

  it('refuse une facture qui n’a plus rien à payer, ou choisie deux fois', () => {
    expect(motifImputationsInvalides(10000, [{ vente_id: 'x', montant: 1000 }], ouvertes)).toMatch(/plus rien à payer/);
    expect(motifImputationsInvalides(10000, [{ vente_id: '1', montant: 1000 }, { vente_id: '1', montant: 1000 }], ouvertes)).toMatch(/deux fois/);
  });
});

describe('facturesOuvertesSansVersement', () => {
  it('rouvre la facture que le versement modifié réglait, pour qu’il puisse la régler encore', () => {
    const factures = [{ id: 'v1', numero: 'C01-1', date_vente: '2026-02-01', reste_a_payer: 50000, statut: 'VALIDEE' }];
    const imputations = [{ reglement_id: 'r1', vente_id: 'v1', montant: 50000 }];
    // Compte soldé par r1 : la facture ne doit plus rien…
    expect(facturesOuvertes(factures, imputations, 0)).toEqual([]);
    // …sauf aux yeux de r1 lui-même, qu'on est en train de corriger.
    expect(facturesOuvertesSansVersement(factures, imputations, 0, { id: 'r1', montant: 50000 }))
      .toEqual([expect.objectContaining({ id: 'v1', reste_du: 50000 })]);
  });
});
