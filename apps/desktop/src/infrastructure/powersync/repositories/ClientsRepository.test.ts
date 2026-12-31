import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ReglementForm } from '../../../core/clients';
import { bancEssai, type BancEssai } from './bancEssai';
import { ClientsRepository, type ContexteReglement } from './ClientsRepository';

/**
 * Le compte d'un client : ce qu'il doit, ce qu'il a réglé.
 *
 * Le solde d'un client n'est pas une colonne qu'on écrit, c'est une
 * **soustraction tenue à jour** : solde initial + cumul des factures − cumul
 * des règlements. Les trois termes vivent dans la même ligne, et c'est ce qui
 * rend l'erreur silencieuse : écrire le solde sans bouger le cumul, ou
 * l'inverse, donne une ligne qui se contredit elle-même. Plus rien ne la
 * redresse ensuite — le serveur recalcule à partir des mêmes cumuls.
 *
 * C'est aussi ici que vit l'écart `sansProjection`, le seul endroit de
 * l'application où le poste et le serveur ne disent pas la même chose du solde
 * d'une caisse. Les tests le **figent tel qu'il est** : le jour où il se
 * corrige, ils tombent, et c'est ainsi qu'on saura que la décision a été prise
 * plutôt que subie.
 */

const FILIALE = 'filiale-1';
const CAISSE = 'caisse-1';
const CLIENT = 'client-1';

const CTX: ContexteReglement = { filialeId: FILIALE, utilisateurId: 'utilisateur-1' };

function reglement(modifications: Partial<ReglementForm> = {}): ReglementForm {
  return {
    montant: 50000,
    type_reglement: 'ESPECES',
    caisse_id: CAISSE,
    reference: '',
    date_reglement: '',
    ...modifications,
  };
}

interface CompteClient {
  solde_initial: number | null;
  cumul_factures: number | null;
  cumul_reglements: number | null;
  solde_actuel: number | null;
}

describe('ClientsRepository', () => {
  let banc: BancEssai;
  let depot: ClientsRepository;

  const compte = () => banc.ligne<CompteClient>('SELECT * FROM clients WHERE id = ?', [CLIENT])!;

  const solde = () =>
    banc.ligne<{ solde_actuel: number | null }>('SELECT solde_actuel FROM caisses WHERE id = ?', [CAISSE])?.solde_actuel;

  beforeEach(() => {
    banc = bancEssai();
    banc.semer('filiales', [{ id: FILIALE, code: 'ABJ', nom: 'Abidjan', est_active: 1 }]);
    banc.semer('caisses', [
      { id: CAISSE, code: 'C01', nom: 'Caisse comptoir', filiale_id: FILIALE, solde_actuel: 100000, est_active: 1 },
    ]);
    banc.semer('clients', [
      { id: CLIENT, code: 'CLI-001', raison_sociale: 'Entreprise Kouassi', filiale_id: FILIALE, est_actif: 1,
        solde_initial: 0, cumul_factures: 200000, cumul_reglements: 0, solde_actuel: 200000, plafond_credit: 500000 },
    ]);
    depot = new ClientsRepository(banc.db);
  });

  afterEach(() => banc.fermer());

  describe('enregistrerReglement', () => {
    it('écrit la pièce, baisse la créance et fait entrer l’argent', async () => {
      const numero = await depot.enregistrerReglement(CTX, CLIENT, reglement());

      expect(numero).toMatch(/^REG-/);
      const r = banc.ligne<{ numero: string; montant: number; type_reglement: string; client_id: string; vente_id: string | null; caisse_id: string; filiale_id: string }>(
        'SELECT * FROM reglements_clients',
      )!;
      expect(r.numero).toBe(numero);
      expect(r.montant).toBe(50000);
      expect(r.type_reglement).toBe('ESPECES');
      expect(r.client_id).toBe(CLIENT);
      // Un règlement libre ne se rattache à aucune vente : il solde le compte,
      // pas une facture précise.
      expect(r.vente_id).toBeNull();

      const c = compte();
      expect(c.cumul_reglements).toBe(50000);
      // Le solde suit la soustraction, il ne s'écrit pas à part : 0 + 200 000 − 50 000.
      expect(c.solde_actuel).toBe(150000);
      // Le cumul des factures n'a aucune raison de bouger.
      expect(c.cumul_factures).toBe(200000);

      const m = banc.ligne<{ categorie: string; type: string; montant: number; description: string; reference: string }>(
        'SELECT * FROM mouvements_tresorerie',
      )!;
      expect(m.categorie).toBe('REGLEMENT_CLIENT');
      expect(m.type).toBe('RECETTE');
      expect(m.description).toBe('Règlement client Entreprise Kouassi');
      // La pièce de règlement porte la ligne : c'est par son numéro qu'on
      // rapproche le journal de caisse et le compte du client.
      expect(m.reference).toBe(numero);
      expect(solde()).toBe(150000);
    });

    it('cumule les règlements successifs sans jamais les écraser', async () => {
      await depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 50000 }));
      await depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 30000 }));

      const c = compte();
      expect(c.cumul_reglements).toBe(80000);
      expect(c.solde_actuel).toBe(120000);
      expect(banc.compter('reglements_clients')).toBe(2);
    });

    it('accepte un acompte qui dépasse la créance, et le met en avoir', async () => {
      await depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 250000 }));

      // Un solde négatif est un avoir : le client a versé plus qu'il ne devait.
      // Le refuser empêcherait d'encaisser un acompte avant commande.
      expect(compte().solde_actuel).toBe(-50000);
    });

    it('tient compte du solde initial, qui est de l’histoire d’avant', async () => {
      banc.semer('clients', [
        { id: 'client-repris', code: 'CLI-002', raison_sociale: 'Ancien compte', filiale_id: FILIALE, est_actif: 1,
          solde_initial: 300000, cumul_factures: 0, cumul_reglements: 0, solde_actuel: 300000, plafond_credit: 0 },
      ]);

      await depot.enregistrerReglement(CTX, 'client-repris', reglement({ montant: 100000 }));

      // Le solide initial est la créance reprise à l'ouverture du compte : elle
      // n'a pas de facture dans l'application, et doit rester dans le calcul.
      expect(
        banc.ligne<CompteClient>('SELECT * FROM clients WHERE id = ?', ['client-repris'])!.solde_actuel,
      ).toBe(200000);
    });

    it('rattache le règlement à la vente quand il en solde une', async () => {
      banc.semer('ventes', [{ id: 'vente-1', numero: 'C01-AAA-1', filiale_id: FILIALE, statut: 'EN_ATTENTE', total_ttc: 59000 }]);

      await depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 59000 }), 'vente-1');

      expect(banc.ligne<{ vente_id: string }>('SELECT vente_id FROM reglements_clients')?.vente_id).toBe('vente-1');
    });

    describe('versement imputé sur des factures', () => {
      // Le client doit 200 000 : deux factures à crédit, l'ouverture à zéro.
      beforeEach(() => {
        banc.semer('ventes', [
          { id: 'v-ancienne', numero: 'F-ANC', client_id: CLIENT, filiale_id: FILIALE, statut: 'EN_ATTENTE', date_vente: '2026-10-01T09:00:00.000Z', total_ttc: 120000, reste_a_payer: 120000 },
          { id: 'v-recente', numero: 'F-REC', client_id: CLIENT, filiale_id: FILIALE, statut: 'EN_ATTENTE', date_vente: '2026-11-01T09:00:00.000Z', total_ttc: 80000, reste_a_payer: 80000 },
        ]);
      });
      const imputations = () => banc.lignes<{ vente_id: string; montant: number; client_id: string; filiale_id: string; reglement_id: string }>(
        'SELECT * FROM imputations_reglements_clients ORDER BY montant DESC');

      it('écrit une imputation par facture, rattachée au versement, sans toucher la part à crédit des ventes', async () => {
        await depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 150000 }), null, [
          { vente_id: 'v-ancienne', montant: 120000 }, { vente_id: 'v-recente', montant: 30000 },
        ]);

        const reglementId = banc.ligne<{ id: string }>('SELECT id FROM reglements_clients')!.id;
        expect(imputations()).toMatchObject([
          { vente_id: 'v-ancienne', montant: 120000, client_id: CLIENT, filiale_id: FILIALE, reglement_id: reglementId },
          { vente_id: 'v-recente', montant: 30000, reglement_id: reglementId },
        ]);
        expect(banc.lignes<{ reste_a_payer: number }>('SELECT reste_a_payer FROM ventes ORDER BY date_vente').map((v) => v.reste_a_payer)).toEqual([120000, 80000]);
        expect(compte().solde_actuel).toBe(50000);
      });

      it('ignore les factures décochées (montant nul)', async () => {
        await depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 80000 }), null, [
          { vente_id: 'v-ancienne', montant: 0 }, { vente_id: 'v-recente', montant: 80000 },
        ]);
        expect(imputations().map((i) => i.vente_id)).toEqual(['v-recente']);
      });

      it('refuse, sans rien écrire, une imputation au-delà du reste dû', async () => {
        await depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 50000 }), null, [{ vente_id: 'v-recente', montant: 50000 }]);

        // F-REC ne doit plus que 30 000.
        await expect(depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 40000 }), null, [{ vente_id: 'v-recente', montant: 40000 }]))
          .rejects.toThrow(/F-REC ne doit plus que 30\s000 F/);
        expect(banc.lignes('SELECT id FROM reglements_clients')).toHaveLength(1);
        expect(imputations()).toHaveLength(1);
        expect(compte().solde_actuel).toBe(150000);
      });

      it('refuse des imputations qui dépassent le versement', async () => {
        await expect(depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 10000 }), null, [{ vente_id: 'v-ancienne', montant: 20000 }]))
          .rejects.toThrow(/plus que le versement/);
        expect(banc.lignes('SELECT id FROM reglements_clients')).toHaveLength(0);
      });
    });

    it('date le règlement du jour choisi, pas de celui de la saisie', async () => {
      await depot.enregistrerReglement(CTX, CLIENT, reglement({ date_reglement: '2026-12-01' }));

      // Un règlement reçu la semaine dernière et saisi aujourd'hui doit figurer
      // à sa date : c'est elle qui décide du relevé où il apparaît.
      expect(banc.ligne<{ date_reglement: string }>('SELECT date_reglement FROM reglements_clients')?.date_reglement)
        .toMatch(/^2026-12-01T/);
    });

    it('garde la référence du chèque ou du bordereau', async () => {
      await depot.enregistrerReglement(CTX, CLIENT, reglement({ type_reglement: 'CHEQUE', reference: 'CHQ-884512' }));

      expect(banc.ligne<{ reference: string }>('SELECT reference FROM reglements_clients')?.reference).toBe('CHQ-884512');
    });

    it('n’écrit rien si le client est introuvable', async () => {
      await expect(depot.enregistrerReglement(CTX, 'client-fantome', reglement())).rejects.toThrow('Result set is empty');

      expect(banc.compter('reglements_clients')).toBe(0);
      expect(banc.compter('mouvements_tresorerie')).toBe(0);
      expect(solde()).toBe(100000);
    });

    it('ne touche pas au compte d’un autre client', async () => {
      banc.semer('clients', [
        { id: 'client-2', code: 'CLI-002', raison_sociale: 'Voisin', filiale_id: FILIALE, est_actif: 1,
          solde_initial: 0, cumul_factures: 80000, cumul_reglements: 0, solde_actuel: 80000, plafond_credit: 0 },
      ]);

      await depot.enregistrerReglement(CTX, CLIENT, reglement());

      expect(banc.ligne<CompteClient>('SELECT * FROM clients WHERE id = ?', ['client-2'])!.solde_actuel).toBe(80000);
    });
  });

  describe('modifier ou annuler un versement', () => {
    // Le client doit 200 000 : deux factures à crédit. La caisse part de 100 000.
    beforeEach(() => {
      banc.semer('caisses', [{ id: 'caisse-2', code: 'C02', nom: 'Caisse annexe', filiale_id: FILIALE, solde_actuel: 0, est_active: 1 }]);
      banc.semer('ventes', [
        { id: 'v-ancienne', numero: 'F-ANC', client_id: CLIENT, filiale_id: FILIALE, statut: 'VALIDEE', date_vente: '2026-10-01T09:00:00.000Z', total_ttc: 120000, reste_a_payer: 120000 },
        { id: 'v-recente', numero: 'F-REC', client_id: CLIENT, filiale_id: FILIALE, statut: 'VALIDEE', date_vente: '2026-11-01T09:00:00.000Z', total_ttc: 80000, reste_a_payer: 80000 },
      ]);
    });
    const versement = () => banc.ligne<{ id: string; numero: string; montant: number; type_reglement: string; caisse_id: string; reference: string | null;
      date_reglement: string; modifie_le: string | null; modifie_par: string | null; annule_le: string | null; annule_par: string | null; motif_annulation: string | null }>(
      'SELECT * FROM reglements_clients')!;
    const journal = () => banc.lignes<{ type: string; categorie: string; montant: number; caisse_id: string; reference: string; description: string }>(
      'SELECT * FROM mouvements_tresorerie ORDER BY created_at, rowid');
    const imputations = () => banc.lignes<{ vente_id: string; montant: number }>('SELECT vente_id, montant FROM imputations_reglements_clients ORDER BY montant DESC');
    const soldeDe = (id: string) => banc.ligne<{ solde_actuel: number }>('SELECT solde_actuel FROM caisses WHERE id = ?', [id])!.solde_actuel;

    it('modifie le montant sous le même numéro : le compte et la caisse bougent de l’écart', async () => {
      const numero = await depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 50000, date_reglement: '2026-12-20' }));
      const id = versement().id;

      expect(await depot.modifierReglement({ ...CTX, utilisateurId: 'gerant-1' }, id, reglement({ montant: 5000, date_reglement: '2026-12-20' }))).toBe(numero);

      const v = versement();
      expect(v).toMatchObject({ numero, montant: 5000, modifie_par: 'gerant-1', annule_le: null });
      expect(v.modifie_le).not.toBeNull();
      // Le jour n'a pas changé : l'horodatage d'origine est gardé.
      expect(v.date_reglement).toBe('2026-12-20T00:00:00.000Z');
      expect(compte()).toMatchObject({ cumul_reglements: 5000, solde_actuel: 195000 });
      // La ligne d'origine reste ; l'écart sort, sous le numéro du versement.
      expect(journal().map((m) => [m.type, m.categorie, m.montant, m.reference])).toEqual([
        ['RECETTE', 'REGLEMENT_CLIENT', 50000, numero],
        ['DEPENSE', 'CORRECTION_REGLEMENT_CLIENT', 45000, numero],
      ]);
      // Les montants s'écrivent comme à l'écran, l'espace des milliers insécable.
      expect(journal()[1]!.description).toBe(`Correction du règlement ${numero} : 50\u202f000 F → 5\u202f000 F — Entreprise Kouassi`);
      expect(solde()).toBe(105000);
    });

    it('change de caisse : l’ancienne rend l’argent, la nouvelle le reçoit', async () => {
      await depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 50000 }));
      await depot.modifierReglement(CTX, versement().id, reglement({ montant: 50000, caisse_id: 'caisse-2' }));

      expect(solde()).toBe(100000);
      expect(soldeDe('caisse-2')).toBe(50000);
      expect(compte().solde_actuel).toBe(150000);
    });

    it('une référence corrigée n’écrit rien en caisse', async () => {
      await depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 50000 }));
      await depot.modifierReglement(CTX, versement().id, reglement({ montant: 50000, reference: 'CHQ 123' }));

      expect(versement().reference).toBe('CHQ 123');
      expect(journal()).toHaveLength(1);
      expect(compte().solde_actuel).toBe(150000);
    });

    it('rechoisit les factures contre le compte sans lui : la facture qu’il soldait reste à sa portée', async () => {
      await depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 120000 }), null, [{ vente_id: 'v-ancienne', montant: 120000 }]);
      const id = versement().id;

      // Ramené à 100 000, il ne paie plus qu'une partie de F-ANC, et 0 de F-REC.
      await depot.modifierReglement(CTX, id, reglement({ montant: 100000 }), [{ vente_id: 'v-ancienne', montant: 100000 }]);
      expect(imputations()).toEqual([{ vente_id: 'v-ancienne', montant: 100000 }]);

      // Les factures changent : F-REC à la place.
      await depot.modifierReglement(CTX, id, reglement({ montant: 100000 }), [{ vente_id: 'v-recente', montant: 80000 }]);
      expect(imputations()).toEqual([{ vente_id: 'v-recente', montant: 80000 }]);
      expect(compte().solde_actuel).toBe(100000);
    });

    it('refuse, sans rien écrire, une imputation que le nouveau montant ne couvre pas', async () => {
      await depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 120000 }), null, [{ vente_id: 'v-ancienne', montant: 120000 }]);
      const id = versement().id;

      await expect(depot.modifierReglement(CTX, id, reglement({ montant: 50000 }), [{ vente_id: 'v-ancienne', montant: 120000 }]))
        .rejects.toThrow(/plus que le versement/);
      expect(versement().montant).toBe(120000);
      expect(imputations()).toEqual([{ vente_id: 'v-ancienne', montant: 120000 }]);
      expect(journal()).toHaveLength(1);
      expect(compte().solde_actuel).toBe(80000);
    });

    it('annule : le versement reste, marqué et motivé ; la créance remonte, la facture se rouvre, la caisse rend l’argent', async () => {
      const numero = await depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 120000 }), null, [{ vente_id: 'v-ancienne', montant: 120000 }]);
      const id = versement().id;

      expect(await depot.annulerReglement({ ...CTX, utilisateurId: 'gerant-1' }, id, '  Saisi sur le mauvais client ')).toBe(numero);

      expect(versement()).toMatchObject({ numero, montant: 120000, annule_par: 'gerant-1', motif_annulation: 'Saisi sur le mauvais client' });
      expect(versement().annule_le).not.toBeNull();
      expect(banc.compter('reglements_clients')).toBe(1);
      expect(imputations()).toEqual([]);
      expect(compte()).toMatchObject({ cumul_reglements: 0, solde_actuel: 200000 });
      expect(journal().map((m) => [m.type, m.categorie, m.montant])).toEqual([
        ['RECETTE', 'REGLEMENT_CLIENT', 120000],
        ['DEPENSE', 'ANNULATION_REGLEMENT_CLIENT', 120000],
      ]);
      expect(journal()[1]!.description).toBe(`Annulation du règlement ${numero} : Saisi sur le mauvais client — Entreprise Kouassi`);
      expect(solde()).toBe(100000);
    });

    it('une annulation se motive, et elle est définitive', async () => {
      await depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 50000 }));
      const id = versement().id;

      await expect(depot.annulerReglement(CTX, id, ' ')).rejects.toThrow(/Dites pourquoi/);
      expect(versement().annule_le).toBeNull();

      await depot.annulerReglement(CTX, id, 'Doublon');
      await expect(depot.annulerReglement(CTX, id, 'Encore')).rejects.toThrow(/est annulé : il ne se modifie plus/);
      await expect(depot.modifierReglement(CTX, id, reglement({ montant: 1000 }))).rejects.toThrow(/est annulé : il ne se modifie plus/);
      expect(journal()).toHaveLength(2);
      expect(compte().solde_actuel).toBe(200000);
    });

    it('le paiement du comptoir ne se corrige pas ici', async () => {
      await depot.enregistrerReglement(CTX, CLIENT, reglement({ montant: 80000 }), 'v-recente');
      const id = versement().id;

      await expect(depot.annulerReglement(CTX, id, 'Erreur')).rejects.toThrow(/il se corrige par la vente/);
      await expect(depot.modifierReglement(CTX, id, reglement({ montant: 1 }))).rejects.toThrow(/il se corrige par la vente/);
      expect(versement().montant).toBe(80000);
    });
  });

  describe('écart connu : la caisse n’est projetée que pour les espèces', () => {
    /**
     * Ce que le poste fait, mode par mode. Le serveur, lui, bouge le solde pour
     * **toutes** ces lignes : elles portent toutes un `caisse_id`.
     */
    const MODES: Array<[ReglementForm['type_reglement'], boolean]> = [
      ['ESPECES', true],
      ['MOBILE_MONEY', true],
      ['CHEQUE', false],
      ['VIREMENT', false],
    ];

    for (const [mode, projete] of MODES) {
      it(`${mode} : la ligne est écrite, le solde ${projete ? 'bouge' : 'ne bouge pas'}`, async () => {
        await depot.enregistrerReglement(CTX, CLIENT, reglement({ type_reglement: mode, montant: 50000 }));

        // Le journal reçoit la ligne dans tous les cas : c'est elle que le
        // serveur lira pour cumuler, et elle ne dépend pas du mode.
        expect(banc.compter('mouvements_tresorerie')).toBe(1);
        // La créance du client baisse dans tous les cas, elle aussi : le client
        // a payé, par quelque moyen que ce soit.
        expect(compte().solde_actuel).toBe(150000);
        // Le solde projeté, lui, diverge — c'est l'écart.
        expect(solde()).toBe(projete ? 150000 : 100000);
      });
    }

    it('le journal reste complet quel que soit le mode : c’est lui qui fait foi', async () => {
      for (const [mode] of MODES) {
        await depot.enregistrerReglement(CTX, CLIENT, reglement({ type_reglement: mode, montant: 10000 }));
      }

      // Quatre règlements, quatre lignes, quatre fois 10 000 en recette. Le
      // serveur en tirera +40 000 sur la caisse ; le poste n'en a projeté que
      // 20 000. L'écart se résorbe au retour de la synchronisation — en
      // faisant sauter le solde affiché.
      const lignes = banc.lignes<{ montant: number; type: string }>('SELECT * FROM mouvements_tresorerie');
      expect(lignes).toHaveLength(4);
      expect(lignes.reduce((t, l) => t + (l.type === 'RECETTE' ? l.montant : -l.montant), 0)).toBe(40000);
      expect(solde()).toBe(120000);
      expect(compte().cumul_reglements).toBe(40000);
    });
  });

  describe('fiche client', () => {
    it('attribue un code quand le formulaire n’en donne pas', async () => {
      const id = await depot.create(FILIALE, {
        code: '', raison_sociale: 'Nouveau client', mobile: '', email: '', adresse: '', contact: '',
        solde_initial: 0, plafond_credit: 0, groupe: '', civilite: '', numero_compte: '',
        telephone: '', pays: '', ville: '', numero_rc: '', numero_cc: '', date_effet_solde: '',
        remise_percent: 0, prise_min_jour: 0, prise_max_jour: 0, periode_reglement: '', notes: '',
      });

      const c = banc.ligne<{ code: string; raison_sociale: string; filiale_id: string; est_actif: number }>(
        'SELECT * FROM clients WHERE id = ?',
        [id],
      )!;
      // Un client sans code serait introuvable à la recherche du comptoir.
      expect(c.code).toMatch(/\S/);
      expect(c.raison_sociale).toBe('Nouveau client');
      expect(c.filiale_id).toBe(FILIALE);
      expect(c.est_actif).toBe(1);
    });

    it('ne confond pas deux filiales quand elle cherche un code déjà pris', async () => {
      banc.semer('clients', [
        { id: 'ailleurs', code: 'CLI-001', raison_sociale: 'Homonyme de Bouaké', filiale_id: 'filiale-2', est_actif: 1 },
      ]);

      expect(await depot.codeExiste(FILIALE, 'CLI-001')).toBe(true);
      expect(await depot.codeExiste('filiale-2', 'CLI-999')).toBe(false);
      // Se renommer soi-même n'est pas un doublon.
      expect(await depot.codeExiste(FILIALE, 'CLI-001', CLIENT)).toBe(false);
    });

    it('désactive sans effacer : le compte garde son histoire', async () => {
      await depot.setActif(CLIENT, false);

      const c = banc.ligne<{ est_actif: number; solde_actuel: number }>('SELECT * FROM clients WHERE id = ?', [CLIENT])!;
      expect(c.est_actif).toBe(0);
      // La créance ne s'efface pas avec la fiche : il doit toujours cet argent.
      expect(c.solde_actuel).toBe(200000);
      expect(banc.compter('clients', 'id = ?', [CLIENT])).toBe(1);
    });
  });
});
