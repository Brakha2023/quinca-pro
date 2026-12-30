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
 * Le signe écrit devant le montant, chez un client comme chez un fournisseur :
 * `-` ce qui reste dû (par le client, ou par la maison au fournisseur), `+`
 * une avance déjà versée. C'est l'inverse du signe de la base. Choix de
 * l'utilisateur, 30 décembre 2026.
 */
export const SIGNES_SOLDE: Record<Exclude<SensSolde, 'solde'>, string> = { du: '-', avoir: '+' };

/**
 * Solde d'un compte client ou fournisseur, avec son signe et son sens :
 * « -150 000 F dû », « +25 000 F avoir », « -425 000 F à payer », « 0 F ».
 *
 * En base, le solde est signé à l'inverse (positif : le client doit, ou nous
 * devons au fournisseur ; négatif : avance versée), car c'est ce qui le fait
 * passer seul d'un sens à l'autre — un avoir de 25 000 suivi d'une facture de
 * 40 000 laisse 15 000 dû. Ce signe-là ne sert qu'au calcul : l'écran, le
 * papier et les fichiers d'import écrivent celui de `SIGNES_SOLDE`, puis le
 * sens en toutes lettres. Un compte soldé n'a ni signe ni mot.
 */
export function formaterSolde(solde: number | null | undefined, tiers: TiersCompte): string {
  const sens = sensSolde(solde);
  const montant = formaterFcfa(Math.abs(Math.round(solde ?? 0)));
  return sens === 'solde' ? montant : `${SIGNES_SOLDE[sens]}${montant} ${MOTS_SOLDE[tiers][sens]}`;
}

/**
 * Un solde écrit avec le signe de l'écran (`-` dû, `+` avance), ramené au
 * signe de la base. Sert aux fichiers d'import, qui suivent l'écran.
 */
export const soldeDepuisSigneEcran = (valeur: number): number => (valeur === 0 ? 0 : -valeur);
