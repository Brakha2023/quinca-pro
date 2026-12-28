import { z } from 'zod';
import type { Etablissement, TypeEtablissement } from './etablissements';
import { messageRefusServeur, type FonctionServeur } from './refusServeur';

/**
 * Ouvrir un établissement — une filiale ou une maison mère — depuis l'écran.
 *
 * L'établissement naît sur le serveur, par la fonction `creer_etablissement`
 * (migration 20261227100000), réservée au superadministrateur. Elle le crée
 * d'un seul geste avec ce qu'il faut pour ouvrir le comptoir — un dépôt
 * principal, une caisse principale — et les déclencheurs déjà en place font
 * le reste : sa fiche d'identité (`parametres_filiale`), l'accès des
 * directeurs. Un geste en ligne, donc, comme la création d'un compte : il
 * n'attend pas dans la file d'envoi, et il réussit ou échoue en entier.
 *
 * Ce module prépare la demande et dit les refus avant l'envoi ; il ne parle
 * pas au serveur (voir `infrastructure/supabase/etablissements.ts`).
 */

export const TYPES_ETABLISSEMENT: ReadonlyArray<{ id: TypeEtablissement; libelle: string; detail: string }> = [
  { id: 'FILIALE', libelle: 'Filiale', detail: 'Un point de vente de la maison, avec son stock et ses caisses.' },
  { id: 'MAISON_MERE', libelle: 'Maison mère', detail: 'Le siège. Il vend et stocke comme une filiale, et passe en tête des listes.' },
];

/** La règle du code, dite par le poste et par le serveur dans les mêmes mots. */
export const MOTIF_CODE_ETABLISSEMENT = 'Le code fait 2 à 6 lettres ou chiffres, sans espace ni accent.';

const texteFacultatif = (max: number) => z.string().trim().max(max).optional().default('');

export const etablissementFormSchema = z.object({
  type: z.enum(['FILIALE', 'MAISON_MERE']),
  nom: z.string().trim().min(2, 'Nom obligatoire').max(80),
  /** Court et stable : il nomme l'établissement dans les codes des rôles qui lui sont propres. */
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,6}$/, MOTIF_CODE_ETABLISSEMENT),
  ville: texteFacultatif(60),
  adresse: texteFacultatif(120),
  telephone: texteFacultatif(40),
  responsable: texteFacultatif(80),
});
export type EtablissementForm = z.infer<typeof etablissementFormSchema>;
export type EtablissementFormInput = z.input<typeof etablissementFormSchema>;

/**
 * Les mots qui disent ce qu'est l'établissement, pas où il est : on les saute
 * pour trouver celui qui le distingue (« Filiale **de Bouaké** » → BOU).
 */
const MOTS_GENERIQUES = new Set([
  'FILIALE', 'FILIALES', 'MAISON', 'MERE', 'SIEGE', 'SOCIAL', 'AGENCE', 'SUCCURSALE', 'MAGASIN', 'DEPOT',
  'A', 'AU', 'AUX', 'D', 'DE', 'DES', 'DU', 'EN', 'ET', 'L', 'LA', 'LE', 'LES',
]);

/**
 * Un code à proposer pendant qu'on tape le nom : les trois premières lettres du
 * mot qui nomme le lieu, ou les initiales quand aucun ne le fait (« Maison
 * mère » → MM). Déjà pris, il reçoit un chiffre. Vide quand il n'y a rien de
 * sensé à proposer — on n'invente pas.
 */
export function proposerCodeEtablissement(nom: string, codesPris: Iterable<string>): string {
  const mots = nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  if (mots.length === 0) return '';
  const parlant = mots.find((m) => !MOTS_GENERIQUES.has(m) && m.length >= 2);
  const base = (parlant ?? mots.map((m) => m[0]).join('')).slice(0, 3);
  if (base.length < 2) return '';

  const pris = new Set(Array.from(codesPris, (c) => c.toUpperCase()));
  if (!pris.has(base)) return base;
  for (let suffixe = 2; suffixe <= 9; suffixe++) {
    if (!pris.has(`${base}${suffixe}`)) return `${base}${suffixe}`;
  }
  return '';
}

/**
 * Le code ou le nom déjà pris — ou `null`. Le serveur le vérifie de nouveau,
 * parmi **tous** les établissements, fermés compris : ce poste ne connaît que
 * ceux qui sont ouverts.
 */
export function motifDoublonEtablissement(
  saisie: { code: string; nom: string },
  existants: ReadonlyArray<Pick<Etablissement, 'code' | 'nom'>>,
): { champ: 'code' | 'nom'; message: string } | null {
  const code = saisie.code.trim().toUpperCase();
  const memeCode = existants.find((e) => e.code.toUpperCase() === code);
  if (memeCode) return { champ: 'code', message: `Le code « ${code} » est déjà pris par « ${memeCode.nom} ».` };

  const nomPris = motifNomPris(saisie.nom, existants);
  return nomPris ? { champ: 'nom', message: nomPris } : null;
}

/**
 * Le nom porté par un autre établissement — ouvert ou fermé — aux majuscules
 * et aux espaces près ; ou `null`. `saufId` écarte l'établissement qu'on
 * renomme : il ne se heurte pas à lui-même.
 */
export function motifNomPris(
  nom: string,
  existants: ReadonlyArray<Pick<Etablissement, 'nom'> & { id?: string }>,
  saufId?: string,
): string | null {
  const cherche = nom.trim().toLocaleLowerCase('fr');
  const memeNom = existants.find((e) => (saufId === undefined || e.id !== saufId) && e.nom.trim().toLocaleLowerCase('fr') === cherche);
  return memeNom ? `Un établissement s'appelle déjà « ${memeNom.nom} ».` : null;
}

/**
 * La maison mère qui existe déjà, pour le dire avant d'en déclarer une seconde.
 * Ce n'est pas un refus : rien n'interdit deux sièges, mais c'est rarement
 * ce qu'on veut.
 */
export function maisonMereExistante(existants: ReadonlyArray<Pick<Etablissement, 'nom' | 'type'>>): string | null {
  return existants.find((e) => e.type === 'MAISON_MERE')?.nom ?? null;
}

/** Les arguments de `creer_etablissement`, nommés comme la fonction SQL les attend. */
export interface DemandeCreationEtablissement {
  p_type: TypeEtablissement;
  p_code: string;
  p_nom: string;
  p_ville: string | null;
  p_adresse: string | null;
  p_telephone: string | null;
  p_responsable: string | null;
}

export function demandeCreationEtablissement(form: EtablissementForm): DemandeCreationEtablissement {
  return {
    p_type: form.type,
    p_code: form.code,
    p_nom: form.nom,
    p_ville: form.ville || null,
    p_adresse: form.adresse || null,
    p_telephone: form.telephone || null,
    p_responsable: form.responsable || null,
  };
}

/** `creer_etablissement`, telle que ses refus la nomment. */
export const CREATION_ETABLISSEMENT: FonctionServeur = {
  geste: 'La création d’établissement',
  migration: '20261227100000',
  reservee: 'seul le superadministrateur crée des établissements.',
};

export function messageRefusCreationEtablissement(erreur: { code?: string | null; message?: string | null }): string {
  return messageRefusServeur(erreur, CREATION_ETABLISSEMENT);
}
