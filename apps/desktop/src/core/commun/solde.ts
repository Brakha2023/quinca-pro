import { formaterFcfa } from './prix';

/** Le tiers dont on lit le compte : le sens d'un solde ne se dit pas pareil chez l'un et chez l'autre. */
export type TiersCompte = 'client' | 'fournisseur';

/** Sens d'un solde lu du côté de la maison : dû par le tiers, ou par la maison, avance déjà versée, ou rien. */
export type SensSolde = 'du' | 'avoir' | 'solde';

/**
 * Les mots écrits après le montant. Chez un client, le positif est ce qu'il
 * nous doit ; chez un fournisseur, ce que nous lui devons. Des deux côtés, le
 * négatif est une avance déjà versée : un avoir.
 */
export const MOTS_SOLDE: Record<TiersCompte, Record<Exclude<SensSolde, 'solde'>, string>> = {
  client: { du: 'dû', avoir: 'avoir' },
  fournisseur: { du: 'à payer', avoir: 'avoir' },
};

/** Le sens d'un solde signé, au franc près : un reliquat de centimes ne fait pas un avoir. */
export function sensSolde(solde: number | null | undefined): SensSolde {
  const v = Math.round(solde ?? 0);
  return v > 0 ? 'du' : v < 0 ? 'avoir' : 'solde';
}

/**
 * Solde d'un compte client ou fournisseur, lisible sans connaître la
 * convention de signe : « 150 000 F dû », « 25 000 F avoir », « 0 F ».
 *
 * En base, le solde reste signé, du point de vue de la maison (positif : le
 * client doit, ou nous devons au fournisseur ; négatif : avance versée), car
 * c'est ce qui le fait passer seul d'un sens à l'autre — un avoir de 25 000
 * suivi d'une facture de 40 000 laisse 15 000 dû. Le signe ne sert qu'au
 * calcul : à l'écran et sur le papier, le montant s'écrit sans lui, avec son
 * sens en toutes lettres.
 */
export function formaterSolde(solde: number | null | undefined, tiers: TiersCompte): string {
  const sens = sensSolde(solde);
  const montant = formaterFcfa(Math.abs(Math.round(solde ?? 0)));
  return sens === 'solde' ? montant : `${montant} ${MOTS_SOLDE[tiers][sens]}`;
}
