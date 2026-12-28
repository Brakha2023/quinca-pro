import { sensSolde } from '../../core/commun/solde';

export { formaterFcfa } from '../../core/commun/prix';
export { formaterSolde } from '../../core/commun/solde';

/** Couleur d'un solde de tiers à l'écran : rouge ce qui reste dû, bleu un avoir, vert un compte soldé. */
export function tonSolde(solde: number | null | undefined): string {
  const sens = sensSolde(solde);
  return sens === 'du' ? 'text-red-600' : sens === 'avoir' ? 'text-blue-700' : 'text-green-700';
}

export function formaterDate(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
