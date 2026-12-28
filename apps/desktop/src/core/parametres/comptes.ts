import { z } from 'zod';
import { filialeDuRattachement } from './etablissements';
import { messageRefusServeur, type FonctionServeur } from './refusServeur';

/**
 * Créer un compte de connexion depuis l'application.
 *
 * Le compte naît sur le serveur, par la fonction `creer_compte` (migration
 * 20261227000000) : le poste n'a que la clé publique et ne peut pas fabriquer
 * un compte Supabase lui-même. Il faut donc le réseau, et seul le
 * superadministrateur y a droit — le serveur le vérifie.
 *
 * Ce module prépare la demande et traduit les refus ; il ne parle pas au
 * serveur (voir `infrastructure/supabase/comptes.ts`).
 */

export const LONGUEUR_MINIMALE_MOT_DE_PASSE = 8;

/**
 * Les règles d'un mot de passe, pour un compte neuf comme pour un changement.
 * `creer_compte` les vérifie de nouveau, en SQL et dans les mêmes mots : on
 * les dit ici pour ne pas attendre le serveur, là-bas pour qu'un poste
 * trafiqué ne les contourne pas. Toute évolution se fait aux deux endroits.
 */
export function verifierForce(motDePasse: string): string | null {
  if (motDePasse.length < LONGUEUR_MINIMALE_MOT_DE_PASSE) {
    return `Le mot de passe doit faire au moins ${LONGUEUR_MINIMALE_MOT_DE_PASSE} caractères.`;
  }
  if (!/[A-Za-z]/.test(motDePasse) || !/[0-9]/.test(motDePasse)) {
    return 'Le mot de passe doit mêler des lettres et des chiffres.';
  }
  return null;
}

export const compteFormSchema = z.object({
  prenom: z.string().trim().max(60).optional().default(''),
  nom: z.string().trim().min(2, 'Nom obligatoire').max(60),
  email: z.string().trim().toLowerCase().email('Adresse e-mail invalide'),
  mot_de_passe: z.string().superRefine((valeur, ctx) => {
    const faiblesse = verifierForce(valeur);
    if (faiblesse) ctx.addIssue({ code: 'custom', message: faiblesse });
  }),
  /** `DIRECTION` ou l'identifiant d'un établissement (voir `etablissements`). */
  rattachement: z.string().min(1, 'Choisissez un établissement'),
  role_id: z.string().min(1, 'Choisissez un rôle'),
});
export type CompteForm = z.infer<typeof compteFormSchema>;
export type CompteFormInput = z.input<typeof compteFormSchema>;

/** Les arguments de `creer_compte`, nommés comme la fonction SQL les attend. */
export interface DemandeCreationCompte {
  p_email: string;
  p_mot_de_passe: string;
  p_nom: string;
  p_prenom: string | null;
  p_role_id: string;
  p_filiale_id: string | null;
}

export function demandeCreationCompte(form: CompteForm): DemandeCreationCompte {
  return {
    p_email: form.email,
    p_mot_de_passe: form.mot_de_passe,
    p_nom: form.nom,
    p_prenom: form.prenom || null,
    p_role_id: form.role_id,
    p_filiale_id: filialeDuRattachement(form.rattachement),
  };
}

/**
 * Sans les caractères qui se confondent à la lecture (0/O, 1/l/I) : le
 * superadministrateur dicte ce mot de passe, ou l'écrit sur un papier.
 */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LONGUEUR_PROPOSEE = 10;
/** Plus grand multiple de la taille de l'alphabet sous 256 : au-delà, un octet biaiserait le tirage. */
const PLAFOND = Math.floor(256 / ALPHABET.length) * ALPHABET.length;

const aleatoireDuSysteme = (n: number): Uint8Array => crypto.getRandomValues(new Uint8Array(n));

/**
 * Un mot de passe provisoire qui passe `verifierForce`. On tire, et on
 * recommence tant que le tirage manque de lettres ou de chiffres — plutôt que
 * de forcer un chiffre à une place connue, ce qui le rendrait prévisible.
 */
export function proposerMotDePasse(aleatoire: (n: number) => Uint8Array = aleatoireDuSysteme): string {
  for (;;) {
    let propose = '';
    while (propose.length < LONGUEUR_PROPOSEE) {
      for (const octet of aleatoire(LONGUEUR_PROPOSEE * 2)) {
        if (octet >= PLAFOND) continue;
        propose += ALPHABET[octet % ALPHABET.length];
        if (propose.length === LONGUEUR_PROPOSEE) break;
      }
    }
    if (!verifierForce(propose)) return propose;
  }
}

/** `creer_compte`, telle que ses refus la nomment. */
export const CREATION_COMPTE: FonctionServeur = {
  geste: 'La création de compte',
  migration: '20261227000000',
  reservee: 'seul le superadministrateur crée des comptes.',
};

/** Le refus de `creer_compte`, dit à l'écran (voir `refusServeur`). */
export function messageRefusCreation(erreur: { code?: string | null; message?: string | null }): string {
  return messageRefusServeur(erreur, CREATION_COMPTE);
}
