import type { ImputationReglementClientRow } from '@quinca/shared-types';
import { repartirDetteCompte } from '../commun/etatFactures';
import { arrondirMontant, formaterFcfa } from '../commun/prix';
import type { FactureClient } from './compte';

/**
 * Imputation : part d'un versement affectée à une facture. Un versement peut
 * en porter plusieurs ; ce qui n'est imputé à aucune facture reste une avance.
 *
 * `ventes.reste_a_payer` ne bouge jamais : c'est la part laissée à crédit le
 * jour de la vente (voir la migration `imputations_reglements_clients`). Le
 * reste dû d'une facture se calcule ici.
 */
export interface ImputationClient {
  reglement_id: string;
  vente_id: string;
  montant: number;
}

/** Ce qu'il faut d'une facture pour en calculer le reste dû. */
export type FacturePourReste = Pick<FactureClient, 'id' | 'date_vente' | 'reste_a_payer' | 'statut'>;

export function imputationFromRow(row: Pick<ImputationReglementClientRow, 'reglement_id' | 'vente_id' | 'montant'>): ImputationClient {
  return { reglement_id: row.reglement_id ?? '', vente_id: row.vente_id ?? '', montant: row.montant ?? 0 };
}

function sommeParCle(imputations: readonly ImputationClient[], cle: 'vente_id' | 'reglement_id'): Map<string, number> {
  const sommes = new Map<string, number>();
  for (const i of imputations) sommes.set(i[cle], arrondirMontant((sommes.get(i[cle]) ?? 0) + i.montant));
  return sommes;
}

/** Montant imputé sur chaque facture, toutes imputations confondues. */
export const imputeParFacture = (imputations: readonly ImputationClient[]) => sommeParCle(imputations, 'vente_id');

/** Montant imputé par chaque versement. */
export const imputeParVersement = (imputations: readonly ImputationClient[]) => sommeParCle(imputations, 'reglement_id');

/**
 * Reste dû de chaque facture du client.
 *
 * Deux sources, dans cet ordre :
 *   1. les **imputations** : une facture désignée par un versement est payée
 *      d'autant, quoi qu'il arrive au reste du compte ;
 *   2. le **solde du compte**, qui fait foi (le serveur le calcule) : il dit
 *      combien le client doit encore en tout. Ce qui a été versé sans désigner
 *      de facture — les avances, les versements d'avant les imputations —
 *      paie les plus anciennes d'abord ; la dette qui reste porte donc sur les
 *      plus récentes. On la répartit en remontant le temps.
 *
 * Conséquences voulues : la somme des restes ne dépasse jamais le solde ; un
 * client en avoir ne doit aucune facture ; une facture sortie du poste (plus
 * de douze mois) ne fausse rien, puisque le solde, lui, est complet. Une
 * facture annulée ne doit rien.
 */
export function restesDusFactures(
  factures: readonly FacturePourReste[],
  imputations: readonly ImputationClient[],
  soldeClient: number,
): Map<string, number> {
  const impute = imputeParFacture(imputations);
  return repartirDetteCompte(
    factures.map((f) => ({
      id: f.id,
      date: f.date_vente,
      aCredit: f.statut === 'ANNULEE' ? 0 : arrondirMontant(f.reste_a_payer - (impute.get(f.id) ?? 0)),
    })),
    soldeClient,
  );
}

/** Les factures dont il reste quelque chose à payer, avec ce reste, des plus anciennes aux plus récentes. */
export function facturesOuvertes<F extends FacturePourReste>(
  factures: readonly F[],
  imputations: readonly ImputationClient[],
  soldeClient: number,
): Array<F & { reste_du: number }> {
  const restes = restesDusFactures(factures, imputations, soldeClient);
  return factures
    .map((f) => ({ ...f, reste_du: restes.get(f.id) ?? 0 }))
    .filter((f) => f.reste_du > 0)
    .sort((a, b) => a.date_vente.localeCompare(b.date_vente));
}

/**
 * Les factures qu'un versement **qu'on modifie** peut régler : le compte tel
 * qu'il serait sans lui — ses imputations retirées, son montant rendu à la
 * dette. Sans ce retrait, la facture qu'il réglait paraîtrait déjà payée, par
 * lui-même, et ne pourrait plus lui être imputée.
 */
export function facturesOuvertesSansVersement<F extends FacturePourReste>(
  factures: readonly F[],
  imputations: readonly ImputationClient[],
  soldeClient: number,
  versement: { id: string; montant: number },
): Array<F & { reste_du: number }> {
  return facturesOuvertes(
    factures,
    imputations.filter((i) => i.reglement_id !== versement.id),
    arrondirMontant(soldeClient + versement.montant),
  );
}

/**
 * Répartition proposée d'un versement sur les factures choisies : la plus
 * ancienne d'abord, chacune jusqu'à son reste dû. Ce qui dépasse reste une
 * avance ; une facture que le montant n'atteint pas n'est pas imputée.
 */
export function repartirVersement(
  montant: number,
  factures: ReadonlyArray<Pick<FactureClient, 'id' | 'date_vente'> & { reste_du: number }>,
): Map<string, number> {
  const repartition = new Map<string, number>();
  let disponible = Math.max(arrondirMontant(montant), 0);
  for (const f of [...factures].sort((a, b) => a.date_vente.localeCompare(b.date_vente))) {
    if (disponible <= 0) break;
    const part = Math.min(f.reste_du, disponible);
    if (part > 0) repartition.set(f.id, part);
    disponible = arrondirMontant(disponible - part);
  }
  return repartition;
}

/** Ce qu'on demande d'imputer, facture par facture, à l'enregistrement d'un versement. */
export interface ImputationDemandee {
  vente_id: string;
  montant: number;
}

/**
 * Pourquoi ces imputations ne peuvent pas être enregistrées — ou `null`.
 * Une facture ne reçoit pas plus que son reste dû, et l'ensemble ne dépasse
 * pas le versement. Les lignes à zéro sont ignorées (facture décochée).
 */
export function motifImputationsInvalides(
  montantVersement: number,
  demandees: readonly ImputationDemandee[],
  ouvertes: ReadonlyArray<Pick<FactureClient, 'id' | 'numero'> & { reste_du: number }>,
): string | null {
  const parId = new Map(ouvertes.map((f) => [f.id, f]));
  const vues = new Set<string>();
  let total = 0;
  for (const d of demandees) {
    if (d.montant === 0) continue;
    if (d.montant < 0) return 'Le montant imputé sur une facture ne peut pas être négatif.';
    const f = parId.get(d.vente_id);
    if (!f) return 'Une des factures choisies n’a plus rien à payer : rouvrez la fenêtre du versement.';
    if (vues.has(d.vente_id)) return `La facture ${f.numero} est choisie deux fois.`;
    vues.add(d.vente_id);
    if (arrondirMontant(d.montant) > f.reste_du) return `La facture ${f.numero} ne doit plus que ${formaterFcfa(f.reste_du)} : on ne peut pas lui imputer ${formaterFcfa(d.montant)}.`;
    total = arrondirMontant(total + d.montant);
  }
  if (total > arrondirMontant(montantVersement)) return `Les factures choisies reçoivent ${formaterFcfa(total)}, plus que le versement (${formaterFcfa(montantVersement)}). Augmentez le versement ou réduisez les montants imputés.`;
  return null;
}
