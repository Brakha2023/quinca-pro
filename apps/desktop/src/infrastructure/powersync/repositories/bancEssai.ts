import { DatabaseSync } from 'node:sqlite';
import type { CommonPowerSyncDatabase, Transaction } from '@powersync/web';
import { TABLES, type ColumnType } from '@quinca/shared-types';

/**
 * Banc d'essai des dépôts : un vrai SQLite en mémoire, derrière la façade que
 * PowerSync présente au code métier.
 *
 * **Pourquoi un moteur réel et non une imitation.** Ce que font les dépôts est
 * du SQL — des `INSERT` à onze colonnes, des `UPDATE` partiels, des jointures,
 * et surtout des transactions qui doivent tout annuler ou rien. Une imitation
 * qui se contenterait d'enregistrer les appels dirait que la méthode a parlé,
 * pas qu'elle a écrit juste : elle laisserait passer une colonne oubliée, un
 * `WHERE` trop large, un solde porté deux fois. On exécute donc le vrai moteur,
 * celui que PowerSync fait tourner sur le poste, et on relit la base après coup.
 *
 * **Le schéma est dérivé, jamais recopié.** Les tables sont construites à
 * partir de `TABLES` (`@quinca/shared-types`), exactement comme `schema.ts`
 * construit `AppSchema`. Une colonne ajoutée là-bas apparaît ici sans que
 * personne y pense ; un dépôt qui écrit dans une colonne qui n'existe pas fait
 * échouer le test au lieu de passer. Recopier les `CREATE TABLE` à la main
 * aurait rendu le banc faux dès la migration suivante — un banc d'essai qui a
 * dérivé ne détecte plus rien, c'est le garde-fou qui lâche avant le code.
 *
 * **La façade reproduit PowerSync au détail près** (voir `LockContext` et
 * `TransactionImplementation` dans `@powersync/common/lib/db/DBAdapter.js`) :
 *   * `getAll` rend les lignes, `getOptional` la première ou `null` ;
 *   * `get` rend la première et **lève `Result set is empty`** s'il n'y en a
 *     pas — plusieurs dépôts comptent là-dessus pour signaler l'introuvable ;
 *   * `writeTransaction` ouvre en `BEGIN IMMEDIATE`, valide au retour, et
 *     **annule tout** si le corps lève, en relançant l'erreur d'origine.
 *
 * Cette dernière ligne est la raison d'être du banc : c'est elle qui permet de
 * vérifier qu'une écriture d'argent refusée ne laisse pas la moitié d'elle-même
 * derrière elle.
 */

const TYPES_SQLITE: Record<ColumnType, string> = { text: 'TEXT', integer: 'INTEGER', real: 'REAL' };

/**
 * Ce que `node:sqlite` accepte comme paramètre lié. Écrit ici plutôt
 * qu'importé : la version de `@types/node` installée n'exporte pas encore
 * `SupportedValueType`, et le banc n'a pas à dépendre de ce détail.
 */
type ValeurSqlite = string | number | bigint | null | Uint8Array;

/**
 * Colonnes de la table locale des écritures mises de côté.
 *
 * Seule description du banc qui ne soit pas dérivée : `echecs_envoi` est une
 * table **locale**, déclarée dans `infrastructure/powersync/schema.ts` et non
 * dans `TABLES` puisqu'elle ne se synchronise pas. On ne peut pas l'importer de
 * là : `schema.ts` charge `@powersync/web`, qui attend un navigateur. Tenue à
 * jour à la main, donc — si une colonne y est ajoutée, l'ajouter ici aussi.
 */
const ECHECS_ENVOI: Record<string, ColumnType> = {
  lot: 'text',
  table_cible: 'text',
  ligne_id: 'text',
  operation: 'text',
  donnees: 'text',
  code: 'text',
  motif: 'text',
  explication: 'text',
  tentatives: 'integer',
  date_echec: 'text',
  utilisateur_id: 'text',
};

/** Tables de la base locale : les 35 synchronisées, plus les deux locales. */
function tablesDuBanc(): Record<string, Record<string, ColumnType>> {
  return {
    ...(TABLES as unknown as Record<string, Record<string, ColumnType>>),
    echecs_envoi: ECHECS_ENVOI,
    // Copie de sûreté des paniers du poste : mêmes colonnes que la table partagée.
    brouillons_locaux: TABLES.ventes_brouillons as unknown as Record<string, ColumnType>,
  };
}

/**
 * Le `CREATE TABLE` de chaque table, `id` compris — PowerSync l'ajoute
 * implicitement à toutes, `TABLES` ne le déclare donc pas.
 */
export function schemaDuBanc(): string {
  return Object.entries(tablesDuBanc())
    .map(([nom, colonnes]) => {
      const champs = Object.entries(colonnes).map(([col, type]) => `${col} ${TYPES_SQLITE[type]}`);
      return `CREATE TABLE ${nom} (id TEXT PRIMARY KEY, ${champs.join(', ')});`;
    })
    .join('\n');
}

/**
 * Valeur telle que SQLite l'accepte.
 *
 * `node:sqlite` refuse `undefined` et les booléens, là où le pilote du poste
 * les tolère. Le banc ne doit pas être **plus sévère** que la production,
 * sinon il signale des pannes qui n'existent pas ; il les convertit donc comme
 * le pilote réel, sans rien masquer : `undefined` devient `NULL`, un booléen
 * devient 1 ou 0, ce que la base aurait reçu de toute façon.
 */
function valeurLiee(valeur: unknown): ValeurSqlite {
  if (valeur === undefined || valeur === null) return null;
  if (typeof valeur === 'boolean') return valeur ? 1 : 0;
  if (typeof valeur === 'number' || typeof valeur === 'string' || typeof valeur === 'bigint') return valeur;
  if (valeur instanceof Uint8Array) return valeur;
  // Un objet lié tel quel est une erreur d'appelant : la dire ici, pas plus loin.
  throw new Error(`Valeur non liable à SQLite : ${JSON.stringify(valeur)}`);
}

/** La part de PowerSync dont les dépôts se servent réellement. */
const SURFACE = ['execute', 'get', 'getOptional', 'getAll', 'writeTransaction'] as const;

export interface BancEssai {
  /** À passer au constructeur du dépôt. */
  db: CommonPowerSyncDatabase;
  /** Insère des lignes telles quelles, sans passer par un dépôt. */
  semer(table: string, lignes: Array<Record<string, unknown>>): void;
  /** Relit la base après coup : c'est là que se fait l'assertion. */
  lignes<T = Record<string, unknown>>(sql: string, params?: unknown[]): T[];
  /** Première ligne, ou `undefined`. */
  ligne<T = Record<string, unknown>>(sql: string, params?: unknown[]): T | undefined;
  compter(table: string, where?: string, params?: unknown[]): number;
  fermer(): void;
}

/**
 * Ouvre une base neuve, vide, au schéma complet.
 *
 * Chaque test appelle `bancEssai()` pour lui seul : une base en mémoire coûte
 * une milliseconde, et deux tests qui se partagent des lignes finissent
 * toujours par dépendre de leur ordre d'exécution.
 */
export function bancEssai(): BancEssai {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schemaDuBanc());

  const executer = (sql: string, params: unknown[] = []): Array<Record<string, unknown>> =>
    sqlite.prepare(sql).all(...params.map(valeurLiee)) as Array<Record<string, unknown>>;

  const lecteur = {
    async execute(sql: string, params?: unknown[]) {
      const rows = executer(sql, params);
      // Aucun dépôt ne lit ce retour (vérifié) ; la forme reste proche de
      // PowerSync pour qu'un futur appelant n'ait pas de surprise.
      return { rows: { _array: rows, length: rows.length }, array: rows, rowsAffected: 0 };
    },
    async getAll<T>(sql: string, params?: unknown[]): Promise<T[]> {
      return executer(sql, params) as T[];
    },
    async getOptional<T>(sql: string, params?: unknown[]): Promise<T | null> {
      return (executer(sql, params)[0] ?? null) as T | null;
    },
    async get<T>(sql: string, params?: unknown[]): Promise<T> {
      const ligne = executer(sql, params)[0];
      // Message repris mot pour mot de PowerSync : du code métier le reconnaît.
      if (ligne == null) throw new Error('Result set is empty');
      return ligne as T;
    },
  };

  const moteur = {
    ...lecteur,
    async writeTransaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const resultat = await fn(lecteur as unknown as Transaction);
        sqlite.exec('COMMIT');
        return resultat;
      } catch (erreur) {
        try {
          sqlite.exec('ROLLBACK');
        } catch {
          // Une annulation peut rarement échouer ; PowerSync l'ignore aussi.
        }
        throw erreur;
      }
    },
  };

  /**
   * Tout ce que le banc ne fournit pas se dit tout de suite, et par son nom.
   * Sans cela, un dépôt qui se mettrait à appeler `watch` ou `executeBatch`
   * casserait sur un « n'est pas une fonction » à dix appels de là.
   */
  const db = new Proxy(moteur, {
    get(cible, prop) {
      if (typeof prop !== 'string') return undefined;
      // `then` est sondé par `await` : il doit valoir `undefined`, pas lever.
      if (prop === 'then') return undefined;
      if ((SURFACE as readonly string[]).includes(prop)) return cible[prop as keyof typeof cible];
      throw new Error(
        `Le banc d'essai ne fournit pas « ${prop} » de PowerSync. Ajoutez-le à bancEssai.ts si un dépôt en a besoin.`,
      );
    },
  }) as unknown as CommonPowerSyncDatabase;

  return {
    db,
    semer(table, lignes) {
      for (const ligne of lignes) {
        const colonnes = Object.keys(ligne);
        sqlite
          .prepare(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`)
          .run(...colonnes.map((c) => valeurLiee(ligne[c])));
      }
    },
    lignes: <T>(sql: string, params?: unknown[]) => executer(sql, params) as T[],
    ligne: <T>(sql: string, params?: unknown[]) => executer(sql, params)[0] as T | undefined,
    compter(table, where, params) {
      const r = executer(`SELECT COUNT(*) AS n FROM ${table}${where ? ` WHERE ${where}` : ''}`, params);
      return Number(r[0]?.n ?? 0);
    },
    fermer: () => sqlite.close(),
  };
}
