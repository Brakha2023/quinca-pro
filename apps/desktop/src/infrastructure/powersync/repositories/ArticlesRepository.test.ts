import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LigneImportArticle } from '../../../core/articles';
import { ArticlesRepository, type StockInitialImport } from './ArticlesRepository';
import { bancEssai, type BancEssai } from './bancEssai';

/**
 * L'import du catalogue, stock initial compris.
 *
 * Ce que l'import écrit ne se relit pas ligne à ligne : cent articles d'un
 * coup, le jour de la reprise. Un stock entré dans le mauvais dépôt, à zéro
 * franc, ou sans son article, ne se verrait qu'au premier inventaire.
 */

const FILIALE = 'filiale-abidjan';
const MAGASIN = 'depot-magasin';
const STOCK: StockInitialImport = {
  ctx: { filialeId: FILIALE, utilisateurId: 'utilisateur-1' },
  depotId: MAGASIN,
  motif: 'Stock initial — import du catalogue « REPRISE.xlsx »',
};

const ligne = (l: Partial<LigneImportArticle> & { code: string }): LigneImportArticle => ({
  designation: `Article ${l.code}`, prix_achat: 1000, prix_vente: 1500, famille_nom: 'DIVERS', ...l,
});

interface Mouvement { article_id: string; depot_id: string; type: string; quantite: number; quantite_avant: number; quantite_apres: number; cout_unitaire: number; reference: string; reference_courte: string | null; motif: string; utilisateur_id: string }

describe('ArticlesRepository.importMany', () => {
  let banc: BancEssai;
  let depot: ArticlesRepository;
  const idDe = (code: string) => banc.ligne<{ id: string }>('SELECT id FROM articles WHERE code = ?', [code])?.id;

  beforeEach(() => {
    banc = bancEssai();
    banc.semer('depots', [{ id: MAGASIN, code: 'MAG', nom: 'Magasin central', filiale_id: FILIALE, est_actif: 1 }]);
    banc.semer('articles', [{ id: 'existant', code: 'EXIST', designation: 'Déjà là', filiale_id: FILIALE, est_actif: 1, stock_min: 0 }]);
    depot = new ArticlesRepository(banc.db);
  });
  afterEach(() => banc.fermer());

  it('crée les articles avec leur stock minimum, et leur stock dans le dépôt choisi', async () => {
    const r = await depot.importMany(FILIALE, [
      ligne({ code: 'CIM-50', prix_achat: 4500, stock_initial: 120, stock_min: 20 }),
      ligne({ code: 'VIS-5', stock_initial: 2.5 }),
      ligne({ code: 'ROB-01', stock_min: 5 }),
    ], STOCK);

    expect(r.importes).toBe(3);
    expect(r.stockNonSaisi).toBe(0);
    expect(r.stockInitial).toMatchObject({ articles: 2 });
    expect(banc.ligne('SELECT stock_min FROM articles WHERE code = ?', ['CIM-50'])).toEqual({ stock_min: 20 });
    expect(banc.ligne('SELECT stock_min FROM articles WHERE code = ?', ['ROB-01'])).toEqual({ stock_min: 5 });

    expect(banc.ligne('SELECT depot_id, quantite, quantite_disponible, cout_moyen FROM stocks WHERE article_id = ?', [idDe('CIM-50')]))
      .toEqual({ depot_id: MAGASIN, quantite: 120, quantite_disponible: 120, cout_moyen: 4500 });
    expect(banc.compter('stocks', 'article_id = ?', [idDe('ROB-01')])).toBe(0);
  });

  it('un seul bon d’inventaire pour tout le fichier, qui dit d’où vient le stock', async () => {
    const r = await depot.importMany(FILIALE, [
      ligne({ code: 'CIM-50', prix_achat: 4500, stock_initial: 120 }),
      ligne({ code: 'VIS-5', stock_initial: 3 }),
    ], STOCK);

    const mouvements = banc.lignes<Mouvement>('SELECT * FROM mouvements_stock ORDER BY quantite DESC');
    expect(mouvements).toHaveLength(2);
    expect(new Set(mouvements.map((m) => m.reference))).toEqual(new Set([r.stockInitial?.reference]));
    expect(mouvements[0]).toMatchObject({
      article_id: idDe('CIM-50'), depot_id: MAGASIN, type: 'INVENTAIRE',
      quantite: 120, quantite_avant: 0, quantite_apres: 120,
      // Le serveur recalcule le coût moyen depuis cette colonne : sans elle, le stock repris vaudrait zéro.
      cout_unitaire: 4500,
      motif: STOCK.motif, utilisateur_id: 'utilisateur-1',
    });
    expect(mouvements[0]?.reference_courte).toBe(r.stockInitial?.referenceCourte);
  });

  it('une ligne écartée n’apporte pas son stock', async () => {
    const r = await depot.importMany(FILIALE, [
      ligne({ code: 'EXIST', stock_initial: 50 }),
      ligne({ code: 'NEG', stock_initial: -4 }),
      ligne({ code: 'OK', stock_initial: 7 }),
    ], STOCK);

    expect(r.importes).toBe(1);
    expect(r.ignores.map((i) => i.raison)).toEqual(['code déjà présent dans le catalogue', 'stock initial négatif']);
    expect(banc.lignes('SELECT article_id, quantite FROM stocks')).toEqual([{ article_id: idDe('OK'), quantite: 7 }]);
  });

  it('sans dépôt, les articles sont créés sans stock, et le résultat le compte', async () => {
    const r = await depot.importMany(FILIALE, [ligne({ code: 'CIM-50', stock_initial: 120 }), ligne({ code: 'ROB-01' })]);

    expect(r).toMatchObject({ importes: 2, stockInitial: null, stockNonSaisi: 1 });
    expect(banc.compter('stocks')).toBe(0);
    expect(banc.compter('mouvements_stock')).toBe(0);
  });

  it('sans stock initial dans le fichier, aucun bon n’est écrit', async () => {
    const r = await depot.importMany(FILIALE, [ligne({ code: 'ROB-01' })], STOCK);
    expect(r).toMatchObject({ importes: 1, stockInitial: null, stockNonSaisi: 0 });
    expect(banc.compter('mouvements_stock')).toBe(0);
  });

  it('tout ou rien : un stock qui ne s’écrit pas défait les articles du fichier', async () => {
    // L'écriture du mouvement échoue en cours de route, après celle des articles.
    const original = banc.db.writeTransaction.bind(banc.db);
    banc.db.writeTransaction = ((fn: Parameters<typeof original>[0]) => original(async (tx) => {
      const execute = tx.execute.bind(tx);
      tx.execute = (async (sql: string, params?: unknown[]) => {
        if (sql.includes('INSERT INTO mouvements_stock')) throw new Error('disque plein');
        return execute(sql, params);
      }) as typeof tx.execute;
      return fn(tx);
    })) as typeof original;

    await expect(depot.importMany(FILIALE, [ligne({ code: 'CIM-50', stock_initial: 120 })], STOCK)).rejects.toThrow('disque plein');
    expect(banc.compter('stocks')).toBe(0);
    expect(banc.compter('articles', "code = 'CIM-50'")).toBe(0);
    expect(banc.compter('familles_articles')).toBe(0);
  });
});
