/**
 * Paramètres : rôles, permissions, comptes.
 *
 * Le scénario crée un rôle depuis l'écran, lui donne des permissions, l'affecte
 * à un compte, puis vérifie la seule chose qui compte vraiment : l'application
 * ne montre que ce que le rôle ouvre. Aucun backend requis — les rôles livrés
 * sont posés dans la base locale à l'image de ce que fait la migration.
 *
 * La création d'un compte et la vie d'un établissement — l'ouvrir, le
 * modifier, le fermer, le rouvrir —, elles, partent au serveur (`creer_compte`,
 * `creer_etablissement`, `modifier_etablissement`, `fermer_etablissement`,
 * `rouvrir_etablissement`) : les routes sont imitées, et le scénario relit ce
 * que le poste leur a envoyé. Que les fonctions SQL fassent ce qu'elles disent
 * s'éprouve ailleurs, sur une base Postgres jetable — voir les migrations
 * 20261227000000, 20261227100000 et 20261227200000.
 */
const { ouvrirNavigateur, simulerSession, verifier, BASE_URL } = require('./browser.cjs');

const texteDe = async (page, selecteur) => (await page.textContent(selecteur)).replace(/\s+/g, ' ');

/**
 * Pose les cinq rôles livrés, tels que la migration 20260927000000 les pose,
 * une maison mère à côté de la filiale du poste d'essai, et un établissement
 * fermé — le flux de synchronisation les envoie aussi (migration 20261227200000).
 */
async function poserRolesLivres(page) {
  return page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const { ROLES_SYSTEME } = await import('/src/core/parametres/index.ts');
    await db.execute("INSERT OR REPLACE INTO filiales (id, code, nom, type, est_active) VALUES ('filiale-mm', 'MM', 'Siège Adjamé', 'MAISON_MERE', 1)");
    await db.execute("INSERT OR REPLACE INTO filiales (id, code, nom, type, ville, est_active) VALUES ('filiale-old', 'OLD', 'Ancien dépôt de Treichville', 'FILIALE', 'Abidjan', 0)");
    for (const r of ROLES_SYSTEME) {
      const id = `role-${r.code}`;
      await db.execute(
        'INSERT OR REPLACE INTO roles (id, code, nom, description, profil, est_systeme, est_superadmin, est_actif) VALUES (?,?,?,?,?,1,?,1)',
        [id, r.code, r.nom, `Rôle livré : ${r.nom}`, r.profil, r.est_superadmin ? 1 : 0],
      );
      if (r.permissions === '*') continue;
      for (const p of r.permissions) {
        await db.execute('INSERT OR REPLACE INTO roles_permissions (id, role_id, permission) VALUES (?,?,?)', [crypto.randomUUID(), id, p]);
      }
    }
    await db.execute(
      "INSERT OR REPLACE INTO utilisateurs (id, email, nom, prenom, profil, role_id, filiale_id, est_actif, doit_changer_mot_de_passe) VALUES ('u-neuf','nouveau@cisse-freres.ci','Ouattara','Fatou','CAISSIER',NULL,'filiale-test',1,0)",
    );
    await db.execute(
      "INSERT OR REPLACE INTO utilisateurs (id, email, nom, prenom, profil, role_id, filiale_id, est_actif, doit_changer_mot_de_passe) VALUES ('u-mag','bakayoko@cisse-freres.ci','Bakayoko','Issa','MAGASINIER','role-role_magasinier','filiale-test',1,0)",
    );
  });
}

(async () => {
  const { browser, page, erreurs } = await ouvrirNavigateur();
  await simulerSession(page, { profil: 'DIRECTEUR' });
  await poserRolesLivres(page);

  console.log('Les rôles livrés');
  await page.goto(`${BASE_URL}/#/parametres`);
  await page.reload({ waitUntil: 'networkidle' });
  // Sans section, l'écran ouvre la première du menu — l'identité de la maison.
  await page.waitForURL(/#\/parametres\/entreprise$/);
  verifier(true, 'sans section, le menu ouvre la première section');

  await page.goto(`${BASE_URL}/#/parametres/roles`);
  await page.reload({ waitUntil: 'networkidle' });
  // La requête est vivante : elle revient après le premier rendu.
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="role-role_"]').length >= 6);

  verifier((await texteDe(page, '[data-testid=compteur-roles]')).includes('6 rôle(s)'), 'six rôles : les cinq livrés et celui du poste d’essai');
  verifier((await texteDe(page, '[data-testid=permissions-role_caissier]')) === '11', 'le caissier a onze permissions');
  // Le compte est écrit en dur exprès : une permission ajoutée au catalogue
  // doit se remarquer ici, et non passer en silence dans le rôle du directeur.
  verifier((await texteDe(page, '[data-testid=permissions-role_directeur]')) === '44', 'le directeur a tout sauf la définition des rôles (44, dont les deux corrections de règlement)');
  verifier((await texteDe(page, '[data-testid=permissions-role_superadmin]')) === 'toutes', 'le superadministrateur : « toutes », pas un compte');
  verifier((await page.locator('[data-testid=supprimer-role_caissier]').count()) === 0, 'un rôle livré n’a pas de bouton supprimer');

  console.log('Créer un rôle');
  await page.getByTestId('nouveau-role').click();
  await page.getByTestId('role-nom').fill('Chef de rayon');
  verifier((await texteDe(page, 'form#role-form')).includes('role_chef_de_rayon'), 'le code technique se déduit du nom, sous les yeux');
  await page.getByTestId('role-description').fill('Tient le rayon quincaillerie');
  await page.getByTestId('role-portee').selectOption('MAGASINIER');
  await page.getByRole('button', { name: 'Créer' }).click();
  await page.locator('[data-testid=role-role_chef_de_rayon]').waitFor();
  verifier((await texteDe(page, '[data-testid=permissions-role_chef_de_rayon]')) === '0', 'un rôle neuf n’ouvre rien du tout');

  console.log('Lui donner des permissions');
  await page.getByTestId('role-role_chef_de_rayon').click();
  await page.locator('[data-testid=editeur-permissions]').waitFor();
  await page.getByTestId('permission-articles.lire').check();
  await page.getByTestId('permission-stock.lire').check();
  await page.getByTestId('permission-stock.entree').check();
  verifier((await texteDe(page, '[data-testid=editeur-permissions]')).includes('3 permission(s) sur 45'), 'le compteur suit les cases cochées');
  await page.getByTestId('enregistrer-permissions').click();
  await page.waitForFunction(() => document.querySelector('[data-testid=permissions-role_chef_de_rayon]')?.textContent.trim() === '3');
  verifier(true, 'les permissions sont enregistrées');

  const relu = await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const r = await db.get('SELECT id, code, profil, est_systeme FROM roles WHERE code = ?', ['role_chef_de_rayon']);
    const p = await db.getAll('SELECT permission FROM roles_permissions WHERE role_id = ? ORDER BY permission', [r.id]);
    return { role: r, permissions: p.map((x) => x.permission) };
  });
  verifier(relu.role.profil === 'MAGASINIER' && relu.role.est_systeme === 0, 'en base : portée magasin, rôle sur mesure');
  verifier(relu.permissions.join(',') === 'articles.lire,stock.entree,stock.lire', 'en base : exactement les trois permissions cochées');

  console.log('Retirer une permission n’en réécrit pas quarante');
  await page.getByTestId('permission-stock.entree').uncheck();
  await page.getByTestId('enregistrer-permissions').click();
  await page.waitForFunction(() => document.querySelector('[data-testid=permissions-role_chef_de_rayon]')?.textContent.trim() === '2');
  const apres = await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const r = await db.get('SELECT id FROM roles WHERE code = ?', ['role_chef_de_rayon']);
    return (await db.getAll('SELECT permission FROM roles_permissions WHERE role_id = ? ORDER BY permission', [r.id])).map((x) => x.permission);
  });
  verifier(apres.join(',') === 'articles.lire,stock.lire', 'seule la différence est écrite');

  console.log('Le superadministrateur ne se déshabille pas');
  await page.getByTestId('role-role_superadmin').click();
  await page.locator('[data-testid=editeur-permissions]').waitFor();
  verifier((await texteDe(page, '[data-testid=editeur-permissions]')).includes('par nature'), 'l’écran dit pourquoi rien ne s’y coche');
  verifier(await page.getByTestId('permission-ventes.valider').isChecked(), 'tout est coché pour lui');
  verifier(await page.getByTestId('permission-ventes.valider').isDisabled(), 'et rien ne se décoche');

  console.log('Le tableau des droits, imprimé');
  await page.getByTestId('imprimer-roles').click();
  const doc = page.locator('#zone-impression');
  await doc.locator('[data-testid=ligne-permission]').first().waitFor();
  const papier = await texteDe(page, '#zone-impression');
  verifier((await doc.locator('[data-testid=ligne-permission]').count()) === 45, 'document : une ligne par permission du catalogue');
  verifier(papier.includes('Rôles et permissions') && papier.includes('Chef de rayon'), 'document : titre et colonne du nouveau rôle');
  verifier(papier.includes('7 rôle(s) · 45 permission(s)'), 'document : le compte des rôles et des permissions');
  verifier(papier.includes('Visa du directeur') && papier.includes('Visa du contrôle'), 'document : les deux visas');
  verifier(!papier.includes('Point de Vente'), 'document : ni menu ni bandeau de l’application');
  await doc.getByRole('button', { name: "Fermer l'aperçu" }).click();

  const telechargement = page.waitForEvent('download');
  await page.getByTestId('exporter-roles').click();
  const fichier = await telechargement;
  const xlsx = require('xlsx');
  const classeur = xlsx.readFile(await fichier.path());
  const feuilleRoles = xlsx.utils.sheet_to_json(classeur.Sheets['Rôles']);
  const feuillePerms = xlsx.utils.sheet_to_json(classeur.Sheets['Permissions']);
  verifier(/^roles-et-permissions-\d{4}-\d{2}-\d{2}\.xlsx$/.test(fichier.suggestedFilename()), `export Excel : fichier ${fichier.suggestedFilename()}`);
  const chef = feuilleRoles.find((l) => l.Rôle === 'Chef de rayon');
  verifier(chef.Code === 'role_chef_de_rayon' && chef.Permissions === 2 && chef.Nature === 'Sur mesure', 'export Excel : le rôle relu depuis le classeur');
  const valider = feuillePerms.find((l) => l.Code === 'ventes.valider');
  verifier(feuillePerms.length === 45 && valider['Gérant de filiale'] === 'Oui' && valider.Caissier === '',
    'export Excel : la matrice, rôle par rôle');
  // Approuver une dépense se sépare de la saisir : le gérant autorise, le
  // caissier engage. La feuille doit le montrer, c'est elle qu'on fait viser.
  const approuver = feuillePerms.find((l) => l.Code === 'depenses.valider');
  verifier(approuver['Gérant de filiale'] === 'Oui' && approuver.Caissier === '',
    'export Excel : approuver une dépense est au gérant, pas au caissier');

  /*
   * Un rôle peut appartenir à un établissement — ici la maison mère. Il ne
   * sera proposé qu'à ses comptes, et son code porte celui de l'établissement
   * pour que deux filiales puissent avoir chacune le leur.
   */
  console.log('Un rôle propre à un établissement');
  await page.getByTestId('nouveau-role').click();
  await page.getByTestId('role-nom').fill('Vendeur siège');
  await page.getByTestId('role-portee').selectOption('CAISSIER');
  verifier((await texteDe(page, '[data-testid=role-etablissement]')).includes('Siège Adjamé (maison mère)'), 'la maison mère est nommée comme telle');
  await page.getByTestId('role-etablissement').selectOption({ label: 'Siège Adjamé (maison mère)' });
  verifier((await texteDe(page, 'form#role-form')).includes('role_mm_vendeur_siege'), 'le code porte celui de l’établissement');
  // Un rôle qui voit toutes les filiales n'appartient à aucune.
  await page.getByTestId('role-portee').selectOption('DIRECTEUR');
  verifier(await page.getByTestId('role-etablissement').isDisabled(), 'une portée « toutes les filiales » ferme le choix de l’établissement');
  verifier((await page.getByTestId('role-etablissement').inputValue()) === '', 'et le vide sous les yeux');
  await page.getByTestId('role-portee').selectOption('CAISSIER');
  await page.getByTestId('role-etablissement').selectOption({ label: 'Siège Adjamé (maison mère)' });
  await page.getByRole('button', { name: 'Créer' }).click();
  await page.locator('[data-testid=role-role_mm_vendeur_siege]').waitFor();
  verifier((await texteDe(page, '[data-testid=etablissement-role_mm_vendeur_siege]')) === 'Siège Adjamé (maison mère)', 'la liste dit où sert le rôle');
  verifier((await texteDe(page, '[data-testid=etablissement-role_caissier]')) === 'Toute la maison', 'un rôle livré sert dans toute la maison');
  const vendeurSiege = await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    return db.get('SELECT id, filiale_id, profil FROM roles WHERE code = ?', ['role_mm_vendeur_siege']);
  });
  verifier(vendeurSiege.filiale_id === 'filiale-mm' && vendeurSiege.profil === 'CAISSIER', 'en base : rattaché à la maison mère');

  console.log('Les comptes');
  await page.getByRole('main').getByRole('link', { name: 'Utilisateurs' }).click();
  await page.locator('[data-testid=compteur-utilisateurs]').waitFor();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="compte-"]').length >= 3);
  verifier((await texteDe(page, '[data-testid=compteur-utilisateurs]')).includes('1 sans rôle'), 'un compte sans rôle est signalé');
  // Le compte d'un superadministrateur s'administre par un superadministrateur
  // (`utilisateurs_proteger_colonnes`, migration 20261228000000) — on ne se
  // désactive pas soi-même pour autant.
  verifier((await page.locator('[data-testid="affecter-e2e@test.ci"], [data-testid="exiger-e2e@test.ci"]').count()) === 2,
    'un superadministrateur administre un compte superadministrateur : rôle, mot de passe');
  verifier((await page.locator('[data-testid="basculer-e2e@test.ci"]').count()) === 0, 'mais ne se désactive pas lui-même');
  await page.getByTestId('utilisateurs-etat').selectOption('SANS_ROLE');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="compte-"]').length === 1);
  verifier((await page.locator('[data-testid="compte-nouveau@cisse-freres.ci"]').count()) === 1, 'le filtre « sans rôle » isole le compte à doter');

  console.log('Affecter un rôle');
  const rolesProposes = () => page.locator('[data-testid=affectation-role] option').allTextContents();
  await page.getByTestId('affecter-nouveau@cisse-freres.ci').click();
  // L'établissement d'abord : c'est lui qui décide des rôles proposés.
  verifier(!(await page.locator('[data-testid=affectation-filiale] option').allTextContents()).some((t) => t.includes('Treichville')),
    'un établissement fermé ne se propose pas au rattachement');
  await page.getByTestId('affectation-filiale').selectOption({ label: 'Filiale Abidjan' });
  const aAbidjan = await rolesProposes();
  verifier(aAbidjan.includes('Chef de rayon') && aAbidjan.includes('Caissier'), 'une filiale propose les rôles de toute la maison');
  verifier(!aAbidjan.includes('Vendeur siège'), 'mais pas ceux d’un autre établissement');
  verifier(!aAbidjan.includes('Directeur général'), 'ni ceux de la direction');
  await page.getByTestId('affectation-filiale').selectOption({ label: 'Siège Adjamé (maison mère)' });
  verifier((await rolesProposes()).includes('Vendeur siège'), 'la maison mère propose aussi les siens');
  await page.getByTestId('affectation-filiale').selectOption({ label: 'Filiale Abidjan' });
  await page.getByTestId('affectation-role').selectOption({ label: 'Chef de rayon' });
  await page.getByTestId('affectation-enregistrer').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="compte-"]').length === 0);
  verifier(true, 'le compte quitte la liste des comptes sans rôle');
  const fiche = await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    return db.get('SELECT profil, filiale_id, role_id FROM utilisateurs WHERE id = ?', ['u-neuf']);
  });
  verifier(fiche.profil === 'MAGASINIER' && fiche.filiale_id === 'filiale-test', 'la portée du rôle est recopiée sur la fiche');

  console.log('Un rôle de direction n’a pas de filiale');
  await page.getByTestId('utilisateurs-etat').selectOption('TOUS');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="compte-"]').length >= 3);
  await page.getByTestId('affecter-nouveau@cisse-freres.ci').click();
  await page.getByTestId('affectation-filiale').selectOption({ label: 'Aucun — direction générale, toutes les filiales' });
  verifier((await page.getByTestId('affectation-role').inputValue()) === '', 'changer d’établissement efface un rôle qui n’y a plus cours');
  const aLaDirection = await rolesProposes();
  verifier(aLaDirection.includes('Directeur général') && !aLaDirection.includes('Chef de rayon'), 'la direction ne propose que les rôles qui voient toutes les filiales');
  await page.getByTestId('affectation-role').selectOption({ label: 'Directeur général' });
  await page.getByTestId('affectation-enregistrer').click();
  await page.waitForFunction(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const u = await db.get('SELECT filiale_id FROM utilisateurs WHERE id = ?', ['u-neuf']);
    return u.filiale_id === null;
  });
  verifier(true, 'la filiale est effacée de la fiche');

  /*
   * Le compte de connexion naît sur le serveur. La route est imitée : on
   * relit ce que le poste envoie, et on lui fait répondre ce que répondrait
   * `creer_compte` — un identifiant, ou un refus en français.
   */
  console.log('Créer un compte');
  let demande = null;
  let reponse = { status: 200, contentType: 'application/json', body: JSON.stringify('cccccccc-0000-0000-0000-000000000001') };
  // Le serveur est d'une autre origine que la page : sans ces en-têtes, le
  // navigateur cacherait la réponse au code, comme il le ferait du vrai.
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
  await page.route('**/rest/v1/rpc/creer_compte', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    demande = route.request().postDataJSON();
    return route.fulfill({ ...reponse, headers: cors });
  });
  const notification = (texte) => page.locator('[aria-live] > div', { hasText: texte });
  verifier((await texteDe(page, '[data-testid=utilisateurs-consigne]')).includes('Il faut le réseau'), 'l’écran dit qu’un compte se crée en ligne');
  await page.getByTestId('nouveau-compte').click();
  await page.getByTestId('compte-prenom').fill('Adjoua');
  await page.getByTestId('compte-nom').fill('Yao');
  await page.getByTestId('compte-email').fill('  Adjoua.Yao@Cisse-Freres.ci ');
  await page.getByTestId('compte-mot-de-passe').fill('court1');
  verifier(await page.getByTestId('compte-role').isDisabled(), 'pas de rôle à choisir avant l’établissement');
  await page.getByTestId('compte-filiale').selectOption({ label: 'Siège Adjamé (maison mère)' });
  await page.getByTestId('compte-role').selectOption({ label: 'Vendeur siège' });
  await page.getByTestId('compte-creer').click();
  await page.locator('form#compte-form', { hasText: 'au moins 8 caractères' }).waitFor();
  verifier(demande === null, 'un mot de passe trop court ne part pas au serveur');
  await page.getByTestId('compte-proposer').click();
  const propose = await page.getByTestId('compte-mot-de-passe').inputValue();
  verifier(propose.length === 10 && /[0-9]/.test(propose) && /[A-Za-z]/.test(propose), 'un mot de passe provisoire se propose, lettres et chiffres');
  await page.getByTestId('compte-creer').click();
  await notification('Compte adjoua.yao@cisse-freres.ci créé').waitFor();
  verifier((await page.locator('form#compte-form').count()) === 0, 'la fenêtre se ferme sur la réussite');
  verifier(
    demande.p_email === 'adjoua.yao@cisse-freres.ci' && demande.p_nom === 'Yao' && demande.p_prenom === 'Adjoua'
      && demande.p_role_id === vendeurSiege.id && demande.p_filiale_id === 'filiale-mm' && demande.p_mot_de_passe === propose,
    'la demande part au serveur : e-mail nettoyé, rôle et maison mère',
  );
  const fileEnvoi = await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    return (await db.getAll("SELECT data FROM ps_crud")).filter((l) => l.data.includes('adjoua')).length;
  });
  verifier(fileEnvoi === 0, 'rien ne part par la file d’envoi : un compte naît en ligne ou nulle part');

  // Un compte de direction ne nomme aucun établissement.
  demande = null;
  await page.getByTestId('nouveau-compte').click();
  await page.getByTestId('compte-nom').fill('Cissé');
  await page.getByTestId('compte-email').fill('dg2@cisse-freres.ci');
  await page.getByTestId('compte-mot-de-passe').fill('Direction2026');
  await page.getByTestId('compte-filiale').selectOption({ label: 'Aucun — direction générale, toutes les filiales' });
  await page.getByTestId('compte-role').selectOption({ label: 'Directeur général' });
  await page.getByTestId('compte-creer').click();
  await notification('Compte dg2@cisse-freres.ci créé').waitFor();
  verifier(demande.p_filiale_id === null && demande.p_prenom === null, 'la direction part sans établissement, le prénom vide part vide');
  // Le flux envoie les comptes de direction au superadministrateur : celui-ci
  // arrivera dans sa liste comme les autres (supabase/sync-streams.yaml).
  verifier((await notification('dg2@cisse-freres.ci').textContent()).includes('Il apparaîtra dans la liste à la prochaine synchronisation'),
    'et l’écran l’annonce dans la liste, comme les autres comptes');

  // Le refus du serveur s'affiche tel qu'il l'écrit, et la saisie reste là.
  reponse = {
    status: 400, contentType: 'application/json',
    body: JSON.stringify({ code: 'P0001', message: 'Un compte existe déjà pour adjoua.yao@cisse-freres.ci.', details: null, hint: null }),
  };
  await page.getByTestId('nouveau-compte').click();
  await page.getByTestId('compte-nom').fill('Yao');
  await page.getByTestId('compte-email').fill('adjoua.yao@cisse-freres.ci');
  await page.getByTestId('compte-mot-de-passe').fill('Provisoire42');
  await page.getByTestId('compte-filiale').selectOption({ label: 'Filiale Abidjan' });
  await page.getByTestId('compte-role').selectOption({ label: 'Caissier' });
  await page.getByTestId('compte-creer').click();
  await notification('Un compte existe déjà pour adjoua.yao@cisse-freres.ci.').waitFor();
  verifier((await page.getByTestId('compte-email').inputValue()) === 'adjoua.yao@cisse-freres.ci', 'refusé, la fenêtre reste ouverte avec sa saisie');
  await page.locator('div[role=dialog]').getByRole('button', { name: 'Annuler' }).click();
  await page.unroute('**/rest/v1/rpc/creer_compte');

  console.log('La liste des comptes, imprimée');
  await page.getByTestId('imprimer-utilisateurs').click();
  await doc.locator('[data-testid=ligne-compte]').first().waitFor();
  const papierComptes = await texteDe(page, '#zone-impression');
  verifier(papierComptes.includes('Comptes et rôles') && papierComptes.includes('nouveau@cisse-freres.ci'), 'document : titre et comptes');
  verifier(papierComptes.includes('Tous les comptes'), 'document : périmètre écrit en clair');
  await doc.getByRole('button', { name: "Fermer l'aperçu" }).click();

  /*
   * Un établissement naît sur le serveur, comme un compte, avec son dépôt et
   * sa caisse : la route est imitée, on relit ce que le poste envoie. Que
   * `creer_etablissement` fasse ce qu'elle dit s'éprouve sur une base
   * Postgres jetable — voir la migration 20261227100000.
   */
  console.log('Ouvrir un établissement');
  let demandeEtablissement = null;
  let reponseEtablissement = { status: 200, contentType: 'application/json', body: JSON.stringify('dddddddd-0000-0000-0000-000000000001') };
  await page.route('**/rest/v1/rpc/creer_etablissement', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    demandeEtablissement = route.request().postDataJSON();
    return route.fulfill({ ...reponseEtablissement, headers: cors });
  });
  await page.getByRole('main').getByRole('link', { name: 'Établissements' }).click();
  await page.waitForURL(/#\/parametres\/etablissements$/);
  await page.locator('[data-testid=ligne-etablissement-ABJ]').waitFor();
  verifier((await texteDe(page, '[data-testid=compteur-etablissements]')).includes('2 établissement(s) · 1 maison(s) mère(s) · 1 filiale(s) · 1 fermé(s)'),
    'la liste : la maison mère et la filiale du poste ouvertes, l’ancien dépôt fermé à part');
  verifier((await page.locator('[data-testid=ligne-etablissement-OLD]').count()) === 0
      && (await page.locator('[data-testid=ligne-etablissement-ferme-OLD]').count()) === 1,
    'un établissement fermé n’est pas parmi les ouverts, mais dans la liste du bas');
  verifier((await page.locator('[data-testid^=ligne-etablissement-]').first().getAttribute('data-testid')) === 'ligne-etablissement-MM',
    'la maison mère en tête');
  verifier((await texteDe(page, '[data-testid=etablissements-consigne]')).includes('dépôt principal et une caisse principale'),
    'l’écran dit ce que le serveur ouvre avec lui');

  await page.getByTestId('nouvel-etablissement').click();
  await page.getByTestId('etablissement-nom').fill('Filiale Yamoussoukro');
  verifier((await page.getByTestId('etablissement-code').inputValue()) === 'YAM', 'le code se propose d’après le nom');
  await page.getByTestId('etablissement-code').fill('abj');
  await page.getByTestId('etablissement-creer').click();
  await page.locator('form#etablissement-form', { hasText: 'Le code « ABJ » est déjà pris par « Filiale Abidjan ».' }).waitFor();
  verifier(demandeEtablissement === null, 'un code déjà pris est dit sur place, et ne part pas au serveur');
  await page.getByTestId('etablissement-code').fill('ymk');
  await page.getByTestId('etablissement-nom').fill('Filiale de Yamoussoukro');
  verifier((await page.getByTestId('etablissement-code').inputValue()) === 'ymk', 'un code tapé à la main n’est plus remplacé');

  await page.getByTestId('etablissement-type-MAISON_MERE').check();
  await page.getByTestId('etablissement-siege-existe').waitFor();
  verifier((await texteDe(page, '[data-testid=etablissement-siege-existe]')).includes('« Siège Adjamé » est déjà la maison mère'),
    'choisir « maison mère » rappelle celle qui existe déjà');
  await page.getByTestId('etablissement-type-FILIALE').check();
  verifier((await page.locator('[data-testid=etablissement-siege-existe]').count()) === 0, 'et le rappel s’en va avec');

  await page.getByTestId('etablissement-ville').fill('Yamoussoukro');
  await page.getByTestId('etablissement-telephone').fill(' 27 30 64 00 00 ');
  await page.getByTestId('etablissement-creer').click();
  await notification('Établissement « Filiale de Yamoussoukro » créé').waitFor();
  verifier((await page.locator('form#etablissement-form').count()) === 0, 'la fenêtre se ferme sur la réussite');
  verifier(
    demandeEtablissement.p_type === 'FILIALE' && demandeEtablissement.p_code === 'YMK'
      && demandeEtablissement.p_nom === 'Filiale de Yamoussoukro' && demandeEtablissement.p_ville === 'Yamoussoukro'
      && demandeEtablissement.p_telephone === '27 30 64 00 00'
      && demandeEtablissement.p_adresse === null && demandeEtablissement.p_responsable === null,
    'la demande part au serveur : code en capitales, coordonnées nettoyées, champs vides à vide',
  );
  verifier((await notification('Filiale de Yamoussoukro').textContent()).includes('dépôt principal et sa caisse principale'),
    'et l’écran dit ce qui a été ouvert avec lui');
  const fileEnvoiEtablissement = await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    return (await db.getAll('SELECT data FROM ps_crud')).filter((l) => l.data.includes('YMK') || l.data.includes('Yamoussoukro')).length;
  });
  verifier(fileEnvoiEtablissement === 0, 'rien ne part par la file d’envoi : un établissement naît en ligne ou nulle part');

  // Un établissement fermé que le poste a reçu : son code ne ressert pas, et
  // cela se dit sur place.
  demandeEtablissement = null;
  await page.getByTestId('nouvel-etablissement').click();
  await page.getByTestId('etablissement-nom').fill('Filiale Treichville');
  await page.getByTestId('etablissement-code').fill('old');
  await page.getByTestId('etablissement-creer').click();
  await page.locator('form#etablissement-form', { hasText: 'Le code « OLD » est déjà pris par « Ancien dépôt de Treichville ».' }).waitFor();
  verifier(demandeEtablissement === null, 'le code d’un établissement fermé est dit pris sur place');

  // Le serveur voit tout, fermés compris — même ceux qu'un poste n'aurait pas
  // encore reçus.
  reponseEtablissement = {
    status: 400, contentType: 'application/json',
    body: JSON.stringify({ code: 'P0001', message: 'Le code « TRE » est déjà pris par « Dépôt de Treichville (1998) ».', details: null, hint: null }),
  };
  await page.getByTestId('etablissement-code').fill('TRE');
  await page.getByTestId('etablissement-creer').click();
  await notification('Le code « TRE » est déjà pris par « Dépôt de Treichville (1998) ».').waitFor();
  verifier((await page.getByTestId('etablissement-code').inputValue()) === 'TRE', 'refusé par le serveur, la fenêtre reste ouverte avec sa saisie');
  await page.locator('div[role=dialog]').getByRole('button', { name: 'Annuler' }).click();
  await page.unroute('**/rest/v1/rpc/creer_etablissement');

  // Les trois gestes suivants partent au serveur de même : une route chacun,
  // et ce que le poste leur envoie se relit.
  const demandes = {};
  const reponses = {};
  const OK = { status: 200, contentType: 'application/json', body: 'null' };
  for (const fonction of ['modifier_etablissement', 'fermer_etablissement', 'rouvrir_etablissement']) {
    demandes[fonction] = null;
    reponses[fonction] = OK;
    await page.route(`**/rest/v1/rpc/${fonction}`, async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      demandes[fonction] = route.request().postDataJSON();
      return route.fulfill({ ...reponses[fonction], headers: cors });
    });
  }
  const refusP0001 = (message) => ({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message, details: null, hint: null }) });
  const rienEnFile = async (mot) => page.evaluate(async (m) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    return (await db.getAll('SELECT data FROM ps_crud')).filter((l) => l.data.includes(m)).length;
  }, mot);

  console.log('Modifier un établissement');
  await page.getByTestId('modifier-etablissement-ABJ').click();
  await page.locator('div[role=dialog]', { hasText: 'Modifier « Filiale Abidjan »' }).waitFor();
  verifier((await page.getByTestId('etablissement-nom').inputValue()) === 'Filiale Abidjan', 'la fenêtre s’ouvre sur la fiche');
  verifier((await page.getByTestId('etablissement-code').inputValue()) === 'ABJ'
      && (await page.getByTestId('etablissement-code').getAttribute('readonly')) !== null,
    'le code se montre, figé');
  verifier(await page.getByTestId('etablissement-enregistrer').isDisabled(), 'rien de changé, rien à enregistrer');

  await page.getByTestId('etablissement-nom').fill(' siège ADJAMÉ ');
  await page.getByTestId('etablissement-enregistrer').click();
  await page.locator('form#etablissement-form', { hasText: "Un établissement s'appelle déjà « Siège Adjamé »." }).waitFor();
  verifier(demandes.modifier_etablissement === null, 'le nom d’un autre est dit sur place, et ne part pas');
  await page.getByTestId('etablissement-nom').fill('ancien dépôt de treichville');
  await page.getByTestId('etablissement-enregistrer').click();
  await page.locator('form#etablissement-form', { hasText: "Un établissement s'appelle déjà « Ancien dépôt de Treichville »." }).waitFor();
  verifier(demandes.modifier_etablissement === null, 'celui d’un fermé aussi');

  await page.getByTestId('etablissement-nom').fill('Filiale Abidjan Plateau');
  verifier((await page.getByTestId('etablissement-code').inputValue()) === 'ABJ', 'renommer ne touche pas au code');
  await page.getByTestId('etablissement-ville').fill('Abidjan');
  await page.getByTestId('etablissement-telephone').fill(' 27 20 21 22 23 ');
  await page.getByTestId('etablissement-type-MAISON_MERE').check();
  await page.getByTestId('etablissement-siege-existe').waitFor();
  verifier((await texteDe(page, '[data-testid=etablissement-siege-existe]')).includes('« Siège Adjamé » est déjà la maison mère'),
    'devenir maison mère rappelle celle qui existe');
  await page.getByTestId('etablissement-type-FILIALE').check();
  verifier((await texteDe(page, '[data-testid=etablissement-note]')).includes('sauf ce qui a été réglé à part'),
    'la fenêtre dit ce que la fiche d’identité suit');
  await page.getByTestId('etablissement-enregistrer').click();
  await notification('Établissement « Filiale Abidjan Plateau » modifié').waitFor();
  verifier((await page.locator('form#etablissement-form').count()) === 0, 'la fenêtre se ferme sur la réussite');
  const modif = demandes.modifier_etablissement;
  verifier(
    modif.p_id === 'filiale-test' && modif.p_type === 'FILIALE' && modif.p_nom === 'Filiale Abidjan Plateau'
      && modif.p_ville === 'Abidjan' && modif.p_telephone === '27 20 21 22 23'
      && modif.p_adresse === null && modif.p_responsable === null && !('p_code' in modif),
    'la demande part au serveur : identifiant, coordonnées nettoyées, et pas de code',
  );
  verifier((await rienEnFile('Plateau')) === 0, 'rien ne part par la file d’envoi');

  reponses.modifier_etablissement = refusP0001('Un établissement s\'appelle déjà « Filiale Plateau (fermée) ».');
  await page.getByTestId('modifier-etablissement-MM').click();
  await page.getByTestId('etablissement-nom').fill('Filiale Plateau (fermée)');
  await page.getByTestId('etablissement-enregistrer').click();
  await notification('Un établissement s\'appelle déjà « Filiale Plateau (fermée) ».').waitFor();
  verifier((await page.getByTestId('etablissement-nom').inputValue()) === 'Filiale Plateau (fermée)', 'refusé par le serveur, la saisie reste');
  await page.locator('div[role=dialog]').getByRole('button', { name: 'Annuler' }).click();

  console.log('Fermer un établissement');
  await page.getByTestId('fermer-etablissement-ABJ').click();
  await page.locator('[data-testid=fermeture-obstacles]').waitFor();
  const obstacles = await texteDe(page, '[data-testid=fermeture-obstacles]');
  verifier(obstacles.includes('compte(s) actif(s) travaillent encore à « Filiale Abidjan »') && obstacles.includes('Bakayoko'),
    'des comptes actifs y travaillent : la fenêtre les nomme');
  verifier(obstacles.includes('rattachez-les à un autre établissement ou désactivez-les'), 'et dit quoi faire');
  verifier(await page.getByTestId('fermeture-confirmer').isDisabled() && (await page.getByTestId('fermeture-code').count()) === 0,
    'le bouton reste éteint, rien à confirmer');
  await page.locator('div[role=dialog]').getByRole('button', { name: 'Annuler' }).click();

  // La maison mère n'a aucun compte, mais du stock et de l'argent.
  await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    await db.execute("INSERT OR REPLACE INTO stocks (id, article_id, depot_id, filiale_id, quantite, cout_moyen) VALUES ('st-mm', 'art-mm', 'dep-mm', 'filiale-mm', 12, 4500)");
    await db.execute("INSERT OR REPLACE INTO caisses (id, code, nom, filiale_id, solde_actuel, est_active) VALUES ('ca-mm', 'C01', 'Caisse principale', 'filiale-mm', 85000, 1)");
  });
  await page.getByTestId('fermer-etablissement-MM').click();
  await page.locator('[data-testid=fermeture-reste]').waitFor();
  verifier((await texteDe(page, '[data-testid=fermeture-consequences]')).includes('Rien n’est effacé'), 'la fenêtre dit que rien n’est effacé');
  const reste = await texteDe(page, '[data-testid=fermeture-reste]');
  verifier(reste.includes('1 article(s) en stock, pour 54 000 F au coût moyen') && reste.includes('85 000 F en caisse'),
    'et ce qui y reste, chiffré');
  verifier((await page.locator('[data-testid=fermeture-obstacles]').count()) === 0, 'rien ne l’empêche');
  await page.getByTestId('fermeture-code').fill('ABJ');
  verifier(await page.getByTestId('fermeture-confirmer').isDisabled(), 'le code d’un autre ne confirme pas');
  await page.getByTestId('fermeture-code').fill(' mm ');
  verifier(await page.getByTestId('fermeture-confirmer').isEnabled(), 'le sien, oui — à la casse près');

  // Le serveur voit ce que le poste n'a pas reçu : il a le dernier mot.
  reponses.fermer_etablissement = refusP0001("1 transfert(s) sont en route depuis ou vers « Siège Adjamé » : réceptionnez-les ou annulez-les d'abord.");
  await page.getByTestId('fermeture-confirmer').click();
  await notification('1 transfert(s) sont en route depuis ou vers « Siège Adjamé »').waitFor();
  verifier((await page.getByTestId('fermeture-code').inputValue()) === ' mm ', 'refusée par le serveur, la fenêtre reste ouverte');

  reponses.fermer_etablissement = OK;
  await page.getByTestId('fermeture-confirmer').click();
  await notification('« Siège Adjamé » est fermé').waitFor();
  verifier((await page.locator('[data-testid=fermeture-code]').count()) === 0, 'la fenêtre se ferme sur la réussite');
  verifier(demandes.fermer_etablissement?.p_id === 'filiale-mm', 'la demande nomme l’établissement, et lui seul');
  verifier((await notification('« Siège Adjamé » est fermé').textContent()).includes('il se rouvre depuis cette liste'), 'et l’écran dit comment revenir en arrière');

  console.log('Rouvrir un établissement');
  await page.getByTestId('rouvrir-etablissement-OLD').click();
  const confirmation = page.locator('div[role=dialog]', { hasText: 'Rouvrir « Ancien dépôt de Treichville »' });
  await confirmation.waitFor();
  verifier((await texteDe(page, 'div[role=dialog]')).includes('Ses comptes désactivés le restent'), 'la confirmation dit ce que rouvrir ne fait pas');
  await confirmation.getByRole('button', { name: 'Annuler' }).click();
  verifier(demandes.rouvrir_etablissement === null, 'annulée, rien ne part');
  await page.getByTestId('rouvrir-etablissement-OLD').click();
  await confirmation.getByRole('button', { name: 'Rouvrir' }).click();
  await notification('« Ancien dépôt de Treichville » est rouvert').waitFor();
  verifier(demandes.rouvrir_etablissement?.p_id === 'filiale-old', 'la demande nomme l’établissement fermé');

  reponses.rouvrir_etablissement = { status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST202', message: 'Could not find the function public.rouvrir_etablissement(p_id)', details: null, hint: null }) };
  await page.getByTestId('rouvrir-etablissement-OLD').click();
  await confirmation.getByRole('button', { name: 'Rouvrir' }).click();
  await notification('La réouverture d’établissement n’est pas encore installée sur le serveur').waitFor();
  verifier((await notification('La réouverture d’établissement').textContent()).includes('20261227200000'), 'sans la migration, l’écran nomme celle qu’il faut appliquer');
  for (const fonction of ['modifier_etablissement', 'fermer_etablissement', 'rouvrir_etablissement']) {
    await page.unroute(`**/rest/v1/rpc/${fonction}`);
  }

  console.log('Le rôle décide du menu');
  const { browser: b2, page: p2, erreurs: e2 } = await ouvrirNavigateur();
  await simulerSession(p2, { permissions: ['pos.encaisser', 'ventes.lire', 'historiques.lire'] });
  await p2.goto(`${BASE_URL}/#/`);
  await p2.reload({ waitUntil: 'networkidle' });
  await p2.locator('nav a', { hasText: 'Point de Vente' }).waitFor();
  const menu = await texteDe(p2, 'nav');
  verifier(menu.includes('Point de Vente') && menu.includes('Ventes') && menu.includes('Historiques'), 'le menu montre ce que le rôle ouvre');
  verifier(!menu.includes('Trésorerie') && !menu.includes('Employés') && !menu.includes('Paramètres'), 'et rien de ce qu’il n’ouvre pas');
  verifier(!menu.includes('Catalogue') && !menu.includes('Stock'), 'un caissier sans « consulter le catalogue » ne le voit pas');

  /*
   * Le menu cache, la garde de route refuse. Longtemps seul le second point
   * manquait : `RequireAuth` ne vérifiait que l'authentification, et une URL
   * tapée à la main ouvrait n'importe quel écran. Un caissier arrivait sur les
   * rémunérations de tout le personnel en écrivant `#/employes`. C'est
   * `RequirePermission` qui s'y oppose désormais, pour toutes les pages, à
   * partir de la même table que le menu (`core/parametres/acces`).
   */
  const refuse = async (chemin, phrase, attendu) => {
    await p2.goto(`${BASE_URL}/#/${chemin}`);
    await p2.locator('main', { hasText: phrase }).waitFor();
    const motif = await texteDe(p2, 'main');
    verifier(motif.includes(attendu), `#/${chemin} refusé, et le motif nomme « ${attendu} »`);
    // Le menu reste là : l'utilisateur lit ce qui lui manque et repart.
    verifier((await texteDe(p2, 'nav')).includes('Point de Vente'), `#/${chemin} : le menu reste affiché`);
  };

  // Trois écrans se refusent avec leur propre phrase, portée par la table ;
  // les autres avec la phrase générale. Les deux cas sont éprouvés ici.
  await refuse('parametres/roles', 'Les paramètres ne vous sont pas ouverts', 'Ouvrir les paramètres');
  await refuse('consolidation', 'La consolidation ne vous est pas ouverte', 'Consulter la consolidation');
  await refuse('rapports', 'Les rapports de gestion ne vous sont pas ouverts', 'Consulter la consolidation');
  await refuse('employes', 'Cet écran ne vous est pas ouvert', 'Consulter le personnel');
  await refuse('audit', 'Cet écran ne vous est pas ouvert', "Consulter le journal d'audit");
  await refuse('tresorerie/caisses', 'Cet écran ne vous est pas ouvert', 'Consulter les caisses');
  await refuse('articles', 'Cet écran ne vous est pas ouvert', 'Consulter le catalogue');

  // Et ce que le rôle ouvre s'ouvre toujours : une garde qui ferme tout serait
  // passée inaperçue des assertions ci-dessus.
  await p2.goto(`${BASE_URL}/#/ventes`);
  await p2.locator('main', { hasText: 'Cet écran ne vous est pas ouvert' }).waitFor({ state: 'detached' }).catch(() => {});
  verifier(!(await texteDe(p2, 'main')).includes('Cet écran ne vous est pas ouvert'), 'les ventes, elles, s’ouvrent');
  await p2.goto(`${BASE_URL}/#/`);
  verifier(!(await texteDe(p2, 'main')).includes('Cet écran ne vous est pas ouvert'), 'le tableau de bord reste ouvert à tous');

  /*
   * Les onglets aussi se gardent. Plusieurs des gestes les plus lourds de
   * l'application n'ont pas de bouton à eux : ce sont des onglets entiers —
   * saisir un inventaire, pointer les présences, payer les salaires. Un rôle
   * qui sait lire le stock ne doit pas pour autant pouvoir le corriger.
   */
  console.log('Le rôle décide aussi des onglets');
  const { browser: b3, page: p3, erreurs: e3 } = await ouvrirNavigateur();
  await simulerSession(p3, { permissions: ['stock.lire', 'employes.lire', 'stock.entree', 'tresorerie.lire'] });
  await p3.goto(`${BASE_URL}/#/`);
  await p3.reload({ waitUntil: 'networkidle' });
  await p3.locator('nav a', { hasText: 'Stock' }).waitFor();

  await p3.locator('nav a', { hasText: 'Stock' }).click();
  await p3.locator('[data-testid=sous-menu-stock]').waitFor();
  const sousMenu = await texteDe(p3, '[data-testid=sous-menu-stock]');
  verifier(sousMenu.includes('Alertes') && sousMenu.includes('Suivi de stock'), 'les onglets de lecture s’ouvrent avec le module');
  verifier(sousMenu.includes('Entrée'), 'et celui dont le rôle porte le droit');
  verifier(
    !sousMenu.includes('Inventaire') && !sousMenu.includes('Sortie') && !sousMenu.includes('Production'),
    'mais pas ceux qui demandent davantage',
  );

  await p3.goto(`${BASE_URL}/#/stock/inventaire`);
  await p3.locator('main', { hasText: 'Cet écran ne vous est pas ouvert' }).waitFor();
  verifier((await texteDe(p3, 'main')).includes('Saisir un inventaire'), 'l’onglet inventaire se refuse et nomme son droit');

  await p3.goto(`${BASE_URL}/#/employes/paie`);
  await p3.locator('main', { hasText: 'Cet écran ne vous est pas ouvert' }).waitFor();
  verifier((await texteDe(p3, 'main')).includes('Établir et payer les salaires'), 'la paie se refuse à qui ne la porte pas');
  // La permission dit ce qu'elle ouvre : c'est ce détail qui justifie le refus.
  verifier((await texteDe(p3, 'main')).includes('toutes les rémunérations'), 'et le détail dit pourquoi ce droit est lourd');

  await p3.goto(`${BASE_URL}/#/stock/suivi`);
  verifier(!(await texteDe(p3, 'main')).includes('Cet écran ne vous est pas ouvert'), 'le suivi de stock, lui, s’ouvre');
  await p3.goto(`${BASE_URL}/#/employes/effectif`);
  verifier(!(await texteDe(p3, 'main')).includes('Cet écran ne vous est pas ouvert'), 'l’effectif aussi : lire le personnel suffit');

  /*
   * Et les gestes dans la page, que nulle route ne garde : lire la trésorerie
   * montre les caisses et leurs soldes, sans permettre d'en ouvrir ni d'en
   * renommer une. Montrer et gérer ne sont pas le même droit.
   */
  await p3.goto(`${BASE_URL}/#/tresorerie/caisses`);
  await p3.locator('[data-testid=imprimer-caisses]').waitFor();
  verifier((await p3.locator('[data-testid=nouvelle-caisse]').count()) === 0, 'la liste des caisses s’ouvre, « Nouvelle caisse » non');
  verifier((await p3.locator('[data-testid^=modifier-caisse-]').count()) === 0, 'et aucune caisse ne se renomme');
  await b3.close();

  /*
   * Le directeur administre les comptes (`parametres.utilisateurs`) sans en
   * créer, et sans pouvoir donner le rôle superadministrateur — le serveur le
   * refuserait (`utilisateurs_aligner_role`).
   */
  console.log('Un administrateur qui n’est pas superadministrateur');
  const { browser: b4, page: p4, erreurs: e4 } = await ouvrirNavigateur();
  await simulerSession(p4, { profil: 'DIRECTEUR', permissions: ['parametres.lire', 'parametres.utilisateurs'] });
  await poserRolesLivres(p4);
  // Le flux n'envoie pas le compte du superadministrateur à un directeur
  // général (supabase/sync-streams.yaml). S'il le faisait, l'écran ne le lui
  // tendrait pas pour autant : le serveur refuserait (migration 20261228000000).
  await p4.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    await db.execute(
      "INSERT OR REPLACE INTO utilisateurs (id, email, nom, prenom, profil, role_id, filiale_id, est_actif, doit_changer_mot_de_passe) VALUES ('u-sa','superadmin@cisse-freres.ci','Administrateur','Super','DIRECTEUR','role-role_superadmin',NULL,1,0)",
    );
  });
  await p4.goto(`${BASE_URL}/#/parametres/utilisateurs`);
  await p4.reload({ waitUntil: 'networkidle' });
  await p4.locator('[data-testid=compteur-utilisateurs]').waitFor();
  await p4.waitForFunction(() => document.querySelectorAll('[data-testid^="compte-"]').length >= 3);
  verifier((await p4.locator('[data-testid=nouveau-compte]').count()) === 0, 'pas de « Nouveau compte » sans être superadministrateur');
  verifier((await texteDe(p4, '[data-testid=utilisateurs-consigne]')).includes('Seul le superadministrateur crée un compte'), 'et l’écran dit à qui le demander');
  await p4.locator('[data-testid="compte-superadmin@cisse-freres.ci"]').waitFor();
  verifier((await p4.locator('[data-testid="affecter-superadmin@cisse-freres.ci"], [data-testid="exiger-superadmin@cisse-freres.ci"], [data-testid="basculer-superadmin@cisse-freres.ci"]').count()) === 0,
    'le compte du superadministrateur ne s’administre pas d’ici : ni rôle, ni mot de passe, ni désactivation');
  verifier((await p4.locator('[data-testid="affecter-nouveau@cisse-freres.ci"], [data-testid="exiger-nouveau@cisse-freres.ci"], [data-testid="basculer-nouveau@cisse-freres.ci"]').count()) === 3,
    'les autres comptes, si');
  await p4.getByTestId('affecter-nouveau@cisse-freres.ci').click();
  await p4.getByTestId('affectation-filiale').selectOption({ label: 'Aucun — direction générale, toutes les filiales' });
  const sansSuperadmin = await p4.locator('[data-testid=affectation-role] option').allTextContents();
  verifier(sansSuperadmin.includes('Directeur général') && !sansSuperadmin.includes('Superadministrateur'),
    'le rôle superadministrateur ne se propose qu’à un superadministrateur');
  await p4.goto(`${BASE_URL}/#/parametres/etablissements`);
  await p4.locator('[data-testid=ligne-etablissement-MM]').waitFor();
  verifier((await p4.locator('[data-testid=nouvel-etablissement]').count()) === 0, 'pas de « Nouvel établissement » sans être superadministrateur');
  verifier((await texteDe(p4, '[data-testid=etablissements-consigne]')).includes('Seul le superadministrateur ouvre, modifie ou ferme un établissement'),
    'mais la liste se lit, et l’écran dit à qui demander');
  verifier((await p4.locator('[data-testid^=modifier-etablissement-], [data-testid^=fermer-etablissement-], [data-testid^=rouvrir-etablissement-]').count()) === 0,
    'ni modifier, ni fermer, ni rouvrir');
  verifier((await p4.locator('[data-testid=ligne-etablissement-ferme-OLD]').count()) === 1, 'les fermés se lisent aussi');
  await b4.close();

  console.log('Un compte sans rôle');
  await p2.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    await db.execute('UPDATE utilisateurs SET role_id = NULL WHERE id = ?', ['aaaaaaaa-0000-0000-0000-00000000e2e0']);
  });
  await p2.goto(`${BASE_URL}/#/`);
  await p2.locator('[data-testid=bandeau-secours]').waitFor();
  const secours = await texteDe(p2, '[data-testid=bandeau-secours]');
  verifier(secours.includes('Aucun rôle ne vous a été affecté'), 'le bandeau dit qu’aucun rôle n’est affecté');
  verifier(secours.includes('droits de votre profil'), 'et qu’on travaille en attendant avec les droits du profil');
  // Un écran vide au comptoir un samedi matin n'est pas une option : le poste
  // retombe sur ce que son profil ouvrait avant les rôles.
  const menuSecours = await texteDe(p2, 'nav');
  verifier(menuSecours.includes('Point de Vente') && menuSecours.includes('Trésorerie'), 'le menu du profil reste accessible');
  verifier(!menuSecours.includes('Paramètres'), 'mais pas les paramètres : le secours fait travailler, pas administrer');

  console.log('Quand les rôles ne sont pas arrivés sur le poste');
  await p2.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    await db.execute('DELETE FROM roles_permissions');
    await db.execute('DELETE FROM roles');
  });
  await p2.goto(`${BASE_URL}/#/`);
  await p2.locator('[data-testid=bandeau-secours]').waitFor();
  await p2.waitForFunction(() => /pas encore arriv/.test(document.querySelector('[data-testid=bandeau-secours]').textContent));
  const absents = await texteDe(p2, '[data-testid=bandeau-secours]');
  verifier(absents.includes('Sync Streams'), 'le bandeau dit où regarder quand les rôles n’arrivent pas');

  console.log('Le mot de passe livré ne reste pas en place');
  await p2.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    await db.execute('UPDATE utilisateurs SET role_id = ?, doit_changer_mot_de_passe = 1 WHERE id = ?', [
      'bbbbbbbb-0000-0000-0000-00000000e2e0', 'aaaaaaaa-0000-0000-0000-00000000e2e0',
    ]);
  });
  await p2.goto(`${BASE_URL}/#/`);
  await p2.locator('[data-testid=mot-de-passe-nouveau]').waitFor();
  const boite = p2.locator('div[role=dialog]');
  verifier((await texteDe(p2, 'div[role=dialog]')).includes('mot de passe livré avec l’application'), 'la boîte dit pourquoi elle s’ouvre');
  verifier((await boite.getByRole('button', { name: 'Annuler' }).count()) === 0, 'et elle n’a pas de sortie');
  await p2.keyboard.press('Escape');
  verifier(await p2.locator('[data-testid=mot-de-passe-nouveau]').isVisible(), 'Échap ne la ferme pas non plus');
  await b2.close();

  console.log('Supprimer un rôle');
  await page.getByRole('main').getByRole('link', { name: 'Rôles & permissions' }).click();
  await page.locator('[data-testid=role-role_chef_de_rayon]').waitFor();
  await page.getByTestId('supprimer-role_chef_de_rayon').click();
  // Le libellé « Supprimer » vit aussi sur les boutons de la liste : c'est
  // celui de la boîte de confirmation qu'on vise.
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=role-role_chef_de_rayon]').length === 0);
  const orphelines = await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const r = await db.getAll('SELECT id FROM roles WHERE code = ?', ['role_chef_de_rayon']);
    const p = await db.getAll('SELECT id FROM roles_permissions WHERE role_id NOT IN (SELECT id FROM roles)');
    return { roles: r.length, permissions: p.length };
  });
  verifier(orphelines.roles === 0 && orphelines.permissions === 0, 'le rôle part avec ses permissions, sans rien laisser derrière');

  // Les refus imités des fonctions du serveur sont des réponses 400 — et 404
  // pour une fonction pas encore installée : le navigateur les note en
  // console, et c'est le scénario qui l'a voulu. Rien d'autre ne passe.
  const inattendues = erreurs.filter((e) => !/status of 40[04]/.test(e));
  // Un seul 404 voulu : un second viendrait d'ailleurs.
  verifier(erreurs.filter((e) => /status of 404/.test(e)).length <= 1, 'pas d’autre ressource introuvable que la fonction imitée');
  verifier(inattendues.length === 0 && e2.length === 0 && e3.length === 0 && e4.length === 0,
    `aucune erreur console (${inattendues.length + e2.length + e3.length + e4.length})${inattendues.length ? ' : ' + inattendues.join(' | ') : ''}`);
  await browser.close();
  console.log('\n✅ Paramètres : établissements, rôles, permissions et comptes');
})().catch((e) => { console.error(e); process.exit(1); });
