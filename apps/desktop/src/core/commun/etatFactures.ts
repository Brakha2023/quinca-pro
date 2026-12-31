import { arrondirMontant } from './prix';

/**
 * État de règlement d'une facture, client ou fournisseur : ce qui a été payé,
 * par quoi, et ce qui reste dû aujourd'hui.
 *
 * La facture imprimée le jour de la vente (ou de la réception) dit ce qui
 * restait à payer **ce jour-là**. Un versement fait ensuite sur le compte ne
 * la change pas : c'est ici qu'on lit si elle est réglée depuis.
 */
export type StatutReglementFacture = 'REGLEE' | 'PARTIELLE' | 'NON_REGLEE' | 'ANNULEE';

export const LIBELLES_STATUT_REGLEMENT: Record<StatutReglementFacture, string> = {
  REGLEE: 'Réglée',
  PARTIELLE: 'Réglée en partie',
  NON_REGLEE: 'Non réglée',
  ANNULEE: 'Annulée',
};

/**
 * D'où vient l'argent qui a payé une facture :
 * - `IMMEDIAT` : payé avec la pièce (au comptoir pour une vente) ;
 * - `VERSEMENT` : un versement (ou règlement) qui désigne la facture ;
 * - `COMPTE` : un versement fait sur le compte sans désigner de facture — une
 *   avance, un acompte, un versement d'avant les imputations. Il paie les
 *   plus anciennes factures d'abord ; on sait combien, pas lequel.
 */
export type OriginePaiement = 'IMMEDIAT' | 'VERSEMENT' | 'COMPTE';

export interface PaiementFacture {
  origine: OriginePaiement;
  /** Numéro de la pièce de règlement ; vide quand l'argent vient du compte. */
  piece: string;
  /** Date du règlement ; vide quand l'argent vient du compte. */
  date: string;
  montant: number;
}

export interface EtatFacture {
  id: string;
  numero: string;
  date: string;
  montant: number;
  regle: number;
  reste_du: number;
  statut: StatutReglementFacture;
  paiements: PaiementFacture[];
}

/** Ce qu'il faut d'une facture pour répartir la dette du compte. */
export interface FactureACredit {
  id: string;
  date: string;
  /** Ce qui reste à payer d'après la facture et les règlements qui la désignent. */
  aCredit: number;
}

/**
 * Reste dû de chaque facture, le solde du compte faisant foi.
 *
 * Le solde dit combien le tiers doit en tout. Ce qui a été versé sans
 * désigner de facture paie les plus anciennes d'abord ; la dette qui reste
 * porte donc sur les plus récentes : on la répartit en remontant le temps,
 * chaque facture jusqu'à ce qui lui reste à payer. La somme des restes ne
 * dépasse jamais le solde, et un compte en avoir ne doit aucune facture.
 */
export function repartirDetteCompte(factures: readonly FactureACredit[], soldeCompte: number): Map<string, number> {
  const restes = new Map<string, number>();
  let dette = Math.max(arrondirMontant(soldeCompte), 0);
  const recentesDabord = [...factures].sort((a, b) => b.date.localeCompare(a.date));
  for (const f of recentesDabord) {
    const reste = Math.min(Math.max(arrondirMontant(f.aCredit), 0), dette);
    restes.set(f.id, reste);
    dette = arrondirMontant(dette - reste);
  }
  return restes;
}

/** Réglée, en partie, pas du tout : au franc près, un reliquat de centimes ne laisse pas une facture ouverte. */
export function statutReglement(montant: number, resteDu: number): Exclude<StatutReglementFacture, 'ANNULEE'> {
  if (Math.round(resteDu) <= 0) return 'REGLEE';
  return Math.round(resteDu) >= Math.round(montant) ? 'NON_REGLEE' : 'PARTIELLE';
}

/**
 * Ajoute à la liste des paiements la part payée par le compte : ce qui est
 * réglé sans que la facture ait été désignée. Rien si cette part est nulle.
 */
export function avecPartDuCompte(paiements: PaiementFacture[], montant: number, resteDu: number): PaiementFacture[] {
  const designe = paiements.reduce((s, p) => s + p.montant, 0);
  const parCompte = arrondirMontant(montant - resteDu - designe);
  return Math.round(parCompte) > 0 ? [...paiements, { origine: 'COMPTE', piece: '', date: '', montant: parCompte }] : paiements;
}

/** Totaux d'une liste d'états, annulées exclues. */
export function totauxEtats(etats: readonly EtatFacture[]): { montant: number; regle: number; reste_du: number } {
  return etats.filter((e) => e.statut !== 'ANNULEE').reduce(
    (t, e) => ({ montant: arrondirMontant(t.montant + e.montant), regle: arrondirMontant(t.regle + e.regle), reste_du: arrondirMontant(t.reste_du + e.reste_du) }),
    { montant: 0, regle: 0, reste_du: 0 },
  );
}

/** Le filtre de la liste : toutes, celles qui restent à régler (en partie ou pas du tout), ou celles qui sont réglées. */
export type FiltreEtat = 'TOUTES' | 'A_REGLER' | 'REGLEES';

export function filtrerEtats(etats: readonly EtatFacture[], filtre: FiltreEtat): EtatFacture[] {
  if (filtre === 'A_REGLER') return etats.filter((e) => e.statut === 'NON_REGLEE' || e.statut === 'PARTIELLE');
  if (filtre === 'REGLEES') return etats.filter((e) => e.statut === 'REGLEE');
  return [...etats];
}

/** Ce qu'a été un paiement, dit à la manière du tiers : un client verse, on règle un fournisseur. */
export function libellePaiement(p: PaiementFacture, tiers: 'client' | 'fournisseur'): string {
  const piece = p.piece ? ` ${p.piece}` : '';
  if (p.origine === 'IMMEDIAT') return `Payé au comptoir${piece}`;
  if (p.origine === 'VERSEMENT') return `${tiers === 'client' ? 'Versement' : 'Règlement'}${piece}`;
  return tiers === 'client' ? 'Avances et versements du compte' : 'Acomptes et règlements globaux';
}

/** Le bandeau qui coiffe une facture rééditée depuis le compte : son état d'aujourd'hui, en un mot. */
export const MENTIONS_ETAT: Record<StatutReglementFacture, string> = {
  REGLEE: 'FACTURE RÉGLÉE',
  PARTIELLE: 'FACTURE RÉGLÉE EN PARTIE',
  NON_REGLEE: 'FACTURE NON RÉGLÉE',
  ANNULEE: 'FACTURE ANNULÉE',
};
