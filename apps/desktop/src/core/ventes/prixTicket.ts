import { formaterFcfa } from '../commun/prix';
import type { LignePanier } from './panier';

/**
 * Le prix au comptoir : **un prix modifié doit dépasser le prix d'achat.**
 *
 * Le caissier peut changer le prix d'un article au ticket — on négocie au
 * comptoir —, mais jamais jusqu'à vendre au prix coûtant ou en dessous :
 * l'égalité est refusée aussi, une vente qui ne rapporte rien n'en est pas une.
 * Un prix d'achat non renseigné vaut zéro, et la règle refuse alors le seul
 * prix nul.
 *
 * La règle porte sur le prix **tapé**. Le prix du catalogue — prix de vente, ou
 * prix VIP — passe toujours : c'est le gérant qui l'a fixé, dans les articles,
 * et un article qu'il vend à perte l'est en connaissance de cause. Revenir au
 * prix du catalogue reste donc toujours possible.
 *
 * Une ligne au prix trop bas se signale et bloque l'encaissement, comme un
 * stock insuffisant : le prix tapé n'est pas corrigé en silence. La base juge
 * de nouveau en enregistrant la vente (voir `VentesRepository.enregistrer`).
 *
 * Le prix se compare toutes taxes comprises, comme la marge des articles
 * (`margeArticle`) : prix de vente et prix d'achat s'y comparent tels quels.
 */

/** Les prix d'un article, tels que le catalogue les porte. */
export interface PrixArticle {
  achat: number;
  vente: number;
  vip: number | null;
}

/** Les prix de chaque article de la filiale. Un article absent n'est pas jugé. */
export type PrixArticles = ReadonlyMap<string, PrixArticle>;

/** Les prix d'un article, tels que la base les rend (voir `PRIX_ARTICLES_QUERY`). */
export interface LignePrixArticle {
  id: string;
  prix_achat: number | null;
  prix_vente: number | null;
  prix_vip: number | null;
}

export const prixArticles = (lignes: readonly LignePrixArticle[]): PrixArticles =>
  new Map(lignes.map((l) => [l.id, { achat: l.prix_achat ?? 0, vente: l.prix_vente ?? 0, vip: l.prix_vip }]));

export interface PrixTropBas {
  article_id: string;
  designation: string;
  /** Le prix au ticket. */
  prix: number;
  /** Le prix d'achat qu'il doit dépasser. */
  achat: number;
}

/** Le prix est celui du catalogue : il n'a pas été touché au comptoir. */
export const prixDuCatalogue = (prix: number, article: PrixArticle): boolean =>
  prix === article.vente || (article.vip != null && prix === article.vip);

/** Le prix peut-il rester au ticket ? Celui du catalogue, ou un prix au-dessus du prix d'achat. */
export const prixAccepte = (prix: number, article: PrixArticle): boolean =>
  prixDuCatalogue(prix, article) || prix > article.achat;

/** Les lignes dont le prix, modifié, ne dépasse pas le prix d'achat. */
export function prixSousAchat(lignes: readonly LignePanier[], prix: PrixArticles): PrixTropBas[] {
  return lignes.flatMap((l) => {
    const article = prix.get(l.article_id);
    if (!article || prixAccepte(l.prix_unitaire_ttc, article)) return [];
    return [{ article_id: l.article_id, designation: l.designation, prix: l.prix_unitaire_ttc, achat: article.achat }];
  });
}

/** Pourquoi le ticket ne s'encaisse pas : le prix trop bas, et quoi faire. */
export function messagePrixTropBas(lignes: readonly PrixTropBas[]): string {
  if (lignes.length === 1) {
    const l = lignes[0];
    return `Prix trop bas pour ${l.designation} : ${formaterFcfa(l.prix)} ne dépasse pas le prix d'achat (${formaterFcfa(l.achat)}). `
      + 'Remontez le prix.';
  }
  return `Prix trop bas pour ${lignes.length} articles : un prix modifié doit dépasser le prix d'achat.`;
}

/** La vente porte un prix modifié qui ne dépasse pas le prix d'achat. */
export class PrixSousAchatError extends Error {
  constructor(readonly lignes: readonly PrixTropBas[]) {
    super(`${messagePrixTropBas(lignes)} La vente n'est pas enregistrée.`);
    this.name = 'PrixSousAchatError';
  }
}
