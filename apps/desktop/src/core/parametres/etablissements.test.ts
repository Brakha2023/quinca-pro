import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DIRECTION, etablissementDuRole, etablissementFromRow, ficheEtablissementFromRow, filialeDuRattachement, filialeRegardee,
  libelleEtablissement, motifRattachement, rattachementDuCompte, recapEtablissements, rolesPourRattachement,
  trierEtablissements, type Etablissement,
} from './etablissements';
import { motifEtablissementRole, type Role } from './roles';

const MM: Etablissement = { id: 'mm', code: 'MM', nom: 'Siège Adjamé', type: 'MAISON_MERE', est_actif: true };
const ABJ: Etablissement = { id: 'abj', code: 'ABJ', nom: 'Filiale Abidjan', type: 'FILIALE', est_actif: true };
const BKE: Etablissement = { id: 'bke', code: 'BKE', nom: 'Filiale Bouaké', type: 'FILIALE', est_actif: true };

const role = (p: Partial<Role> = {}): Role => ({
  id: 'r', code: 'role_r', nom: 'Rôle', description: null, profil: 'CAISSIER',
  est_systeme: false, est_superadmin: false, est_actif: true, filiale_id: null, ...p,
});

const SUPERADMIN = role({ id: 'sa', nom: 'Superadministrateur', profil: 'DIRECTEUR', est_systeme: true, est_superadmin: true });
const DG = role({ id: 'dg', nom: 'Directeur général', profil: 'DIRECTEUR', est_systeme: true });
const CAISSIER = role({ id: 'cai', nom: 'Caissier', est_systeme: true });
const CHEF_BKE = role({ id: 'chef-bke', nom: 'Chef de comptoir', profil: 'GERANT', filiale_id: 'bke' });
const VENDEUR_MM = role({ id: 'vendeur-mm', nom: 'Vendeur siège', filiale_id: 'mm' });
const ANCIEN = role({ id: 'ancien', nom: 'Ancien rôle', est_actif: false });
const TOUS = [SUPERADMIN, DG, CAISSIER, CHEF_BKE, VENDEUR_MM, ANCIEN];
const ids = (liste: Role[]) => liste.map((r) => r.id);

describe('ficheEtablissementFromRow', () => {
  it('reprend les coordonnées ; un champ blanc reste vide', () => {
    expect(ficheEtablissementFromRow({
      id: 'yam', code: 'YAM', nom: 'Filiale Yamoussoukro', type: 'FILIALE', est_active: 1,
      ville: 'Yamoussoukro', adresse: '', telephone: '27 30 64 00 00', responsable: null,
    })).toEqual({
      id: 'yam', code: 'YAM', nom: 'Filiale Yamoussoukro', type: 'FILIALE', est_actif: true,
      ville: 'Yamoussoukro', adresse: null, telephone: '27 30 64 00 00', responsable: null,
    });
  });
});

describe('recapEtablissements', () => {
  it('compte les maisons mères et les filiales', () => {
    expect(recapEtablissements([MM, ABJ, BKE])).toEqual({ nombre: 3, maisons_meres: 1, filiales: 2, fermes: 0 });
    expect(recapEtablissements([])).toEqual({ nombre: 0, maisons_meres: 0, filiales: 0, fermes: 0 });
  });

  it('compte à part les établissements fermés', () => {
    const ferme: Etablissement = { ...BKE, est_actif: false };
    const siegeFerme: Etablissement = { ...MM, id: 'mm2', est_actif: false };
    expect(recapEtablissements([MM, ABJ, ferme, siegeFerme])).toEqual({ nombre: 2, maisons_meres: 1, filiales: 1, fermes: 2 });
  });
});

describe('libelleEtablissement', () => {
  it('nomme la maison mère comme telle', () => {
    expect(libelleEtablissement(MM)).toBe('Siège Adjamé (maison mère)');
  });

  it('ne le répète pas quand son nom le dit déjà', () => {
    expect(libelleEtablissement({ nom: 'Maison mère', type: 'MAISON_MERE' })).toBe('Maison mère');
    expect(libelleEtablissement({ nom: 'Maison Mere Cissé', type: 'MAISON_MERE' })).toBe('Maison Mere Cissé');
  });

  it('laisse une filiale sous son nom', () => {
    expect(libelleEtablissement(ABJ)).toBe('Filiale Abidjan');
  });
});

describe('etablissementFromRow / trierEtablissements', () => {
  it('lit une ligne de `filiales`, et un type inconnu vaut filiale', () => {
    expect(etablissementFromRow({ id: 'x', code: 'X', nom: 'X', type: null, est_active: 0 }))
      .toEqual({ id: 'x', code: 'X', nom: 'X', type: 'FILIALE', est_actif: false });
  });

  it('met la maison mère en tête, puis les filiales par nom', () => {
    expect(trierEtablissements([BKE, ABJ, MM]).map((e) => e.id)).toEqual(['mm', 'abj', 'bke']);
  });
});

describe('rattachement', () => {
  it('un compte de direction n’a pas d’établissement', () => {
    expect(rattachementDuCompte({ profil: 'DIRECTEUR', filiale_id: null })).toBe(DIRECTION);
    expect(filialeDuRattachement(DIRECTION)).toBeNull();
  });

  it('les autres sont rattachés à leur établissement, ou à rien encore', () => {
    expect(rattachementDuCompte({ profil: 'CAISSIER', filiale_id: 'abj' })).toBe('abj');
    expect(rattachementDuCompte({ profil: 'CAISSIER', filiale_id: null })).toBe('');
    expect(filialeDuRattachement('abj')).toBe('abj');
    expect(filialeDuRattachement('')).toBeNull();
  });
});

describe('rolesPourRattachement', () => {
  it('rien tant que l’établissement n’est pas choisi', () => {
    expect(rolesPourRattachement(TOUS, '', { estSuperadmin: true })).toEqual([]);
  });

  it('la direction ne propose que les rôles qui voient toutes les filiales', () => {
    expect(ids(rolesPourRattachement(TOUS, DIRECTION, { estSuperadmin: true }))).toEqual(['sa', 'dg']);
  });

  it('un établissement propose les rôles communs et les siens, pas ceux d’ailleurs', () => {
    expect(ids(rolesPourRattachement(TOUS, 'bke', { estSuperadmin: true }))).toEqual(['cai', 'chef-bke']);
    expect(ids(rolesPourRattachement(TOUS, 'mm', { estSuperadmin: true }))).toEqual(['cai', 'vendeur-mm']);
    expect(ids(rolesPourRattachement(TOUS, 'abj', { estSuperadmin: true }))).toEqual(['cai']);
  });

  it('le rôle superadministrateur ne se propose qu’à un superadministrateur', () => {
    expect(ids(rolesPourRattachement(TOUS, DIRECTION, { estSuperadmin: false }))).toEqual(['dg']);
  });

  it('un rôle désactivé ne se propose pas, sauf celui que le compte porte déjà', () => {
    expect(ids(rolesPourRattachement(TOUS, 'abj', { estSuperadmin: true }))).not.toContain('ancien');
    expect(ids(rolesPourRattachement(TOUS, 'abj', { estSuperadmin: true, garderId: 'ancien' }))).toEqual(['cai', 'ancien']);
  });
});

describe('motifRattachement', () => {
  const nom = (id: string) => [MM, ABJ, BKE].find((e) => e.id === id)?.nom ?? id;

  it('un rôle de direction va à tout le monde : la filiale sera effacée', () => {
    expect(motifRattachement(DG, null, nom)).toBeNull();
    expect(motifRattachement(DG, 'abj', nom)).toBeNull();
  });

  it('un rôle commun demande un établissement', () => {
    expect(motifRattachement(CAISSIER, null, nom)).toBe('Le rôle « Caissier » travaille dans un établissement : choisissez-le.');
    expect(motifRattachement(CAISSIER, 'abj', nom)).toBeNull();
  });

  it('un rôle propre ne va qu’à son établissement — la phrase du serveur, mot pour mot', () => {
    expect(motifRattachement(CHEF_BKE, 'abj', nom))
      .toBe("Le rôle « Chef de comptoir » est propre à « Filiale Bouaké » : il ne se donne qu'à un compte de cet établissement.");
    expect(motifRattachement(CHEF_BKE, 'bke', nom)).toBeNull();
    // Sans établissement nommé, le rôle y rattache le compte (le serveur complète la fiche).
    expect(motifRattachement(CHEF_BKE, null, nom)).toBeNull();
  });
});

describe('etablissementDuRole', () => {
  it('dit où sert un rôle', () => {
    expect(etablissementDuRole(CAISSIER, [MM, ABJ, BKE])).toBe('Toute la maison');
    expect(etablissementDuRole(VENDEUR_MM, [MM, ABJ, BKE])).toBe('Siège Adjamé (maison mère)');
    expect(etablissementDuRole(CHEF_BKE, [MM, ABJ, BKE])).toBe('Filiale Bouaké');
  });

  it('ne tait pas un établissement que le poste ne connaît pas', () => {
    expect(etablissementDuRole(CHEF_BKE, [MM])).toBe('Établissement inconnu sur ce poste');
  });

  it('dit qu’un établissement est fermé', () => {
    expect(etablissementDuRole(CHEF_BKE, [MM, { ...BKE, est_actif: false }])).toBe('Filiale Bouaké — fermé');
  });
});

describe('filialeRegardee', () => {
  const ouvertes = [MM, ABJ];
  const directeur = { estDirecteur: true, filialeDuCompte: null, ouvertes, chargees: true };

  it('un compte de filiale regarde la sienne, quoi qu’on ait choisi', () => {
    expect(filialeRegardee({ estDirecteur: false, filialeDuCompte: 'abj', selection: 'mm', ouvertes, chargees: true })).toBe('abj');
  });

  it('un directeur regarde celle qu’il a choisie, ou le groupe', () => {
    expect(filialeRegardee({ ...directeur, selection: 'abj' })).toBe('abj');
    expect(filialeRegardee({ ...directeur, selection: null })).toBeNull();
  });

  it('une filiale fermée depuis son choix le ramène au groupe', () => {
    expect(filialeRegardee({ ...directeur, selection: 'bke' })).toBeNull();
  });

  it('tant que la liste n’est pas lue, le choix tient', () => {
    expect(filialeRegardee({ ...directeur, selection: 'bke', ouvertes: [], chargees: false })).toBe('bke');
  });
});

/*
 * Le poste annonce les refus du serveur avant l'envoi, et dans ses mots : un
 * gérant ne doit pas lire deux phrases pour une même règle selon que le refus
 * vient de l'écran ou revient du serveur. Ce test lit la migration et y cherche
 * chaque phrase du poste, `%` à la place des noms comme le fait `raise`.
 */
describe('les refus du poste sont ceux du serveur', () => {
  const migration = readFileSync(
    new URL('../../../../../supabase/migrations/20261227000000_comptes_roles_etablissement.sql', import.meta.url),
    'utf-8',
  );
  const enSql = (phrase: string) => phrase.replaceAll("'", "''");
  const gabarit = role({ nom: '%', filiale_id: 'ailleurs' });

  it('un rôle propre à un autre établissement', () => {
    expect(migration).toContain(enSql(motifRattachement(gabarit, 'ici', () => '%')!));
  });

  it('un rôle qui demande un établissement', () => {
    expect(migration).toContain(enSql(motifRattachement(role({ nom: '%' }), null, () => '%')!));
  });

  it('un rôle encore porté ailleurs', () => {
    expect(migration).toContain(enSql(motifEtablissementRole('%', 1)!.replace('par 1 compte', 'par % compte')));
  });
});
