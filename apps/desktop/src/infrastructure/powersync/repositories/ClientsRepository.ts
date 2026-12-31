import type { Transaction } from '@powersync/web';
import type { ClientRow, ImputationReglementClientRow, ReglementClientRow } from '@quinca/shared-types';
import {
  calculerSolde, facturesOuvertes, facturesOuvertesSansVersement, imputationFromRow, motifImputationsInvalides, motifNonSupprimableClient,
  preparerImportClients, reglementFromRow, TYPES_EN_CAISSE, usagesClient,
  type Client, type ClientForm, type FactureClient, type ImputationDemandee, type LigneImportClient, type ReglementForm,
  type ResultatImportClients, type UsagesClient,
} from '../../../core/clients';
import {
  dateReglementCorrigee, ecritureAnnulationReglement, ecrituresCorrectionReglement, motifAnnulationValide, motifNonCorrigeable,
  type EcritureCorrection,
} from '../../../core/commun/correctionReglement';
import { CATEGORIE_ANNULATION_REGLEMENT_CLIENT, CATEGORIE_CORRECTION_REGLEMENT_CLIENT } from '../../../core/tresorerie';
import { cleTiers } from '../../../core/commun/importTiers';
import { arrondirFcfa, arrondirMontant } from '../../../core/commun/prix';
import { genererCodeTiers } from '../../../core/commun/numerotation';
import { numeroPiece } from '../../desktop/identitePoste';
import { usagesClientServeur } from '../../supabase/usagesTiers';
import { BaseRepository } from './BaseRepository';

export interface FiltresClients {
  recherche?: string;
  inclureInactifs?: boolean;
  /** Ne garder que les clients avec une créance > 0. */
  avecCreance?: boolean;
  groupe?: string | null;
  /** Ne garder que les clients avec une adresse e-mail (relances). */
  avecEmail?: boolean;
}

export function clientsQuery(filialeId: string | null, filtres: FiltresClients = {}) {
  const conditions = ['filiale_id = ?'];
  const params: Array<string | number> = [filialeId ?? ''];
  if (!filtres.inclureInactifs) conditions.push('est_actif = 1');
  if (filtres.avecCreance) conditions.push('solde_actuel > 0');
  if (filtres.avecEmail) conditions.push("email IS NOT NULL AND email != ''");
  if (filtres.groupe) { conditions.push('groupe = ?'); params.push(filtres.groupe); }
  const q = filtres.recherche?.trim();
  if (q) {
    conditions.push('(code LIKE ? OR numero_compte LIKE ? OR raison_sociale LIKE ? OR mobile LIKE ? OR telephone LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  return { sql: `SELECT * FROM clients WHERE ${conditions.join(' AND ')} ORDER BY raison_sociale`, params };
}

export const GROUPES_CLIENTS_QUERY = "SELECT DISTINCT groupe FROM clients WHERE filiale_id = ? AND groupe IS NOT NULL AND groupe != '' ORDER BY groupe";

/** Factures (ventes) d'un client, les plus récentes d'abord. */
export const FACTURES_CLIENT_QUERY = 'SELECT id, numero, date_vente, total_ttc, reste_a_payer, statut, mode_paiement FROM ventes WHERE client_id = ? ORDER BY date_vente DESC';

/** Imputations de tous les versements d'un client (reste dû de ses factures, lettrage, relevé). */
export const IMPUTATIONS_CLIENT_QUERY = 'SELECT reglement_id, vente_id, montant FROM imputations_reglements_clients WHERE client_id = ?';

/** Factures réglées par un versement, pour son reçu. */
export const IMPUTATIONS_VERSEMENT_QUERY = `
  SELECT i.vente_id, i.montant, v.numero, v.date_vente
  FROM imputations_reglements_clients i
  LEFT JOIN ventes v ON v.id = i.vente_id
  WHERE i.reglement_id = ?
  ORDER BY v.date_vente`;

export interface FiltresVersements {
  clientId?: string | null;
  dateDebut?: string | null;
  dateFin?: string | null;
  limite?: number;
}

/** Versements (règlements) de la filiale, tous clients, avec la vente réglée le cas échéant. */
export function versementsQuery(filialeId: string | null, filtres: FiltresVersements = {}) {
  const conditions = ['r.filiale_id = ?'];
  const params: Array<string | number> = [filialeId ?? ''];
  if (filtres.clientId) { conditions.push('r.client_id = ?'); params.push(filtres.clientId); }
  if (filtres.dateDebut) { conditions.push('r.date_reglement >= ?'); params.push(new Date(`${filtres.dateDebut}T00:00:00`).toISOString()); }
  if (filtres.dateFin) { conditions.push('r.date_reglement <= ?'); params.push(new Date(`${filtres.dateFin}T23:59:59.999`).toISOString()); }
  params.push(filtres.limite ?? 500);
  return {
    sql: `SELECT r.*, c.raison_sociale AS client_nom, c.code AS client_code, v.numero AS vente_numero, ca.nom AS caisse_nom,
                 u.nom AS utilisateur_nom, u.prenom AS utilisateur_prenom,
                 trim(coalesce(ua.prenom, '') || ' ' || coalesce(ua.nom, '')) AS annule_par_nom,
                 (SELECT group_concat(numero, ', ') FROM (
                    SELECT vi.numero FROM imputations_reglements_clients i JOIN ventes vi ON vi.id = i.vente_id
                    WHERE i.reglement_id = r.id ORDER BY vi.date_vente)) AS factures_reglees
          FROM reglements_clients r
          JOIN clients c ON c.id = r.client_id
          LEFT JOIN ventes v ON v.id = r.vente_id
          LEFT JOIN caisses ca ON ca.id = r.caisse_id
          LEFT JOIN utilisateurs u ON u.id = r.utilisateur_id
          LEFT JOIN utilisateurs ua ON ua.id = r.annule_par
          WHERE ${conditions.join(' AND ')}
          ORDER BY r.date_reglement DESC LIMIT ?`,
    params,
  };
}

export const REGLEMENTS_CLIENT_QUERY = `
  SELECT r.*, c.nom AS caisse_nom, u.nom AS utilisateur_nom, u.prenom AS utilisateur_prenom
  FROM reglements_clients r
  LEFT JOIN caisses c ON c.id = r.caisse_id
  LEFT JOIN utilisateurs u ON u.id = r.utilisateur_id
  WHERE r.client_id = ?
  ORDER BY r.date_reglement DESC`;

export const CAISSES_ACTIVES_QUERY = 'SELECT * FROM caisses WHERE filiale_id = ? AND est_active = 1 ORDER BY nom';

export interface ContexteReglement {
  filialeId: string;
  utilisateurId: string | null;
}

/**
 * Tout ce qui nomme le client, compté d'un coup dans la base du poste. Les
 * brouillons portent le client en colonne, comme les autres pièces.
 */
export const USAGES_CLIENT_QUERY = `
  SELECT (SELECT COUNT(*) FROM ventes             WHERE client_id = ?) AS ventes,
         (SELECT COUNT(*) FROM reglements_clients WHERE client_id = ?) AS reglements,
         (SELECT COUNT(*) FROM proformas          WHERE client_id = ?) AS devis,
         (SELECT COUNT(*) FROM livraisons         WHERE client_id = ?) AS livraisons,
         (SELECT COUNT(*) FROM ventes_brouillons  WHERE client_id = ?) AS brouillons`;

/** Les mêmes factures, pour les mêmes montants : rien à réécrire. */
function memesImputations(avant: ReadonlyArray<{ vente_id: string; montant: number }>, apres: readonly ImputationDemandee[]): boolean {
  if (avant.length !== apres.length) return false;
  const parFacture = new Map(avant.map((i) => [i.vente_id, i.montant]));
  return apres.every((i) => parFacture.get(i.vente_id) === i.montant);
}

/** Ce qu'il faut connaître d'un client pour décider de son effacement. */
export type ClientASupprimer = Pick<Client, 'id' | 'code' | 'raison_sociale' | 'solde_initial' | 'cumul_factures' | 'cumul_reglements'>;

export class ClientsRepository extends BaseRepository {
  async create(filialeId: string, form: ClientForm): Promise<string> {
    const id = this.nouvelId();
    const now = this.maintenant();
    const code = form.code || genererCodeTiers('CLI');
    await this.db.execute(
      `INSERT INTO clients (id, code, raison_sociale, mobile, email, adresse, contact, solde_initial, cumul_factures, cumul_reglements,
                            solde_actuel, plafond_credit, filiale_id, est_actif, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, 1, ?, ?)`,
      [
        id, code, form.raison_sociale, form.mobile || null, form.email || null, form.adresse || null, form.contact || null,
        form.solde_initial, form.solde_initial, form.plafond_credit, filialeId, now, now,
      ],
    );
    await this.patch(this.db, 'clients', id, this.colonnesComplementaires(form));
    return id;
  }

  /** Modifie la fiche ; le solde est recalculé si le solde d'ouverture change. */
  async update(id: string, form: ClientForm): Promise<void> {
    await this.db.writeTransaction(async (tx) => {
      const row = await tx.get<ClientRow>('SELECT * FROM clients WHERE id = ?', [id]);
      const solde = calculerSolde({
        solde_initial: form.solde_initial,
        cumul_factures: row.cumul_factures ?? 0,
        cumul_reglements: row.cumul_reglements ?? 0,
      });
      await this.patch(tx, 'clients', id, {
        code: form.code || row.code,
        raison_sociale: form.raison_sociale,
        mobile: form.mobile || null,
        email: form.email || null,
        adresse: form.adresse || null,
        contact: form.contact || null,
        solde_initial: form.solde_initial,
        solde_actuel: solde,
        plafond_credit: form.plafond_credit,
        ...this.colonnesComplementaires(form),
      });
    });
  }

  /**
   * Reprise d'un fichier de clients, soldes d'ouverture compris.
   *
   * Tout le fichier passe dans **une seule transaction** : cent fiches
   * à moitié reprises seraient pires que pas de reprise du tout — on ne
   * saurait plus où l'on en est. Un client déjà au répertoire n'est jamais
   * écrasé (voir `preparerImportClients`) : relancer le même fichier deux fois
   * n'ajoute rien et ne double aucune créance.
   *
   * `solde_actuel` est posé égal au solde d'ouverture : la fiche naît sans
   * facture ni règlement. Le serveur en fait autant de son côté — il recalcule
   * `solde_initial + factures − règlements` à l'insertion (migration
   * `cumuls_tiers`) —, et c'est sa valeur qui fera foi.
   */
  async importMany(filialeId: string, lignes: readonly LigneImportClient[]): Promise<ResultatImportClients> {
    return this.db.writeTransaction(async (tx) => {
      const existantes = await tx.getAll<{ code: string | null; raison_sociale: string | null }>(
        'SELECT code, raison_sociale FROM clients WHERE filiale_id = ?',
        [filialeId],
      );
      const { valides, ignores } = preparerImportClients(lignes, {
        codes: new Set(existantes.map((c) => (c.code ?? '').toUpperCase())),
        noms: new Set(existantes.map((c) => cleTiers(c.raison_sociale ?? ''))),
      });
      const now = this.maintenant();

      for (const ligne of valides) {
        await tx.execute(
          `INSERT INTO clients (id, code, raison_sociale, mobile, email, adresse, contact, solde_initial, cumul_factures, cumul_reglements,
                                solde_actuel, plafond_credit, telephone, ville, numero_rc, numero_cc, date_effet_solde, groupe,
                                filiale_id, est_actif, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
          [
            this.nouvelId(), ligne.code || genererCodeTiers('CLI'), ligne.raison_sociale,
            ligne.mobile || null, ligne.email || null, ligne.adresse || null, ligne.contact || null,
            ligne.solde_initial, ligne.solde_initial, ligne.plafond_credit,
            ligne.telephone || null, ligne.ville || null, ligne.numero_rc || null, ligne.numero_cc || null,
            ligne.date_effet_solde || null, ligne.groupe || null, filialeId, now, now,
          ],
        );
      }

      return {
        importes: valides.length,
        ignores,
        soldeRepris: arrondirFcfa(valides.reduce((s, l) => s + l.solde_initial, 0)),
      };
    });
  }

  private colonnesComplementaires(form: ClientForm) {
    return {
      groupe: form.groupe || null, civilite: form.civilite || null, numero_compte: form.numero_compte || null, telephone: form.telephone || null,
      pays: form.pays || null, ville: form.ville || null, numero_rc: form.numero_rc || null, numero_cc: form.numero_cc || null,
      date_effet_solde: form.date_effet_solde || null, remise_percent: form.remise_percent, prise_min_jour: form.prise_min_jour, prise_max_jour: form.prise_max_jour,
      periode_reglement: form.periode_reglement || null, notes: form.notes || null,
    };
  }

  /**
   * Un client qui a servi ne se supprime pas : il se désactive. Il quitte les
   * écrans de saisie, son compte et son histoire restent lisibles.
   */
  async setActif(id: string, actif: boolean): Promise<void> {
    await this.patch(this.db, 'clients', id, { est_actif: actif ? 1 : 0 });
  }

  /** Ce qui rattache le client à l'activité, vu depuis la base du poste. */
  async usages(id: string): Promise<UsagesClient> {
    const row = await this.db.get<Partial<UsagesClient>>(USAGES_CLIENT_QUERY, Array<string>(5).fill(id));
    return usagesClient(row);
  }

  /**
   * Pourquoi ce client ne peut pas être supprimé — ou `null` s'il peut l'être.
   *
   * Deux regards, dans cet ordre, comme pour un article : le poste répond sans
   * réseau et sans attendre, mais il ne garde que douze mois d'activité ; son
   * silence ne prouve rien. Le serveur, lui, a tout l'historique, et c'est lui
   * qui refuserait l'effacement. Hors ligne, on ne supprime pas : on le dit, et
   * « Désactiver » reste là.
   */
  async motifDeRefus(client: ClientASupprimer): Promise<string | null> {
    const surLePoste = motifNonSupprimableClient(client, await this.usages(client.id));
    if (surLePoste) return surLePoste;

    const auServeur = await usagesClientServeur(client.id);
    if (!auServeur) {
      return `Sans réseau, le poste ne peut pas garantir que « ${client.code} » n'a jamais servi : il n'en garde que douze mois. Reconnectez-vous pour le supprimer, ou désactivez la fiche dès maintenant.`;
    }
    return motifNonSupprimableClient(client, auServeur);
  }

  /**
   * Efface définitivement une fiche client jamais utilisée (doublon, faute de
   * frappe, client de passage saisi pour rien). La garde est refaite ici :
   * aucun appelant ne doit pouvoir effacer un compte qui a une histoire.
   */
  async supprimer(client: ClientASupprimer): Promise<void> {
    const motif = motifNonSupprimableClient(client, await this.usages(client.id));
    if (motif) throw new Error(motif);
    await this.db.execute('DELETE FROM clients WHERE id = ?', [client.id]);
  }

  async codeExiste(filialeId: string, code: string, excludeId?: string): Promise<boolean> {
    const rows = await this.db.getAll<{ id: string }>(
      'SELECT id FROM clients WHERE filiale_id = ? AND code = ? AND id != ? LIMIT 1',
      [filialeId, code, excludeId ?? ''],
    );
    return rows.length > 0;
  }

  /**
   * Encaisse un règlement (créance ou acompte) : pièce de règlement, cumuls du
   * client, et recette en caisse si le mode de paiement passe par la caisse.
   * Tout ou rien.
   *
   * `imputations` : les factures que ce versement règle, et de combien. Elles
   * sont recontrôlées ici contre le compte tel qu'il est au moment d'écrire
   * (un collègue a pu régler la même facture entre-temps) ; ce qui n'est
   * imputé nulle part reste une avance.
   */
  enregistrerReglement(
    ctx: ContexteReglement,
    clientId: string,
    form: ReglementForm,
    venteId: string | null = null,
    imputations: readonly ImputationDemandee[] = [],
  ): Promise<string> {
    return this.db.writeTransaction(async (tx) => {
      const client = await tx.get<ClientRow>('SELECT * FROM clients WHERE id = ?', [clientId]);
      const demandees = imputations.filter((i) => i.montant !== 0);
      if (demandees.length > 0) {
        const factures = await tx.getAll<FactureClient>(FACTURES_CLIENT_QUERY, [clientId]);
        const existantes = (await tx.getAll<ImputationReglementClientRow>(IMPUTATIONS_CLIENT_QUERY, [clientId])).map(imputationFromRow);
        const motif = motifImputationsInvalides(form.montant, demandees, facturesOuvertes(factures, existantes, client.solde_actuel ?? 0));
        if (motif) throw new Error(motif);
      }
      const numero = numeroPiece(await this.prefixePiece(tx, ctx.filialeId, 'reglement_client'));
      const now = this.maintenant();
      const date = form.date_reglement ? new Date(form.date_reglement).toISOString() : now;
      const reglementId = this.nouvelId();

      await tx.execute(
        `INSERT INTO reglements_clients (id, numero, client_id, vente_id, date_reglement, montant, type_reglement, reference, caisse_id, utilisateur_id, filiale_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [reglementId, numero, clientId, venteId, date, form.montant, form.type_reglement, form.reference || null, form.caisse_id, ctx.utilisateurId, ctx.filialeId, now],
      );
      for (const i of demandees) await this.imputer(tx, ctx, reglementId, clientId, i, now);

      await this.mouvementerCompte(tx, client, form.montant);
      await this.encaisser(tx, ctx, form, numero, `Règlement client ${client.raison_sociale ?? ''}`.trim());
      return numero;
    });
  }

  /**
   * Modifie un versement : il garde son numéro et prend les nouvelles valeurs
   * — montant, mode, caisse, date, référence, factures réglées. Tout ou rien.
   *
   * Le compte du client bouge de l'écart. La caisse ne s'efface pas : sa
   * ligne d'origine reste, et des lignes de correction datées du jour la
   * rectifient (`ecrituresCorrectionReglement`). Les factures se rechoisissent
   * contre le compte **sans ce versement** — sinon celle qu'il réglait
   * paraîtrait déjà payée, par lui-même. Ses imputations ne sont réécrites
   * que si elles changent : le journal d'audit n'a pas à noter ce qui n'a pas
   * bougé.
   */
  modifierReglement(
    ctx: ContexteReglement,
    reglementId: string,
    form: ReglementForm,
    imputations: readonly ImputationDemandee[] = [],
  ): Promise<string> {
    return this.db.writeTransaction(async (tx) => {
      const r = reglementFromRow(await tx.get<ReglementClientRow>('SELECT * FROM reglements_clients WHERE id = ?', [reglementId]));
      const refus = motifNonCorrigeable(r);
      if (refus) throw new Error(refus);
      const client = await tx.get<ClientRow>('SELECT * FROM clients WHERE id = ?', [r.client_id]);
      const existantes = (await tx.getAll<ImputationReglementClientRow>(IMPUTATIONS_CLIENT_QUERY, [r.client_id])).map(imputationFromRow);
      const demandees = imputations.filter((i) => i.montant !== 0);
      if (demandees.length > 0) {
        const factures = await tx.getAll<FactureClient>(FACTURES_CLIENT_QUERY, [r.client_id]);
        const motif = motifImputationsInvalides(form.montant, demandees, facturesOuvertesSansVersement(factures, existantes, client.solde_actuel ?? 0, r));
        if (motif) throw new Error(motif);
      }

      const now = this.maintenant();
      await tx.execute(
        `UPDATE reglements_clients
            SET date_reglement = ?, montant = ?, type_reglement = ?, reference = ?, caisse_id = ?, modifie_le = ?, modifie_par = ?
          WHERE id = ?`,
        [dateReglementCorrigee(r.date_reglement, form.date_reglement), form.montant, form.type_reglement, form.reference || null,
          form.caisse_id, now, ctx.utilisateurId, reglementId],
      );
      const avant = existantes.filter((i) => i.reglement_id === reglementId);
      if (!memesImputations(avant, demandees)) {
        await tx.execute('DELETE FROM imputations_reglements_clients WHERE reglement_id = ?', [reglementId]);
        for (const i of demandees) await this.imputer(tx, ctx, reglementId, r.client_id, i, now);
      }

      await this.mouvementerCompte(tx, client, form.montant - r.montant);
      const ecritures = ecrituresCorrectionReglement('RECETTE', r.numero, r, form);
      for (const e of ecritures) await this.rectifierCaisse(tx, ctx, CATEGORIE_CORRECTION_REGLEMENT_CLIENT, r.numero, e, client.raison_sociale);
      return r.numero;
    });
  }

  /**
   * Annule un versement. Il reste au compte, marqué annulé, avec son motif,
   * qui et quand ; il ne compte plus : la créance remonte de son montant, les
   * factures qu'il réglait redeviennent dues (ses imputations sont effacées),
   * et la caisse rend l'argent par une ligne de sortie. Définitif.
   */
  async annulerReglement(ctx: ContexteReglement, reglementId: string, motifSaisi: string): Promise<string> {
    const motif = motifAnnulationValide(motifSaisi);
    return this.db.writeTransaction(async (tx) => {
      const r = reglementFromRow(await tx.get<ReglementClientRow>('SELECT * FROM reglements_clients WHERE id = ?', [reglementId]));
      const refus = motifNonCorrigeable(r);
      if (refus) throw new Error(refus);
      const client = await tx.get<ClientRow>('SELECT * FROM clients WHERE id = ?', [r.client_id]);
      await tx.execute(
        'UPDATE reglements_clients SET annule_le = ?, annule_par = ?, motif_annulation = ? WHERE id = ?',
        [this.maintenant(), ctx.utilisateurId, motif, reglementId],
      );
      await tx.execute('DELETE FROM imputations_reglements_clients WHERE reglement_id = ?', [reglementId]);
      await this.mouvementerCompte(tx, client, -r.montant);
      await this.rectifierCaisse(tx, ctx, CATEGORIE_ANNULATION_REGLEMENT_CLIENT, r.numero, ecritureAnnulationReglement('RECETTE', r.numero, r, motif), client.raison_sociale);
      return r.numero;
    });
  }

  private async imputer(tx: Transaction, ctx: ContexteReglement, reglementId: string, clientId: string, i: ImputationDemandee, now: string): Promise<void> {
    await tx.execute(
      `INSERT INTO imputations_reglements_clients (id, reglement_id, vente_id, client_id, montant, filiale_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [this.nouvelId(), reglementId, i.vente_id, clientId, i.montant, ctx.filialeId, now],
    );
  }

  /**
   * Le compte du client après un règlement de `delta` (négatif : un règlement
   * retiré). Le poste projette ; le serveur recalcule de son côté à partir des
   * pièces (`cumuler_reglement_client`) et ignore ces colonnes.
   */
  private async mouvementerCompte(tx: Transaction, client: ClientRow, delta: number): Promise<void> {
    if (delta === 0) return;
    const cumulReglements = arrondirMontant((client.cumul_reglements ?? 0) + delta);
    await this.patch(tx, 'clients', client.id, {
      cumul_reglements: cumulReglements,
      solde_actuel: calculerSolde({
        solde_initial: client.solde_initial ?? 0,
        cumul_factures: client.cumul_factures ?? 0,
        cumul_reglements: cumulReglements,
      }),
    });
  }

  /** Une ligne de correction au journal de caisse, sous le numéro du versement. */
  private rectifierCaisse(tx: Transaction, ctx: ContexteReglement, categorie: string, numero: string, e: EcritureCorrection, client: string | null): Promise<void> {
    return this.journaliserCaisse(tx, {
      caisseId: e.caisseId,
      sens: e.sens,
      categorie,
      montant: e.montant,
      description: `${e.description} — ${client ?? ''}`.replace(/ — $/, ''),
      reference: numero,
      utilisateurId: ctx.utilisateurId,
      filialeId: ctx.filialeId,
      sansProjection: !TYPES_EN_CAISSE.has(e.type_reglement),
    });
  }

  /**
   * Le règlement d'un client au journal de caisse. L'écriture et la projection
   * du solde sont au socle (`journaliserCaisse`).
   *
   * `sansProjection` hors espèces et mobile money : **cet écart est connu et
   * reste à trancher**. Le serveur, lui, bouge le solde pour toute ligne
   * portant un `caisse_id` — un chèque encaissé fait donc sauter le solde
   * affiché au retour de la synchronisation. Voir le cartouche du socle.
   */
  private encaisser(tx: Transaction, ctx: ContexteReglement, form: ReglementForm, numero: string, description: string): Promise<void> {
    return this.journaliserCaisse(tx, {
      caisseId: form.caisse_id,
      sens: 'RECETTE',
      categorie: 'REGLEMENT_CLIENT',
      montant: form.montant,
      description,
      reference: numero,
      utilisateurId: ctx.utilisateurId,
      filialeId: ctx.filialeId,
      sansProjection: !TYPES_EN_CAISSE.has(form.type_reglement),
    });
  }
}
