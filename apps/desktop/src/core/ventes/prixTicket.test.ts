import { describe, expect, it } from 'vitest';
import { formaterFcfa } from '../commun/prix';
import type { LignePanier } from './panier';
import { messagePrixTropBas, prixAccepte, prixArticles, prixDuCatalogue, PrixSousAchatError, prixSousAchat, type PrixArticle } from './prixTicket';

const ligne = (article_id: string, prix: number): LignePanier => ({
  article_id, code: article_id.toUpperCase(), designation: `Article ${article_id}`, unite: 'u',
  prix_unitaire_ttc: prix, tva_percent: 18, quantite: 1, remise_percent: 0,
});

const robinet: PrixArticle = { achat: 10_000, vente: 12_500, vip: 11_000 };

describe('prixAccepte', () => {
  it('accepte un prix modifié au-dessus du prix d’achat, en hausse comme en baisse', () => {
    expect(prixAccepte(15_000, robinet)).toBe(true);
    expect(prixAccepte(10_001, robinet)).toBe(true);
  });

  it('refuse le prix d’achat lui-même, et tout ce qui est en dessous', () => {
    expect(prixAccepte(10_000, robinet)).toBe(false);
    expect(prixAccepte(9_999, robinet)).toBe(false);
    expect(prixAccepte(0, robinet)).toBe(false);
  });

  it('laisse toujours passer le prix du catalogue, même vendu à perte par le gérant', () => {
    const aPerte: PrixArticle = { achat: 5_000, vente: 4_500, vip: 4_000 };
    expect(prixAccepte(4_500, aPerte)).toBe(true);
    expect(prixAccepte(4_000, aPerte)).toBe(true);
    expect(prixAccepte(4_200, aPerte)).toBe(false);
  });

  it('un prix d’achat non renseigné ne refuse que le prix nul', () => {
    const sansAchat: PrixArticle = { achat: 0, vente: 800, vip: null };
    expect(prixAccepte(1, sansAchat)).toBe(true);
    expect(prixAccepte(0, sansAchat)).toBe(false);
  });
});

describe('prixDuCatalogue', () => {
  it('reconnaît le prix de vente et le prix VIP, et lui seul', () => {
    expect(prixDuCatalogue(12_500, robinet)).toBe(true);
    expect(prixDuCatalogue(11_000, robinet)).toBe(true);
    expect(prixDuCatalogue(12_000, robinet)).toBe(false);
    expect(prixDuCatalogue(0, { achat: 0, vente: 800, vip: null })).toBe(false);
  });
});

describe('prixSousAchat', () => {
  const prix = new Map([['a', robinet], ['b', { achat: 300, vente: 500, vip: null }]]);

  it('signale les seules lignes au prix trop bas, avec le prix d’achat à dépasser', () => {
    expect(prixSousAchat([ligne('a', 9_000), ligne('b', 450)], prix)).toEqual([
      { article_id: 'a', designation: 'Article a', prix: 9_000, achat: 10_000 },
    ]);
  });

  it('ne juge pas un article qu’il ne connaît pas', () => {
    expect(prixSousAchat([ligne('inconnu', 0)], prix)).toEqual([]);
  });
});

describe('prixArticles', () => {
  it('lit les prix de la base, un prix absent valant zéro et un VIP absent restant absent', () => {
    const prix = prixArticles([{ id: 'a', prix_achat: null, prix_vente: 800, prix_vip: null }]);
    expect(prix.get('a')).toEqual({ achat: 0, vente: 800, vip: null });
  });
});

describe('messagePrixTropBas', () => {
  it('nomme l’article, son prix et le prix d’achat quand il est seul', () => {
    expect(messagePrixTropBas([{ article_id: 'a', designation: 'Robinet', prix: 9_000, achat: 10_000 }])).toBe(
      `Prix trop bas pour Robinet : ${formaterFcfa(9_000)} ne dépasse pas le prix d'achat (${formaterFcfa(10_000)}). Remontez le prix.`,
    );
  });

  it('compte les articles quand ils sont plusieurs', () => {
    const lignes = [
      { article_id: 'a', designation: 'A', prix: 1, achat: 2 },
      { article_id: 'b', designation: 'B', prix: 1, achat: 2 },
    ];
    expect(messagePrixTropBas(lignes)).toBe("Prix trop bas pour 2 articles : un prix modifié doit dépasser le prix d'achat.");
  });

  it('l’erreur de la base dit aussi que la vente n’est pas enregistrée', () => {
    const erreur = new PrixSousAchatError([{ article_id: 'a', designation: 'A', prix: 1, achat: 2 }]);
    expect(erreur.message).toMatch(/^Prix trop bas pour A : .* La vente n'est pas enregistrée\.$/);
    expect(erreur.lignes).toHaveLength(1);
  });
});
