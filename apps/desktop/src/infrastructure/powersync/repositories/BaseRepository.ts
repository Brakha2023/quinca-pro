import type { CommonPowerSyncDatabase, LockContext } from '@powersync/web';
import type { CaisseRow } from '@quinca/shared-types';
import { v4 as uuidv4 } from 'uuid';
import { prefixePieceDe } from './prefixes';

/**
 * Une écriture au journal de caisse. Voir `BaseRepository.journaliserCaisse`.
 */
export interface EcritureCaisse {
  /** Caisse touchée. Nulle ou vide : la ligne s'écrit, aucun solde n'est projeté. */
  caisseId: string | null;
  sens: 'RECETTE' | 'DEPENSE';
  categorie: string;
  montant: number;
  description: string | null;
  /** Numéro de la pièce qui justifie l'écriture : c'est par lui qu'on la retrouve. */
  reference: string | null;
  utilisateurId: string | null;
  filialeId: string | null;
  /**
   * Ne pas projeter le solde sur ce poste, alors que le serveur le bougera.
   * **Divergence connue**, voir le cartouche de `journaliserCaisse`.
   */
  sansProjection?: boolean;
}

/**
 * Socle des repositories : accès à la base locale, identifiants et horodatage
 * générés côté client (indispensable hors ligne), et l'écriture au journal de
 * caisse, qui est de tous les modules.
 */
export abstract class BaseRepository {
  constructor(protected readonly db: CommonPowerSyncDatabase) {}

  protected nouvelId(): string {
    return uuidv4();
  }

  protected maintenant(): string {
    return new Date().toISOString();
  }

  /**
   * Le préfixe réglé par la filiale pour une nature de pièce.
   * Toute la logique est dans `prefixePieceDe` — voir son cartouche, qui dit
   * pourquoi ce point de lecture est unique.
   */
  protected prefixePiece(
    lecteur: Pick<LockContext, 'getOptional'>,
    filialeId: string | null,
    nature: string,
  ): Promise<string> {
    return prefixePieceDe(lecteur, filialeId, nature);
  }

  /** Exécute une mise à jour partielle : `SET col = ?, …, updated_at = ? WHERE id = ?`. */
  protected async patch(
    executor: Pick<LockContext, 'execute'>,
    table: string,
    id: string,
    valeurs: Record<string, string | number | null>,
  ): Promise<void> {
    const entrees = Object.entries({ ...valeurs, updated_at: this.maintenant() });
    const set = entrees.map(([col]) => `${col} = ?`).join(', ');
    await executor.execute(`UPDATE ${table} SET ${set} WHERE id = ?`, [...entrees.map(([, v]) => v), id]);
  }

  /**
   * Porte une ligne au journal de caisse, et projette le solde qui va avec.
   *
   * **Pourquoi ici.** Six modules versent ou retirent de l'argent — la vente, la
   * dépense, la trésorerie, le règlement client, le règlement fournisseur, la
   * paie — et chacun portait sa copie du même `INSERT` à onze colonnes. Une
   * colonne ajoutée à `mouvements_tresorerie` demandait donc six corrections,
   * et en oublier une n'aurait levé aucune erreur : la ligne serait partie
   * incomplète, dans la table qui dit ce que la caisse détient. Le journal est
   * de tous les modules, il n'appartient à aucun : son écriture vit au socle.
   *
   * **Le solde n'est écrit qu'en projection**, pour que l'écran réagisse tout
   * de suite. C'est Postgres qui le tient, par delta sur chaque ligne du
   * journal portant une caisse (`cumuler_mouvement_tresorerie`, migration
   * `cumuls_serveur`), et `ignorer_cumuls_envoyes` refuse même ce que le poste
   * enverrait sur `caisses.solde_actuel`. La projection locale est donc une
   * avance sur le calcul du serveur, jamais une décision : elle doit dire la
   * même chose que lui, sans quoi le solde affiché saute au retour de la
   * synchronisation.
   *
   * **`sansProjection` est une divergence, pas un réglage.** Le serveur bouge
   * le solde pour *toute* ligne portant un `caisse_id`, quel que soit le mode
   * de paiement — c'est la règle tranchée le 2026-11-15, « tout mode de
   * paiement verse en caisse, carte et chèque compris ». Trois appelants
   * (règlement client, règlement fournisseur, paie) sautent pourtant la
   * projection hors espèces et mobile money. Le drapeau rend cet écart visible
   * au lieu de le laisser enfoui dans trois corps de méthode ; il a vocation à
   * disparaître, pas à servir d'exemple.
   */
  protected async journaliserCaisse(
    tx: Pick<LockContext, 'execute' | 'get'>,
    ecriture: EcritureCaisse,
  ): Promise<void> {
    const now = this.maintenant();
    await tx.execute(
      `INSERT INTO mouvements_tresorerie (id, type, categorie, montant, description, reference, caisse_id, utilisateur_id, filiale_id, date_operation, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        this.nouvelId(), ecriture.sens, ecriture.categorie, ecriture.montant, ecriture.description,
        ecriture.reference, ecriture.caisseId, ecriture.utilisateurId, ecriture.filialeId, now, now,
      ],
    );
    if (!ecriture.caisseId || ecriture.sansProjection) return;
    const caisse = await tx.get<CaisseRow>('SELECT * FROM caisses WHERE id = ?', [ecriture.caisseId]);
    const delta = ecriture.sens === 'RECETTE' ? ecriture.montant : -ecriture.montant;
    await this.patch(tx, 'caisses', ecriture.caisseId, { solde_actuel: (caisse.solde_actuel ?? 0) + delta });
  }
}
