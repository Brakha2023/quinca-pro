import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bancEssai, type BancEssai } from './bancEssai';
import { RolesRepository } from './RolesRepository';

/**
 * Rôles, permissions et affectations.
 *
 * Ce dépôt décide **qui peut faire quoi**. Une erreur n'y coûte pas de l'argent
 * tout de suite : elle ouvre une porte, et c'est plus tard qu'on l'apprend. Les
 * mêmes règles existent côté serveur (déclencheurs et RLS) — ce qui est refusé
 * ici est refusé là-bas —, mais les refuser ici permet de le dire tout de suite
 * et en français, au lieu de laisser l'écriture revenir dans les écritures
 * mises de côté.
 *
 * `definirPermissions` mérite une attention particulière : elle n'écrit que la
 * **différence**. C'est une optimisation qui porte un risque — une différence
 * mal calculée, et le rôle perd des droits que personne n'a décochés.
 */

const FILIALE = 'filiale-1';
const AUTRE_FILIALE = 'filiale-2';

describe('RolesRepository', () => {
  let banc: BancEssai;
  let depot: RolesRepository;

  const permissions = (roleId: string) =>
    banc.lignes<{ permission: string }>('SELECT permission FROM roles_permissions WHERE role_id = ? ORDER BY permission', [
      roleId,
    ]).map((p) => p.permission);

  beforeEach(() => {
    banc = bancEssai();
    banc.semer('filiales', [
      { id: FILIALE, code: 'ABJ', nom: 'Abidjan', est_active: 1 },
      { id: AUTRE_FILIALE, code: 'BKE', nom: 'Bouaké', est_active: 1 },
    ]);
    depot = new RolesRepository(banc.db);
  });

  afterEach(() => banc.fermer());

  describe('création et modification', () => {
    it('dérive le code du nom et crée un rôle actif, ni système ni superadmin', async () => {
      const id = await depot.creer({ nom: 'Chef de rayon', description: 'Encadre le magasin', profil: 'MAGASINIER' });

      const r = banc.ligne<{ code: string; nom: string; profil: string; est_systeme: number; est_superadmin: number; est_actif: number }>(
        'SELECT * FROM roles WHERE id = ?',
        [id],
      )!;
      expect(r.code).toBe('role_chef_de_rayon');
      expect(r.nom).toBe('Chef de rayon');
      expect(r.profil).toBe('MAGASINIER');
      // Un rôle créé à la main n'est jamais livré avec l'application, et ne
      // s'octroie pas les pleins pouvoirs : ces deux-là sont forcés à zéro.
      expect(r.est_systeme).toBe(0);
      expect(r.est_superadmin).toBe(0);
      expect(r.est_actif).toBe(1);
    });

    it('refuse deux rôles qui retomberaient sur le même code', async () => {
      await depot.creer({ nom: 'Chef de rayon', description: '', profil: 'MAGASINIER' });

      // Accents et casse donnent le même code : ce serait deux rôles
      // impossibles à distinguer dans les règles du serveur.
      await expect(depot.creer({ nom: 'CHEF DE RAYON', description: '', profil: 'GERANT' })).rejects.toThrow(
        'Un rôle porte déjà ce nom (role_chef_de_rayon).',
      );
      expect(banc.compter('roles')).toBe(1);
    });

    it('refuse un nom dont on ne peut tirer aucun code', async () => {
      await expect(depot.creer({ nom: '!!!', description: '', profil: 'GERANT' })).rejects.toThrow(
        'Le nom du rôle doit contenir au moins une lettre.',
      );
      expect(banc.compter('roles')).toBe(0);
    });

    it('ne renomme que l’affichage d’un rôle livré, jamais son code ni sa portée', async () => {
      banc.semer('roles', [
        { id: 'role-livre', code: 'role_gerant', nom: 'Gérant', profil: 'GERANT', est_systeme: 1, est_superadmin: 0, est_actif: 1 },
      ]);

      await depot.modifier('role-livre', { nom: 'Responsable de filiale', description: 'Nouveau libellé', profil: 'CAISSIER' }, true);

      const r = banc.ligne<{ code: string; nom: string; profil: string }>('SELECT * FROM roles WHERE id = ?', ['role-livre'])!;
      expect(r.nom).toBe('Responsable de filiale');
      // Le code est cité par les règles de synchronisation et la RLS : le
      // changer couperait l'accès aux données sans rien expliquer.
      expect(r.code).toBe('role_gerant');
      // La portée non plus : elle décide de ce que le poste reçoit.
      expect(r.profil).toBe('GERANT');
    });

    it('met le code à jour quand le rôle est sur mesure', async () => {
      const id = await depot.creer({ nom: 'Chef de rayon', description: '', profil: 'MAGASINIER' });

      await depot.modifier(id, { nom: 'Chef de dépôt', description: '', profil: 'GERANT' }, false);

      const r = banc.ligne<{ code: string; profil: string }>('SELECT * FROM roles WHERE id = ?', [id])!;
      expect(r.code).toBe('role_chef_de_depot');
      expect(r.profil).toBe('GERANT');
    });

    it('ne prend pas son propre code pour un doublon en se renommant', async () => {
      const id = await depot.creer({ nom: 'Chef de rayon', description: '', profil: 'MAGASINIER' });

      await expect(
        depot.modifier(id, { nom: 'Chef de rayon', description: 'description revue', profil: 'MAGASINIER' }, false),
      ).resolves.toBeUndefined();
    });
  });

  describe('suppression', () => {
    it('refuse de supprimer un rôle livré avec l’application', async () => {
      banc.semer('roles', [
        { id: 'role-livre', code: 'role_gerant', nom: 'Gérant', profil: 'GERANT', est_systeme: 1, est_actif: 1 },
      ]);

      await expect(depot.supprimer('role-livre')).rejects.toThrow(/livré avec l'application/);
      expect(banc.compter('roles')).toBe(1);
    });

    it('refuse de supprimer un rôle encore porté, en disant combien de comptes', async () => {
      const id = await depot.creer({ nom: 'Chef de rayon', description: '', profil: 'MAGASINIER' });
      banc.semer('utilisateurs', [
        { id: 'u1', email: 'a@qcf.ci', nom: 'Koné', role_id: id, profil: 'MAGASINIER', filiale_id: FILIALE, est_actif: 1 },
        { id: 'u2', email: 'b@qcf.ci', nom: 'Traoré', role_id: id, profil: 'MAGASINIER', filiale_id: FILIALE, est_actif: 1 },
      ]);

      // Supprimer le rôle laisserait deux comptes sans droits, donc sans accès
      // aux données : le message doit nommer le nombre pour qu'on sache l'ampleur.
      await expect(depot.supprimer(id)).rejects.toThrow('est encore affecté à 2 utilisateur(s)');
      expect(banc.compter('roles')).toBe(1);
    });

    it('emporte les permissions avec le rôle', async () => {
      const id = await depot.creer({ nom: 'Rôle éphémère', description: '', profil: 'CAISSIER' });
      await depot.definirPermissions(id, ['ventes.lire', 'ventes.ecrire']);

      await depot.supprimer(id);

      // Côté serveur c'est la cascade qui s'en charge ; la file d'envoi, elle,
      // veut l'ordre explicite — sans quoi des permissions orphelines resteraient.
      expect(banc.compter('roles')).toBe(0);
      expect(banc.compter('roles_permissions')).toBe(0);
    });

    it('ne touche pas aux permissions des autres rôles', async () => {
      const garde = await depot.creer({ nom: 'Rôle gardé', description: '', profil: 'CAISSIER' });
      const parti = await depot.creer({ nom: 'Rôle parti', description: '', profil: 'CAISSIER' });
      await depot.definirPermissions(garde, ['ventes.lire']);
      await depot.definirPermissions(parti, ['stock.lire']);

      await depot.supprimer(parti);

      expect(permissions(garde)).toEqual(['ventes.lire']);
    });
  });

  describe('definirPermissions — n’écrire que la différence', () => {
    let role: string;

    beforeEach(async () => {
      role = await depot.creer({ nom: 'Caissier comptoir', description: '', profil: 'CAISSIER' });
    });

    it('part de rien et pose la liste demandée', async () => {
      await depot.definirPermissions(role, ['ventes.lire', 'ventes.ecrire', 'clients.lire']);
      expect(permissions(role)).toEqual(['clients.lire', 'ventes.ecrire', 'ventes.lire']);
    });

    it('ajoute et retire pour arriver exactement à la liste voulue', async () => {
      await depot.definirPermissions(role, ['ventes.lire', 'ventes.ecrire', 'clients.lire']);

      await depot.definirPermissions(role, ['ventes.lire', 'stock.lire']);

      // La liste donnée est la liste exacte : ce qui n'y est plus est retiré.
      expect(permissions(role)).toEqual(['stock.lire', 'ventes.lire']);
    });

    it('laisse en place les lignes déjà bonnes, au lieu de les réécrire', async () => {
      await depot.definirPermissions(role, ['ventes.lire', 'ventes.ecrire']);
      const avant = banc.lignes<{ id: string; permission: string }>(
        'SELECT id, permission FROM roles_permissions WHERE role_id = ?',
        [role],
      );

      await depot.definirPermissions(role, ['ventes.lire', 'ventes.ecrire', 'clients.lire']);

      // C'est tout l'intérêt de la méthode : cocher une case ne doit pas faire
      // repartir les quarante autres dans la file d'envoi — chaque ligne
      // renvoyée est une écriture de plus à synchroniser, hors ligne comprise.
      const apres = banc.lignes<{ id: string; permission: string }>(
        'SELECT id, permission FROM roles_permissions WHERE role_id = ?',
        [role],
      );
      for (const ligne of avant) {
        expect(apres.find((a) => a.permission === ligne.permission)?.id).toBe(ligne.id);
      }
    });

    it('vide la liste quand on ne demande plus rien', async () => {
      await depot.definirPermissions(role, ['ventes.lire', 'ventes.ecrire']);

      await depot.definirPermissions(role, []);

      expect(permissions(role)).toEqual([]);
    });

    it('rejouée à l’identique, ne change rien', async () => {
      await depot.definirPermissions(role, ['ventes.lire', 'clients.lire']);
      await depot.definirPermissions(role, ['ventes.lire', 'clients.lire']);

      expect(permissions(role)).toEqual(['clients.lire', 'ventes.lire']);
      // Pas de doublon : une même permission deux fois compterait double dans
      // les écrans qui dénombrent les droits d'un rôle.
      expect(banc.compter('roles_permissions', 'role_id = ?', [role])).toBe(2);
    });

    it('ne pose qu’une ligne pour une permission répétée dans la demande', async () => {
      await depot.definirPermissions(role, ['ventes.lire', 'ventes.lire', 'ventes.lire']);
      expect(permissions(role)).toEqual(['ventes.lire']);
    });

    it('ne déborde pas sur un autre rôle', async () => {
      const voisin = await depot.creer({ nom: 'Magasinier', description: '', profil: 'MAGASINIER' });
      await depot.definirPermissions(voisin, ['stock.lire', 'stock.ecrire']);

      await depot.definirPermissions(role, ['ventes.lire']);

      expect(permissions(voisin)).toEqual(['stock.ecrire', 'stock.lire']);
    });
  });

  describe('affecterRole', () => {
    beforeEach(() => {
      banc.semer('utilisateurs', [
        { id: 'u1', email: 'awa@qcf.ci', nom: 'Koné', prenom: 'Awa', profil: 'CAISSIER', filiale_id: FILIALE, est_actif: 1 },
      ]);
    });

    it('recopie la portée du rôle sur le compte', async () => {
      const role = await depot.creer({ nom: 'Magasinier dépôt', description: '', profil: 'MAGASINIER' });

      await depot.affecterRole('u1', role, AUTRE_FILIALE);

      const u = banc.ligne<{ role_id: string; profil: string; filiale_id: string }>('SELECT * FROM utilisateurs WHERE id = ?', ['u1'])!;
      expect(u.role_id).toBe(role);
      // Le profil n'est plus choisi à la main : il suit le rôle. C'est lui que
      // lisent les règles de synchronisation et la RLS — s'il mentait, le poste
      // recevrait des données qu'il ne doit pas voir.
      expect(u.profil).toBe('MAGASINIER');
      expect(u.filiale_id).toBe(AUTRE_FILIALE);
    });

    it('détache de toute filiale un rôle de direction, même si une filiale est passée', async () => {
      const role = await depot.creer({ nom: 'Direction générale', description: '', profil: 'DIRECTEUR' });

      await depot.affecterRole('u1', role, FILIALE);

      // Un directeur voit le groupe : rester rattaché à une filiale
      // restreindrait justement ce qu'il est censé consolider.
      expect(banc.ligne<{ filiale_id: string | null }>('SELECT filiale_id FROM utilisateurs WHERE id = ?', ['u1'])?.filiale_id).toBeNull();
    });

    it('exige un établissement pour un rôle qui ne dirige pas', async () => {
      const role = await depot.creer({ nom: 'Caissier comptoir', description: '', profil: 'CAISSIER' });

      // « Établissement » et non plus « filiale » : la maison mère en est un,
      // et elle n'est pas une filiale.
      await expect(depot.affecterRole('u1', role, null)).rejects.toThrow(
        'Le rôle « Caissier comptoir » travaille dans un établissement : choisissez-le.',
      );
      // Le compte n'a pas bougé : sans filiale il ne recevrait aucune donnée.
      expect(banc.ligne<{ role_id: string | null }>('SELECT role_id FROM utilisateurs WHERE id = ?', ['u1'])?.role_id).toBeNull();
    });

    it('refuse d’affecter un rôle désactivé', async () => {
      const role = await depot.creer({ nom: 'Ancien poste', description: '', profil: 'CAISSIER' });
      await depot.setActif(role, false);

      await expect(depot.affecterRole('u1', role, FILIALE)).rejects.toThrow(
        'Le rôle « Ancien poste » est désactivé : il ne peut pas être affecté.',
      );
      expect(banc.ligne<{ role_id: string | null }>('SELECT role_id FROM utilisateurs WHERE id = ?', ['u1'])?.role_id).toBeNull();
    });

    it('refuse un rôle qui n’existe pas', async () => {
      await expect(depot.affecterRole('u1', 'role-fantome', FILIALE)).rejects.toThrow('Result set is empty');
    });

    /*
     * Un rôle propre à Bouaké ne va qu'aux comptes de Bouaké. Le serveur le
     * refuse (`utilisateurs_aligner_role`) ; le dire ici évite qu'une écriture
     * parte pour revenir dans les écritures mises de côté.
     */
    it('refuse un rôle propre à un autre établissement, dans les mots du serveur', async () => {
      const role = await depot.creer({ nom: 'Chef de comptoir', description: '', profil: 'GERANT', filiale_id: AUTRE_FILIALE });

      await expect(depot.affecterRole('u1', role, FILIALE)).rejects.toThrow(
        "Le rôle « Chef de comptoir » est propre à « Bouaké » : il ne se donne qu'à un compte de cet établissement.",
      );
      expect(banc.ligne<{ role_id: string | null }>('SELECT role_id FROM utilisateurs WHERE id = ?', ['u1'])?.role_id).toBeNull();
    });

    it('un rôle propre rattache à son établissement le compte qui n’en nomme aucun', async () => {
      const role = await depot.creer({ nom: 'Chef de comptoir', description: '', profil: 'GERANT', filiale_id: AUTRE_FILIALE });

      await depot.affecterRole('u1', role, null);

      const u = banc.ligne<{ role_id: string; filiale_id: string }>('SELECT * FROM utilisateurs WHERE id = ?', ['u1'])!;
      expect(u.role_id).toBe(role);
      expect(u.filiale_id).toBe(AUTRE_FILIALE);
    });
  });

  describe('rôles propres à un établissement', () => {
    const lire = (id: string) =>
      banc.ligne<{ code: string; profil: string; filiale_id: string | null }>('SELECT * FROM roles WHERE id = ?', [id])!;

    it('porte le code de l’établissement : deux filiales ont chacune leur « Chef de comptoir »', async () => {
      const abidjan = await depot.creer({ nom: 'Chef de comptoir', description: '', profil: 'GERANT', filiale_id: FILIALE });
      const bouake = await depot.creer({ nom: 'Chef de comptoir', description: '', profil: 'GERANT', filiale_id: AUTRE_FILIALE });

      expect(lire(abidjan)).toMatchObject({ code: 'role_abj_chef_de_comptoir', filiale_id: FILIALE });
      expect(lire(bouake)).toMatchObject({ code: 'role_bke_chef_de_comptoir', filiale_id: AUTRE_FILIALE });
    });

    it('un rôle de direction n’appartient à aucun établissement, même si on lui en passe un', async () => {
      const id = await depot.creer({ nom: 'Contrôleur', description: '', profil: 'DIRECTEUR', filiale_id: FILIALE });

      // Le serveur le refuserait (CHECK `roles_direction_sans_etablissement`) :
      // l'écriture ne doit même pas partir avec.
      expect(lire(id)).toMatchObject({ code: 'role_controleur', filiale_id: null });
    });

    it('refuse un établissement que le poste ne connaît pas', async () => {
      await expect(depot.creer({ nom: 'Vendeur', description: '', profil: 'CAISSIER', filiale_id: 'filiale-fantome' }))
        .rejects.toThrow('Cet établissement n’est pas connu de ce poste.');
      expect(banc.compter('roles')).toBe(0);
    });

    it('ne rattache pas un rôle tant que des comptes d’ailleurs le portent', async () => {
      const id = await depot.creer({ nom: 'Vendeur', description: '', profil: 'CAISSIER' });
      banc.semer('utilisateurs', [
        { id: 'u1', email: 'a@qcf.ci', nom: 'Koné', role_id: id, profil: 'CAISSIER', filiale_id: FILIALE, est_actif: 1 },
        { id: 'u2', email: 'b@qcf.ci', nom: 'Traoré', role_id: id, profil: 'CAISSIER', filiale_id: FILIALE, est_actif: 1 },
      ]);

      await expect(depot.modifier(id, { nom: 'Vendeur', description: '', profil: 'CAISSIER', filiale_id: AUTRE_FILIALE }, false))
        .rejects.toThrow("Le rôle « Vendeur » est porté par 2 compte(s) d'un autre établissement : donnez-leur un autre rôle d'abord.");
      expect(lire(id).filiale_id).toBeNull();

      // Là où sont ses porteurs, oui — et le code suit l'établissement.
      await depot.modifier(id, { nom: 'Vendeur', description: '', profil: 'CAISSIER', filiale_id: FILIALE }, false);
      expect(lire(id)).toMatchObject({ code: 'role_abj_vendeur', filiale_id: FILIALE });

      // Et redevenir commun à toute la maison est toujours permis.
      await depot.modifier(id, { nom: 'Vendeur', description: '', profil: 'CAISSIER' }, false);
      expect(lire(id)).toMatchObject({ code: 'role_vendeur', filiale_id: null });
    });

    it('l’établissement d’un rôle livré ne bouge pas', async () => {
      banc.semer('roles', [
        { id: 'role-livre', code: 'role_caissier', nom: 'Caissier', profil: 'CAISSIER', est_systeme: 1, est_superadmin: 0, est_actif: 1 },
      ]);

      await depot.modifier('role-livre', { nom: 'Caissier', description: '', profil: 'CAISSIER', filiale_id: FILIALE }, true);

      expect(lire('role-livre')).toMatchObject({ code: 'role_caissier', filiale_id: null });
    });
  });

  describe('comptes', () => {
    beforeEach(() => {
      banc.semer('utilisateurs', [
        { id: 'u1', email: 'awa@qcf.ci', nom: 'Koné', profil: 'CAISSIER', filiale_id: FILIALE, est_actif: 1, doit_changer_mot_de_passe: 0 },
      ]);
    });

    it('désactive un compte sans l’effacer', async () => {
      await depot.setActifUtilisateur('u1', false);

      expect(banc.compter('utilisateurs')).toBe(1);
      expect(banc.ligne<{ est_actif: number }>('SELECT est_actif FROM utilisateurs WHERE id = ?', ['u1'])?.est_actif).toBe(0);
    });

    it('exige un changement de mot de passe à la prochaine connexion', async () => {
      await depot.exigerChangementMotDePasse('u1', true);

      expect(
        banc.ligne<{ doit_changer_mot_de_passe: number }>('SELECT doit_changer_mot_de_passe FROM utilisateurs WHERE id = ?', ['u1'])
          ?.doit_changer_mot_de_passe,
      ).toBe(1);
    });

    it('ne touche pas à l’empreinte hors ligne en désactivant un compte', async () => {
      banc.semer('utilisateurs', [
        { id: 'u2', email: 'b@qcf.ci', nom: 'Traoré', profil: 'CAISSIER', filiale_id: FILIALE, est_actif: 1, empreinte_hors_ligne: 'pbkdf2$empreinte' },
      ]);

      await depot.setActifUtilisateur('u2', false);

      // L'empreinte sert au déverrouillage hors ligne : la perdre en
      // désactivant interdirait toute réactivation sans retour du serveur.
      expect(
        banc.ligne<{ empreinte_hors_ligne: string }>('SELECT empreinte_hors_ligne FROM utilisateurs WHERE id = ?', ['u2'])
          ?.empreinte_hors_ligne,
      ).toBe('pbkdf2$empreinte');
    });
  });
});
