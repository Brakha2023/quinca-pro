import { z } from 'zod';
import type { TypeReglement } from '@quinca/shared-types';
import { arrondirMontant, formaterFcfa } from './prix';

/**
 * Modifier ou annuler un règlement — versement client ou paiement fournisseur
 * (migration `corriger_reglements`).
 *
 * **Modifier** garde la pièce et son numéro : elle prend les nouvelles
 * valeurs, et l'ancienne ne se relit que dans le journal d'audit. **Annuler**
 * la garde au compte, marquée, avec son motif : elle ne compte plus. Dans les
 * deux cas la caisse **ne s'efface pas** — sa ligne d'origine reste, et des
 * lignes de correction, datées du jour, la rectifient (voir
 * `ecrituresCorrectionReglement`).
 *
 * Deux règlements ne se corrigent pas ici, et le serveur le refuse aussi, mot
 * pour mot (`proteger_reglement`) : celui qui est déjà annulé — une annulation
 * est définitive —, et le paiement fait au comptoir avec une vente, qui vit et
 * meurt avec elle (il se corrige par la vente).
 */

/** Modes qui alimentent physiquement une caisse (les autres vont en banque). */
export const TYPES_EN_CAISSE: ReadonlySet<TypeReglement> = new Set(['ESPECES', 'MOBILE_MONEY']);

/** Ce qu'une correction lit d'un règlement, client ou fournisseur. */
export interface ReglementACorriger {
  numero: string;
  montant: number;
  type_reglement: TypeReglement;
  caisse_id: string | null;
  annule_le: string | null;
  /** Client seulement : le paiement fait au comptoir avec une vente. */
  vente_id?: string | null;
}

/** Ce règlement se modifie et s'annule-t-il ici ? (l'écran n'offre les gestes qu'à lui) */
export function estCorrigeable(r: { annule_le?: string | null; vente_id?: string | null }): boolean {
  return !r.annule_le && !r.vente_id;
}

/** Pourquoi ce règlement ne se modifie ni ne s'annule — ou `null`. */
export function motifNonCorrigeable(r: Pick<ReglementACorriger, 'numero' | 'annule_le' | 'vente_id'>): string | null {
  if (r.annule_le) return `Le règlement ${r.numero} est annulé : il ne se modifie plus.`;
  if (r.vente_id) return `Le règlement ${r.numero} a été payé au comptoir avec sa vente : il se corrige par la vente.`;
  return null;
}

/**
 * La date d'un versement après modification. Le formulaire ne montre que le
 * jour : s'il n'a pas changé, l'horodatage d'origine est gardé — l'heure
 * place le versement entre les factures du même jour au relevé, et la perdre
 * le ferait changer de rang sans que personne l'ait voulu.
 */
export function dateReglementCorrigee(ancienne: string, saisie: string | null | undefined): string {
  if (!saisie || saisie === ancienne.slice(0, 10)) return ancienne;
  return new Date(saisie).toISOString();
}

/** Une annulation se motive : c'est ce que lira celui qui reprendra le compte. */
export const annulationReglementSchema = z.object({
  motif: z.string().trim()
    .min(3, 'Dites pourquoi ce règlement est annulé (3 caractères au moins).')
    .max(200, '200 caractères au plus.'),
});
export type AnnulationReglement = z.infer<typeof annulationReglementSchema>;

/** Le motif retenu, ou l'erreur à montrer : le dépôt refuse ce que le formulaire aurait refusé. */
export function motifAnnulationValide(saisi: string): string {
  const lu = annulationReglementSchema.safeParse({ motif: saisi });
  if (!lu.success) throw new Error(lu.error.issues[0]?.message ?? 'Motif d’annulation invalide.');
  return lu.data.motif;
}

/** Sens d'un règlement au journal de caisse : un client verse, on paie un fournisseur. */
export type SensReglement = 'RECETTE' | 'DEPENSE';

const inverse = (sens: SensReglement): SensReglement => (sens === 'RECETTE' ? 'DEPENSE' : 'RECETTE');

/** Une ligne de correction à écrire au journal de caisse. */
export interface EcritureCorrection {
  caisseId: string | null;
  sens: SensReglement;
  montant: number;
  /** Le mode dont la ligne relève : il décide de la projection du solde sur le poste. */
  type_reglement: TypeReglement;
  description: string;
}

type ValeursCaisse = Pick<ReglementACorriger, 'montant' | 'type_reglement' | 'caisse_id'>;

/**
 * Les lignes de caisse qui rectifient une **modification**.
 *
 * Même caisse, et un mode de même nature (en caisse ou en banque) : une seule
 * ligne, l'écart — un versement de 50 000 ramené à 5 000 fait sortir 45 000.
 * Sinon deux : l'ancien montant repris de l'ancienne caisse, le nouveau porté
 * à la nouvelle. Un écart nul n'écrit rien : changer la date ou la référence
 * ne touche pas la caisse.
 */
export function ecrituresCorrectionReglement(
  sens: SensReglement,
  numero: string,
  ancien: ValeursCaisse,
  nouveau: ValeursCaisse,
): EcritureCorrection[] {
  const memeCaisse = (ancien.caisse_id || null) === (nouveau.caisse_id || null);
  const memeNature = TYPES_EN_CAISSE.has(ancien.type_reglement) === TYPES_EN_CAISSE.has(nouveau.type_reglement);
  if (memeCaisse && memeNature) {
    const ecart = arrondirMontant(nouveau.montant - ancien.montant);
    if (ecart === 0) return [];
    return [{
      caisseId: nouveau.caisse_id,
      sens: ecart > 0 ? sens : inverse(sens),
      montant: Math.abs(ecart),
      type_reglement: nouveau.type_reglement,
      description: `Correction du règlement ${numero} : ${formaterFcfa(ancien.montant)} → ${formaterFcfa(nouveau.montant)}`,
    }];
  }
  return [
    {
      caisseId: ancien.caisse_id, sens: inverse(sens), montant: ancien.montant, type_reglement: ancien.type_reglement,
      description: `Correction du règlement ${numero} : reprise de l'ancienne saisie (${formaterFcfa(ancien.montant)})`,
    },
    {
      caisseId: nouveau.caisse_id, sens, montant: nouveau.montant, type_reglement: nouveau.type_reglement,
      description: `Correction du règlement ${numero} : nouvelle saisie (${formaterFcfa(nouveau.montant)})`,
    },
  ];
}

/** La ligne de caisse qui contre-passe une **annulation** : le montant, en sens inverse. */
export function ecritureAnnulationReglement(sens: SensReglement, numero: string, r: ValeursCaisse, motif: string): EcritureCorrection {
  return {
    caisseId: r.caisse_id,
    sens: inverse(sens),
    montant: r.montant,
    type_reglement: r.type_reglement,
    description: `Annulation du règlement ${numero} : ${motif.trim()}`,
  };
}
