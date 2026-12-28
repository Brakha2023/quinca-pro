import { z } from 'zod';
import { formaterFcfa } from '../commun/prix';
import { etablissementFormSchema } from './creationEtablissement';
import type { Etablissement, FicheEtablissement, TypeEtablissement } from './etablissements';
import { messageRefusServeur, type FonctionServeur } from './refusServeur';

/**
 * Modifier, fermer et rouvrir un établissement — réservé au superadministrateur.
 *
 * Trois gestes en ligne, comme la création : `modifier_etablissement`,
 * `fermer_etablissement`, `rouvrir_etablissement` (migration 20261227200000).
 * Le serveur vérifie sur tout ce que le poste ne voit qu'en partie ; ce module
 * prépare la demande et dit les obstacles avant l'envoi, dans les mêmes mots.
 *
 *   * **Modifier** touche au nom, au type et aux coordonnées, pas au code :
 *     il entre dans celui des rôles propres à l'établissement. La fiche
 *     d'identité suit, sauf ce qui y a été réglé à part.
 *   * **Fermer** n'efface rien. L'établissement sort des listes de choix et du
 *     périmètre des directeurs ; ses données quittent les postes et reviennent
 *     s'il rouvre. Un compte actif ou un transfert en route l'empêche.
 *   * **Rouvrir** le rend aux directeurs. Ses comptes désactivés le restent.
 */

/**
 * Les champs de la création. Le code s'y montre, figé : il ne part pas au
 * serveur et ne se valide donc plus — un établissement ouvert à la main dans
 * le SQL Editor a pu en recevoir un que l'écran refuserait aujourd'hui, et
 * cela ne doit pas empêcher d'en corriger le téléphone.
 */
export const modificationEtablissementSchema = etablissementFormSchema.extend({ code: z.string() });
export type ModificationEtablissementForm = z.infer<typeof modificationEtablissementSchema>;
export type ModificationEtablissementInput = z.input<typeof modificationEtablissementSchema>;

export function valeursModification(e: FicheEtablissement): ModificationEtablissementInput {
  return {
    type: e.type,
    nom: e.nom,
    code: e.code,
    ville: e.ville ?? '',
    adresse: e.adresse ?? '',
    telephone: e.telephone ?? '',
    responsable: e.responsable ?? '',
  };
}

/** Les arguments de `modifier_etablissement`, nommés comme la fonction SQL les attend. */
export interface DemandeModificationEtablissement {
  p_id: string;
  p_type: TypeEtablissement;
  p_nom: string;
  p_ville: string | null;
  p_adresse: string | null;
  p_telephone: string | null;
  p_responsable: string | null;
}

export function demandeModificationEtablissement(id: string, form: ModificationEtablissementForm): DemandeModificationEtablissement {
  return {
    p_id: id,
    p_type: form.type,
    p_nom: form.nom,
    p_ville: form.ville || null,
    p_adresse: form.adresse || null,
    p_telephone: form.telephone || null,
    p_responsable: form.responsable || null,
  };
}

/**
 * Ce que le poste sait de l'établissement à fermer : ce qui l'empêche, et ce
 * qui quittera les écrans avec lui. Lu dans la base locale — un directeur y a
 * tout le référentiel de chaque établissement ouvert.
 */
export interface EtatFermeture {
  /** Les comptes actifs qui y sont rattachés, nommés comme le serveur les nomme. */
  comptes_actifs: string[];
  /** Transferts de stock ou d'espèces en route, depuis ou vers lui. */
  transferts_en_route: number;
  articles_en_stock: number;
  valeur_stock: number;
  solde_caisses: number;
  creances_clients: number;
  dettes_fournisseurs: number;
}

export const ETAT_FERMETURE_VIDE: EtatFermeture = {
  comptes_actifs: [], transferts_en_route: 0, articles_en_stock: 0, valeur_stock: 0,
  solde_caisses: 0, creances_clients: 0, dettes_fournisseurs: 0,
};

type Nombre = number | null | undefined;

export function etatFermetureFromRows(
  bilan: {
    transferts_en_route?: Nombre; articles_en_stock?: Nombre; valeur_stock?: Nombre;
    solde_caisses?: Nombre; creances_clients?: Nombre; dettes_fournisseurs?: Nombre;
  } | null | undefined,
  comptes: ReadonlyArray<{ prenom?: string | null; nom?: string | null }>,
): EtatFermeture {
  return {
    // `trim(coalesce(prenom, '') || ' ' || nom)`, comme le serveur.
    comptes_actifs: comptes.map((c) => `${c.prenom ?? ''} ${c.nom ?? ''}`.trim().replace(/\s+/g, ' ')),
    transferts_en_route: bilan?.transferts_en_route ?? 0,
    articles_en_stock: bilan?.articles_en_stock ?? 0,
    valeur_stock: bilan?.valeur_stock ?? 0,
    solde_caisses: bilan?.solde_caisses ?? 0,
    creances_clients: bilan?.creances_clients ?? 0,
    dettes_fournisseurs: bilan?.dettes_fournisseurs ?? 0,
  };
}

/**
 * Ce qui empêche la fermeture, dans l'ordre où `fermer_etablissement` le
 * vérifie et dans ses mots. Vide : la fermeture peut partir.
 */
export function obstaclesFermeture(
  e: Pick<Etablissement, 'id' | 'nom'>,
  etat: EtatFermeture,
  etablissements: ReadonlyArray<Pick<Etablissement, 'id' | 'est_actif'>>,
): string[] {
  const obstacles: string[] = [];
  if (!etablissements.some((x) => x.id !== e.id && x.est_actif)) {
    obstacles.push(`« ${e.nom} » est le dernier établissement ouvert : il ne se ferme pas.`);
  }
  if (etat.comptes_actifs.length > 0) {
    obstacles.push(
      `${etat.comptes_actifs.length} compte(s) actif(s) travaillent encore à « ${e.nom} » (${etat.comptes_actifs.join(', ')}) : rattachez-les à un autre établissement ou désactivez-les d'abord.`,
    );
  }
  if (etat.transferts_en_route > 0) {
    obstacles.push(`${etat.transferts_en_route} transfert(s) sont en route depuis ou vers « ${e.nom} » : réceptionnez-les ou annulez-les d'abord.`);
  }
  return obstacles;
}

/**
 * Ce qui reste dans l'établissement et quittera les postes avec lui. Ce n'est
 * pas un refus : un établissement se ferme aussi après un sinistre. Mais on le
 * dit, pour qu'on transfère le stock et verse la caisse avant, si c'est ce
 * qu'on veut.
 */
export function resteALaFermeture(etat: EtatFermeture): string[] {
  const reste: string[] = [];
  if (etat.articles_en_stock > 0) {
    reste.push(`${etat.articles_en_stock} article(s) en stock, pour ${formaterFcfa(etat.valeur_stock)} au coût moyen`);
  }
  if (Math.round(etat.solde_caisses) !== 0) reste.push(`${formaterFcfa(etat.solde_caisses)} en caisse`);
  if (Math.round(etat.creances_clients) > 0) reste.push(`${formaterFcfa(etat.creances_clients)} de créances clients`);
  if (Math.round(etat.dettes_fournisseurs) > 0) reste.push(`${formaterFcfa(etat.dettes_fournisseurs)} dus aux fournisseurs`);
  return reste;
}

/** La fermeture se confirme en tapant le code de l'établissement. */
export function codeConfirme(saisie: string, code: string): boolean {
  return saisie.trim() !== '' && saisie.trim().toUpperCase() === code.toUpperCase();
}

const MIGRATION = '20261227200000';

export const MODIFICATION_ETABLISSEMENT: FonctionServeur = {
  geste: 'La modification d’établissement', migration: MIGRATION,
  reservee: 'seul le superadministrateur modifie les établissements.',
};
export const FERMETURE_ETABLISSEMENT: FonctionServeur = {
  geste: 'La fermeture d’établissement', migration: MIGRATION,
  reservee: 'seul le superadministrateur ferme les établissements.',
};
export const REOUVERTURE_ETABLISSEMENT: FonctionServeur = {
  geste: 'La réouverture d’établissement', migration: MIGRATION,
  reservee: 'seul le superadministrateur rouvre les établissements.',
};

type ErreurServeur = { code?: string | null; message?: string | null };

export function messageRefusModificationEtablissement(erreur: ErreurServeur): string {
  return messageRefusServeur(erreur, MODIFICATION_ETABLISSEMENT);
}
export function messageRefusFermetureEtablissement(erreur: ErreurServeur): string {
  return messageRefusServeur(erreur, FERMETURE_ETABLISSEMENT);
}
export function messageRefusReouvertureEtablissement(erreur: ErreurServeur): string {
  return messageRefusServeur(erreur, REOUVERTURE_ETABLISSEMENT);
}
