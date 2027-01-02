// Scénario Catalogue : repositories sur la vraie base SQLite locale, puis parcours UI.
// Prérequis : `pnpm dev` lancé (http://localhost:1420). Aucun backend requis.
const { ouvrirNavigateur, simulerSession, verifier, BASE_URL } = require('./browser.cjs');

/** Texte d'un conteneur, espaces insécables de `formaterFcfa` normalisés. */
const texteDe = async (locator) => (await locator.textContent()).replace(/\s+/g, ' ');
const texteContient = async (locator, attendu) => (await texteDe(locator)).includes(attendu);

/** Un classeur Excel en mémoire, d'une feuille. */
const classeurXls = (lignes) => {
  const XLSX = require('xlsx');
  const livre = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(livre, XLSX.utils.aoa_to_sheet(lignes), 'A');
  return XLSX.write(livre, { type: 'buffer', bookType: 'xls' });
};

/**
 * L'import passe par sa fenêtre : consignes, choix du fichier, puis l'étape de
 * validation — rien n'est écrit avant. Rend la fenêtre, arrêtée à la validation.
 */
async function ouvrirImport(page, nom, buffer) {
  await page.getByTestId('importer-articles').click();
  const fenetre = page.locator('[role=dialog][aria-label="Importer un catalogue"]');
  await fenetre.getByTestId('consignes-import-articles').waitFor();
  await page.setInputFiles('[data-testid=fichier-articles]', { name: nom, mimeType: 'application/vnd.ms-excel', buffer });
  const validation = page.locator('[role=dialog][aria-label="Valider l\'importation"]');
  await validation.getByTestId('bilan-import-articles').waitFor();
  return validation;
}

(async () => {
  const { browser, page, erreurs } = await ouvrirNavigateur();
  const { filialeId } = await simulerSession(page);

  console.log('Repositories (base locale)');
  const r = await page.evaluate(async (F) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const { ArticlesRepository, articlesQuery } = await import('/src/infrastructure/powersync/repositories/ArticlesRepository.ts');
    const { FamillesRepository } = await import('/src/infrastructure/powersync/repositories/FamillesRepository.ts');
    const { articleFormSchema } = await import('/src/core/articles/index.ts');
    const familles = new FamillesRepository(db);
    const fid = await familles.create(F, { code: 'SAN', nom: 'SANITAIRE', description: '' });
    const articles = new ArticlesRepository(db);
    const form = articleFormSchema.parse({ code: 'rob-01', designation: 'Robinet', famille_id: fid, prix_achat: '8500', prix_vente: '12500' });
    const aid = await articles.create(F, form);
    await articles.update(aid, { ...form, prix_vip: 12000 });
    const imp = await articles.importMany(F, [
      { code: 'ROB-01', designation: 'Doublon', prix_achat: 1, prix_vente: 2, famille_nom: 'Sanitaire' },
      { code: 'CIM-50', designation: 'Ciment 50kg', prix_achat: 4500, prix_vente: 5500, famille_nom: 'Ciment' },
    ]);
    const q = articlesQuery(F, { recherche: 'cim' });

    // Stock et ventes du robinet, pour nourrir la fiche article.
    const { DepotsRepository } = await import('/src/infrastructure/powersync/repositories/DepotsRepository.ts');
    const { StockRepository } = await import('/src/infrastructure/powersync/repositories/StockRepository.ts');
    const depotId = await new DepotsRepository(db).create(F, { code: 'MAG', nom: 'Magasin central', adresse: '', responsable: '' });
    await new StockRepository(db).enregistrerEntree({ filialeId: F, utilisateurId: null }, {
      depot_id: depotId, type: 'ENTREE_ACHAT', reference: 'BL-7', motif: 'Appro',
      lignes: [{ article_id: aid, quantite: 10, cout_unitaire: 8500 }],
    });

    const jours = (n) => new Date(Date.now() - n * 86400000).toISOString();
    const vente = async (numero, date, statut, quantite, ht, ttc, prixTtc) => {
      const vid = crypto.randomUUID();
      await db.execute('INSERT INTO ventes (id, numero, date_vente, filiale_id, total_ttc, statut, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [vid, numero, date, F, ttc, statut, date, date]);
      await db.execute('INSERT INTO lignes_vente (id, vente_id, filiale_id, article_id, quantite, total_ht, total_ttc, prix_unitaire_ttc) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [crypto.randomUUID(), vid, F, aid, quantite, ht, ttc, prixTtc]);
    };
    await vente('V-1', jours(40), 'VALIDEE', 4, 42372, 50000, 12500);
    await vente('V-2', jours(2), 'VALIDEE', 2, 20339, 24000, 12000);
    await vente('V-3', jours(1), 'ANNULEE', 50, 500000, 590000, 11800);

    const {
      STOCK_ARTICLE_QUERY, VENTES_ARTICLE_QUERY, VENTES_MENSUELLES_ARTICLE_QUERY,
    } = await import('/src/infrastructure/powersync/repositories/ArticlesRepository.ts');
    const { indicateursArticle, totauxStock, statutStock } = await import('/src/core/articles/index.ts');
    const lignesStock = (await db.getAll(STOCK_ARTICLE_QUERY, [aid])).map((l) => ({ ...l, depot_nom: l.depot_nom ?? '' }));
    const ventes = await db.get(VENTES_ARTICLE_QUERY, [aid, jours(90)]);
    const mensuelles = await db.getAll(VENTES_MENSUELLES_ARTICLE_QUERY, [aid, jours(365)]);
    const totaux = totauxStock(lignesStock);

    return {
      prixVip: (await db.get('SELECT prix_vip FROM articles WHERE id = ?', [aid])).prix_vip,
      importes: imp.importes, ignores: imp.ignores.length,
      recherche: (await db.getAll(q.sql, q.params)).map((a) => a.code),
      enAttente: (await db.getCrudBatch(100))?.crud.length ?? 0,
      stockFiche: { depots: lignesStock.length, depot: lignesStock[0]?.depot_nom, ...totaux },
      ventes,
      mois: mensuelles.length,
      moisRecent: mensuelles[0],
      couverture: indicateursArticle(
        { prix_achat: 8500, prix_vente: 12500, prix_vip: 12000, stock_min: 0, stock_max: 0 },
        totaux, { ...ventes, derniere_date: ventes.derniere_date }, 90,
      ).couverture_jours,
      statutRupture: statutStock({ stock_min: 5, stock_max: 0 }, 0),
    };
  }, filialeId);
  verifier(r.prixVip === 12000, 'update partiel appliqué');
  verifier(r.importes === 1 && r.ignores === 1, 'import : doublon ignoré, nouveau code importé');
  verifier(r.recherche.join() === 'CIM-50', 'filtre SQL par recherche');
  verifier(r.enAttente > 0, `${r.enAttente} écritures en file d'upload`);
  verifier(r.stockFiche.depots === 1 && r.stockFiche.quantite === 10 && r.stockFiche.valeur === 85000, 'fiche : stock par dépôt valorisé au coût moyen');
  verifier(r.ventes.quantite === 6 && r.ventes.nombre_ventes === 2, 'fiche : ventes agrégées, vente annulée exclue');
  verifier(r.ventes.total_ht === 62711, 'fiche : chiffre d’affaires HT de la période');
  verifier(r.ventes.dernier_prix === 12000, 'fiche : dernier prix pratiqué pris sur la vente la plus récente');
  verifier(r.mois === 2 && r.moisRecent.quantite === 2, 'fiche : ventes mois par mois');
  verifier(r.couverture === 150, 'fiche : couverture du stock au rythme de la période');
  verifier(r.statutRupture === 'RUPTURE', 'fiche : rupture signalée à stock nul');

  console.log('Interface');
  await page.goto(`${BASE_URL}/#/articles`);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('main h1', { hasText: 'Catalogue' }).waitFor();
  await page.locator('aside').locator('text=Awa Koné').waitFor();
  verifier(true, 'profil réel affiché dans la sidebar');
  // La requête vivante revient après le premier rendu : compter tout de suite
  // photographie la liste vide d'avant, et le scénario échoue au hasard.
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 2);
  verifier((await page.locator('tbody tr').count()) === 2, 'articles listés en temps réel');

  console.log('Colonne « Dépôt »');
  // Le stock arrive par sa propre requête, après les articles : on attend le
  // texte de la cellule, pas seulement la ligne.
  const depotsDe = (code) => page.getByTestId(`depots-${code}`);
  const attendreDepots = (code, attendu) => page.waitForFunction(
    ([c, a]) => document.querySelector(`[data-testid="depots-${c}"]`)?.textContent.trim() === a, [code, attendu]);
  verifier((await page.locator('thead th', { hasText: 'Dépôt' }).count()) === 1, 'dépôt : la colonne a son entête');
  await attendreDepots('ROB-01', 'Magasin central');
  verifier((await depotsDe('ROB-01').getAttribute('title')) === 'Magasin central : 10', 'dépôt : l’article stocké nomme son dépôt, la quantité au survol');
  verifier((await depotsDe('CIM-50').textContent()).trim() === '—', 'dépôt : un article sans stock n’en nomme aucun');

  // Une part du stock passe dans un second dépôt : la colonne suit, sans recharger.
  const reserve = await page.evaluate(async (F) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const { DepotsRepository } = await import('/src/infrastructure/powersync/repositories/DepotsRepository.ts');
    const depotId = await new DepotsRepository(db).create(F, { code: 'RES', nom: 'Réserve', adresse: '', responsable: '' });
    const article = await db.get("SELECT id FROM articles WHERE filiale_id = ? AND code = 'ROB-01'", [F]);
    const id = crypto.randomUUID();
    await db.execute('INSERT INTO stocks (id, article_id, depot_id, filiale_id, quantite, quantite_reservee, quantite_disponible, cout_moyen) VALUES (?, ?, ?, ?, 2.5, 0, 2.5, 8500)',
      [id, article.id, depotId, F]);
    return id;
  }, filialeId);
  await attendreDepots('ROB-01', 'Magasin central, Réserve');
  verifier((await depotsDe('ROB-01').getAttribute('title')) === 'Magasin central : 10 · Réserve : 2,5', 'dépôt : deux dépôts nommés, triés, la quantité de chacun au survol');

  // Le dépôt vidé n'est plus cité.
  await page.evaluate(async (id) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    await db.execute('UPDATE stocks SET quantite = 0, quantite_disponible = 0 WHERE id = ?', [id]);
  }, reserve);
  await attendreDepots('ROB-01', 'Magasin central');
  verifier(true, 'dépôt : un dépôt vidé disparaît de la colonne');

  await page.getByRole('button', { name: 'Nouvel article' }).click();
  await page.locator('#article-form input[name=code]').fill('PEI-20L');
  await page.locator('#article-form input[name=designation]').fill('Peinture 20L');
  await page.locator('#article-form input[name=prix_achat]').fill('35000');
  await page.locator('#article-form input[name=prix_vente]').fill('42000');
  await page.locator('#article-form input[name=stock_min]').fill('5');
  await page.locator('#article-form input[name=stock_max]').fill('2');
  // Un bidon de 20 L pèse 20 kg, soit 0,02 t. Facultatif, mais renseigné ici :
  // c'est lui qui fera apparaître le tonnage sur les bons.
  await page.getByTestId('poids-article').fill('0.02');
  await page.getByRole('button', { name: 'Créer' }).click();
  verifier((await page.textContent('#article-form p.text-red-600')).includes('stock maximum'), 'validation stock max < min');
  await page.locator('#article-form input[name=stock_max]').fill('40');
  await page.getByRole('button', { name: 'Créer' }).click();
  await page.locator('[aria-live]', { hasText: 'PEI-20L créé' }).waitFor();
  await page.locator('tbody tr', { hasText: 'PEI-20L' }).waitFor();
  verifier((await page.locator('tbody tr').count()) === 3, 'création via formulaire');

  /*
   * Le poids est facultatif et s'exprime en tonnes. Non renseigné, il reste
   * `null` — et non zéro : c'est cette distinction qui décide si la colonne
   * « Poids » paraît sur un bon d'entrée ou de commande.
   */
  const poids = await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const lu = async (code) => (await db.get('SELECT poids_tonnes FROM articles WHERE code = ?', [code])).poids_tonnes;
    return { peinture: await lu('PEI-20L'), robinet: await lu('ROB-01') };
  });
  verifier(poids.peinture === 0.02, `poids : la tonne saisie est enregistrée telle quelle (${poids.peinture} t)`);
  verifier(poids.robinet === null, `poids : non renseigné reste nul, et non zéro (${JSON.stringify(poids.robinet)})`);

  await page.getByRole('button', { name: 'Nouvel article' }).click();
  await page.locator('#article-form input[name=code]').fill('pei-20l');
  await page.locator('#article-form input[name=designation]').fill('X');
  await page.locator('#article-form input[name=prix_achat]').fill('1');
  await page.locator('#article-form input[name=prix_vente]').fill('2');
  await page.getByRole('button', { name: 'Créer' }).click();
  await page.locator('#article-form p.text-red-600', { hasText: 'existe déjà' }).waitFor();
  verifier(true, 'doublon de code refusé');
  await page.keyboard.press('Escape');

  await page.locator('input[type=search]').fill('pein');
  await page.locator('tbody tr', { hasText: 'Peinture' }).waitFor();
  await page.locator('tbody tr', { hasText: 'Robinet' }).waitFor({ state: 'detached' });
  verifier((await page.locator('tbody tr').count()) === 1, 'recherche temps réel');

  console.log('Import d’un export de catalogue');
  // Classeur .xls de la même forme que les exports ETAT_LISTEARTICLE :
  // un titre, la ligne d'entêtes, les articles, une ligne de totaux.
  const classeur = classeurXls([
    ['CATALOGUE ARTICLE [ Revente (Produits finis) ]'],
    ['CODE', 'DESIGNATION', 'P. ACHAT', 'P. VENTE', 'FAMILLE'],
    ['01408202625001', '250001 METRE CARREAU 25/40', 2166, 2500, 'CARREAU'],
    ['ABAT3', 'ABATANT WC INDUSTRAP', 1080, 1100, 'PLOMBERIE'],
    ['ROB-01', 'Doublon à ignorer', 1, 2, 'SANITAIRE'],
    [null, 'TOTAL GENERAL', 3247, 3602, null],
  ]);
  await page.locator('input[type=search]').fill('');

  // Les consignes d'abord : les colonnes à importer, avant de choisir le fichier.
  await page.getByTestId('importer-articles').click();
  const consignes = page.getByTestId('consignes-import-articles');
  await consignes.waitFor();
  const lignesConsignes = consignes.locator('[data-testid=colonnes-import-articles] tbody tr');
  verifier((await lignesConsignes.count()) === 7
    && await texteContient(consignes.getByTestId('colonne-import-stock_initial'), 'STOCK_INITIAL')
    && await texteContient(consignes.getByTestId('colonne-import-stock_min'), 'STOCK_MINIMUM')
    && await texteContient(consignes.getByTestId('colonne-import-code'), 'le fichier est refusé'),
    'import : les sept colonnes à importer sont affichées avant le choix du fichier, stock initial et minimum compris');
  const telechargement = page.waitForEvent('download');
  await page.getByTestId('telecharger-modele-articles').click();
  const modele = await telechargement;
  const cheminModele = await modele.path();
  const feuilleModele = (() => {
    const XLSX = require('xlsx');
    const livre = XLSX.readFile(cheminModele);
    return XLSX.utils.sheet_to_json(livre.Sheets[livre.SheetNames[0]], { header: 1 });
  })();
  verifier(modele.suggestedFilename().startsWith('modele-import-articles')
    && feuilleModele[0].join('|') === 'CODE|DESIGNATION|FAMILLE|P. ACHAT|P. VENTE|STOCK_INITIAL|STOCK_MINIMUM',
    `modèle : téléchargeable, avec les colonnes à importer (${feuilleModele[0].join(' | ')})`);
  await page.keyboard.press('Escape');

  const validationHistorique = await ouvrirImport(page, 'ETAT_LISTEARTICLE.xls', classeur);
  verifier(await texteContient(validationHistorique.getByTestId('colonne-trouvee-prix_achat'), '« P. ACHAT », colonne C')
    && (await validationHistorique.getByTestId('colonne-trouvee-stock_initial').getAttribute('data-trouvee')) === 'non',
    'validation : les colonnes trouvées dans le fichier, et celles qui manquent');
  verifier(await texteContient(validationHistorique.getByTestId('bilan-import-articles'), '2 article(s) à créer')
    && await texteContient(validationHistorique.getByTestId('lignes-ecartees-articles'), 'ROB-01 : code déjà présent'),
    'validation : ce qui sera créé et ce qui sera écarté, annoncés avant d’écrire');
  verifier(await texteContient(validationHistorique.getByTestId('depot-import-articles'), 'aucun stock initial'), 'validation : sans stock initial, aucun dépôt à choisir');
  verifier((await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    return (await db.get("SELECT COUNT(*) AS n FROM articles WHERE code = 'ABAT3'")).n;
  })) === 0, 'validation : rien n’est écrit avant d’avoir validé');
  await validationHistorique.getByTestId('valider-import-articles').click();
  await page.locator('[aria-live]', { hasText: '2 article(s) importé(s)' }).waitFor();
  verifier(true, 'import : 2 nouveaux articles, titre et totaux écartés');
  await page.locator('[aria-live]', { hasText: 'code déjà présent' }).waitFor();
  verifier(true, 'import : code déjà présent signalé ligne par ligne');
  await page.locator('tbody tr', { hasText: '01408202625001' }).waitFor();
  verifier(true, 'import : le premier article de la feuille n’est pas perdu');

  console.log('Import avec stock initial et stock minimum');
  const reprise = classeurXls([
    ['CODE', 'DESIGNATION', 'FAMILLE', 'P. ACHAT', 'P. VENTE', 'STOCK_INITIAL', 'STOCK_MINIMUN'],
    ['QUI-01', 'Cadenas laiton 40 mm', 'PLOMBERIE', 2000, 3000, 40, 10],
    ['QUI-02', 'Charnière 100 mm', 'PLOMBERIE', 500, 800, 0, 3],
    ['QUI-03', 'Serrure 3 points', 'PLOMBERIE', 9000, 12000, -2, 1],
  ]);
  const validation = await ouvrirImport(page, 'REPRISE.xls', reprise);
  verifier(await texteContient(validation.getByTestId('colonne-trouvee-stock_initial'), '« STOCK_INITIAL », colonne F')
    && await texteContient(validation.getByTestId('colonne-trouvee-stock_min'), '« STOCK_MINIMUN », colonne G'),
    'validation : stock initial et stock minimum reconnus, faute de frappe comprise');
  verifier(await texteContient(validation.getByTestId('lignes-ecartees-articles'), 'QUI-03 : stock initial négatif'), 'validation : un stock négatif fait écarter la ligne');
  const apercu = await texteDe(validation.getByTestId('apercu-import-articles'));
  verifier(apercu.includes('Cadenas laiton 40 mm') && apercu.includes('40') && apercu.includes('10'), 'validation : l’aperçu montre le stock initial et le minimum de chaque ligne');

  // Le dépôt se choisit : sans lui, rien ne se valide.
  const choixDepot = validation.getByTestId('select-depot-import');
  // Les droits et les dépôts se lisent à l'ouverture de la fenêtre : on attend la liste.
  await choixDepot.waitFor();
  verifier(await texteContient(validation.getByTestId('depot-import-articles'), 'Le stock initial de 1 article(s) (40 unité(s) au total)'), 'dépôt : la fenêtre dit ce qui va entrer');
  verifier(await validation.getByTestId('valider-import-articles').isDisabled(), 'dépôt : pas de validation tant qu’il n’est pas choisi');
  verifier((await choixDepot.locator('option').allTextContents()).join('|') === '— Choisir le dépôt —|Magasin central|Réserve', 'dépôt : les dépôts actifs de la filiale sont proposés');
  await choixDepot.selectOption({ label: 'Magasin central' });
  await validation.getByTestId('valider-import-articles').click();
  const avis = page.locator('[aria-live]', { hasText: 'Stock initial de 1 article(s) entré au dépôt Magasin central' });
  await avis.waitFor();
  verifier(await texteContient(avis, '2 article(s) importé(s).') && /\(bon [A-Z]+-/.test(await texteDe(avis)), 'import : le bon d’inventaire d’ouverture est annoncé avec son numéro');

  const repris = await page.evaluate(async (F) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const article = (code) => db.get('SELECT id, stock_min FROM articles WHERE filiale_id = ? AND code = ?', [F, code]);
    const cadenas = await article('QUI-01');
    const charniere = await article('QUI-02');
    return {
      minimums: [cadenas.stock_min, charniere.stock_min],
      stock: await db.getAll('SELECT d.nom, s.quantite, s.cout_moyen FROM stocks s JOIN depots d ON d.id = s.depot_id WHERE s.article_id = ?', [cadenas.id]),
      stockCharniere: (await db.get('SELECT COUNT(*) AS n FROM stocks WHERE article_id = ?', [charniere.id])).n,
      mouvements: await db.getAll('SELECT type, quantite, cout_unitaire, motif FROM mouvements_stock WHERE article_id = ?', [cadenas.id]),
      serrure: (await db.get("SELECT COUNT(*) AS n FROM articles WHERE code = 'QUI-03'")).n,
    };
  }, filialeId);
  verifier(repris.minimums.join() === '10,3', 'import : le stock minimum de chaque article est posé');
  verifier(repris.stock.length === 1 && repris.stock[0].nom === 'Magasin central' && repris.stock[0].quantite === 40 && repris.stock[0].cout_moyen === 2000,
    `import : 40 en stock au Magasin central, valorisés au prix d’achat (${JSON.stringify(repris.stock)})`);
  verifier(repris.stockCharniere === 0 && repris.serrure === 0, 'import : ni stock à zéro écrit, ni ligne écartée créée');
  verifier(repris.mouvements.length === 1 && repris.mouvements[0].type === 'INVENTAIRE' && repris.mouvements[0].cout_unitaire === 2000
    && repris.mouvements[0].motif.includes('import du catalogue « REPRISE.xls »'),
    'import : un mouvement d’inventaire, valorisé, qui dit de quel fichier il vient');
  await page.locator('input[type=search]').fill('QUI-01');
  await page.waitForFunction(() => document.querySelector('[data-testid="depots-QUI-01"]')?.textContent.trim() === 'Magasin central');
  verifier(true, 'import : la colonne « Dépôt » montre aussitôt où est entré le stock');
  await page.locator('input[type=search]').fill('');

  console.log('Fiche article');
  await page.locator('[data-testid="detail-ROB-01"]').click();
  const fiche = page.locator('[role=dialog][aria-label="Robinet"]');
  await fiche.waitFor();
  // Les lignes arrivent de PowerSync après l'ouverture : on attend la donnée, pas le rendu.
  await fiche.locator('[data-testid=stock-article] tbody tr').first().waitFor();
  await fiche.locator('[data-testid=mouvements-article] tbody tr').first().waitFor();
  verifier((await fiche.textContent()).includes('Magasin central'), 'fiche : stock par dépôt affiché');
  verifier(await texteContient(fiche, '85 000 F'), 'fiche : valeur du stock');
  verifier(await texteContient(fiche, '4 000 F · 47 %'), 'fiche : marge unitaire et taux');
  verifier((await fiche.locator('[data-testid=statut-stock-article]').textContent()).trim() === 'Normal', 'fiche : état du stock');
  verifier((await fiche.locator('[data-testid=mouvements-article] tbody tr').count()) === 1, 'fiche : mouvement d’entrée listé');
  verifier(await texteContient(fiche, 'BL-7'), 'fiche : référence du bon reprise dans les mouvements');
  verifier(await texteContient(fiche, 'dernier prix pratiqué 12 000 F'), 'fiche : dernier prix pratiqué');

  await fiche.locator('[data-testid=periode-fiche-article]').selectOption('30');
  await fiche.getByText('2 PIECE', { exact: false }).first().waitFor();
  verifier(true, 'fiche : période 30 jours, seule la vente récente est comptée');

  await fiche.getByTestId('imprimer-fiche-article').click();
  const doc = page.locator('#zone-impression');
  await doc.waitFor();
  const rapport = await texteDe(doc);
  verifier(rapport.includes('Fiche article — ROB-01'), 'rapport : titre et code article');
  verifier(rapport.includes('Robinet') && rapport.includes('SANITAIRE'), 'rapport : identification');
  verifier(rapport.includes('Prix de vente : 12 500 F') && rapport.includes('Marge : 4 000 F (47 %)'), 'rapport : tarifs et marge');
  verifier(rapport.includes('Magasin central') && rapport.includes('85 000 F'), 'rapport : stock par dépôt valorisé');
  verifier(rapport.includes('Entrée achat') && rapport.includes('BL-7'), 'rapport : mouvements de stock');
  verifier((await doc.locator('svg.code-barres rect').count()) > 20, 'rapport : code-barres de l’article');
  await doc.getByRole('button', { name: "Fermer l'aperçu" }).click();
  await page.keyboard.press('Escape');

  console.log('Fiche article : mouvements par période, en pages');
  // 34 mouvements : 10 vieux de quarante jours, 24 de cette semaine. De quoi
  // remplir plus d'une page (25) et dépasser ce que la fiche imprime sans
  // période (30).
  const jourLocal = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  await page.evaluate(async (F) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const { ArticlesRepository } = await import('/src/infrastructure/powersync/repositories/ArticlesRepository.ts');
    const { articleFormSchema } = await import('/src/core/articles/index.ts');
    const famille = await db.get('SELECT id FROM familles_articles WHERE filiale_id = ? LIMIT 1', [F]);
    const aid = await new ArticlesRepository(db).create(F, articleFormSchema.parse({ code: 'vis-01', designation: 'Vis à bois', famille_id: famille.id, prix_achat: '50', prix_vente: '75' }));
    const depot = await db.get('SELECT id FROM depots WHERE filiale_id = ? LIMIT 1', [F]);
    for (let i = 0; i < 34; i += 1) {
      const quand = new Date();
      quand.setDate(quand.getDate() - (i < 10 ? 40 : (i % 5)));
      quand.setHours(10, i, 0, 0);
      await db.execute(`INSERT INTO mouvements_stock (id, article_id, depot_id, filiale_id, type, quantite, quantite_avant, quantite_apres, reference, created_at)
        VALUES (?, ?, ?, ?, 'ENTREE_ACHAT', 1, ?, ?, ?, ?)`, [crypto.randomUUID(), aid, depot.id, F, i, i + 1, `BL-V${i + 1}`, quand.toISOString()]);
    }
  }, filialeId);

  await page.locator('[data-testid="detail-VIS-01"]').click();
  const ficheVis = page.locator('[role=dialog][aria-label="Vis à bois"]');
  await ficheVis.waitFor();
  const lignesMvt = ficheVis.locator('[data-testid=mouvements-article] tbody tr');
  const compteMvt = ficheVis.getByTestId('pagination-mouvements-article-compte');
  const attendreLignes = (n) => page.waitForFunction((attendu) => document.querySelectorAll('[role=dialog] [data-testid=mouvements-article] tbody tr').length === attendu, n);
  await attendreLignes(25);
  verifier((await texteDe(compteMvt)).includes('1 à 25 sur 34') && (await compteMvt.getAttribute('data-total')) === '34',
    'mouvements : tous, les plus récents d’abord, vingt-cinq par page');
  await ficheVis.getByTestId('pagination-mouvements-article-suivant').click();
  await attendreLignes(9);
  verifier((await texteDe(compteMvt)).includes('26 à 34 sur 34'), 'mouvements : la page suivante montre le reste');

  // Une période ramène en première page, et ne garde que ses mouvements.
  await ficheVis.getByTestId('mouvements-debut').fill(jourLocal(45));
  await ficheVis.getByTestId('mouvements-fin').fill(jourLocal(35));
  await attendreLignes(10);
  verifier((await texteDe(compteMvt)).includes('10 mouvements') && (await ficheVis.getByTestId('pagination-mouvements-article-suivant').count()) === 0,
    'période : les dix mouvements d’il y a quarante jours, sur une seule page');
  verifier(await texteContient(ficheVis, `Mouvements de stock du ${jourLocal(45).split('-').reverse().join('/')}`), 'période : rappelée dans le titre de la liste');

  await ficheVis.getByTestId('imprimer-fiche-article').click();
  const docVis = page.locator('#zone-impression');
  await docVis.locator('[data-testid=mouvement-imprime]').first().waitFor();
  verifier((await docVis.locator('[data-testid=mouvement-imprime]').count()) === 10
    && (await texteDe(docVis.getByTestId('titre-mouvements-imprimes'))).includes('Mouvements de stock du'),
    'fiche imprimée : toute la période choisie, et la période dans son titre');
  await docVis.getByRole('button', { name: "Fermer l'aperçu" }).click();

  // Début après la fin : rien ne peut y tenir, et la fiche le dit.
  await ficheVis.getByTestId('mouvements-debut').fill(jourLocal(1));
  await ficheVis.getByTestId('mouvements-fin').fill(jourLocal(3));
  await ficheVis.getByTestId('mouvements-periode-inversee').waitFor();
  verifier((await texteDe(ficheVis.getByTestId('mouvements-article-vide'))).includes('Aucun mouvement sur cette période'), 'période à l’envers : signalée, liste vide expliquée');

  await ficheVis.getByTestId('mouvements-toute-periode').click();
  await attendreLignes(25);
  verifier((await compteMvt.getAttribute('data-total')) === '34', '« Tous les mouvements » efface la période');
  await ficheVis.getByTestId('imprimer-fiche-article').click();
  await docVis.locator('[data-testid=mouvement-imprime]').first().waitFor();
  verifier((await docVis.locator('[data-testid=mouvement-imprime]').count()) === 30
    && (await texteDe(docVis.getByTestId('titre-mouvements-imprimes'))).includes('Derniers mouvements de stock'),
    'fiche imprimée sans période : les trente derniers, pas tout l’historique');
  await docVis.getByRole('button', { name: "Fermer l'aperçu" }).click();
  await page.keyboard.press('Escape');

  console.log('Catalogue imprimé');
  // Un vrai catalogue, de la taille de celui de la maison : c'est ce volume
  // qui faisait apparaître le défaut (liste coupée à la hauteur de l'écran).
  const gros = (() => {
    const lignes = [['CODE', 'DESIGNATION', 'P. ACHAT', 'P. VENTE', 'FAMILLE']];
    for (let i = 1; i <= 120; i += 1) {
      lignes.push([`CAT-${String(i).padStart(3, '0')}`, `Article de catalogue ${i}`, 1000 + i, 1500 + i, 'CARREAU']);
    }
    return classeurXls(lignes);
  })();
  const validationGros = await ouvrirImport(page, 'CATALOGUE.xls', gros);
  verifier(await texteContient(validationGros.getByTestId('bilan-import-articles'), '120 article(s) à créer')
    && (await validationGros.locator('[data-testid=apercu-import-articles] tbody tr').count()) === 5
    && await texteContient(validationGros.getByTestId('bilan-import-articles'), '… et 115 autre(s)'),
    'validation : un gros fichier s’annonce en cinq lignes d’aperçu, pas en entier');
  await validationGros.getByTestId('valider-import-articles').click();
  await page.locator('[aria-live]', { hasText: '120 article(s) importé(s)' }).waitFor();

  // Le compte total se lit dans un attribut : le texte dit « 1 à 50 sur 123 »,
  // où trois nombres se disputent la lecture.
  const compteur = page.getByTestId('pagination-articles-compte');
  const nombreAffiche = async () => Number(await compteur.getAttribute('data-total'));
  await page.waitForFunction(() => Number(document.querySelector('[data-testid=pagination-articles-compte]')?.dataset.total) > 120);
  const catalogue = page.locator('#zone-impression');

  console.log('Pagination du catalogue');
  // C'est le volume qui fait le défaut : des milliers de références rendues
  // d'un coup, une page lourde à ouvrir et interminable à parcourir.
  verifier((await page.locator('tbody tr').count()) === 50, 'catalogue : la page en montre cinquante, pas la liste entière');
  verifier((await compteur.textContent()).replace(/\s+/g, ' ').includes('1 à 50 sur'), 'catalogue : la barre dit quelle tranche on lit');
  const premierDeLaUne = await page.locator('tbody tr').first().textContent();
  await page.getByTestId('pagination-articles-suivant').click();
  await page.waitForFunction((avant) => document.querySelector('tbody tr')?.textContent !== avant, premierDeLaUne);
  verifier((await compteur.textContent()).replace(/\s+/g, ' ').includes('51 à 100 sur'), 'catalogue : la page suivante montre la tranche suivante');

  // Un filtre ramène en première page : rester en page deux donnerait un
  // tableau vide alors que la liste n'est pas vide.
  await page.fill('input[type=search]', 'CAT-11');
  await page.waitForFunction(() => Number(document.querySelector('[data-testid=pagination-articles-compte]')?.dataset.total) < 20);
  verifier((await page.locator('tbody tr').count()) > 0, 'catalogue : une recherche depuis la page deux ramène en page une');
  await page.fill('input[type=search]', '');
  await page.waitForFunction(() => Number(document.querySelector('[data-testid=pagination-articles-compte]')?.dataset.total) > 120);

  await page.getByTestId('pagination-articles-taille').selectOption('200');
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length > 100);
  verifier((await page.locator('tbody tr').count()) === (await nombreAffiche()), 'catalogue : deux cents par page, tout tient sur une');
  verifier((await page.getByTestId('pagination-articles-suivant').count()) === 0, 'catalogue : une seule page, plus de boutons');

  console.log('Le bouton pendant qu’il travaille');
  // Entre le clic et l'aperçu, il s'écoule une à trois secondes sur un vrai
  // catalogue. Sans rien à l'écran, le caissier recliquait et le travail
  // partait deux fois. On observe le bouton plutôt que de deviner quand le
  // regarder : la fenêtre d'attente ne dure que quelques dizaines de
  // millisecondes sur ce jeu d'essai.
  await page.evaluate(() => {
    window.__attente = [];
    const b = document.querySelector('[data-testid=imprimer-catalogue]');
    new MutationObserver(() => window.__attente.push({
      desarme: b.disabled, occupe: b.getAttribute('aria-busy'),
      texte: b.textContent.trim(), tourniquet: !!b.querySelector('svg.animate-spin'),
    })).observe(b, { attributes: true, childList: true, subtree: true, characterData: true });
  });
  await page.getByTestId('imprimer-catalogue').click();
  await page.locator('#zone-impression .document').waitFor();
  const pendant = (await page.evaluate(() => window.__attente)).find((v) => v.occupe === 'true');
  verifier(pendant !== undefined && pendant.desarme, 'bouton : désarmé pendant le travail, le second clic ne porte pas');
  verifier(pendant !== undefined && pendant.tourniquet && pendant.texte === 'Impression…',
    'bouton : il dit ce qu’il fait, et le dit avec son propre verbe');
  await page.locator('#zone-impression').getByRole('button', { name: "Fermer l'aperçu" }).click();
  await page.waitForFunction(() => !document.querySelector('[data-testid=imprimer-catalogue]').disabled);
  verifier(true, 'bouton : revenu à lui une fois le travail fait');

  // Tout le catalogue : c'est le cas qui échouait, la liste s'arrêtant à ce
  // qui tenait dans la fenêtre.
  const total = await nombreAffiche();
  await page.getByTestId('imprimer-catalogue').click();
  await catalogue.locator('[data-testid=ligne-catalogue]').first().waitFor();
  const lignes = await catalogue.locator('[data-testid=ligne-catalogue]').count();
  verifier(total > 100 && lignes === total, `catalogue imprimé : les ${total} articles, pas seulement ce qui tenait à l'écran`);

  const papier = await texteDe(catalogue);
  verifier(papier.includes('Catalogue des articles'), 'catalogue imprimé : titre du document');
  verifier(papier.includes('Filiale Abidjan'), 'catalogue imprimé : en-tête de la maison');
  verifier(papier.includes('toutes familles · articles actifs seulement'), 'catalogue imprimé : périmètre de la liste annoncé');
  verifier(papier.includes('Marge moyenne'), 'catalogue imprimé : récapitulatif');
  verifier(papier.includes('ROB-01') && papier.includes('12 500 F'), 'catalogue imprimé : code et prix de vente');
  verifier((await catalogue.locator('.document-liste thead th', { hasText: 'Dépôt' }).count()) === 1
    && (await texteDe(catalogue.locator('[data-testid=ligne-catalogue]', { hasText: 'ROB-01' }).getByTestId('depots-imprimes'))).trim() === 'Magasin central',
    'catalogue imprimé : la colonne « Dépôt », comme à l’écran');
  // Le défaut d'origine : la page entière partait à l'impression, menu compris.
  verifier(!papier.includes('Point de Vente') && !papier.includes('Consolidation') && !papier.includes('Importer Excel'),
    'catalogue imprimé : ni menu, ni barre d’outils, ni bandeau de l’application');
  verifier((await catalogue.locator('.document-liste thead').count()) === 1, 'catalogue imprimé : entêtes de tableau répétées de page en page');
  // Le pied est répété au bas de chaque page par le moteur d'impression :
  // sans lui, les pages 2 et suivantes ne portent aucune identification.
  verifier(/Catalogue des articles · Filiale Abidjan · édité le \d{2}\/\d{2}\/\d{4} · \d+ article\(s\)/.test(papier),
    'catalogue imprimé : pied identifiant les pages suivantes');
  await catalogue.getByRole('button', { name: "Fermer l'aperçu" }).click();

  // Filtré : le document doit dire sur quoi il porte, sinon une liste partielle
  // se lit comme le catalogue entier.
  await page.locator('select').first().selectOption({ label: 'SANITAIRE' });
  await page.waitForFunction((avant) => {
    const p = document.querySelector('[data-testid=pagination-articles-compte]');
    return p && Number(p.dataset.total) < avant;
  }, total);
  const filtres = await nombreAffiche();
  await page.getByTestId('imprimer-catalogue').click();
  await catalogue.locator('[data-testid=ligne-catalogue]').first().waitFor();
  const papierFiltre = await texteDe(catalogue);
  verifier((await catalogue.locator('[data-testid=ligne-catalogue]').count()) === filtres, `catalogue filtré : ${filtres} article(s) imprimé(s)`);
  verifier(papierFiltre.includes('famille « SANITAIRE »'), 'catalogue filtré : la famille retenue est écrite sur le document');
  await catalogue.getByRole('button', { name: "Fermer l'aperçu" }).click();
  await page.locator('select').first().selectOption('');
  await page.locator('tbody tr', { hasText: '01408202625001' }).waitFor();

  console.log('Suppression d’un article jamais utilisé');
  // La base du poste ne garde que douze mois d'activité : elle ne peut pas
  // prouver qu'un article n'a jamais servi. La suppression interroge donc le
  // serveur, simulé ici par interception REST — PostgREST rend un comptage
  // dans l'en-tête `Content-Range`, pas dans le corps de la réponse.
  let usagesServeur = 0;
  const comptages = [];
  await page.route(
    '**/rest/v1/{stocks,mouvements_stock,lignes_vente,lignes_proforma,lignes_commande_fournisseur,lignes_production,lignes_transfert_stock,ventes_brouillons}*',
    (route) => {
      comptages.push(route.request().url());
      // `Content-Range` porte le compte ; sans `Access-Control-Expose-Headers`,
      // le navigateur le cache au code (requête d'une autre origine).
      route.fulfill({
        status: 200,
        headers: {
          'content-range': `*/${usagesServeur}`,
          'access-control-allow-origin': '*',
          'access-control-expose-headers': 'content-range',
        },
      });
    },
  );
  const cliquerSupprimer = (code) => page.getByTestId(`supprimer-${code}`).click();
  /** Une notification précise : elles s'empilent et durent huit secondes. */
  const notification = (texte) => page.locator('[aria-live] > div', { hasText: texte });
  // Tant qu'une vérification court, aucune suppression n'est possible : après
  // un refus, l'écran doit revenir à la vie.
  const attendreBoutonsRendus = () => page.waitForFunction(
    () => [...document.querySelectorAll('[data-testid^="supprimer-"]')].every((b) => !b.disabled),
  );

  // ROB-01 a du stock et des ventes sur le poste : la réponse est locale.
  await cliquerSupprimer('ROB-01');
  const refus = notification('ROB-01 — Robinet');
  await refus.waitFor();
  await attendreBoutonsRendus();
  const texteRefus = await texteDe(refus);
  verifier(texteRefus.includes('ligne(s) de vente') && texteRefus.includes('mouvement(s) de stock'),
    `article utilisé : le refus dit ce qui le retient « ${texteRefus.slice(0, 70)}… »`);
  verifier(texteRefus.includes('Désactivez-le'), 'article utilisé : le refus dit quoi faire à la place');
  verifier(comptages.length === 0, 'article utilisé : le poste tranche seul, sans déranger le serveur');

  // ABAT3 vient d'un import et n'a jamais bougé : le serveur le confirme.
  await cliquerSupprimer('ABAT3');
  const confirmation = page.getByRole('dialog');
  await confirmation.waitFor();
  verifier((await texteDe(confirmation)).includes('ne se défait pas'), 'article neuf : confirmation demandée, une fois la vérification faite');
  verifier(comptages.length === 8, `${comptages.length} comptages demandés au serveur`);
  verifier(comptages.some((u) => /lignes_vente/.test(u)) && comptages.some((u) => /ventes_brouillons/.test(u)),
    'le serveur est interrogé sur toute l’activité, brouillons compris');
  await confirmation.getByRole('button', { name: 'Supprimer' }).click();
  await notification('ABAT3 supprimé').waitFor();
  await page.locator('tbody tr', { hasText: 'ABATANT WC' }).waitFor({ state: 'detached' });
  verifier((await nombreAffiche()) === total - 1, 'article supprimé : il quitte le catalogue');

  // Le serveur a le dernier mot : vendu il y a trois ans, l'article n'a plus
  // de trace sur le poste — il ne s'efface pas pour autant.
  usagesServeur = 3;
  await cliquerSupprimer('CAT-001');
  const refusServeur = notification('CAT-001 — Article de catalogue 1');
  await refusServeur.waitFor();
  await attendreBoutonsRendus();
  verifier((await texteDe(refusServeur)).includes('3 ligne(s) de vente') && (await page.getByRole('dialog').count()) === 0,
    'le serveur retient un article dont le poste n’a plus la trace, sans même demander confirmation');

  console.log('Hors ligne : on ne supprime pas, on le dit');
  const avantCoupure = comptages.length;
  await page.context().setOffline(true);
  await cliquerSupprimer('CAT-002');
  const horsLigne = notification('CAT-002');
  await horsLigne.waitFor();
  await attendreBoutonsRendus();
  verifier(comptages.length === avantCoupure, 'hors ligne : aucune requête tentée');
  verifier((await texteDe(horsLigne)).includes('désactivez-le'), 'hors ligne : le message renvoie à la désactivation, qui marche sans réseau');
  await page.context().setOffline(false);

  await page.getByRole('button', { name: 'Familles' }).click();
  await page.locator('tbody tr', { hasText: 'SANITAIRE' }).waitFor();
  await page.locator('tbody tr', { hasText: 'CARREAU' }).waitFor();
  verifier((await page.locator('tbody tr').count()) === 4, 'onglet familles (dont familles créées par les imports)');

  console.log('Import sans le droit de saisir un inventaire');
  // Créer des articles n'est pas mettre du stock : sans « Saisir un
  // inventaire », le stock initial du fichier n'entre pas, et la fenêtre le dit.
  await simulerSession(page, { permissions: ['articles.lire', 'articles.ecrire', 'stock.lire'] });
  await page.goto(`${BASE_URL}/#/articles`);
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('importer-articles').waitFor();
  const sansDroit = await ouvrirImport(page, 'SANS-DROIT.xls', classeurXls([
    ['CODE', 'DESIGNATION', 'P. ACHAT', 'P. VENTE', 'STOCK_INITIAL'],
    ['QUI-10', 'Crochet de fixation', 100, 150, 30],
  ]));
  await sansDroit.getByTestId('stock-import-sans-droit').waitFor();
  verifier(await texteContient(sansDroit.getByTestId('stock-import-sans-droit'), 'votre rôle ne permet pas de saisir un inventaire')
    && (await sansDroit.getByTestId('select-depot-import').count()) === 0
    && !(await sansDroit.getByTestId('valider-import-articles').isDisabled()),
    'sans droit : pas de dépôt à choisir, l’import des articles reste possible');
  await sansDroit.getByTestId('valider-import-articles').click();
  await page.locator('[aria-live]', { hasText: 'Stock initial de 1 article(s) non saisi' }).waitFor();
  verifier((await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    return (await db.get("SELECT COUNT(*) AS n FROM stocks s JOIN articles a ON a.id = s.article_id WHERE a.code = 'QUI-10'")).n;
  })) === 0, 'sans droit : l’article est créé, son stock n’est pas entré, et l’avis le dit');

  // Le scénario coupe lui-même le réseau (`setOffline`) : une tentative de
  // synchronisation qui tombe dans cette fenêtre se plaint en console. C'est la
  // coupure simulée qui parle, pas un défaut — et elle n'arrive pas à chaque
  // exécution, d'où la tolérance (même raisonnement que `audit.e2e.cjs`).
  const inattendues = erreurs.filter((e) => !/Failed to fetch|Failed to load resource|INTERNET_DISCONNECTED|NETWORK_IO_SUSPENDED/.test(e));
  verifier(inattendues.length === 0, `aucune erreur console hors coupure réseau simulée${inattendues.length ? ' : ' + inattendues.join(' | ') : ''}`);
  await browser.close();
  console.log('OK');
})().catch((e) => { console.error(e.message); process.exit(1); });
