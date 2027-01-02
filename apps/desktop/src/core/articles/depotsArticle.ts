/**
 * Où se trouve un article : la colonne « Dépôt » de la liste des articles.
 *
 * Un article n'a pas de dépôt attitré — c'est sa ligne de stock, dépôt par
 * dépôt, qui dit où il est. Un article « est » dans un dépôt tant qu'il y en
 * reste : une ligne retombée à zéro après une vente ou un transfert ne compte
 * plus, sans quoi la colonne citerait un dépôt vidé. Une quantité négative,
 * elle, compte : c'est un écart à voir, et il est dans ce dépôt-là.
 */

/** Une ligne de stock telle que la lit la liste des articles. */
export interface LigneStockDepot {
  article_id: string;
  depot_nom: string | null;
  quantite: number | null;
}

export interface PresenceDepot {
  depot_nom: string;
  quantite: number;
}

/**
 * En millièmes, comme le contrôle de stock du ticket : un reste de virgule
 * flottante (0,1 + 0,2 − 0,3) n'est pas du stock.
 */
const enStock = (quantite: number): boolean => Math.round(quantite * 1000) !== 0;

/**
 * Les dépôts de chaque article, dans l'ordre où arrivent les lignes (la
 * requête les trie par nom de dépôt). Un article sans stock nulle part est
 * absent de la table.
 */
export function depotsParArticle(lignes: readonly LigneStockDepot[]): Map<string, PresenceDepot[]> {
  const parArticle = new Map<string, PresenceDepot[]>();
  for (const ligne of lignes) {
    const quantite = ligne.quantite ?? 0;
    if (!enStock(quantite)) continue;
    const presence = { depot_nom: ligne.depot_nom ?? '—', quantite };
    const liste = parArticle.get(ligne.article_id);
    if (liste) liste.push(presence);
    else parArticle.set(ligne.article_id, [presence]);
  }
  return parArticle;
}

/** Le texte de la colonne : les noms des dépôts, ou un tiret s'il n'y en a aucun. */
export function libelleDepots(presences: readonly PresenceDepot[] | undefined): string {
  if (!presences || presences.length === 0) return '—';
  return presences.map((p) => p.depot_nom).join(', ');
}

/** Le détail au survol : la quantité dans chaque dépôt. */
export function detailDepots(presences: readonly PresenceDepot[] | undefined): string {
  if (!presences || presences.length === 0) return 'Aucun stock dans les dépôts';
  return presences
    .map((p) => `${p.depot_nom} : ${p.quantite.toLocaleString('fr-FR', { maximumFractionDigits: 3 })}`)
    .join(' · ');
}
