import { describe, expect, it } from 'vitest';
import { depotsParArticle, detailDepots, libelleDepots } from './depotsArticle';

describe('depotsParArticle — la colonne « Dépôt » de la liste des articles', () => {
  it('range les dépôts de chaque article dans l’ordre des lignes', () => {
    const table = depotsParArticle([
      { article_id: 'a1', depot_nom: 'Magasin', quantite: 12 },
      { article_id: 'a2', depot_nom: 'Magasin', quantite: 3 },
      { article_id: 'a1', depot_nom: 'Réserve', quantite: 4.5 },
    ]);
    expect(table.get('a1')).toEqual([
      { depot_nom: 'Magasin', quantite: 12 },
      { depot_nom: 'Réserve', quantite: 4.5 },
    ]);
    expect(table.get('a2')).toEqual([{ depot_nom: 'Magasin', quantite: 3 }]);
  });

  it('écarte un dépôt vidé, et un reste de virgule flottante', () => {
    const table = depotsParArticle([
      { article_id: 'a1', depot_nom: 'Magasin', quantite: 0 },
      { article_id: 'a1', depot_nom: 'Réserve', quantite: 0.1 + 0.2 - 0.3 },
      { article_id: 'a1', depot_nom: 'Chantier', quantite: null },
    ]);
    expect(table.has('a1')).toBe(false);
  });

  it('garde un stock négatif : l’écart est dans ce dépôt-là', () => {
    const table = depotsParArticle([{ article_id: 'a1', depot_nom: 'Magasin', quantite: -2 }]);
    expect(table.get('a1')).toEqual([{ depot_nom: 'Magasin', quantite: -2 }]);
  });

  it('garde un millième, la plus petite quantité affichée', () => {
    expect(depotsParArticle([{ article_id: 'a1', depot_nom: 'Magasin', quantite: 0.001 }]).has('a1')).toBe(true);
  });
});

describe('libelleDepots / detailDepots', () => {
  const presences = [
    { depot_nom: 'Magasin', quantite: 12 },
    { depot_nom: 'Réserve', quantite: 2.5 },
  ];

  it('nomme les dépôts, ou met un tiret', () => {
    expect(libelleDepots(presences)).toBe('Magasin, Réserve');
    expect(libelleDepots([])).toBe('—');
    expect(libelleDepots(undefined)).toBe('—');
  });

  it('donne la quantité de chaque dépôt au survol', () => {
    expect(detailDepots(presences)).toBe('Magasin : 12 · Réserve : 2,5');
    expect(detailDepots(undefined)).toBe('Aucun stock dans les dépôts');
  });
});
