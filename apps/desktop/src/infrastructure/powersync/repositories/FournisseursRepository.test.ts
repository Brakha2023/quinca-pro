import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ReglementFournisseurForm } from '../../../core/fournisseurs';
import { bancEssai, type BancEssai } from './bancEssai';
import { FournisseursRepository, type ContexteFournisseur } from './FournisseursRepository';

/**
 * Le règlement d'un fournisseur corrigé ou annulé.
 *
 * Trois choses bougent ensemble, et doivent bouger d'autant : la dette du
 * fournisseur, le payé du bon que le règlement désigne, la caisse d'où
 * l'argent est sorti. La pièce, elle, ne disparaît jamais : elle garde son
 * numéro, et l'annulation la marque au lieu de l'effacer.
 */

const FILIALE = 'filiale-1';
const CAISSE = 'caisse-1';
const FOURNISSEUR = 'fournisseur-1';

const CTX: ContexteFournisseur = { filialeId: FILIALE, utilisateurId: 'utilisateur-1' };

function reglement(modifications: Partial<ReglementFournisseurForm> = {}): ReglementFournisseurForm {
  return { montant: 100000, type_reglement: 'ESPECES', caisse_id: CAISSE, reference: '', commande_id: '', ...modifications };
}

describe('FournisseursRepository — règlement corrigé ou annulé', () => {
  let banc: BancEssai;
  let depot: FournisseursRepository;

  const dette = () => banc.ligne<{ cumul_reglements: number; solde_actuel: number }>(
    'SELECT cumul_reglements, solde_actuel FROM fournisseurs WHERE id = ?', [FOURNISSEUR])!;
  const bon = (id: string) => banc.ligne<{ montant_paye: number; reste_a_payer: number }>(
    'SELECT montant_paye, reste_a_payer FROM commandes_fournisseurs WHERE id = ?', [id])!;
  const pieces = () => banc.lignes<{ id: string; numero: string; montant: number; commande_id: string | null; modifie_le: string | null;
    annule_le: string | null; annule_par: string | null; motif_annulation: string | null }>('SELECT * FROM reglements_fournisseurs');
  const journal = () => banc.lignes<{ type: string; categorie: string; montant: number; reference: string; description: string }>(
    'SELECT * FROM mouvements_tresorerie ORDER BY created_at, rowid');
  const solde = () => banc.ligne<{ solde_actuel: number }>('SELECT solde_actuel FROM caisses WHERE id = ?', [CAISSE])!.solde_actuel;

  beforeEach(() => {
    banc = bancEssai();
    banc.semer('filiales', [{ id: FILIALE, code: 'ABJ', nom: 'Abidjan', est_active: 1 }]);
    banc.semer('caisses', [{ id: CAISSE, code: 'C01', nom: 'Caisse comptoir', filiale_id: FILIALE, solde_actuel: 500000, est_active: 1 }]);
    // On doit 300 000 au fournisseur : deux bons reçus.
    banc.semer('fournisseurs', [
      { id: FOURNISSEUR, code: 'FRS-001', raison_sociale: 'Ciments du Sud', filiale_id: FILIALE, est_actif: 1,
        solde_initial: 0, cumul_factures: 300000, cumul_reglements: 0, solde_actuel: 300000 },
    ]);
    banc.semer('commandes_fournisseurs', [
      { id: 'bon-1', numero: 'BC-1', fournisseur_id: FOURNISSEUR, filiale_id: FILIALE, statut: 'RECUE', total_ttc: 200000, total_recu_ttc: 200000, montant_paye: 0, reste_a_payer: 200000 },
      { id: 'bon-2', numero: 'BC-2', fournisseur_id: FOURNISSEUR, filiale_id: FILIALE, statut: 'RECUE', total_ttc: 100000, total_recu_ttc: 100000, montant_paye: 0, reste_a_payer: 100000 },
    ]);
    depot = new FournisseursRepository(banc.db);
  });

  afterEach(() => banc.fermer());

  it('modifie le montant sous le même numéro : dette, payé du bon et caisse bougent de l’écart', async () => {
    const numero = await depot.enregistrerReglement(CTX, FOURNISSEUR, reglement({ montant: 200000, commande_id: 'bon-1' }));
    expect(bon('bon-1')).toEqual({ montant_paye: 200000, reste_a_payer: 0 });

    expect(await depot.modifierReglement(CTX, pieces()[0]!.id, reglement({ montant: 150000, commande_id: 'bon-1' }))).toBe(numero);

    expect(pieces()).toMatchObject([{ numero, montant: 150000, annule_le: null }]);
    expect(pieces()[0]!.modifie_le).not.toBeNull();
    expect(dette()).toEqual({ cumul_reglements: 150000, solde_actuel: 150000 });
    expect(bon('bon-1')).toEqual({ montant_paye: 150000, reste_a_payer: 50000 });
    // Payé 50 000 de trop : ils reviennent en caisse.
    expect(journal().map((m) => [m.type, m.categorie, m.montant, m.reference])).toEqual([
      ['DEPENSE', 'REGLEMENT_FOURNISSEUR', 200000, numero],
      ['RECETTE', 'CORRECTION_REGLEMENT_FOURNISSEUR', 50000, numero],
    ]);
    expect(solde()).toBe(350000);
  });

  it('change de bon : l’ancien redevient dû, le nouveau est payé', async () => {
    await depot.enregistrerReglement(CTX, FOURNISSEUR, reglement({ montant: 100000, commande_id: 'bon-1' }));

    await depot.modifierReglement(CTX, pieces()[0]!.id, reglement({ montant: 100000, commande_id: 'bon-2' }));

    expect(bon('bon-1')).toEqual({ montant_paye: 0, reste_a_payer: 200000 });
    expect(bon('bon-2')).toEqual({ montant_paye: 100000, reste_a_payer: 0 });
    expect(dette().solde_actuel).toBe(200000);
    // Ni le montant ni la caisse n'ont changé : la caisse ne bouge pas.
    expect(journal()).toHaveLength(1);
  });

  it('annule : la pièce reste, motivée ; la dette remonte, le bon redevient dû, l’argent revient en caisse', async () => {
    const numero = await depot.enregistrerReglement(CTX, FOURNISSEUR, reglement({ montant: 200000, commande_id: 'bon-1' }));

    expect(await depot.annulerReglement({ ...CTX, utilisateurId: 'gerant-1' }, pieces()[0]!.id, 'Chèque rejeté')).toBe(numero);

    expect(pieces()).toMatchObject([{ numero, montant: 200000, commande_id: 'bon-1', annule_par: 'gerant-1', motif_annulation: 'Chèque rejeté' }]);
    expect(dette()).toEqual({ cumul_reglements: 0, solde_actuel: 300000 });
    expect(bon('bon-1')).toEqual({ montant_paye: 0, reste_a_payer: 200000 });
    expect(journal().map((m) => [m.type, m.categorie, m.montant])).toEqual([
      ['DEPENSE', 'REGLEMENT_FOURNISSEUR', 200000],
      ['RECETTE', 'ANNULATION_REGLEMENT_FOURNISSEUR', 200000],
    ]);
    expect(journal()[1]!.description).toBe(`Annulation du règlement ${numero} : Chèque rejeté — Ciments du Sud`);
    expect(solde()).toBe(500000);
  });

  it('une annulation se motive, et elle est définitive', async () => {
    await depot.enregistrerReglement(CTX, FOURNISSEUR, reglement());
    const id = pieces()[0]!.id;

    await expect(depot.annulerReglement(CTX, id, '')).rejects.toThrow(/Dites pourquoi/);
    await depot.annulerReglement(CTX, id, 'Doublon');
    await expect(depot.modifierReglement(CTX, id, reglement({ montant: 1 }))).rejects.toThrow(/est annulé : il ne se modifie plus/);
    await expect(depot.annulerReglement(CTX, id, 'Encore')).rejects.toThrow(/est annulé/);
    expect(dette().solde_actuel).toBe(300000);
    expect(journal()).toHaveLength(2);
  });
});
