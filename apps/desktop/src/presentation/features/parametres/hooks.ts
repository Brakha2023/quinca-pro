import { useMemo } from 'react';
import { useQuery } from '@powersync/react';
import type { FilialeRow, ParametresFilialeRow, RoleRow, UtilisateurRow } from '@quinca/shared-types';
import {
  entrepriseFromRow, etatFermetureFromRows, identiteMenu, type IdentiteMenu, ficheEtablissementFromRow, roleFromRow, trierEtablissements,
  utilisateurAdministreFromRow, type Entreprise, type EtatFermeture, type FicheEtablissement, type Role,
  type UtilisateurAdministre,
} from '../../../core/parametres';
import {
  ENTREPRISES_QUERY, ENTREPRISE_DOCUMENT_QUERY, ENTREPRISE_QUERY, IDENTITE_ENSEIGNE_QUERY, LOGO_ENSEIGNE_QUERY,
} from '../../../infrastructure/powersync/repositories/EntrepriseRepository';
import {
  PERMISSIONS_ROLES_QUERY, ROLES_QUERY, UTILISATEURS_QUERY,
} from '../../../infrastructure/powersync/repositories/RolesRepository';
import {
  BILAN_FERMETURE_QUERY, COMPTES_ACTIFS_ETABLISSEMENT_QUERY, parametresBilanFermeture,
} from '../../../infrastructure/powersync/repositories/EtablissementsRepository';

export interface RoleAvecPorteurs extends Role {
  porteurs: number;
}

export function useRoles() {
  const { data, isLoading } = useQuery<RoleRow & { porteurs: number }>(ROLES_QUERY);
  const roles = useMemo<RoleAvecPorteurs[]>(
    () => data.map((row) => ({ ...roleFromRow(row), porteurs: row.porteurs ?? 0 })),
    [data],
  );
  return { roles, isLoading };
}

/**
 * Permissions de tous les rôles, en une lecture : `role_id → permissions`.
 * L'écran coche des cases rôle par rôle, mais le tableau d'ensemble et son
 * impression ont besoin de tout d'un coup.
 */
export function usePermissionsDesRoles() {
  const { data, isLoading } = useQuery<{ role_id: string | null; permission: string | null }>(PERMISSIONS_ROLES_QUERY);
  const parRole = useMemo(() => {
    const index = new Map<string, Set<string>>();
    for (const ligne of data) {
      if (!ligne.role_id || !ligne.permission) continue;
      const jeu = index.get(ligne.role_id) ?? new Set<string>();
      jeu.add(ligne.permission);
      index.set(ligne.role_id, jeu);
    }
    return index;
  }, [data]);
  return { parRole, isLoading };
}

type LigneUtilisateur = UtilisateurRow & {
  role_nom: string | null;
  role_est_superadmin: number | null;
  filiale_nom: string | null;
  filiale_type: string | null;
};

/**
 * La maison mère et les filiales, maison mère en tête.
 *
 * Toutes, fermées comprises — le flux de synchronisation les envoie depuis
 * la migration 20261227200000 : un rôle attaché à un établissement qu'on a
 * fermé doit continuer de dire lequel, et l'écran Établissements de le
 * montrer pour qu'on le rouvre. Ce sont les listes de choix qui écartent les
 * fermés (`est_actif`). Chacun vient avec ses coordonnées.
 */
export function useEtablissements() {
  const { data, isLoading } = useQuery<FilialeRow>('SELECT * FROM filiales');
  const etablissements = useMemo<FicheEtablissement[]>(() => trierEtablissements(data.map(ficheEtablissementFromRow)), [data]);
  return { etablissements, isLoading };
}

/**
 * Ce qui empêche de fermer cet établissement, et ce qui quittera les postes
 * avec lui — lu dans la base locale, vivant : un compte désactivé dans un
 * autre onglet lève l'obstacle sans rouvrir la fenêtre.
 */
export function useEtatFermeture(filialeId: string): { etat: EtatFermeture; isLoading: boolean } {
  const { data: bilan, isLoading: bilanEnCours } = useQuery<Record<string, number | null>>(
    BILAN_FERMETURE_QUERY, parametresBilanFermeture(filialeId),
  );
  const { data: comptes, isLoading: comptesEnCours } = useQuery<{ prenom: string | null; nom: string | null }>(
    COMPTES_ACTIFS_ETABLISSEMENT_QUERY, [filialeId],
  );
  const etat = useMemo(() => etatFermetureFromRows(bilan[0], comptes), [bilan, comptes]);
  return { etat, isLoading: bilanEnCours || comptesEnCours };
}

export function useUtilisateursAdministres() {
  const { data, isLoading } = useQuery<LigneUtilisateur>(UTILISATEURS_QUERY);
  const utilisateurs = useMemo<UtilisateurAdministre[]>(() => data.map(utilisateurAdministreFromRow), [data]);
  return { utilisateurs, isLoading };
}

/**
 * Fiche de la filiale regardée.
 *
 * `absente` distingue « pas encore lue » de « cette filiale n'en a pas » : la
 * seconde se soigne côté serveur (la migration en pose une par filiale), et
 * l'écran doit le dire plutôt que d'ouvrir un formulaire qui n'enregistrera
 * rien.
 */
export function useEntreprise(filialeId: string | null) {
  const { data, isLoading } = useQuery<ParametresFilialeRow>(ENTREPRISE_QUERY, [filialeId ?? '']);
  const entreprise = useMemo<Entreprise | null>(() => (data[0] ? entrepriseFromRow(data[0]) : null), [data]);
  return { entreprise, isLoading, absente: !isLoading && !entreprise && Boolean(filialeId) };
}

export interface EntrepriseListee extends Entreprise {
  filiale_nom: string;
  filiale_code: string;
}

/** Toutes les fiches reçues : le sélecteur de l'écran passe de l'une à l'autre. */
export function useEntreprises() {
  const { data, isLoading } = useQuery<ParametresFilialeRow & { filiale_nom: string | null; filiale_code: string | null }>(
    ENTREPRISES_QUERY,
  );
  const entreprises = useMemo<EntrepriseListee[]>(
    () => data.map((row) => ({
      ...entrepriseFromRow(row),
      filiale_nom: row.filiale_nom ?? '',
      filiale_code: row.filiale_code ?? '',
    })),
    [data],
  );
  return { entreprises, isLoading };
}

/**
 * Fiche dont un document tire son en-tête — voir `ENTREPRISE_DOCUMENT_QUERY`.
 * Distincte de `useEntreprise` : celle-ci ne rend jamais rien quand le poste a
 * au moins une filiale, pour qu'une pièce ne sorte jamais sans papier à en-tête.
 *
 * `enAttente` dit que la fiche n'est pas encore lue : une feuille montée à
 * l'instant de l'impression n'a d'abord ni logo ni adresse. La feuille le
 * signale (`data-entete`) et `imprimerQuandPret` attend qu'elle soit complète.
 */
export function useEntrepriseDocument(filialeId: string | null) {
  const cle = filialeId ?? '';
  const { data, isLoading } = useQuery<ParametresFilialeRow>(ENTREPRISE_DOCUMENT_QUERY, [cle, cle, cle]);
  const entreprise = useMemo<Entreprise | null>(() => (data[0] ? entrepriseFromRow(data[0]) : null), [data]);
  return { entreprise, enAttente: isLoading };
}

/**
 * La maison telle que la barre de menu la montre, tirée de Paramètres →
 * Entreprise & filiales : son logo (`null` tant qu'aucun n'est chargé, voir
 * `LOGO_ENSEIGNE_QUERY`) et son nom (voir `identiteMenu`). `etablissement`
 * sert de nom tant que la fiche n'est pas descendue sur le poste.
 */
export function useEnseigne(filialeId: string | null, etablissement?: string | null): { logo: string | null; identite: IdentiteMenu } {
  const { data: logos } = useQuery<{ logo: string | null }>(LOGO_ENSEIGNE_QUERY, [filialeId ?? '']);
  const { data: fiches } = useQuery<{ nom_commercial: string | null; raison_sociale: string | null; forme_juridique: string | null }>(
    IDENTITE_ENSEIGNE_QUERY, [filialeId ?? ''],
  );
  const fiche = fiches[0] ?? null;
  const identite = useMemo(() => identiteMenu(fiche, etablissement), [fiche, etablissement]);
  return { logo: logos[0]?.logo ?? null, identite };
}
