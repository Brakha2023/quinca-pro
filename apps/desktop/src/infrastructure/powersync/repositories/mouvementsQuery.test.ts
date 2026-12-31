import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { mouvementsQuery } from './StockRepository';

/**
 * Les mouvements d'un article entre deux dates — la fiche article du catalogue.
 *
 * Exécutée sur un vrai SQLite, le moteur du poste. Les instants du jeu
 * d'essai sont écrits **à l'heure locale** puis convertis en UTC, comme
 * `created_at` : les cas restent vrais quel que soit le fuseau de la machine
 * qui lance les tests.
 */
const local = (instant: string) => new Date(instant).toISOString();

function base() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE articles (id TEXT PRIMARY KEY, code TEXT, designation TEXT, unite TEXT, poids_tonnes REAL);
    CREATE TABLE depots (id TEXT PRIMARY KEY, nom TEXT);
    CREATE TABLE utilisateurs (id TEXT PRIMARY KEY, nom TEXT, prenom TEXT);
    CREATE TABLE fournisseurs (id TEXT PRIMARY KEY, raison_sociale TEXT);
    CREATE TABLE mouvements_stock (id TEXT PRIMARY KEY, article_id TEXT, depot_id TEXT, filiale_id TEXT, type TEXT,
      quantite REAL, quantite_avant REAL, quantite_apres REAL, reference TEXT, fournisseur_id TEXT, utilisateur_id TEXT, created_at TEXT);
    INSERT INTO articles VALUES ('a1','CIM-50','Ciment 50kg','SAC',0.05),('a2','VIS-50','Vis 50mm','PIECE',null);
    INSERT INTO depots VALUES ('d1','Principal');
  `);
  const ajouter = db.prepare(`INSERT INTO mouvements_stock (id, article_id, depot_id, filiale_id, type, quantite, created_at)
    VALUES (?, ?, 'd1', ?, 'SORTIE_VENTE', 1, ?)`);
  ajouter.run('veille', 'a1', 'f1', local('2026-11-30T23:59:59'));
  ajouter.run('premier', 'a1', 'f1', local('2026-12-01T00:00:00'));
  ajouter.run('milieu', 'a1', 'f1', local('2026-12-15T10:00:00'));
  ajouter.run('soir', 'a1', 'f1', local('2026-12-31T23:30:00'));
  ajouter.run('lendemain', 'a1', 'f1', local('2027-01-01T00:00:00'));
  ajouter.run('autre-article', 'a2', 'f1', local('2026-12-15T10:00:00'));
  ajouter.run('autre-filiale', 'a1', 'f2', local('2026-12-15T10:00:00'));
  return db;
}

const ids = (db: DatabaseSync, filtres: Parameters<typeof mouvementsQuery>[1]) => {
  const { sql, params } = mouvementsQuery('f1', filtres);
  return (db.prepare(sql).all(...params) as Array<{ id: string }>).map((r) => r.id);
};

describe('mouvementsQuery — période', () => {
  it('garde les deux jours bornes en entier, le soir du dernier compris', () => {
    expect(ids(base(), { articleId: 'a1', debut: '2026-12-01', fin: '2026-12-31' })).toEqual(['soir', 'milieu', 'premier']);
  });

  it('accepte une seule borne', () => {
    expect(ids(base(), { articleId: 'a1', debut: '2026-12-31' })).toEqual(['lendemain', 'soir']);
    expect(ids(base(), { articleId: 'a1', fin: '2026-11-30' })).toEqual(['veille']);
  });

  it('sans borne, tout l’article de la filiale, du plus récent au plus ancien', () => {
    expect(ids(base(), { articleId: 'a1' })).toEqual(['lendemain', 'soir', 'milieu', 'premier', 'veille']);
  });

  it('une borne vide ne filtre rien', () => {
    expect(ids(base(), { articleId: 'a1', debut: '', fin: null })).toHaveLength(5);
  });
});
