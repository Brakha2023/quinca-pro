import { formaterQuantite, type LignePanier } from './panier';

/**
 * Le stock au comptoir : **on ne vend pas ce que le dépôt n'a pas.**
 *
 * La règle vaut pour tout le monde, sans exception de rôle. Une marchandise
 * présente en rayon mais absente du stock se régularise d'abord — entrée,
 * inventaire —, ce qui laisse une trace et un responsable ; une vente forcée
 * laissait un stock négatif que personne n'expliquait.
 *
 * Le ticket le dit avant l'encaissement : l'article en rupture n'y entre pas,
 * une ligne qui demande plus que le dépôt n'en a se signale et bloque la vente.
 * La base garde le dernier mot (`appliquerMouvement`) : entre la saisie et
 * l'encaissement, une autre caisse a pu vider le rayon.
 *
 * Le disponible est celui du **dépôt de vente** : quantité moins réservée, telle
 * que la sortie de stock la juge. Changer de dépôt change donc le verdict.
 */

/** Disponible de chaque article au dépôt de vente. Un article absent n'y a rien. */
export type StocksDisponibles = ReadonlyMap<string, number>;

export interface ManqueStock {
  article_id: string;
  designation: string;
  /** Quantité au ticket. */
  demande: number;
  /** Ce que le dépôt peut donner, jamais moins que zéro. */
  disponible: number;
}

/*
 * Les quantités se vendent au millième (« 1,5 » kg de pointes) : on compare
 * en millièmes, pour qu'un 0,1 + 0,2 de virgule flottante ne fasse pas
 * manquer ce qui est là.
 */
const millieme = (quantite: number): number => Math.round(quantite * 1000);

/** Disponible d'un article au dépôt, ramené à zéro s'il est négatif. */
export const disponibleAuDepot = (stocks: StocksDisponibles, articleId: string): number =>
  Math.max(stocks.get(articleId) ?? 0, 0);

/** Les lignes du ticket qui demandent plus que le dépôt n'en a. Une ligne à zéro ne manque de rien. */
export function manquesDeStock(lignes: readonly LignePanier[], stocks: StocksDisponibles): ManqueStock[] {
  return lignes
    .filter((l) => l.quantite > 0 && millieme(l.quantite) > millieme(disponibleAuDepot(stocks, l.article_id)))
    .map((l) => ({
      article_id: l.article_id,
      designation: l.designation,
      demande: l.quantite,
      disponible: disponibleAuDepot(stocks, l.article_id),
    }));
}

/**
 * L'article peut-il recevoir `ajout` de plus au ticket ? Ce qui y est déjà
 * compte : le troisième robinet douchetté n'existe pas si le dépôt en a deux.
 */
export function peutAjouter(lignes: readonly LignePanier[], articleId: string, disponible: number, ajout = 1): boolean {
  const auTicket = lignes.find((l) => l.article_id === articleId)?.quantite ?? 0;
  return millieme(auTicket + ajout) <= millieme(Math.max(disponible, 0));
}

/**
 * Pourquoi l'article n'entre pas au ticket. Le dépôt se nomme entre
 * parenthèses : il s'appelle souvent lui-même « Dépôt principal ».
 */
export function refusAjout(designation: string, disponible: number, depot: string): string {
  return disponible > 0
    ? `${designation} : il n'en reste que ${formaterQuantite(disponible)} en stock (${depot}), déjà au ticket.`
    : `${designation} : en rupture (${depot}). L'article ne peut pas être vendu.`;
}

/** Pourquoi le ticket ne s'encaisse pas : ce qui manque, et quoi faire. */
export function messageManques(manques: readonly ManqueStock[], depot: string): string {
  if (manques.length === 1) {
    const m = manques[0];
    return `Stock insuffisant (${depot}) pour ${m.designation} : ${formaterQuantite(m.disponible)} disponible(s), `
      + `${formaterQuantite(m.demande)} au ticket. Baissez la quantité ou retirez l'article.`;
  }
  return `Stock insuffisant (${depot}) pour ${manques.length} articles : baissez leur quantité ou retirez-les.`;
}
