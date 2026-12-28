import { beforeEach, describe, expect, it } from 'vitest';
import type { Article } from '../../core/articles';
import { usePOSStore } from './pos.store';

const article: Article = {
  id: 'a1', code: 'CIM-50', designation: 'Ciment 50 kg', famille_id: null, sous_famille: null,
  prix_achat: 5000, prix_vente: 5900, prix_vip: null, tva: 0, stock_min: 0, stock_max: 0,
  unite: 'SAC', poids_tonnes: null, image_url: null, filiale_id: 'f1', est_actif: true,
};

const quantite = () => usePOSStore.getState().lignes.find((l) => l.article_id === 'a1')?.quantite;

describe('ticket en cours', () => {
  beforeEach(() => {
    usePOSStore.getState().viderPanier();
    usePOSStore.getState().ajouterArticle(article, 2);
  });

  it('garde la ligne quand sa quantité tombe à zéro', () => {
    usePOSStore.getState().modifierQuantite('a1', 0);
    expect(usePOSStore.getState().lignes).toHaveLength(1);
    expect(quantite()).toBe(0);
  });

  it('ne descend pas sous zéro', () => {
    usePOSStore.getState().modifierQuantite('a1', -1);
    expect(quantite()).toBe(0);
    usePOSStore.getState().modifierQuantite('a1', Number.NaN);
    expect(quantite()).toBe(0);
  });

  it('seule la corbeille retire la ligne', () => {
    usePOSStore.getState().modifierQuantite('a1', 0);
    usePOSStore.getState().supprimerLigne('a1');
    expect(usePOSStore.getState().lignes).toHaveLength(0);
  });
});
