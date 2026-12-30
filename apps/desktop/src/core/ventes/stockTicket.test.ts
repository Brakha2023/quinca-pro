import { describe, expect, it } from 'vitest';
import type { LignePanier } from './panier';
import { disponibleAuDepot, manquesDeStock, messageManques, peutAjouter, refusAjout } from './stockTicket';

const ligne = (article_id: string, quantite: number): LignePanier => ({
  article_id, code: article_id.toUpperCase(), designation: `Article ${article_id}`, unite: 'u',
  prix_unitaire_ttc: 1000, tva_percent: 18, quantite, remise_percent: 0,
});

describe('manquesDeStock', () => {
  const stocks = new Map([['a', 5], ['b', 1.5], ['c', -2]]);

  it('laisse passer ce que le dépôt couvre, jusqu’à la dernière unité', () => {
    expect(manquesDeStock([ligne('a', 5), ligne('b', 1.5)], stocks)).toEqual([]);
  });

  it('signale la ligne qui demande plus que le disponible', () => {
    expect(manquesDeStock([ligne('a', 6), ligne('b', 1)], stocks)).toEqual([
      { article_id: 'a', designation: 'Article a', demande: 6, disponible: 5 },
    ]);
  });

  it('un article sans stock au dépôt, ou en négatif, n’a rien à donner', () => {
    const manques = manquesDeStock([ligne('inconnu', 1), ligne('c', 1)], stocks);
    expect(manques.map((m) => [m.article_id, m.disponible])).toEqual([['inconnu', 0], ['c', 0]]);
  });

  it('une ligne à zéro ne manque de rien : elle a déjà son propre blocage', () => {
    expect(manquesDeStock([ligne('inconnu', 0)], stocks)).toEqual([]);
  });

  it('compte au millième : 0,1 + 0,2 kg tiennent dans 0,3 kg', () => {
    expect(manquesDeStock([ligne('x', 0.1 + 0.2)], new Map([['x', 0.3]]))).toEqual([]);
  });
});

describe('peutAjouter', () => {
  it('compte ce que le ticket porte déjà', () => {
    expect(peutAjouter([], 'a', 2)).toBe(true);
    expect(peutAjouter([ligne('a', 1)], 'a', 2)).toBe(true);
    expect(peutAjouter([ligne('a', 2)], 'a', 2)).toBe(false);
  });

  it('refuse un article en rupture, même en négatif', () => {
    expect(peutAjouter([], 'a', 0)).toBe(false);
    expect(peutAjouter([], 'a', -3)).toBe(false);
  });

  it('refuse l’unité entière quand il ne reste qu’une fraction', () => {
    expect(peutAjouter([], 'a', 0.5)).toBe(false);
    expect(peutAjouter([], 'a', 0.5, 0.5)).toBe(true);
  });
});

describe('messages', () => {
  it('dit la rupture, ou que tout le stock est déjà au ticket', () => {
    expect(refusAjout('Robinet', 0, 'Magasin annexe'))
      .toBe('Robinet : en rupture (Magasin annexe). L\'article ne peut pas être vendu.');
    expect(refusAjout('Robinet', 2, 'Dépôt principal'))
      .toBe('Robinet : il n\'en reste que 2 en stock (Dépôt principal), déjà au ticket.');
  });

  it('nomme l’article qui manque, ou compte ceux qui manquent', () => {
    const un = manquesDeStock([ligne('a', 1.5)], new Map([['a', 1]]));
    expect(messageManques(un, 'Dépôt principal')).toBe(
      'Stock insuffisant (Dépôt principal) pour Article a : 1 disponible(s), 1,5 au ticket. Baissez la quantité ou retirez l\'article.',
    );
    const deux = manquesDeStock([ligne('a', 2), ligne('b', 2)], new Map());
    expect(messageManques(deux, 'Dépôt principal')).toBe('Stock insuffisant (Dépôt principal) pour 2 articles : baissez leur quantité ou retirez-les.');
  });

  it('disponibleAuDepot ramène le négatif à zéro', () => {
    expect(disponibleAuDepot(new Map([['a', -4]]), 'a')).toBe(0);
    expect(disponibleAuDepot(new Map(), 'a')).toBe(0);
  });
});
