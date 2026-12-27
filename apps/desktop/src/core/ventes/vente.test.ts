import { describe, expect, it } from 'vitest';
import { ajouterAuPanier, calculerLigne, calculerTotaux, remiseCommerciale, type LignePanier } from './panier';
import { VenteInvalideError, modeProposable, preparerVente, type Paiement } from './vente';
import type { Client } from '../clients';

const POSTE = { caisse: 'C01', code: 'K7Q' };
const ligne = (over: Partial<LignePanier> = {}): LignePanier => ({
  article_id: 'a', code: 'A', designation: 'Art', unite: 'PIECE', prix_unitaire_ttc: 11800, tva_percent: 18, quantite: 1, remise_percent: 0, ...over,
});
const client = (over: Partial<Client> = {}): Client => ({
  id: 'c', code: 'C', raison_sociale: 'C', mobile: null, email: null, adresse: null, contact: null,
  solde_initial: 0, cumul_factures: 0, cumul_reglements: 0, solde_actuel: 0, plafond_credit: 100000, filiale_id: 'f', est_actif: true,
  groupe: null, civilite: null, numero_compte: null, telephone: null, pays: null, ville: null, numero_rc: null, numero_cc: null, date_effet_solde: null,
  remise_percent: 0, prise_min_jour: 0, prise_max_jour: 0, periode_reglement: null, notes: null, ...over,
});

describe('panier', () => {
  it('calcule une ligne TTC → HT avec remise', () => {
    const l = calculerLigne(ligne({ quantite: 2, remise_percent: 10 }));
    expect(l.prix_unitaire_ht).toBe(10000);
    expect(l.total_ttc).toBe(21240);
    expect(l.total_ht).toBe(18000);
  });

  it('calcule les totaux avec TVA par ligne et remise en francs', () => {
    // 23 600 TTC à 18 % + 1 000 TTC sans TVA, moins 2 460 F de remise.
    const t = calculerTotaux([ligne({ quantite: 2 }), ligne({ article_id: 'b', prix_unitaire_ttc: 1000, tva_percent: 0 })], 2460);
    expect(t.total_brut_ht).toBe(21000);
    expect(t.total_ttc).toBe(22140);
    expect(t.total_net_ht).toBe(18900);
    expect(t.total_tva).toBe(3240);
    // La remise affichée est celle que le client voit : toutes taxes.
    expect(t.total_remise).toBe(2460);
    expect(t.remise_accordee).toBe(2460);
    expect(t.nombre_articles).toBe(3);
  });

  it('ne remise jamais plus que le ticket', () => {
    const t = calculerTotaux([ligne({ prix_unitaire_ttc: 5000 })], 9000);
    expect(t.remise_accordee).toBe(5000);
    expect(t.total_ttc).toBe(0);
    expect(t.total_net_ht).toBe(0);
  });

  it('ignore une remise négative', () => {
    expect(calculerTotaux([ligne({ prix_unitaire_ttc: 5000 })], -3000).total_ttc).toBe(5000);
  });

  it('convertit le taux commercial d’un client en francs', () => {
    const lignes = [ligne({ quantite: 2 })]; // 23 600 TTC
    expect(remiseCommerciale(lignes, 5)).toBe(1180);
    expect(remiseCommerciale(lignes, 0)).toBe(0);
    // Le taux suit le ticket : un article de plus, une remise plus grande.
    expect(remiseCommerciale([...lignes, ligne({ article_id: 'b', prix_unitaire_ttc: 2400, tva_percent: 0 })], 5)).toBe(1300);
  });

  it('arrondit les totaux TTC au franc (pas de centimes en FCFA)', () => {
    const l = calculerLigne(ligne({ prix_unitaire_ttc: 999, remise_percent: 5 }));
    expect(l.total_ttc).toBe(949); // 949,05 sans arrondi
    const t = calculerTotaux([ligne({ prix_unitaire_ttc: 1250 })], 63);
    expect(t.total_ttc).toBe(1187);
    expect(Number.isInteger(t.total_tva + t.total_net_ht)).toBe(true);
    const v = preparerVente({ lignes: [ligne({ prix_unitaire_ttc: 999, remise_percent: 5 })], remise: 0, client: null, livraison: null, notes: '', paiement: { mode_paiement: 'ESPECES', montant_percu: 949 } }, POSTE);
    expect(v).toMatchObject({ monnaie: 0, reste_a_payer: 0, montant_encaisse: 949 });
  });

  it('cumule les quantités d’un même article', () => {
    const p = ajouterAuPanier([ligne()], ligne({ quantite: 3 }));
    expect(p).toHaveLength(1);
    expect(p[0].quantite).toBe(4);
  });
});

describe('preparerVente', () => {
  const base = { lignes: [ligne({ quantite: 2 })], remise: 0, client: null, livraison: null, notes: '' };

  it('espèces : exige le montant remis et rend la monnaie', () => {
    expect(() => preparerVente({ ...base, paiement: { mode_paiement: 'ESPECES', montant_percu: 20000 } }, POSTE)).toThrow(VenteInvalideError);
    const v = preparerVente({ ...base, paiement: { mode_paiement: 'ESPECES', montant_percu: 25000 } }, POSTE, new Date('2026-09-16T10:00:00Z'));
    expect(v).toMatchObject({ monnaie: 1400, montant_encaisse: 23600, reste_a_payer: 0 });
    expect(v.numero).toMatch(/^C01-K7Q-20260916-[A-HJ-NP-Z2-9]{6}$/);
  });

  it('crédit : client obligatoire, dans le plafond', () => {
    expect(() => preparerVente({ ...base, paiement: { mode_paiement: 'CREDIT', montant_percu: 0 } }, POSTE)).toThrow(/client en compte/);
    expect(() => preparerVente({ ...base, client: client({ solde_actuel: 90000 }), paiement: { mode_paiement: 'CREDIT', montant_percu: 0 } }, POSTE)).toThrow(/Plafond/);
    const v = preparerVente({ ...base, client: client(), paiement: { mode_paiement: 'CREDIT', montant_percu: 999 } }, POSTE);
    expect(v).toMatchObject({ montant_percu: 0, montant_encaisse: 0, reste_a_payer: 23600, monnaie: 0 });
  });

  it('mobile money partiel : le reste devient une créance', () => {
    const v = preparerVente({ ...base, client: client(), paiement: { mode_paiement: 'MOBILE_MONEY', montant_percu: 10000 } }, POSTE);
    expect(v).toMatchObject({ montant_encaisse: 10000, reste_a_payer: 13600 });
    expect(() => preparerVente({ ...base, paiement: { mode_paiement: 'MOBILE_MONEY', montant_percu: 30000 } }, POSTE)).toThrow(/dépasse/);
  });

  it('refuse un ticket vide', () => {
    expect(() => preparerVente({ ...base, lignes: [], paiement: { mode_paiement: 'ESPECES', montant_percu: 0 } }, POSTE)).toThrow(/vide/);
  });
});

describe('modes de paiement proposés', () => {
  it('garde un mode encore proposé', () => {
    expect(modeProposable('ESPECES')).toBe('ESPECES');
    expect(modeProposable('MOBILE_MONEY')).toBe('MOBILE_MONEY');
    expect(modeProposable('CREDIT')).toBe('CREDIT');
  });

  // Le chèque n'est plus encaissé au comptoir : un ticket d'avant son retrait
  // ne peut pas être corrigé sous un mode que l'application refuse désormais.
  it('ramène aux espèces un ticket enregistré au chèque', () => {
    expect(modeProposable('CHEQUE')).toBe('ESPECES');
  });

  it('ramène aux espèces une vente sans mode', () => {
    expect(modeProposable(null)).toBe('ESPECES');
    expect(modeProposable(undefined)).toBe('ESPECES');
    expect(modeProposable('')).toBe('ESPECES');
  });

  // L'écran cache le chèque et le type l'interdit ; le domaine doit le refuser
  // aussi, sans quoi une vente au chèque resterait possible par un appel direct
  // au dépôt. La conversion reproduit un appelant non typé : un scénario e2e en
  // `.cjs`, ou un poste resté sur une version d'avant le retrait.
  it('refuse une vente au chèque, et dit quoi faire à la place', () => {
    const auCheque = { mode_paiement: 'CHEQUE', montant_percu: 11800 } as unknown as Paiement;
    expect(() => preparerVente(
      { lignes: [ligne()], remise: 0, client: null, paiement: auCheque, livraison: null, notes: '' },
      POSTE,
    )).toThrow(/ne s'encaisse pas au comptoir.*compte du client/);
  });
});
