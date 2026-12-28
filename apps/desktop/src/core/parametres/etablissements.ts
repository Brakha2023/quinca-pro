import type { Profil } from '@quinca/shared-types';
import type { Role } from './roles';

/**
 * Les établissements de la maison : la maison mère et ses filiales.
 *
 * La base n'en fait qu'une table (`filiales`, colonne `type`). La maison mère
 * est un établissement comme un autre — elle a ses caisses, son stock, son
 * comptoir — et ce module ne fait que la nommer comme telle dans les listes.
 *
 * Deux règles, portées par le serveur et rappelées ici pour être dites avant
 * l'envoi, dans les mêmes mots :
 *
 *   * un compte est rattaché à un établissement, **sauf s'il dirige** — la
 *     portée « toutes les filiales » n'en a aucun ;
 *   * un rôle sert dans toute la maison, ou dans un seul établissement ; le
 *     second ne se donne qu'aux comptes de cet établissement.
 *
 * Le « rattachement » est la valeur du premier champ des fenêtres de compte :
 * `DIRECTION`, l'identifiant d'un établissement, ou vide tant qu'on n'a pas
 * choisi. Le choix du rattachement décide des rôles proposés.
 */

export type TypeEtablissement = 'MAISON_MERE' | 'FILIALE';

export interface Etablissement {
  id: string;
  code: string;
  nom: string;
  type: TypeEtablissement;
  est_actif: boolean;
}

export function etablissementFromRow(row: {
  id: string;
  code?: string | null;
  nom?: string | null;
  type?: string | null;
  est_active?: number | null;
}): Etablissement {
  return {
    id: row.id,
    code: row.code ?? '',
    nom: row.nom ?? '',
    type: row.type === 'MAISON_MERE' ? 'MAISON_MERE' : 'FILIALE',
    est_actif: row.est_active !== 0,
  };
}

/** Un établissement et ses coordonnées : la liste de l'écran Établissements. */
export interface FicheEtablissement extends Etablissement {
  ville: string | null;
  adresse: string | null;
  telephone: string | null;
  responsable: string | null;
}

export function ficheEtablissementFromRow(row: Parameters<typeof etablissementFromRow>[0] & {
  ville?: string | null;
  adresse?: string | null;
  telephone?: string | null;
  responsable?: string | null;
}): FicheEtablissement {
  return {
    ...etablissementFromRow(row),
    ville: row.ville || null,
    adresse: row.adresse || null,
    telephone: row.telephone || null,
    responsable: row.responsable || null,
  };
}

/** Les ouverts, par type ; les fermés à part — ils ne vendent plus, mais se rouvrent. */
export function recapEtablissements(liste: ReadonlyArray<Pick<Etablissement, 'type' | 'est_actif'>>) {
  const ouverts = liste.filter((e) => e.est_actif);
  const maisons_meres = ouverts.filter((e) => e.type === 'MAISON_MERE').length;
  return { nombre: ouverts.length, maisons_meres, filiales: ouverts.length - maisons_meres, fermes: liste.length - ouverts.length };
}

/** « Siège Adjamé (maison mère) » — sans le répéter si le nom le dit déjà. */
export function libelleEtablissement(e: Pick<Etablissement, 'nom' | 'type'>): string {
  if (e.type !== 'MAISON_MERE' || /maison\s+m[eè]re/i.test(e.nom)) return e.nom;
  return `${e.nom} (maison mère)`;
}

/** La maison mère en tête, puis les filiales par nom. */
export function trierEtablissements<E extends Pick<Etablissement, 'nom' | 'type'>>(liste: E[]): E[] {
  return [...liste].sort((a, b) =>
    (a.type === 'MAISON_MERE' ? 0 : 1) - (b.type === 'MAISON_MERE' ? 0 : 1) || a.nom.localeCompare(b.nom, 'fr'),
  );
}

/** Rattachement d'un compte qui dirige : aucun établissement, il les voit tous. */
export const DIRECTION = 'DIRECTION';
export const LIBELLE_DIRECTION = 'Aucun — direction générale, toutes les filiales';
export const LIBELLE_TOUTE_LA_MAISON = 'Toute la maison';

export function rattachementDuCompte(compte: { profil: Profil; filiale_id: string | null }): string {
  if (compte.profil === 'DIRECTEUR') return DIRECTION;
  return compte.filiale_id ?? '';
}

export function filialeDuRattachement(rattachement: string): string | null {
  return rattachement && rattachement !== DIRECTION ? rattachement : null;
}

type RoleRattachable = Pick<Role, 'id' | 'profil' | 'filiale_id' | 'est_actif' | 'est_superadmin'>;

/**
 * Les rôles qu'un compte peut recevoir, selon son rattachement.
 *
 *   * direction : les rôles qui voient toutes les filiales ;
 *   * établissement : les rôles communs à toute la maison, et les siens ;
 *   * rien de choisi : rien.
 *
 * Le rôle superadministrateur ne se propose qu'à un superadministrateur — le
 * serveur refuse qu'un autre le donne. Un rôle désactivé ne se propose pas,
 * sauf `garderId` : celui que le compte porte déjà, pour qu'il reste lisible.
 */
export function rolesPourRattachement<R extends RoleRattachable>(
  roles: R[],
  rattachement: string,
  options: { estSuperadmin: boolean; garderId?: string | null },
): R[] {
  if (!rattachement) return [];
  return roles.filter((r) => {
    if (!r.est_actif && r.id !== options.garderId) return false;
    if (r.est_superadmin && !options.estSuperadmin) return false;
    if (rattachement === DIRECTION) return r.profil === 'DIRECTEUR';
    return r.profil !== 'DIRECTEUR' && (r.filiale_id === null || r.filiale_id === rattachement);
  });
}

/**
 * Pourquoi ce rôle ne va pas à ce compte — ou `null`. Miroir de
 * `utilisateurs_aligner_role` (migration 20261227000000), phrase comprise.
 *
 * Sans établissement nommé, un rôle propre y rattache le compte : le serveur
 * complète la fiche, ce n'est pas un refus.
 */
export function motifRattachement(
  role: Pick<Role, 'nom' | 'profil' | 'filiale_id'>,
  filialeId: string | null,
  nomEtablissement: (id: string) => string,
): string | null {
  if (role.profil === 'DIRECTEUR') return null;
  if (role.filiale_id && filialeId && filialeId !== role.filiale_id) {
    return `Le rôle « ${role.nom} » est propre à « ${nomEtablissement(role.filiale_id)} » : il ne se donne qu'à un compte de cet établissement.`;
  }
  if (!filialeId && !role.filiale_id) {
    return `Le rôle « ${role.nom} » travaille dans un établissement : choisissez-le.`;
  }
  return null;
}

/** Où sert un rôle, en clair — et que cet endroit est fermé, s'il l'est. */
export function etablissementDuRole(
  role: Pick<Role, 'filiale_id'>,
  etablissements: Array<Pick<Etablissement, 'id' | 'nom' | 'type' | 'est_actif'>>,
): string {
  if (!role.filiale_id) return LIBELLE_TOUTE_LA_MAISON;
  const e = etablissements.find((x) => x.id === role.filiale_id);
  if (!e) return 'Établissement inconnu sur ce poste';
  return e.est_actif ? libelleEtablissement(e) : `${libelleEtablissement(e)} — fermé`;
}

/**
 * La filiale que regarde le poste : celle du compte, ou pour un directeur
 * celle qu'il a choisie dans le sélecteur — `null`, la vue du groupe.
 *
 * Un choix qui ne figure plus parmi les ouvertes — l'établissement a été
 * fermé depuis — ramène au groupe : sans quoi le sélecteur afficherait
 * « Groupe » sur des écrans vides, filtrés sur un établissement que le poste
 * ne reçoit plus. Le choix reste enregistré ; rouvert, l'établissement le
 * retrouve. Tant que la liste n'est pas lue, le choix tient.
 */
export function filialeRegardee(o: {
  estDirecteur: boolean;
  filialeDuCompte: string | null;
  selection: string | null;
  ouvertes: ReadonlyArray<{ id: string }>;
  chargees: boolean;
}): string | null {
  if (!o.estDirecteur) return o.filialeDuCompte;
  if (o.selection === null || !o.chargees) return o.selection;
  return o.ouvertes.some((f) => f.id === o.selection) ? o.selection : null;
}
