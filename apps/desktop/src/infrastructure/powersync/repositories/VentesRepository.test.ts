import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Client } from '../../../core/clients';
import type { LignePanier } from '../../../core/ventes';
import type { VenteAEnregistrer } from '../../../core/ventes';
import { calculerEmpreinte } from '../../auth/empreinteLocale';
import { bancEssai, type BancEssai } from './bancEssai';
import { VentesRepository, type ContexteVente } from './VentesRepository';

/**
 * Le cycle de vie d'un ticket, et l'argent qu'il met en caisse.
 *
 * C'est l'écriture la plus fréquente de l'application et la plus lourde : une
 * seule transaction pour la vente, ses lignes, les sorties de stock, la
 * créance du client, son règlement et la demande de livraison.
 *
 * La règle qui structure tout est contre-intuitive et mérite d'être tenue par
 * des tests plutôt que par la mémoire de celui qui relira : **l'argent n'entre
 * pas en caisse au comptoir.** Le caissier le garde sous la main pendant la
 * journée ; la caisse ne reçoit que ce qui a été arrêté, à la validation.
 * Trois gestes en découlent, et chacun doit défaire exactement ce que le
 * précédent a fait :
 *
 *   * `valider` verse le net du ticket ;
 *   * `remettreEnAttente` le reprend ;
 *   * `annuler` ne reprend que ce qui s'y trouve encore.
 *
 * Le pivot de ces trois gestes est `versementNet`, qui lit la **somme signée**
 * des lignes du journal portant le numéro du ticket. Le journal est en ajout
 * seul : c'est la somme qui dit ce que la caisse détient, jamais la présence
 * d'une ligne. Une catégorie oubliée dans ce calcul ferait **verser deux
 * fois** — d'où les allers-retours vérifiés plus bas.
 */

const FILIALE = 'filiale-1';
const CAISSE = 'caisse-1';
const DEPOT = 'depot-1';
const ARTICLE = 'article-ciment';

const CTX: ContexteVente = {
  filialeId: FILIALE,
  utilisateurId: 'utilisateur-1',
  caisseId: CAISSE,
  caisseCode: 'C01',
  depotId: DEPOT,
};

/** Un sac de ciment à 5 900 TTC (5 000 HT + 18 %), pour des totaux ronds. */
function ligne(modifications: Partial<LignePanier> = {}): LignePanier {
  return {
    article_id: ARTICLE,
    code: 'CIM-50',
    designation: 'Ciment 50 kg',
    unite: 'SAC',
    prix_unitaire_ttc: 5900,
    tva_percent: 18,
    quantite: 10,
    remise_percent: 0,
    ...modifications,
  };
}

function client(modifications: Partial<Client> = {}): Client {
  return {
    id: 'client-1', code: 'CLI-001', raison_sociale: 'Entreprise Kouassi', mobile: null, email: null,
    adresse: null, contact: null, solde_initial: 0, cumul_factures: 0, cumul_reglements: 0,
    solde_actuel: 0, plafond_credit: 1000000, filiale_id: FILIALE, est_actif: true, groupe: null,
    civilite: null, numero_compte: null, telephone: null, pays: null, ville: null, numero_rc: null,
    numero_cc: null, date_effet_solde: null, remise_percent: 0, prise_min_jour: 0, prise_max_jour: 0,
    periode_reglement: null, notes: null,
    ...modifications,
  };
}

function vente(modifications: Partial<VenteAEnregistrer> = {}): VenteAEnregistrer {
  return {
    lignes: [ligne()],
    remise: 0,
    client: null,
    paiement: { mode_paiement: 'ESPECES', montant_percu: 59000 },
    livraison: null,
    notes: '',
    ...modifications,
  };
}

/**
 * Empreinte du code d'annulation, calculée **une seule fois** pour tout le
 * fichier. Trois cent mille itérations PBKDF2 prennent quelques dixièmes de
 * seconde — c'est voulu en production, mais la refaire à chaque test
 * multiplierait la durée de la suite par dix sans rien vérifier de plus.
 */
const CODE_GERANT = 'AB12CD';
let empreinteCode: Promise<string> | null = null;
const empreinteDuCode = () => (empreinteCode ??= calculerEmpreinte(CODE_GERANT));

interface LigneVente {
  id: string;
  numero: string;
  statut: string | null;
  total_ttc: number | null;
  montant_percu: number | null;
  monnaie: number | null;
  reste_a_payer: number | null;
  mode_paiement: string | null;
  client_id: string | null;
  notes: string | null;
}

describe('VentesRepository', () => {
  let banc: BancEssai;
  let depot: VentesRepository;

  const solde = () =>
    banc.ligne<{ solde_actuel: number | null }>('SELECT solde_actuel FROM caisses WHERE id = ?', [CAISSE])?.solde_actuel;

  const quantite = () =>
    banc.ligne<{ quantite: number | null }>('SELECT quantite FROM stocks WHERE article_id = ? AND depot_id = ?', [ARTICLE, DEPOT])
      ?.quantite;

  const journal = () =>
    banc.lignes<{ categorie: string; type: string; montant: number; reference: string; description: string }>(
      'SELECT * FROM mouvements_tresorerie ORDER BY created_at, categorie',
    );

  /** Le net détenu en caisse au titre d'un ticket : la somme signée de ses lignes. */
  const netEnCaisse = (numero: string) =>
    banc.ligne<{ net: number }>(
      `SELECT COALESCE(SUM(CASE WHEN type = 'RECETTE' THEN montant ELSE -montant END), 0) AS net
         FROM mouvements_tresorerie WHERE reference = ?`,
      [numero],
    )!.net;

  beforeEach(() => {
    banc = bancEssai();
    banc.semer('filiales', [{ id: FILIALE, code: 'ABJ', nom: 'Abidjan', est_active: 1 }]);
    banc.semer('depots', [{ id: DEPOT, code: 'PRN', nom: 'Dépôt principal', filiale_id: FILIALE, est_actif: 1 }]);
    banc.semer('caisses', [
      { id: CAISSE, code: 'C01', nom: 'Caisse comptoir', filiale_id: FILIALE, solde_actuel: 0, est_active: 1 },
    ]);
    banc.semer('articles', [
      { id: ARTICLE, code: 'CIM-50', designation: 'Ciment 50 kg', unite: 'SAC', prix_vente: 5900, filiale_id: FILIALE, est_actif: 1 },
    ]);
    banc.semer('articles', [
      { id: 'article-fer', code: 'FER-12', designation: 'Fer 12', unite: 'BARRE', prix_vente: 4000, filiale_id: FILIALE, est_actif: 1 },
    ]);
    banc.semer('stocks', [
      { id: 'stock-1', article_id: ARTICLE, depot_id: DEPOT, filiale_id: FILIALE, quantite: 100, quantite_reservee: 0, quantite_disponible: 100, cout_moyen: 4000 },
      { id: 'stock-2', article_id: 'article-fer', depot_id: DEPOT, filiale_id: FILIALE, quantite: 50, quantite_reservee: 0, quantite_disponible: 50, cout_moyen: 3000 },
    ]);
    depot = new VentesRepository(banc.db);
  });

  afterEach(() => banc.fermer());

  describe('enregistrer — rien n’entre en caisse au comptoir', () => {
    it('crée un ticket en attente, sort la marchandise, et ne touche pas la caisse', async () => {
      const { id, preparee, numeroCourt } = await depot.enregistrer(CTX, vente());

      const v = banc.ligne<LigneVente>('SELECT * FROM ventes WHERE id = ?', [id])!;
      expect(v.statut).toBe('EN_ATTENTE');
      expect(v.total_ttc).toBe(59000);
      expect(v.montant_percu).toBe(59000);
      expect(v.monnaie).toBe(0);
      expect(v.reste_a_payer).toBe(0);
      expect(v.mode_paiement).toBe('ESPECES');
      expect(numeroCourt).toMatch(/^VNT-/);
      expect(preparee.numero).toMatch(/^C01-/);

      // La marchandise, elle, part tout de suite : le client l'emporte.
      expect(quantite()).toBe(90);
      expect(banc.compter('mouvements_stock', "type = 'SORTIE_VENTE'")).toBe(1);

      // **La règle centrale** : l'argent est au comptoir, pas en caisse.
      expect(banc.compter('mouvements_tresorerie')).toBe(0);
      expect(solde()).toBe(0);
    });

    it('rend la monnaie sans la compter comme encaissée', async () => {
      const { id, preparee } = await depot.enregistrer(CTX, {
        ...vente(),
        paiement: { mode_paiement: 'ESPECES', montant_percu: 60000 },
      });

      const v = banc.ligne<LigneVente>('SELECT * FROM ventes WHERE id = ?', [id])!;
      expect(v.montant_percu).toBe(60000);
      expect(v.monnaie).toBe(1000);
      // Ce qui entrera en caisse est le perçu **moins la monnaie rendue** :
      // confondre les deux ferait verser mille francs qui ne sont plus là.
      expect(preparee.montant_encaisse).toBe(59000);
    });

    it('écrit une ligne de vente par article, rattachée au dépôt', async () => {
      const { id } = await depot.enregistrer(CTX, {
        ...vente(),
        lignes: [ligne(), ligne({ article_id: 'article-fer', code: 'FER-12', designation: 'Fer 12', quantite: 5, prix_unitaire_ttc: 4000 })],
        paiement: { mode_paiement: 'ESPECES', montant_percu: 79000 },
      });

      const lignes = banc.lignes<{ code_article: string; quantite: number; depot_id: string; total_ttc: number }>(
        'SELECT * FROM lignes_vente WHERE vente_id = ? ORDER BY code_article',
        [id],
      );
      expect(lignes.map((l) => l.code_article)).toEqual(['CIM-50', 'FER-12']);
      expect(lignes.every((l) => l.depot_id === DEPOT)).toBe(true);
    });

    it('porte la vente au compte du client et enregistre ce qu’il a versé', async () => {
      banc.semer('clients', [
        { id: 'client-1', code: 'CLI-001', raison_sociale: 'Entreprise Kouassi', filiale_id: FILIALE,
          solde_initial: 0, cumul_factures: 0, cumul_reglements: 0, solde_actuel: 0, plafond_credit: 1000000, est_actif: 1 },
      ]);

      const { id } = await depot.enregistrer(CTX, {
        ...vente(),
        client: client(),
        paiement: { mode_paiement: 'MOBILE_MONEY', montant_percu: 20000 },
      });

      const c = banc.ligne<{ cumul_factures: number; cumul_reglements: number; solde_actuel: number }>(
        'SELECT * FROM clients WHERE id = ?',
        ['client-1'],
      )!;
      expect(c.cumul_factures).toBe(59000);
      expect(c.cumul_reglements).toBe(20000);
      // Ce qu'il doit encore : la facture moins ce qu'il a réglé.
      expect(c.solde_actuel).toBe(39000);

      const r = banc.ligne<{ montant: number; type_reglement: string; vente_id: string; reference: string }>(
        'SELECT * FROM reglements_clients',
      )!;
      expect(r.montant).toBe(20000);
      expect(r.vente_id).toBe(id);
      // Le règlement est daté du jour où il paie : sa créance baisse ce jour-là,
      // même si la vente n'entre en caisse qu'à la validation du soir.
      expect(banc.ligne<LigneVente>('SELECT * FROM ventes WHERE id = ?', [id])!.reste_a_payer).toBe(39000);
    });

    it('à crédit, ne perçoit rien et n’écrit aucun règlement', async () => {
      banc.semer('clients', [
        { id: 'client-1', code: 'CLI-001', raison_sociale: 'Entreprise Kouassi', filiale_id: FILIALE,
          solde_initial: 0, cumul_factures: 0, cumul_reglements: 0, solde_actuel: 0, plafond_credit: 1000000, est_actif: 1 },
      ]);

      const { id } = await depot.enregistrer(CTX, {
        ...vente(),
        client: client(),
        paiement: { mode_paiement: 'CREDIT', montant_percu: 0 },
      });

      const v = banc.ligne<LigneVente>('SELECT * FROM ventes WHERE id = ?', [id])!;
      expect(v.montant_percu).toBe(0);
      expect(v.reste_a_payer).toBe(59000);
      expect(banc.compter('reglements_clients')).toBe(0);
      expect(
        banc.ligne<{ solde_actuel: number }>('SELECT solde_actuel FROM clients WHERE id = ?', ['client-1'])?.solde_actuel,
      ).toBe(59000);
    });

    it('n’écrit rien du tout si le stock ne suit pas', async () => {
      // 500 sacs commandés, 100 en dépôt : le refus vient du stock, et il
      // survient **après** l'ouverture de la transaction, une fois le ticket
      // et sa première ligne déjà insérés. C'est donc l'annulation qui protège.
      await expect(
        depot.enregistrer(CTX, {
          ...vente(),
          lignes: [ligne({ quantite: 500 })],
          paiement: { mode_paiement: 'ESPECES', montant_percu: 2950000 },
        }),
      ).rejects.toThrow(/Stock insuffisant/);

      // Le ticket, ses lignes, la sortie de stock : tout ou rien. Un ticket
      // sans sortie de stock ferait vendre une marchandise restée au dépôt.
      expect(banc.compter('ventes')).toBe(0);
      expect(banc.compter('lignes_vente')).toBe(0);
      expect(banc.compter('mouvements_stock')).toBe(0);
      expect(quantite()).toBe(100);
    });

    it('refuse un mode de paiement retiré du comptoir, avant toute écriture', async () => {
      // Le chèque ne s'encaisse plus au comptoir. Le refus est dans le domaine
      // et non seulement à l'écran : une vente s'enregistre aussi par un appel
      // direct au dépôt.
      //
      // Le refus arrive en **promesse rejetée**, et c'est ce qu'on attend d'une
      // méthode qui rend une promesse. Elle levait de façon synchrone tant
      // qu'elle n'était pas `async` — un appelant qui aurait fait `.catch()`
      // sur le retour n'aurait rien vu passer.
      const auCheque = { mode_paiement: 'CHEQUE', montant_percu: 59000 } as unknown as VenteAEnregistrer['paiement'];

      await expect(depot.enregistrer(CTX, { ...vente(), paiement: auCheque })).rejects.toThrow(
        /ne s'encaisse pas au comptoir/,
      );
      expect(banc.compter('ventes')).toBe(0);
    });

    it('refuse un ticket vide et une quantité nulle, sans rien ouvrir', async () => {
      await expect(depot.enregistrer(CTX, { ...vente(), lignes: [] })).rejects.toThrow('Le ticket est vide');
      await expect(depot.enregistrer(CTX, { ...vente(), lignes: [ligne({ quantite: 0 })] })).rejects.toThrow(
        'Quantité invalide sur une ligne',
      );
      expect(banc.compter('ventes')).toBe(0);
    });

    it('crée la demande de livraison dans la même transaction', async () => {
      const { id, numeroLivraison } = await depot.enregistrer(CTX, {
        ...vente(),
        livraison: { adresse_livraison: 'Yopougon, rue 12', date_livraison_prevue: '2026-12-30', chauffeur: 'Bakary', vehicule: 'CI-4521' },
      });

      const l = banc.ligne<{ numero: string; statut: string; vente_id: string; chauffeur: string }>('SELECT * FROM livraisons')!;
      expect(l.numero).toBe(numeroLivraison);
      expect(l.statut).toBe('A_PREPARER');
      expect(l.vente_id).toBe(id);
      expect(l.chauffeur).toBe('Bakary');
    });

    it('facture la proforma reprise, et refuse celle qui l’est déjà', async () => {
      banc.semer('proformas', [
        { id: 'pro-1', numero: 'PRO-1', statut: 'EN_COURS', filiale_id: FILIALE },
        { id: 'pro-2', numero: 'PRO-2', statut: 'FACTUREE', filiale_id: FILIALE },
      ]);

      const { id } = await depot.enregistrer({ ...CTX, proformaId: 'pro-1' }, vente());
      const p = banc.ligne<{ statut: string; vente_id: string }>('SELECT * FROM proformas WHERE id = ?', ['pro-1'])!;
      expect(p.statut).toBe('FACTUREE');
      expect(p.vente_id).toBe(id);

      await expect(depot.enregistrer({ ...CTX, proformaId: 'pro-2' }, vente())).rejects.toThrow(
        'Cette proforma a déjà été facturée ou annulée',
      );
      // La vente refusée n'a laissé ni ticket ni sortie de stock.
      expect(banc.compter('ventes')).toBe(1);
    });
  });

  describe('valider — c’est ici que l’argent entre', () => {
    it('verse le net du ticket et passe la vente validée', async () => {
      const { id, preparee } = await depot.enregistrer(CTX, {
        ...vente(),
        paiement: { mode_paiement: 'ESPECES', montant_percu: 60000 },
      });

      const combien = await depot.valider(CTX, [id]);

      expect(combien).toBe(1);
      expect(banc.ligne<LigneVente>('SELECT * FROM ventes WHERE id = ?', [id])!.statut).toBe('VALIDEE');

      const m = journal();
      expect(m).toHaveLength(1);
      expect(m[0]!.categorie).toBe('VENTE');
      expect(m[0]!.type).toBe('RECETTE');
      // Le perçu moins la monnaie rendue : 60 000 remis, 1 000 rendus.
      expect(m[0]!.montant).toBe(59000);
      // Le numéro du ticket porte la ligne : c'est par lui que `versementNet`
      // retrouvera ce que la caisse détient.
      expect(m[0]!.reference).toBe(preparee.numero);
      expect(m[0]!.description).toBe(`Vente ${preparee.numero}`);
      expect(solde()).toBe(59000);
    });

    it('écrit une ligne par ticket, pour que le journal se lise ticket par ticket', async () => {
      const a = await depot.enregistrer(CTX, vente());
      const b = await depot.enregistrer(CTX, { ...vente(), lignes: [ligne({ quantite: 2 })], paiement: { mode_paiement: 'ESPECES', montant_percu: 11800 } });

      const combien = await depot.valider(CTX, [a.id, b.id]);

      expect(combien).toBe(2);
      expect(journal()).toHaveLength(2);
      expect(solde()).toBe(70800);
      // Une ligne groupée aurait empêché de rouvrir un ticket seul.
      expect(new Set(journal().map((m) => m.reference)).size).toBe(2);
    });

    it('ne verse rien pour une vente entièrement à crédit, mais la valide', async () => {
      banc.semer('clients', [
        { id: 'client-1', code: 'CLI-001', raison_sociale: 'Entreprise Kouassi', filiale_id: FILIALE,
          solde_initial: 0, cumul_factures: 0, cumul_reglements: 0, solde_actuel: 0, plafond_credit: 1000000, est_actif: 1 },
      ]);
      const { id } = await depot.enregistrer(CTX, { ...vente(), client: client(), paiement: { mode_paiement: 'CREDIT', montant_percu: 0 } });

      expect(await depot.valider(CTX, [id])).toBe(1);

      // Rien n'a été encaissé : il n'y a rien à verser. La vente est validée
      // quand même — elle est faite, le client la doit.
      expect(banc.compter('mouvements_tresorerie')).toBe(0);
      expect(banc.ligne<LigneVente>('SELECT * FROM ventes WHERE id = ?', [id])!.statut).toBe('VALIDEE');
    });

    it('rejouée, ne verse pas deux fois', async () => {
      const { id } = await depot.enregistrer(CTX, vente());
      await depot.valider(CTX, [id]);

      const combien = await depot.valider(CTX, [id]);

      // Le statut n'est plus EN_ATTENTE : le ticket est sauté. C'est ce qui
      // rend la validation rejouable — un double clic ne double pas la recette.
      expect(combien).toBe(0);
      expect(journal()).toHaveLength(1);
      expect(solde()).toBe(59000);
    });

    it('ne verse pas une seconde fois ce qui est déjà en caisse', async () => {
      // Le cas des ventes enregistrées **avant** que le versement passe à la
      // validation : elles ont été versées au comptoir et attendent encore
      // leur validation. `versementNet` voit l'argent et s'abstient.
      const { id, preparee } = await depot.enregistrer(CTX, vente());
      banc.semer('mouvements_tresorerie', [
        { id: 'deja-verse', type: 'RECETTE', categorie: 'VENTE', montant: 59000, reference: preparee.numero,
          caisse_id: CAISSE, filiale_id: FILIALE, date_operation: '2026-12-01T08:00:00.000Z' },
      ]);

      expect(await depot.valider(CTX, [id])).toBe(1);

      expect(journal()).toHaveLength(1);
      expect(banc.ligne<LigneVente>('SELECT * FROM ventes WHERE id = ?', [id])!.statut).toBe('VALIDEE');
    });

    it('ne compte que les ventes qu’elle a réellement validées', async () => {
      const { id } = await depot.enregistrer(CTX, vente());

      // Un identifiant inconnu et un ticket déjà validé ne gonflent pas le
      // compte : le message de succès annoncerait un versement imaginaire.
      expect(await depot.valider(CTX, [id, 'vente-fantome'])).toBe(1);
      expect(await depot.valider(CTX, [])).toBe(0);
    });
  });

  describe('remettreEnAttente — l’argent ressort', () => {
    it('reprend en caisse exactement ce que la validation y avait mis', async () => {
      const { id, preparee } = await depot.enregistrer(CTX, vente());
      await depot.valider(CTX, [id]);

      await depot.remettreEnAttente(CTX, id);

      expect(banc.ligne<LigneVente>('SELECT * FROM ventes WHERE id = ?', [id])!.statut).toBe('EN_ATTENTE');
      const m = journal();
      expect(m).toHaveLength(2);
      // La reprise se lit : une recette ne quitte pas la caisse en silence.
      const reprise = m.find((l) => l.categorie === 'REOUVERTURE_VENTE')!;
      expect(reprise.type).toBe('DEPENSE');
      expect(reprise.montant).toBe(59000);
      expect(reprise.description).toContain('reprise du versement');
      // Ce qui compte : la caisse est revenue à son état d'avant.
      expect(solde()).toBe(0);
      expect(netEnCaisse(preparee.numero)).toBe(0);
    });

    it('revalidée après réouverture, verse à nouveau — une fois, pas deux', async () => {
      // L'aller-retour complet : c'est lui qui prouve que `versementNet`
      // raisonne bien sur la somme signée. Si la catégorie de réouverture
      // était oubliée du calcul, la caisse garderait un net positif et la
      // revalidation ne verserait rien : le ticket serait validé sans argent.
      const { id, preparee } = await depot.enregistrer(CTX, vente());
      await depot.valider(CTX, [id]);
      await depot.remettreEnAttente(CTX, id);

      await depot.valider(CTX, [id]);

      expect(journal()).toHaveLength(3);
      expect(netEnCaisse(preparee.numero)).toBe(59000);
      expect(solde()).toBe(59000);
    });

    it('ne reprend rien quand il n’y avait rien en caisse', async () => {
      banc.semer('clients', [
        { id: 'client-1', code: 'CLI-001', raison_sociale: 'Kouassi', filiale_id: FILIALE,
          solde_initial: 0, cumul_factures: 0, cumul_reglements: 0, solde_actuel: 0, plafond_credit: 1000000, est_actif: 1 },
      ]);
      const { id } = await depot.enregistrer(CTX, { ...vente(), client: client(), paiement: { mode_paiement: 'CREDIT', montant_percu: 0 } });
      await depot.valider(CTX, [id]);

      await depot.remettreEnAttente(CTX, id);

      expect(banc.compter('mouvements_tresorerie')).toBe(0);
      expect(solde()).toBe(0);
    });

    it('refuse de rouvrir une vente en attente', async () => {
      const { id } = await depot.enregistrer(CTX, vente());

      await expect(depot.remettreEnAttente(CTX, id)).rejects.toThrow('Seule une vente validée se remet en attente.');
    });

    it('refuse de rouvrir une vente annulée, et dit quoi faire', async () => {
      const { id } = await depot.enregistrer(CTX, vente());
      banc.semer('parametres_filiale', [
        { id: 'fiche-1', filiale_id: FILIALE, nom_commercial: 'QCF', code_annulation: await empreinteDuCode() },
      ]);
      await depot.annuler({ filialeId: FILIALE, utilisateurId: 'u1' }, id, 'erreur de saisie', CODE_GERANT);

      // Sa marchandise est rentrée et son encaissement contre-passé : la
      // remettre en attente rouvrirait un ticket vidé de sa substance.
      await expect(depot.remettreEnAttente(CTX, id)).rejects.toThrow(/Refaites le ticket/);
    });
  });

  describe('annuler — le geste le plus lourd du comptoir', () => {
    const GERANT = { filialeId: FILIALE, utilisateurId: 'utilisateur-1' };

    beforeEach(async () => {
      banc.semer('parametres_filiale', [
        { id: 'fiche-1', filiale_id: FILIALE, nom_commercial: 'QCF', code_annulation: await empreinteDuCode() },
      ]);
    });

    it('exige le code du gérant, dans le dépôt et pas seulement à l’écran', async () => {
      const { id } = await depot.enregistrer(CTX, vente());

      await expect(depot.annuler(GERANT, id, 'erreur', 'MAUVAIS')).rejects.toThrow(
        "Code d'annulation incorrect. Demandez-le au gérant de la filiale.",
      );
      // Aucun appelant ne doit pouvoir s'en passer : rien n'a bougé.
      expect(banc.ligne<LigneVente>('SELECT * FROM ventes WHERE id = ?', [id])!.statut).toBe('EN_ATTENTE');
      expect(quantite()).toBe(90);
    });

    it('accepte le code quelle que soit sa mise en forme', async () => {
      const { id } = await depot.enregistrer(CTX, vente());

      // Le gérant le dicte à l'oral : « ab 12-cd » doit passer.
      await expect(depot.annuler(GERANT, id, 'erreur', 'ab 12-cd')).resolves.toBeUndefined();
    });

    it('refuse l’annulation quand la filiale n’a pas de code', async () => {
      banc.semer('parametres_filiale', [{ id: 'fiche-2', filiale_id: 'filiale-2', nom_commercial: 'Sans code' }]);
      const { id } = await depot.enregistrer({ ...CTX, filialeId: 'filiale-2' }, vente());

      await expect(depot.annuler({ filialeId: 'filiale-2', utilisateurId: 'u1' }, id, 'erreur', CODE_GERANT)).rejects.toThrow(
        /Aucun code d'annulation n'est défini/,
      );
    });

    it('fait rentrer la marchandise et défait le compte du client', async () => {
      banc.semer('clients', [
        { id: 'client-1', code: 'CLI-001', raison_sociale: 'Kouassi', filiale_id: FILIALE,
          solde_initial: 0, cumul_factures: 0, cumul_reglements: 0, solde_actuel: 0, plafond_credit: 1000000, est_actif: 1 },
      ]);
      const { id } = await depot.enregistrer(CTX, {
        ...vente(), client: client(), paiement: { mode_paiement: 'MOBILE_MONEY', montant_percu: 20000 },
      });

      await depot.annuler(GERANT, id, 'client revenu sur sa commande', CODE_GERANT);

      expect(quantite()).toBe(100);
      // Un mouvement inverse, et non une suppression : les cumuls du serveur
      // ne se calculent qu'à partir des insertions dans les journaux. Effacer
      // laisserait le serveur sur l'ancien solde pour toujours.
      expect(banc.compter('mouvements_stock', "type = 'RETOUR_CLIENT'")).toBe(1);

      const c = banc.ligne<{ cumul_factures: number; cumul_reglements: number; solde_actuel: number }>(
        'SELECT * FROM clients WHERE id = ?', ['client-1'],
      )!;
      expect(c.cumul_factures).toBe(0);
      expect(c.cumul_reglements).toBe(0);
      expect(c.solde_actuel).toBe(0);
    });

    it('ne touche pas la caisse pour une vente en attente', async () => {
      const { id } = await depot.enregistrer(CTX, vente());

      await depot.annuler(GERANT, id, 'erreur de saisie', CODE_GERANT);

      // Une vente en attente n'a rien versé : il n'y a rien à contre-passer.
      expect(banc.compter('mouvements_tresorerie')).toBe(0);
      expect(solde()).toBe(0);
    });

    it('contre-passe ce qui est en caisse quand il y en a', async () => {
      const { id, preparee } = await depot.enregistrer(CTX, vente());
      banc.semer('mouvements_tresorerie', [
        { id: 'verse-au-comptoir', type: 'RECETTE', categorie: 'VENTE', montant: 59000, reference: preparee.numero,
          caisse_id: CAISSE, filiale_id: FILIALE, date_operation: '2026-12-01T08:00:00.000Z' },
      ]);
      // Le solde reflète ce versement d'avant.
      banc.lignes('UPDATE caisses SET solde_actuel = 59000 WHERE id = ?', [CAISSE]);

      await depot.annuler(GERANT, id, 'erreur', CODE_GERANT);

      const contre = journal().find((m) => m.categorie === 'ANNULATION_VENTE')!;
      expect(contre.type).toBe('DEPENSE');
      expect(contre.montant).toBe(59000);
      expect(netEnCaisse(preparee.numero)).toBe(0);
      expect(solde()).toBe(0);
    });

    it('garde le motif dans les notes, sans effacer celles d’origine', async () => {
      const { id } = await depot.enregistrer(CTX, { ...vente(), notes: 'Livraison à prévoir' });

      await depot.annuler(GERANT, id, 'doublon de ticket', CODE_GERANT);

      const v = banc.ligne<LigneVente>('SELECT * FROM ventes WHERE id = ?', [id])!;
      expect(v.statut).toBe('ANNULEE');
      expect(v.notes).toBe('Livraison à prévoir · Annulée : doublon de ticket');
    });

    it('annule la livraison qui n’est pas encore partie, et respecte celle qui l’est', async () => {
      const a = await depot.enregistrer(CTX, {
        ...vente(),
        livraison: { adresse_livraison: 'Yopougon', date_livraison_prevue: '2026-12-30', chauffeur: '', vehicule: '' },
      });
      const b = await depot.enregistrer(CTX, {
        ...vente(),
        lignes: [ligne({ quantite: 1 })],
        paiement: { mode_paiement: 'ESPECES', montant_percu: 5900 },
        livraison: { adresse_livraison: 'Cocody', date_livraison_prevue: '2026-12-30', chauffeur: '', vehicule: '' },
      });
      banc.lignes("UPDATE livraisons SET statut = 'LIVREE' WHERE vente_id = ?", [b.id]);

      await depot.annuler(GERANT, a.id, 'erreur', CODE_GERANT);
      await depot.annuler(GERANT, b.id, 'erreur', CODE_GERANT);

      expect(banc.ligne<{ statut: string }>('SELECT statut FROM livraisons WHERE vente_id = ?', [a.id])?.statut).toBe('ANNULEE');
      // La marchandise est partie : le bon reste « livrée », c'est un fait.
      expect(banc.ligne<{ statut: string }>('SELECT statut FROM livraisons WHERE vente_id = ?', [b.id])?.statut).toBe('LIVREE');
    });

    it('refuse d’annuler une vente validée', async () => {
      const { id } = await depot.enregistrer(CTX, vente());
      await depot.valider(CTX, [id]);

      // Il faut d'abord la remettre en attente : c'est ce geste-là qui sort
      // l'argent de la caisse, et il doit se voir au journal.
      await expect(depot.annuler(GERANT, id, 'erreur', CODE_GERANT)).rejects.toThrow(
        'Seule une vente en attente peut être annulée',
      );
      expect(solde()).toBe(59000);
    });

    it('refuse d’annuler deux fois', async () => {
      const { id } = await depot.enregistrer(CTX, vente());
      await depot.annuler(GERANT, id, 'erreur', CODE_GERANT);

      await expect(depot.annuler(GERANT, id, 'encore', CODE_GERANT)).rejects.toThrow(
        'Seule une vente en attente peut être annulée',
      );
      // Sinon la marchandise rentrerait deux fois au dépôt.
      expect(quantite()).toBe(100);
      expect(banc.compter('mouvements_stock', "type = 'RETOUR_CLIENT'")).toBe(1);
    });
  });
});
