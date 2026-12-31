import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CATEGORIE_RETRAIT, CATEGORIE_SOLDE_INITIAL, CATEGORIE_TRANSFERT_FILIALE, CATEGORIE_VERSEMENT, caisseFormSchema,
} from '../../../core/tresorerie';
import { bancEssai, type BancEssai } from './bancEssai';
import { TresorerieRepository, type ContexteTresorerie } from './TresorerieRepository';

/**
 * Les écritures de la trésorerie : opérations libres, transferts entre caisses
 * et entre filiales, catégories de la filiale.
 *
 * Ce module déplace de l'argent **sans qu'aucune pièce métier ne le justifie** —
 * pas de vente, pas de facture, juste un geste de caissier. Rien d'autre ne
 * viendra donc contredire une erreur : si un transfert débite sans créditer, la
 * somme a simplement disparu du groupe, et seul un rapprochement de fin de mois
 * le dirait. D'où l'insistance, ci-dessous, sur les **paires** d'écritures.
 */

const FILIALE = 'filiale-abidjan';
const AUTRE_FILIALE = 'filiale-bouake';
const PRINCIPALE = 'caisse-principale';
const SECONDAIRE = 'caisse-secondaire';
const UTILISATEUR = 'utilisateur-1';

const CTX: ContexteTresorerie = { filialeId: FILIALE, utilisateurId: UTILISATEUR };

interface Mouvement {
  type: string | null;
  categorie: string | null;
  montant: number | null;
  description: string | null;
  reference: string | null;
  caisse_id: string | null;
  filiale_id: string | null;
}

describe('TresorerieRepository', () => {
  let banc: BancEssai;
  let depot: TresorerieRepository;

  const solde = (caisseId: string) =>
    banc.ligne<{ solde_actuel: number | null }>('SELECT solde_actuel FROM caisses WHERE id = ?', [caisseId])
      ?.solde_actuel;

  const mouvements = (ordre = 'categorie, type') =>
    banc.lignes<Mouvement>(`SELECT * FROM mouvements_tresorerie ORDER BY ${ordre}`);

  beforeEach(() => {
    banc = bancEssai();
    banc.semer('filiales', [
      { id: FILIALE, code: 'ABJ', nom: 'Abidjan', est_active: 1 },
      { id: AUTRE_FILIALE, code: 'BKE', nom: 'Bouaké', est_active: 1 },
    ]);
    banc.semer('caisses', [
      { id: PRINCIPALE, code: 'PRN', nom: 'Caisse principale', filiale_id: FILIALE, solde_actuel: 500000, est_active: 1 },
      { id: SECONDAIRE, code: 'SEC', nom: 'Caisse secondaire', filiale_id: FILIALE, solde_actuel: 100000, est_active: 1 },
    ]);
    depot = new TresorerieRepository(banc.db);
  });

  afterEach(() => banc.fermer());

  describe('caisses', () => {
    it('crée une caisse à zéro et active', async () => {
      const id = await depot.createCaisse(FILIALE, { code: 'TRS', nom: 'Caisse troisième', responsable: '', solde_initial: 0 });

      const c = banc.ligne<{ solde_actuel: number; est_active: number; responsable: string | null; filiale_id: string }>(
        'SELECT * FROM caisses WHERE id = ?',
        [id],
      )!;
      // Sans solde initial, une caisse neuve ne contient rien, et rien ne
      // s'écrit au journal : il n'y a pas de mouvement à justifier.
      expect(c.solde_actuel).toBe(0);
      expect(c.est_active).toBe(1);
      expect(c.filiale_id).toBe(FILIALE);
      // Un responsable laissé vide vaut « personne », pas la chaîne vide.
      expect(c.responsable).toBeNull();
      expect(banc.compter('mouvements_tresorerie')).toBe(0);
    });

    it('porte le solde initial au journal, première ligne de la caisse', async () => {
      const id = await depot.createCaisse(
        FILIALE, { code: 'TRS', nom: 'Caisse troisième', responsable: 'Awa', solde_initial: 150000 }, UTILISATEUR,
      );

      // Le serveur remet à zéro le solde qu'un poste envoie, et le recalcule en
      // ajoutant les lignes du journal : le solde initial **doit** donc être
      // une ligne, sans quoi les autres postes verraient une caisse vide.
      const lignes = banc.lignes<Mouvement & { utilisateur_id: string | null }>('SELECT * FROM mouvements_tresorerie');
      expect(lignes).toHaveLength(1);
      expect(lignes[0]).toMatchObject({
        type: 'RECETTE', categorie: CATEGORIE_SOLDE_INITIAL, montant: 150000, caisse_id: id, filiale_id: FILIALE,
        reference: 'TRS', description: 'Solde initial de la caisse Caisse troisième', utilisateur_id: UTILISATEUR,
      });
      // Et le poste projette le solde tout de suite, comme pour toute écriture.
      expect(solde(id)).toBe(150000);
    });

    it('lit un solde initial vide comme zéro, et refuse une caisse qui commencerait à découvert', () => {
      const base = { code: 'trs', nom: 'Caisse troisième' };
      expect(caisseFormSchema.parse(base)).toMatchObject({ code: 'TRS', solde_initial: 0 });
      expect(caisseFormSchema.parse({ ...base, solde_initial: '250000' }).solde_initial).toBe(250000);
      expect(caisseFormSchema.safeParse({ ...base, solde_initial: -1 }).error?.issues[0]?.message).toMatch(/découvert/);
      // Le franc CFA n'a pas de centimes.
      expect(caisseFormSchema.safeParse({ ...base, solde_initial: 10.5 }).success).toBe(false);
    });

    it('ne confond pas deux filiales quand elle cherche un code déjà pris', async () => {
      banc.semer('caisses', [{ id: 'ailleurs', code: 'PRN', nom: 'Principale de Bouaké', filiale_id: AUTRE_FILIALE }]);

      expect(await depot.codeExiste(FILIALE, 'PRN')).toBe(true);
      expect(await depot.codeExiste(AUTRE_FILIALE, 'SEC')).toBe(false);
      // Se renommer soi-même n'est pas un doublon.
      expect(await depot.codeExiste(FILIALE, 'PRN', PRINCIPALE)).toBe(false);
    });

    it('désactive sans effacer', async () => {
      await depot.setActive(SECONDAIRE, false);

      expect(banc.compter('caisses', 'id = ?', [SECONDAIRE])).toBe(1);
      expect(banc.ligne<{ est_active: number }>('SELECT est_active FROM caisses WHERE id = ?', [SECONDAIRE])?.est_active).toBe(0);
    });
  });

  describe('catégories de la filiale', () => {
    it('dérive le code du libellé, une fois pour toutes', async () => {
      const code = await depot.creerCategorie(FILIALE, { libelle: 'Frais de déplacement', type: 'DEPENSE' });

      expect(code).toBe('FRAIS_DE_DEPLACEMENT');
      const c = banc.ligne<{ code: string; libelle: string; type: string; est_active: number }>(
        'SELECT * FROM categories_tresorerie WHERE filiale_id = ?',
        [FILIALE],
      )!;
      expect(c.code).toBe('FRAIS_DE_DEPLACEMENT');
      expect(c.libelle).toBe('Frais de déplacement');
      expect(c.type).toBe('DEPENSE');
      expect(c.est_active).toBe(1);
    });

    it('refuse un libellé dont on ne peut tirer aucun code', () => {
      // Ce refus est levé **avant** que la promesse soit rendue : la méthode
      // est déclarée `Promise<string>` mais le `throw` précède le
      // `writeTransaction`. Un appelant qui ferait `.catch()` sur le retour ne
      // l'attraperait donc pas ; le seul appelant (`modales.tsx`) l'`await`
      // dans un `try`, ce qui marche. Le test fige le comportement réel plutôt
      // que celui que la signature laisse croire.
      expect(() => depot.creerCategorie(FILIALE, { libelle: '!!! ???', type: 'RECETTE' })).toThrow(
        /au moins une lettre ou un chiffre/,
      );
      expect(banc.compter('categories_tresorerie')).toBe(0);
    });

    it('refuse un doublon en nommant la catégorie qui occupe déjà le code', async () => {
      await depot.creerCategorie(FILIALE, { libelle: 'Frais de déplacement', type: 'DEPENSE' });

      // Accents et casse donnent le même code : c'est bien un doublon, et le
      // message doit montrer le libellé déjà en place pour qu'on le reconnaisse.
      await expect(depot.creerCategorie(FILIALE, { libelle: 'FRAIS DE DÉPLACEMENT', type: 'DEPENSE' })).rejects.toThrow(
        '« Frais de déplacement » existe déjà sous ce nom.',
      );
      expect(banc.compter('categories_tresorerie')).toBe(1);
    });

    it('laisse deux filiales porter le même code chacune de son côté', async () => {
      await depot.creerCategorie(FILIALE, { libelle: 'Carburant', type: 'DEPENSE' });
      await expect(depot.creerCategorie(AUTRE_FILIALE, { libelle: 'Carburant', type: 'DEPENSE' })).resolves.toBe(
        'CARBURANT',
      );
      expect(banc.compter('categories_tresorerie')).toBe(2);
    });

    it('renomme le libellé sans jamais toucher au code', async () => {
      // La règle tient à ceci : le code part dans `mouvements_tresorerie.categorie`
      // et les mouvements déjà enregistrés le portent. Le changer rendrait
      // orphelins tous les mouvements du passé — le journal perdrait leur nom.
      const code = await depot.creerCategorie(FILIALE, { libelle: 'Frais divers', type: 'DEPENSE' });
      const { id } = banc.ligne<{ id: string }>('SELECT id FROM categories_tresorerie WHERE code = ?', [code])!;

      await depot.renommerCategorie(id, 'Faux frais');

      const c = banc.ligne<{ code: string; libelle: string }>('SELECT * FROM categories_tresorerie WHERE id = ?', [id])!;
      expect(c.libelle).toBe('Faux frais');
      expect(c.code).toBe('FRAIS_DIVERS');
    });

    it('retire une catégorie de la saisie sans la supprimer', async () => {
      const code = await depot.creerCategorie(FILIALE, { libelle: 'Ancienne rubrique', type: 'RECETTE' });
      const { id } = banc.ligne<{ id: string }>('SELECT id FROM categories_tresorerie WHERE code = ?', [code])!;

      await depot.activerCategorie(id, false);

      const c = banc.ligne<{ est_active: number; code: string }>('SELECT * FROM categories_tresorerie WHERE id = ?', [id])!;
      expect(c.est_active).toBe(0);
      expect(c.code).toBe('ANCIENNE_RUBRIQUE');
    });
  });

  describe('opération libre', () => {
    const operation = {
      caisse_id: PRINCIPALE,
      type: 'RECETTE' as const,
      categorie: 'APPORT',
      montant: 75000,
      tiers: '',
      description: 'Apport du gérant',
      reference: '',
    };

    it('écrit le mouvement et rend le numéro de la pièce', async () => {
      const numero = await depot.enregistrerOperation(CTX, operation);

      expect(numero).toMatch(/^REC-/);
      const m = mouvements()[0]!;
      expect(m.type).toBe('RECETTE');
      expect(m.categorie).toBe('APPORT');
      expect(m.montant).toBe(75000);
      // Sans référence saisie, la pièce est sa propre référence : c'est par là
      // qu'on retrouvera l'écriture, et le reçu porte le même numéro.
      expect(m.reference).toBe(numero);
      expect(solde(PRINCIPALE)).toBe(575000);
    });

    it('garde la référence saisie quand il y en a une', async () => {
      const numero = await depot.enregistrerOperation(CTX, { ...operation, reference: 'CHQ-4412' });

      expect(mouvements()[0]!.reference).toBe('CHQ-4412');
      expect(numero).not.toBe('CHQ-4412');
    });

    it('enregistre la description telle qu’elle est reçue', async () => {
      // Le nom du déposant est composé dans la description **par l'écran**
      // (`OperationPanel`), pas ici. Le dépôt ne lit pas `tiers` : un second
      // appelant qui l'oublierait perdrait le nom sans que rien ne le signale.
      await depot.enregistrerOperation(CTX, { ...operation, tiers: 'Awa Koné', description: 'Awa Koné — Apport' });
      expect(mouvements()[0]!.description).toBe('Awa Koné — Apport');
    });

    it('sort l’argent de la caisse pour une dépense', async () => {
      await depot.enregistrerOperation(CTX, { ...operation, type: 'DEPENSE', categorie: 'TRANSPORT', montant: 20000 });

      expect(mouvements()[0]!.type).toBe('DEPENSE');
      expect(solde(PRINCIPALE)).toBe(480000);
    });
  });

  describe('versement et retrait au guichet', () => {
    it('compose la description du versement avec le remettant puis la désignation', async () => {
      await depot.enregistrerVersement(CTX, {
        caisse_id: PRINCIPALE,
        remettant: 'Koffi Yao',
        montant: 150000,
        type_reglement: 'ESPECES',
        designation: 'Acompte chantier',
        observation: '',
        reference: '',
      });

      const m = mouvements()[0]!;
      expect(m.categorie).toBe(CATEGORIE_VERSEMENT);
      expect(m.description).toBe('Koffi Yao — Acompte chantier');
      expect(solde(PRINCIPALE)).toBe(650000);
    });

    it('verse en caisse quel que soit le mode de règlement', async () => {
      // Règle tranchée le 2026-11-15 : tout mode de paiement verse en caisse.
      // Le serveur bouge le solde pour toute ligne portant une caisse ; la
      // projection locale doit dire la même chose, sans quoi le solde affiché
      // saute au retour de la synchronisation.
      await depot.enregistrerVersement(CTX, {
        caisse_id: PRINCIPALE,
        remettant: 'Koffi Yao',
        montant: 150000,
        type_reglement: 'VIREMENT',
        designation: '',
        observation: '',
        reference: '',
      });

      expect(solde(PRINCIPALE)).toBe(650000);
    });

    it('n’écrit qu’au journal, sans toucher à aucun compte de tiers', async () => {
      banc.semer('clients', [
        { id: 'client-1', code: 'CLI-001', raison_sociale: 'Koffi Yao', solde_actuel: 90000, filiale_id: FILIALE },
      ]);

      await depot.enregistrerVersement(CTX, {
        caisse_id: PRINCIPALE, remettant: 'Koffi Yao', montant: 90000,
        type_reglement: 'ESPECES', designation: '', observation: '', reference: '',
      });

      // Lettrer une créance demande de voir les factures : cela se fait au
      // compte client. Si le guichet le faisait aussi, une même somme serait
      // saisie deux fois sans que rien ne rapproche les deux écritures.
      expect(banc.compter('reglements_clients')).toBe(0);
      expect(
        banc.ligne<{ solde_actuel: number }>('SELECT solde_actuel FROM clients WHERE id = ?', ['client-1'])
          ?.solde_actuel,
      ).toBe(90000);
    });

    it('compose la description du retrait avec le bénéficiaire puis le motif', async () => {
      await depot.enregistrerRetrait(CTX, {
        caisse_id: PRINCIPALE, beneficiaire: 'Banque Atlantique', montant: 300000, motif: 'Dépôt bancaire', reference: '',
      });

      const m = mouvements()[0]!;
      expect(m.categorie).toBe(CATEGORIE_RETRAIT);
      expect(m.type).toBe('DEPENSE');
      expect(m.description).toBe('Banque Atlantique — Dépôt bancaire');
      expect(solde(PRINCIPALE)).toBe(200000);
    });
  });

  describe('transfert entre deux caisses', () => {
    it('débite et crédite sous une seule référence, sans rien créer ni perdre', async () => {
      const numero = await depot.transferer(CTX, {
        caisse_source_id: PRINCIPALE, caisse_destination_id: SECONDAIRE, montant: 120000, motif: 'Appoint du matin',
      });

      const lignes = mouvements('type');
      expect(lignes).toHaveLength(2);
      // La paire est ce qui compte : une seule des deux écritures, et l'argent
      // est perdu ou inventé. La référence commune est ce qui les rapproche.
      expect(lignes.every((l) => l.reference === numero)).toBe(true);
      expect(lignes.every((l) => l.categorie === 'TRANSFERT_CAISSE')).toBe(true);

      const depense = lignes.find((l) => l.type === 'DEPENSE')!;
      const recette = lignes.find((l) => l.type === 'RECETTE')!;
      expect(depense.caisse_id).toBe(PRINCIPALE);
      expect(recette.caisse_id).toBe(SECONDAIRE);
      // Chaque écriture nomme l'autre caisse : lue seule, elle dit d'où elle vient.
      expect(depense.description).toBe('Vers Caisse secondaire — Appoint du matin');
      expect(recette.description).toBe('Depuis Caisse principale — Appoint du matin');

      expect(solde(PRINCIPALE)).toBe(380000);
      expect(solde(SECONDAIRE)).toBe(220000);
      // Le total du groupe est inchangé : rien n'a été créé.
      expect(solde(PRINCIPALE)! + solde(SECONDAIRE)!).toBe(600000);
    });

    it('se passe de motif sans laisser de tiret orphelin', async () => {
      await depot.transferer(CTX, {
        caisse_source_id: PRINCIPALE, caisse_destination_id: SECONDAIRE, montant: 1000, motif: '',
      });

      expect(mouvements('type').find((l) => l.type === 'DEPENSE')!.description).toBe('Vers Caisse secondaire');
    });

    it('n’écrit rien du tout si l’une des deux caisses est introuvable', async () => {
      await expect(
        depot.transferer(CTX, { caisse_source_id: PRINCIPALE, caisse_destination_id: 'caisse-fantome', montant: 5000, motif: '' }),
      ).rejects.toThrow('Result set is empty');

      // Les deux caisses sont lues avant la première écriture, et la
      // transaction annule de toute façon : pas de demi-transfert.
      expect(banc.compter('mouvements_tresorerie')).toBe(0);
      expect(solde(PRINCIPALE)).toBe(500000);
    });
  });

  describe('transfert entre filiales', () => {
    const envoi = { caisse_source_id: PRINCIPALE, filiale_destination_id: AUTRE_FILIALE, montant: 200000, motif: 'Réassort' };

    it('sort les fonds tout de suite et laisse la caisse d’arrivée à choisir', async () => {
      const numero = await depot.envoyerVersFiliale(CTX, envoi);

      const t = banc.ligne<{
        numero: string; statut: string; caisse_destination_id: string | null; date_reception: string | null;
        utilisateur_reception_id: string | null; filiale_source_id: string; montant: number;
      }>('SELECT * FROM transferts_filiales')!;
      expect(t.numero).toBe(numero);
      expect(t.statut).toBe('EN_TRANSIT');
      expect(t.filiale_source_id).toBe(FILIALE);
      expect(t.montant).toBe(200000);
      // La filiale destinataire choisira sa caisse : l'expéditeur ne connaît
      // pas les caisses d'en face, il ne les synchronise même pas.
      expect(t.caisse_destination_id).toBeNull();
      expect(t.date_reception).toBeNull();
      expect(t.utilisateur_reception_id).toBeNull();

      // L'argent n'est plus là, alors qu'il n'est pas encore arrivé : c'est
      // exactement ce que « en transit » veut dire.
      expect(solde(PRINCIPALE)).toBe(300000);
      const m = mouvements()[0]!;
      expect(m.categorie).toBe(CATEGORIE_TRANSFERT_FILIALE);
      expect(m.type).toBe('DEPENSE');
      expect(m.description).toBe('Vers Bouaké — Réassort');
      expect(m.reference).toBe(numero);
    });

    it('fait entrer les fonds dans la caisse choisie à la réception', async () => {
      const numero = await depot.envoyerVersFiliale(CTX, envoi);
      const { id } = banc.ligne<{ id: string }>('SELECT id FROM transferts_filiales')!;
      banc.semer('caisses', [{ id: 'caisse-bouake', nom: 'Caisse Bouaké', filiale_id: AUTRE_FILIALE, solde_actuel: 0 }]);

      const ctxArrivee: ContexteTresorerie = { filialeId: AUTRE_FILIALE, utilisateurId: 'utilisateur-2' };
      await depot.recevoirTransfert(ctxArrivee, id, 'caisse-bouake');

      const t = banc.ligne<{ statut: string; caisse_destination_id: string; date_reception: string; utilisateur_reception_id: string }>(
        'SELECT * FROM transferts_filiales WHERE id = ?',
        [id],
      )!;
      expect(t.statut).toBe('RECU');
      expect(t.caisse_destination_id).toBe('caisse-bouake');
      expect(t.date_reception).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(t.utilisateur_reception_id).toBe('utilisateur-2');

      expect(solde('caisse-bouake')).toBe(200000);
      const recette = mouvements('type').find((l) => l.type === 'RECETTE')!;
      expect(recette.description).toBe('Depuis Abidjan — Réassort');
      // La même référence des deux côtés : c'est elle qui permet de rapprocher
      // la sortie d'Abidjan et l'entrée de Bouaké.
      expect(recette.reference).toBe(numero);
      expect(recette.filiale_id).toBe(AUTRE_FILIALE);
    });

    it('refuse qu’une autre filiale encaisse un transfert qui ne lui est pas destiné', async () => {
      await depot.envoyerVersFiliale(CTX, envoi);
      const { id } = banc.ligne<{ id: string }>('SELECT id FROM transferts_filiales')!;

      await expect(depot.recevoirTransfert(CTX, id, SECONDAIRE)).rejects.toThrow(
        'Seule la filiale destinataire peut encaisser ce transfert.',
      );
      // Rien n'a bougé : ni le statut, ni la caisse visée.
      expect(banc.ligne<{ statut: string }>('SELECT statut FROM transferts_filiales WHERE id = ?', [id])?.statut).toBe('EN_TRANSIT');
      expect(solde(SECONDAIRE)).toBe(100000);
      expect(banc.compter('mouvements_tresorerie')).toBe(1);
    });

    it('refuse d’encaisser deux fois', async () => {
      await depot.envoyerVersFiliale(CTX, envoi);
      const { id } = banc.ligne<{ id: string }>('SELECT id FROM transferts_filiales')!;
      banc.semer('caisses', [{ id: 'caisse-bouake', nom: 'Caisse Bouaké', filiale_id: AUTRE_FILIALE, solde_actuel: 0 }]);
      const ctxArrivee: ContexteTresorerie = { filialeId: AUTRE_FILIALE, utilisateurId: 'utilisateur-2' };
      await depot.recevoirTransfert(ctxArrivee, id, 'caisse-bouake');

      await expect(depot.recevoirTransfert(ctxArrivee, id, 'caisse-bouake')).rejects.toThrow('Ce transfert a déjà été traité.');
      // Le double encaissement est le risque propre à ce module : deux postes
      // peuvent recevoir le même bordereau et cliquer tous les deux.
      expect(solde('caisse-bouake')).toBe(200000);
      expect(banc.compter('mouvements_tresorerie')).toBe(2);
    });

    it('recrédite la caisse source à l’annulation, en gardant le motif d’origine', async () => {
      await depot.envoyerVersFiliale(CTX, envoi);
      const { id } = banc.ligne<{ id: string }>('SELECT id FROM transferts_filiales')!;

      await depot.annulerTransfert(CTX, id, 'camion en panne');

      const t = banc.ligne<{ statut: string; motif: string }>('SELECT * FROM transferts_filiales WHERE id = ?', [id])!;
      expect(t.statut).toBe('ANNULE');
      // Les deux raisons se lisent l'une après l'autre : pourquoi il est parti,
      // pourquoi il est revenu. Écraser la première perdrait l'histoire.
      expect(t.motif).toBe('Réassort — Annulé : camion en panne');
      expect(solde(PRINCIPALE)).toBe(500000);
      expect(banc.compter('mouvements_tresorerie')).toBe(2);
    });

    it('refuse qu’une filiale annule un envoi qui n’est pas le sien', async () => {
      await depot.envoyerVersFiliale(CTX, envoi);
      const { id } = banc.ligne<{ id: string }>('SELECT id FROM transferts_filiales')!;

      await expect(
        depot.annulerTransfert({ filialeId: AUTRE_FILIALE, utilisateurId: 'u2' }, id, 'je n’en veux pas'),
      ).rejects.toThrow('Seule la filiale expéditrice peut annuler ce transfert.');
      expect(solde(PRINCIPALE)).toBe(300000);
    });

    it('refuse d’annuler un transfert déjà encaissé', async () => {
      await depot.envoyerVersFiliale(CTX, envoi);
      const { id } = banc.ligne<{ id: string }>('SELECT id FROM transferts_filiales')!;
      banc.semer('caisses', [{ id: 'caisse-bouake', nom: 'Caisse Bouaké', filiale_id: AUTRE_FILIALE, solde_actuel: 0 }]);
      await depot.recevoirTransfert({ filialeId: AUTRE_FILIALE, utilisateurId: 'u2' }, id, 'caisse-bouake');

      await expect(depot.annulerTransfert(CTX, id, 'trop tard')).rejects.toThrow('Ce transfert a déjà été traité.');
      // Sinon les fonds seraient présents des deux côtés à la fois.
      expect(solde(PRINCIPALE)).toBe(300000);
      expect(solde('caisse-bouake')).toBe(200000);
    });
  });

  describe('le préfixe réglé par la filiale', () => {
    /**
     * **Le test qui atteste la réparation.** L'écran *Paramètres →
     * Numérotation* enregistrait des préfixes que personne ne relisait, et
     * annonçait « Les pièces créées ensuite les porteront ». Elles ne les
     * portaient pas : les dépôts numérotaient avec des littéraux en dur. On
     * règle donc un préfixe ici, et on exige qu'il se retrouve sur la pièce.
     */
    function reglerPrefixes(prefixes: Record<string, string>, filialeId = FILIALE) {
      banc.semer('parametres_filiale', [
        { id: `fiche-${filialeId}`, filiale_id: filialeId, nom_commercial: 'QCF', prefixes_numerotation: JSON.stringify(prefixes) },
      ]);
    }

    it('porte le préfixe réglé sur un versement', async () => {
      reglerPrefixes({ versement: 'DEPOT' });

      const numero = await depot.enregistrerVersement(CTX, {
        caisse_id: PRINCIPALE, remettant: 'Koffi Yao', montant: 10000,
        type_reglement: 'ESPECES', designation: '', observation: '', reference: '',
      });

      expect(numero).toMatch(/^DEPOT-/);
      // Et la ligne du journal porte le même : c'est par elle qu'on retrouve la pièce.
      expect(mouvements()[0]!.reference).toBe(numero);
    });

    it('laisse chaque nature à son réglage', async () => {
      reglerPrefixes({ versement: 'DEPOT', retrait: 'SORT' });

      const v = await depot.enregistrerVersement(CTX, {
        caisse_id: PRINCIPALE, remettant: 'Koffi', montant: 1000,
        type_reglement: 'ESPECES', designation: '', observation: '', reference: '',
      });
      const r = await depot.enregistrerRetrait(CTX, {
        caisse_id: PRINCIPALE, beneficiaire: 'Banque', montant: 1000, motif: '', reference: '',
      });

      expect(v).toMatch(/^DEPOT-/);
      expect(r).toMatch(/^SORT-/);
    });

    it('distingue les deux sens de l’opération de guichet', async () => {
      reglerPrefixes({ operation_recette: 'ENCAI', operation_depense: 'DECAI' });

      const recette = await depot.enregistrerOperation(CTX, {
        caisse_id: PRINCIPALE, type: 'RECETTE', categorie: 'APPORT', montant: 5000, tiers: '', description: '', reference: '',
      });
      const depense = await depot.enregistrerOperation(CTX, {
        caisse_id: PRINCIPALE, type: 'DEPENSE', categorie: 'TRANSPORT', montant: 5000, tiers: '', description: '', reference: '',
      });

      // Le préfixe dit, sur la pièce, si l'argent est entré ou sorti.
      expect(recette).toMatch(/^ENCAI-/);
      expect(depense).toMatch(/^DECAI-/);
    });

    it('retombe sur le préfixe livré quand la filiale n’a rien réglé', async () => {
      // Aucune fiche `parametres_filiale` semée : une pièce ne reste pas sans
      // numéro parce qu'un réglage manque.
      const numero = await depot.enregistrerRetrait(CTX, {
        caisse_id: PRINCIPALE, beneficiaire: 'Banque', montant: 1000, motif: '', reference: '',
      });
      expect(numero).toMatch(/^RET-/);
    });

    it('retombe sur le livré quand le réglage est illisible', async () => {
      banc.semer('parametres_filiale', [
        { id: 'fiche-cassee', filiale_id: FILIALE, nom_commercial: 'QCF', prefixes_numerotation: 'ceci n’est pas du json' },
      ]);

      const numero = await depot.enregistrerVersement(CTX, {
        caisse_id: PRINCIPALE, remettant: 'Koffi', montant: 1000,
        type_reglement: 'ESPECES', designation: '', observation: '', reference: '',
      });
      expect(numero).toMatch(/^VER-/);
    });

    it('ne prend pas le réglage d’une autre filiale', async () => {
      reglerPrefixes({ versement: 'AUTRE' }, AUTRE_FILIALE);

      const numero = await depot.enregistrerVersement(CTX, {
        caisse_id: PRINCIPALE, remettant: 'Koffi', montant: 1000,
        type_reglement: 'ESPECES', designation: '', observation: '', reference: '',
      });
      // Chaque filiale a ses propres préfixes : celle-ci n'a rien réglé.
      expect(numero).toMatch(/^VER-/);
    });
  });
});
