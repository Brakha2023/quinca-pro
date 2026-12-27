import { z } from 'zod';
import { MODES_PAIEMENT, type LigneVenteRow, type ModePaiement, type ModePaiementPropose, type StatutVente, type VenteRow } from '@quinca/shared-types';
import { peutVendreACredit, type Client } from '../clients';
import { arrondirFcfa } from '../commun/prix';
import { genererNumeroPiece } from '../commun/numerotation';
import { calculerTotaux, type LignePanier, type TotauxPanier } from './panier';

export const LIBELLES_MODE_PAIEMENT: Record<ModePaiement, string> = {
  ESPECES: 'Espèces',
  MOBILE_MONEY: 'Mobile money',
  CHEQUE: 'Chèque',
  CREDIT: 'Crédit client',
};

/**
 * Le mode à présenter pour corriger un ticket.
 *
 * Une vente enregistrée avant le retrait du chèque en porte un qui ne se
 * propose plus. La corriger demande donc de dire comment elle est réellement
 * réglée : l'écran part des espèces plutôt que d'un mode qu'il ne sait plus
 * offrir — et plutôt que de le garder en douce, ce qui réécrirait le ticket
 * sous un mode que l'application refuse désormais.
 */
export function modeProposable(mode: string | null | undefined): ModePaiementPropose {
  return (MODES_PAIEMENT as readonly string[]).includes(mode ?? '') ? (mode as ModePaiementPropose) : 'ESPECES';
}

export const LIBELLES_STATUT_VENTE: Record<StatutVente, string> = {
  EN_ATTENTE: 'En attente',
  VALIDEE: 'Validée',
  ANNULEE: 'Annulée',
};


export const paiementSchema = z.object({
  mode_paiement: z.enum(MODES_PAIEMENT),
  /** Montant remis par le client (espèces) ou encaissé (autres modes). Ignoré pour CREDIT. */
  montant_percu: z.coerce.number().min(0).default(0),
});
export type Paiement = z.infer<typeof paiementSchema>;

export const livraisonDemandeSchema = z.object({
  adresse_livraison: z.string().trim().min(1, 'Adresse de livraison obligatoire').max(200),
  date_livraison_prevue: z.string().min(1, 'Date prévue obligatoire'),
  chauffeur: z.string().trim().max(60).optional().default(''),
  vehicule: z.string().trim().max(40).optional().default(''),
});
export type LivraisonDemande = z.infer<typeof livraisonDemandeSchema>;

export interface VenteAEnregistrer {
  lignes: LignePanier[];
  /** Remise accordée sur la vente, **en francs** (voir `calculerTotaux`). */
  remise: number;
  client: Client | null;
  paiement: Paiement;
  livraison: LivraisonDemande | null;
  notes: string;
}

export interface VentePreparee {
  numero: string;
  totaux: TotauxPanier;
  mode_paiement: ModePaiement;
  montant_percu: number;
  /** Ce qui reste dû par le client (créance) après encaissement. */
  reste_a_payer: number;
  /** Rendu au client (espèces uniquement). */
  monnaie: number;
  /** Montant réellement encaissé (perçu − monnaie). */
  montant_encaisse: number;
}

export class VenteInvalideError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VenteInvalideError';
  }
}

/** Poste qui enregistre la vente : le numéro du ticket en dérive, `C01-K7Q-20260922-M3Q2PT`. */
export interface PosteVente {
  /** Code de la caisse, qui préfixe le numéro — un ticket se rattache d'abord à sa caisse. */
  caisse: string;
  /** Code de la machine, pour que deux postes hors ligne ne tirent pas dans le même espace de numéros. */
  code: string;
}

/**
 * Applique les règles de caisse et prépare les montants de la vente.
 *
 * - Espèces : le montant remis doit couvrir le total, la monnaie est rendue.
 * - Mobile money : montant perçu ≤ total ; le reste devient une créance
 *   (client en compte obligatoire).
 * - Crédit : rien n'est perçu ; la créance doit rester dans le plafond du client.
 *
 * Un mode qui ne s'encaisse plus est refusé ici, et pas seulement caché à
 * l'écran : une vente s'enregistre aussi par un appel direct au dépôt, et le
 * chèque retiré du comptoir ne doit revenir par aucun chemin.
 */
export function preparerVente(vente: VenteAEnregistrer, poste: PosteVente, date: Date = new Date()): VentePreparee {
  if (vente.lignes.length === 0) throw new VenteInvalideError('Le ticket est vide');
  if (vente.lignes.some((l) => l.quantite <= 0)) throw new VenteInvalideError('Quantité invalide sur une ligne');

  const totaux = calculerTotaux(vente.lignes, vente.remise);
  if (totaux.total_ttc <= 0) throw new VenteInvalideError('Le total de la vente doit être positif');

  const { mode_paiement } = vente.paiement;
  if (!(MODES_PAIEMENT as readonly string[]).includes(mode_paiement)) {
    throw new VenteInvalideError(
      `« ${LIBELLES_MODE_PAIEMENT[mode_paiement] ?? mode_paiement} » ne s'encaisse pas au comptoir. Portez la vente au compte du client (Crédit) : elle s'y soldera par un règlement.`,
    );
  }
  let montantPercu = arrondirFcfa(vente.paiement.montant_percu);
  let monnaie = 0;

  if (mode_paiement === 'CREDIT') {
    montantPercu = 0;
  } else if (mode_paiement === 'ESPECES') {
    if (montantPercu < totaux.total_ttc) throw new VenteInvalideError('Montant remis insuffisant');
    monnaie = arrondirFcfa(montantPercu - totaux.total_ttc);
  } else if (montantPercu > totaux.total_ttc) {
    throw new VenteInvalideError('Le montant perçu dépasse le total');
  }

  const montantEncaisse = arrondirFcfa(montantPercu - monnaie);
  const reste = arrondirFcfa(totaux.total_ttc - montantEncaisse);

  if (reste > 0) {
    if (!vente.client) throw new VenteInvalideError('Un client en compte est requis pour une vente à crédit ou partielle');
    if (!vente.client.est_actif) throw new VenteInvalideError('Client inactif');
    if (!peutVendreACredit(vente.client, reste)) {
      throw new VenteInvalideError(`Plafond de crédit dépassé (disponible : ${Math.max(vente.client.plafond_credit - vente.client.solde_actuel, 0).toLocaleString('fr-FR')} F)`);
    }
  }

  return {
    numero: genererNumeroPiece({ prefixe: poste.caisse, poste: poste.code, date }),
    totaux,
    mode_paiement,
    montant_percu: montantPercu,
    reste_a_payer: reste,
    monnaie,
    montant_encaisse: montantEncaisse,
  };
}

export interface Vente {
  id: string;
  numero: string;
  date_vente: string;
  client_id: string | null;
  utilisateur_id: string | null;
  caisse_id: string | null;
  filiale_id: string;
  total_brut_ht: number;
  total_remise: number;
  total_net_ht: number;
  total_tva: number;
  total_ttc: number;
  montant_percu: number;
  reste_a_payer: number;
  monnaie: number;
  mode_paiement: ModePaiement;
  statut: StatutVente;
  notes: string | null;
}

export function venteFromRow(row: VenteRow): Vente {
  return {
    id: row.id,
    numero: row.numero ?? '',
    date_vente: row.date_vente ?? '',
    client_id: row.client_id,
    utilisateur_id: row.utilisateur_id,
    caisse_id: row.caisse_id,
    filiale_id: row.filiale_id ?? '',
    total_brut_ht: row.total_brut_ht ?? 0,
    total_remise: row.total_remise ?? 0,
    total_net_ht: row.total_net_ht ?? 0,
    total_tva: row.total_tva ?? 0,
    total_ttc: row.total_ttc ?? 0,
    montant_percu: row.montant_percu ?? 0,
    reste_a_payer: row.reste_a_payer ?? 0,
    monnaie: row.monnaie ?? 0,
    mode_paiement: (row.mode_paiement ?? 'ESPECES') as ModePaiement,
    statut: (row.statut ?? 'EN_ATTENTE') as StatutVente,
    notes: row.notes,
  };
}

export interface LigneVente {
  id: string;
  vente_id: string;
  article_id: string | null;
  code_article: string;
  designation: string;
  quantite: number;
  prix_unitaire_ht: number;
  prix_unitaire_ttc: number;
  remise_percent: number;
  tva_percent: number;
  total_ht: number;
  total_ttc: number;
  /** Dépôt d'où la marchandise est sortie, repris sur la facture. */
  depot_id: string | null;
}

export function ligneVenteFromRow(row: LigneVenteRow): LigneVente {
  return {
    id: row.id,
    vente_id: row.vente_id ?? '',
    article_id: row.article_id,
    code_article: row.code_article ?? '',
    designation: row.designation ?? '',
    quantite: row.quantite ?? 0,
    prix_unitaire_ht: row.prix_unitaire_ht ?? 0,
    prix_unitaire_ttc: row.prix_unitaire_ttc ?? 0,
    remise_percent: row.remise_percent ?? 0,
    tva_percent: row.tva_percent ?? 0,
    total_ht: row.total_ht ?? 0,
    total_ttc: row.total_ttc ?? 0,
    depot_id: row.depot_id,
  };
}
