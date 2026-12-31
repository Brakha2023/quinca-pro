import { z } from 'zod';
import { TYPES_REGLEMENT, type CaisseRow, type MouvementTresorerieRow, type StatutTransfertFiliale, type TransfertFilialeRow, type TypeMouvementTresorerie } from '@quinca/shared-types';

export interface Caisse {
  id: string;
  code: string;
  nom: string;
  responsable: string | null;
  solde_actuel: number;
  filiale_id: string;
  est_active: boolean;
}

export const caisseFormSchema = z.object({
  code: z.string().trim().min(1, 'Code obligatoire').max(10).transform((s) => s.toUpperCase()),
  nom: z.string().trim().min(1, 'Nom obligatoire').max(60),
  responsable: z.string().trim().max(60).optional().default(''),
  /**
   * L'argent déjà dans la caisse le jour où on l'ouvre dans l'application.
   * Lu **à la création seulement** : il entre au journal comme première ligne
   * (`CATEGORIE_SOLDE_INITIAL`). Ensuite le solde ne se saisit plus, il bouge
   * par les opérations — un solde retapé effacerait ce qui l'explique.
   */
  solde_initial: z.coerce.number().int('Montant en francs, sans centimes').min(0, 'Une caisse ne commence pas à découvert').default(0),
});
export type CaisseForm = z.infer<typeof caisseFormSchema>;
export type CaisseFormInput = z.input<typeof caisseFormSchema>;

export function caisseFromRow(row: CaisseRow): Caisse {
  return { id: row.id, code: row.code ?? '', nom: row.nom ?? '', responsable: row.responsable, solde_actuel: row.solde_actuel ?? 0, filiale_id: row.filiale_id ?? '', est_active: row.est_active !== 0 };
}

/**
 * Catégories **intégrées**, saisissables à la main. La filiale en ajoute
 * d'autres (voir `categories.ts`) ; celles-ci restent dans le code parce que
 * des mouvements les portent déjà et qu'elles ne doivent pas pouvoir
 * disparaître. Les autres codes (VENTE, REGLEMENT_*…) sont générés par les
 * modules métier à partir d'une pièce.
 */
export const CATEGORIES_RECETTE = ['APPORT', 'REMBOURSEMENT', 'AUTRE_RECETTE'] as const;
export const CATEGORIES_DEPENSE = ['TRANSPORT', 'FOURNITURES', 'LOYER', 'SALAIRE', 'ELECTRICITE_EAU', 'ENTRETIEN', 'REPAS', 'AUTRE_DEPENSE'] as const;

/**
 * Le solde initial d'une caisse, saisi à sa création.
 *
 * Il n'a pas de colonne à lui : le serveur calcule le solde d'une caisse en
 * ajoutant chaque ligne de son journal (`cumuler_mouvement_tresorerie`), et
 * refuse le solde qu'un poste lui envoie (`ignorer_cumuls_envoyes`). Une
 * caisse qui arrive avec de l'argent dedans le reçoit donc par une ligne au
 * journal, comme tout le reste : c'est elle qui ouvre l'historique de la caisse.
 */
export const CATEGORIE_SOLDE_INITIAL = 'SOLDE_INITIAL';

/** Catégories propres aux sections du module (jamais saisies à la main dans « Dépense »). */
export const CATEGORIE_VERSEMENT = 'VERSEMENT';
export const CATEGORIE_RETRAIT = 'RETRAIT';
export const CATEGORIE_TRANSFERT_FILIALE = 'TRANSFERT_FILIALE';

/**
 * Reprise du versement d'un ticket remis en attente.
 *
 * L'argent d'une vente entre en caisse à la **validation** (voir
 * `VentesRepository.valider`). Rouvrir le ticket le fait donc ressortir, et
 * cela se lit au journal : la caisse ne perd pas une recette en silence.
 */
export const CATEGORIE_REOUVERTURE_VENTE = 'REOUVERTURE_VENTE';

/**
 * Reprise du paiement d'une dépense remise en attente. Symétrique du cas
 * ci-dessus : une dépense sort de la caisse à sa validation, la rouvrir y fait
 * rentrer l'argent, et la caisse ne gagne pas une recette en silence.
 */
export const CATEGORIE_REOUVERTURE_DEPENSE = 'REOUVERTURE_DEPENSE';

/**
 * Rectifications de la caisse quand un règlement est modifié ou annulé
 * (migration `corriger_reglements`). La ligne d'origine du règlement reste au
 * journal, qui ne s'efface pas : ces lignes la corrigent, datées du jour de la
 * correction et portant le numéro du règlement. Une annulation reprend le
 * montant en sens inverse ; une modification écrit l'écart, ou reprend
 * l'ancien et écrit le nouveau quand la caisse ou la nature du mode change
 * (voir `ecrituresCorrectionReglement`).
 */
export const CATEGORIE_ANNULATION_REGLEMENT_CLIENT = 'ANNULATION_REGLEMENT_CLIENT';
export const CATEGORIE_CORRECTION_REGLEMENT_CLIENT = 'CORRECTION_REGLEMENT_CLIENT';
export const CATEGORIE_ANNULATION_REGLEMENT_FOURNISSEUR = 'ANNULATION_REGLEMENT_FOURNISSEUR';
export const CATEGORIE_CORRECTION_REGLEMENT_FOURNISSEUR = 'CORRECTION_REGLEMENT_FOURNISSEUR';

/**
 * Les catégories dont la **somme signée** dit ce que la caisse détient au titre
 * d'une vente (voir `VentesRepository.versementNet`).
 *
 * Elles étaient écrites en clair dans la requête, et c'était un piège : ajouter
 * une catégorie liée à la vente sans l'inscrire ici fausse le net détenu — et
 * un net faux fait **verser deux fois** à la validation, ou ressortir un
 * montant qui n'est plus là. La liste est donc nommée, à côté des catégories
 * qu'elle rassemble.
 *
 * `CORRECTION_VENTE` n'est plus produit — une vente se corrige avant d'être
 * versée en caisse — mais les mouvements d'avant ce changement le portent :
 * une vente corrigée à l'époque a sa contre-passation sous ce code, et la
 * retirer d'ici relirait son versement comme encore en caisse.
 */
export const CATEGORIES_CAISSE_VENTE: readonly string[] = [
  'VENTE', 'CORRECTION_VENTE', 'ANNULATION_VENTE', CATEGORIE_REOUVERTURE_VENTE,
];

export const LIBELLES_CATEGORIE: Record<string, string> = {
  VENTE: 'Vente', REGLEMENT_CLIENT: 'Règlement client', ANNULATION_VENTE: 'Annulation de vente', REGLEMENT_FOURNISSEUR: 'Règlement fournisseur',
  // `CORRECTION_VENTE` n'est plus produit — une vente se corrige avant d'être
  // versée en caisse —, mais des mouvements d'avant le portent : sans libellé,
  // le journal afficherait le code nu.
  CORRECTION_VENTE: 'Correction de vente', REOUVERTURE_VENTE: 'Réouverture de vente',
  REOUVERTURE_DEPENSE: 'Réouverture de dépense', SOLDE_INITIAL: 'Solde initial',
  ANNULATION_REGLEMENT_CLIENT: 'Annulation de règlement client', CORRECTION_REGLEMENT_CLIENT: 'Correction de règlement client',
  ANNULATION_REGLEMENT_FOURNISSEUR: 'Annulation de règlement fournisseur', CORRECTION_REGLEMENT_FOURNISSEUR: 'Correction de règlement fournisseur',
  TRANSFERT_CAISSE: 'Transfert entre caisses', TRANSFERT_FILIALE: 'Transfert inter-filiale', VERSEMENT: 'Versement', RETRAIT: 'Retrait d’espèces', AVANCE_SALAIRE: 'Avance sur salaire', APPORT: 'Apport de fonds', REMBOURSEMENT: 'Remboursement', AUTRE_RECETTE: 'Autre recette',
  TRANSPORT: 'Transport', FOURNITURES: 'Fournitures', LOYER: 'Loyer', SALAIRE: 'Salaires', ELECTRICITE_EAU: 'Électricité / eau', ENTRETIEN: 'Entretien', REPAS: 'Repas', AUTRE_DEPENSE: 'Autre dépense',
};

export const operationSchema = z.object({
  caisse_id: z.string().min(1, 'Caisse obligatoire'),
  type: z.enum(['RECETTE', 'DEPENSE']),
  categorie: z.string().min(1, 'Catégorie obligatoire'),
  montant: z.coerce.number().positive('Montant > 0'),
  /** Qui dépose ou encaisse : repris en tête de la description et sur le reçu. */
  tiers: z.string().trim().max(80).optional().default(''),
  description: z.string().trim().max(200).optional().default(''),
  reference: z.string().trim().max(60).optional().default(''),
});
export type OperationForm = z.infer<typeof operationSchema>;
export type OperationFormInput = z.input<typeof operationSchema>;

export const transfertCaisseSchema = z
  .object({
    caisse_source_id: z.string().min(1, 'Caisse source obligatoire'),
    caisse_destination_id: z.string().min(1, 'Caisse destination obligatoire'),
    montant: z.coerce.number().positive('Montant > 0'),
    motif: z.string().trim().max(200).optional().default(''),
  })
  .refine((t) => t.caisse_source_id !== t.caisse_destination_id, { message: 'Les deux caisses doivent être différentes', path: ['caisse_destination_id'] });
export type TransfertCaisseForm = z.infer<typeof transfertCaisseSchema>;
export type TransfertCaisseFormInput = z.input<typeof transfertCaisseSchema>;

export interface MouvementTresorerie {
  id: string;
  type: TypeMouvementTresorerie;
  categorie: string;
  montant: number;
  description: string | null;
  reference: string | null;
  caisse_id: string;
  utilisateur_id: string | null;
  date_operation: string;
}

export function mouvementTresorerieFromRow(row: MouvementTresorerieRow): MouvementTresorerie {
  return {
    id: row.id, type: (row.type ?? 'RECETTE') as TypeMouvementTresorerie, categorie: row.categorie ?? '', montant: row.montant ?? 0, description: row.description,
    reference: row.reference, caisse_id: row.caisse_id ?? '', utilisateur_id: row.utilisateur_id, date_operation: row.date_operation ?? '',
  };
}

/**
 * Versement encaissé au guichet : de l'argent qui entre en caisse, au nom de
 * celui qui l'apporte.
 *
 * Aucun compte de tiers n'est touché. Un client qui règle sa créance passe par
 * *Clients → Compte client*, où l'on voit ses factures et où le règlement se
 * lettre : le faire aussi d'ici laisserait deux saisies pour une même somme,
 * sans que rien ne les rapproche.
 */
export const versementSchema = z.object({
  caisse_id: z.string().min(1, 'Caisse obligatoire'),
  remettant: z.string().trim().min(1, 'Nom du remettant obligatoire').max(80),
  montant: z.coerce.number().positive('Montant > 0'),
  type_reglement: z.enum(TYPES_REGLEMENT).default('ESPECES'),
  designation: z.string().trim().max(120).optional().default(''),
  observation: z.string().trim().max(200).optional().default(''),
  reference: z.string().trim().max(60).optional().default(''),
});
export type VersementForm = z.infer<typeof versementSchema>;
export type VersementFormInput = z.input<typeof versementSchema>;

/** Retrait d'espèces de la caisse (remise au gérant, dépôt en banque…). */
export const retraitSchema = z.object({
  caisse_id: z.string().min(1, 'Caisse obligatoire'),
  beneficiaire: z.string().trim().min(1, 'Bénéficiaire obligatoire').max(80),
  montant: z.coerce.number().positive('Montant > 0'),
  motif: z.string().trim().max(200).optional().default(''),
  reference: z.string().trim().max(60).optional().default(''),
});
export type RetraitForm = z.infer<typeof retraitSchema>;
export type RetraitFormInput = z.input<typeof retraitSchema>;

/** Envoi d'espèces vers une autre filiale : la caisse d'arrivée est choisie à la réception. */
export const transfertFilialeSchema = z.object({
  caisse_source_id: z.string().min(1, 'Caisse obligatoire'),
  filiale_destination_id: z.string().min(1, 'Filiale destinataire obligatoire'),
  montant: z.coerce.number().positive('Montant > 0'),
  motif: z.string().trim().max(200).optional().default(''),
});
export type TransfertFilialeForm = z.infer<typeof transfertFilialeSchema>;
export type TransfertFilialeFormInput = z.input<typeof transfertFilialeSchema>;

export interface TransfertFiliale {
  id: string;
  numero: string;
  filiale_source_id: string;
  filiale_destination_id: string;
  caisse_source_id: string;
  caisse_destination_id: string | null;
  montant: number;
  motif: string | null;
  statut: StatutTransfertFiliale;
  date_envoi: string;
  date_reception: string | null;
}

export function transfertFilialeFromRow(row: TransfertFilialeRow): TransfertFiliale {
  return {
    id: row.id, numero: row.numero ?? '', filiale_source_id: row.filiale_source_id ?? '', filiale_destination_id: row.filiale_destination_id ?? '',
    caisse_source_id: row.caisse_source_id ?? '', caisse_destination_id: row.caisse_destination_id, montant: row.montant ?? 0, motif: row.motif,
    statut: (row.statut ?? 'EN_TRANSIT') as StatutTransfertFiliale, date_envoi: row.date_envoi ?? '', date_reception: row.date_reception,
  };
}

export const LIBELLES_STATUT_TRANSFERT: Record<StatutTransfertFiliale, string> = {
  EN_TRANSIT: 'En transit',
  RECU: 'Reçu',
  ANNULE: 'Annulé',
};

/** Un transfert ne se reçoit ou ne s'annule que tant qu'il est en transit. */
export const transfertModifiable = (t: Pick<TransfertFiliale, 'statut'>): boolean => t.statut === 'EN_TRANSIT';

/**
 * Qui peut agir sur un transfert : l'expéditeur peut l'annuler tant qu'il
 * n'est pas arrivé, le destinataire peut l'encaisser.
 */
export function roleFiliale(t: Pick<TransfertFiliale, 'filiale_source_id' | 'filiale_destination_id'>, filialeId: string): 'EXPEDITEUR' | 'DESTINATAIRE' | 'TIERS' {
  if (t.filiale_source_id === filialeId) return 'EXPEDITEUR';
  if (t.filiale_destination_id === filialeId) return 'DESTINATAIRE';
  return 'TIERS';
}
