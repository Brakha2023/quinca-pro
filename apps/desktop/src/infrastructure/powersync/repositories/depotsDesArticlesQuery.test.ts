import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { DEPOTS_DES_ARTICLES_QUERY } from './ArticlesRepository';

/** Les lignes de stock lues pour la colonne « Dépôt », sur un vrai SQLite. */
function base() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE depots (id TEXT PRIMARY KEY, nom TEXT);
    CREATE TABLE stocks (id TEXT PRIMARY KEY, article_id TEXT, depot_id TEXT, filiale_id TEXT, quantite REAL);
    INSERT INTO depots VALUES ('d1','Réserve'),('d2','Magasin'),('d3','Autre filiale');
    INSERT INTO stocks VALUES
      ('s1','a1','d1','f1',4),
      ('s2','a1','d2','f1',12),
      ('s3','a2','d2','f1',0),
      ('s4','a1','d3','f2',7);
  `);
  return db;
}

describe('DEPOTS_DES_ARTICLES_QUERY', () => {
  it('lit les lignes de la filiale seule, triées par nom de dépôt', () => {
    const lignes = base().prepare(DEPOTS_DES_ARTICLES_QUERY).all('f1');
    expect(lignes).toEqual([
      { article_id: 'a1', depot_nom: 'Magasin', quantite: 12 },
      { article_id: 'a2', depot_nom: 'Magasin', quantite: 0 },
      { article_id: 'a1', depot_nom: 'Réserve', quantite: 4 },
    ]);
  });
});
