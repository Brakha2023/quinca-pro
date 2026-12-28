// Scénario Point de vente : vente atomique sur la base locale, puis parcours UI (F2, encaissement, ticket).
const { ouvrirNavigateur, simulerSession, verifier, BASE_URL } = require('./browser.cjs');

/** Texte d'un conteneur, espaces insécables des montants normalisés. */
const texteDe = async (locator) => (await locator.textContent()).replace(/\s+/g, ' ');

/**
 * Nombre de pages réellement imprimées. `page.pdf()` rend la page en média
 * `print` : c'est la seule façon de vérifier qu'une feuille démarre bien la
 * sienne, les sauts de page n'existant pas à l'écran.
 */
const pagesImprimees = async (page) => {
  const pdf = await page.pdf({ format: 'A4' });
  return (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
};

/**
 * Deux logos d'un pixel, de vraies images que le navigateur décode : le
 * couleur pour la facture, le noir et blanc pour le ticket de la thermique.
 */
const LOGO_COULEUR = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const LOGO_NOIR_BLANC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/**
 * Remplace la boîte d'impression par un témoin qui note, **à l'instant où
 * elle s'ouvrirait**, ce que porte la zone : sa classe, et l'état de chaque
 * logo — l'image doit être là et décodée, sinon le papier sort sans elle.
 */
const temoinImpression = (page) => page.evaluate(() => {
  window.__impressions = [];
  window.__logos = [];
  window.print = () => {
    const zone = document.querySelector('#zone-impression');
    window.__impressions.push(zone?.className ?? '');
    const feuilles = !zone ? 0 : zone.matches('.ticket') ? 1 : zone.querySelectorAll('.document').length;
    const logos = zone ? [...zone.querySelectorAll('img[data-testid=document-logo], img[data-testid=ticket-logo]')] : [];
    window.__logos.push({
      feuilles, logos: logos.length, decodes: logos.filter((i) => i.complete && i.naturalWidth > 0).length,
      enAttente: zone ? zone.querySelectorAll('[data-entete=attente]').length + (zone.matches('[data-entete=attente]') ? 1 : 0) : 0,
      t: Math.round(performance.now()),
    });
  };
});

(async () => {
  const { browser, page, erreurs } = await ouvrirNavigateur();
  const { filialeId, userId } = await simulerSession(page);

  console.log('Repository (base locale)');
  const r = await page.evaluate(async ({ F, U, LOGO_COULEUR, LOGO_NOIR_BLANC }) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const { VentesRepository } = await import('/src/infrastructure/powersync/repositories/VentesRepository.ts');
    const { StockRepository } = await import('/src/infrastructure/powersync/repositories/StockRepository.ts');
    const { DepotsRepository } = await import('/src/infrastructure/powersync/repositories/DepotsRepository.ts');
    const { ArticlesRepository } = await import('/src/infrastructure/powersync/repositories/ArticlesRepository.ts');
    const { ClientsRepository } = await import('/src/infrastructure/powersync/repositories/ClientsRepository.ts');
    const { articleFormSchema, articleFromRow } = await import('/src/core/articles/index.ts');
    const { clientFormSchema, clientFromRow } = await import('/src/core/clients/index.ts');

    await db.execute("INSERT OR REPLACE INTO caisses (id, code, nom, filiale_id, solde_actuel, est_active) VALUES ('caisse-1', 'C01', 'Caisse principale', ?, 0, 1)", [F]);
    const depotId = await new DepotsRepository(db).create(F, { code: 'DEP-01', nom: 'Dépôt principal', adresse: '', responsable: '' });
    const arts = new ArticlesRepository(db);
    const a1 = await arts.create(F, articleFormSchema.parse({ code: 'CIM-50', designation: 'Ciment 50kg', prix_achat: 4500, prix_vente: 5900, tva: 18, stock_min: 20 }));
    const a2 = await arts.create(F, articleFormSchema.parse({ code: 'ROB-01', designation: 'Robinet mitigeur', prix_achat: 8500, prix_vente: 11800, tva: 18, prix_vip: 10000 }));
    const stock = new StockRepository(db);
    await stock.enregistrerEntree({ filialeId: F, utilisateurId: U }, { depot_id: depotId, type: 'ENTREE_ACHAT', reference: 'BL-1', motif: '', lignes: [{ article_id: a1, quantite: 100, cout_unitaire: 4500 }, { article_id: a2, quantite: 3, cout_unitaire: 8500 }] });
    const clients = new ClientsRepository(db);
    const clientId = await clients.create(F, clientFormSchema.parse({ raison_sociale: 'SARL KONÉ', plafond_credit: 50000 }));
    const lireClient = async () => clientFromRow(await db.get('SELECT * FROM clients WHERE id = ?', [clientId]));
    const article = async (id) => articleFromRow(await db.get('SELECT * FROM articles WHERE id = ?', [id]));
    const ligne = (a, quantite, remise = 0) => ({ article_id: a.id, code: a.code, designation: a.designation, unite: a.unite, prix_unitaire_ttc: a.prix_vente, tva_percent: a.tva, quantite, remise_percent: remise });

    const ventes = new VentesRepository(db);
    const ctx = { filialeId: F, utilisateurId: U, caisseId: 'caisse-1', caisseCode: 'C01', depotId };
    const out = {};

    // 1. Comptoir, espèces avec monnaie
    const v1 = await ventes.enregistrer(ctx, { lignes: [ligne(await article(a1), 10)], remise: 0, client: null, paiement: { mode_paiement: 'ESPECES', montant_percu: 60000 }, livraison: null, notes: '' });
    out.v1 = { numero: v1.preparee.numero, ttc: v1.preparee.totaux.total_ttc, monnaie: v1.preparee.monnaie };
    out.stockApresV1 = (await db.get('SELECT quantite FROM stocks WHERE article_id = ?', [a1])).quantite;
    out.caisseApresV1 = (await db.get('SELECT solde_actuel FROM caisses WHERE id = ?', ['caisse-1'])).solde_actuel;

    // 2. Crédit dans le plafond, avec livraison
    const v2 = await ventes.enregistrer(ctx, { lignes: [ligne(await article(a2), 2)], remise: 0, client: await lireClient(), paiement: { mode_paiement: 'CREDIT', montant_percu: 0 }, livraison: { adresse_livraison: 'Cocody', date_livraison_prevue: '2026-09-20', chauffeur: '', vehicule: '' }, notes: '' });
    out.v2 = { ttc: v2.preparee.totaux.total_ttc, reste: v2.preparee.reste_a_payer };
    out.clientApresV2 = await lireClient();
    out.livraison = await db.get('SELECT statut, adresse_livraison FROM livraisons WHERE vente_id = ?', [v2.id]);
    out.numeroLivraison = { rendu: v2.numeroLivraison, enBase: (await db.get('SELECT numero FROM livraisons WHERE vente_id = ?', [v2.id])).numero };

    // 3. Crédit hors plafond → refusé, rien n'est écrit
    try { await ventes.enregistrer(ctx, { lignes: [ligne(await article(a1), 10)], remise: 0, client: await lireClient(), paiement: { mode_paiement: 'CREDIT', montant_percu: 0 }, livraison: null, notes: '' }); out.refus = 'NON'; }
    catch (e) { out.refus = e.name; }
    out.nbVentes = (await db.get('SELECT count(*) AS n FROM ventes')).n;

    // 4. Stock insuffisant → refusé (3 robinets, 2 vendus → 1 dispo)
    try { await ventes.enregistrer(ctx, { lignes: [ligne(await article(a2), 2)], remise: 0, client: null, paiement: { mode_paiement: 'ESPECES', montant_percu: 30000 }, livraison: null, notes: '' }); out.refusStock = 'NON'; }
    catch (e) { out.refusStock = e.name; }
    // … sauf si forcé par un gérant
    const v4 = await ventes.enregistrer({ ...ctx, autoriserStockNegatif: true }, { lignes: [ligne(await article(a2), 2)], remise: 2360, client: null, paiement: { mode_paiement: 'MOBILE_MONEY', montant_percu: 21240 }, livraison: null, notes: '' });
    out.stockRobinetForce = (await db.get('SELECT quantite FROM stocks WHERE article_id = ?', [a2])).quantite;
    out.v4ttc = v4.preparee.totaux.total_ttc;

    // 4 bis. Correction d'un ticket en attente : v1 passe de 10 à 6 sacs.
    const v1Avant = await db.get('SELECT * FROM ventes WHERE id = ?', [v1.id]);
    const corrigee = await ventes.modifier({ filialeId: F, utilisateurId: U }, v1.id, {
      lignes: [ligne(await article(a1), 6)], remise: 0, client: null,
      paiement: { mode_paiement: 'ESPECES', montant_percu: 60000 }, livraison: null, notes: '',
    });
    out.correction = {
      numeroInchange: corrigee.numero === v1.preparee.numero,
      dateInchangee: (await db.get('SELECT date_vente FROM ventes WHERE id = ?', [v1.id])).date_vente === v1Avant.date_vente,
      ttc: corrigee.totaux.total_ttc,
      lignes: (await db.getAll('SELECT quantite FROM lignes_vente WHERE vente_id = ?', [v1.id])).map((l) => l.quantite),
      stock: (await db.get('SELECT quantite FROM stocks WHERE article_id = ?', [a1])).quantite,
      caisse: (await db.get('SELECT solde_actuel FROM caisses WHERE id = ?', ['caisse-1'])).solde_actuel,
      mouvements: (await db.getAll('SELECT type, quantite FROM mouvements_stock WHERE article_id = ? ORDER BY created_at', [a1])).length,
      statut: (await db.get('SELECT statut FROM ventes WHERE id = ?', [v1.id])).statut,
    };
    // Corriger une vente validée n'a pas de sens : elle est entrée dans la journée.
    await db.execute("UPDATE ventes SET statut = 'VALIDEE' WHERE id = ?", [v4.id]);
    try {
      await ventes.modifier({ filialeId: F, utilisateurId: U }, v4.id, { lignes: [ligne(await article(a2), 1)], remise: 0, client: null, paiement: { mode_paiement: 'ESPECES', montant_percu: 11800 }, livraison: null, notes: '' });
      out.refusCorrection = 'NON';
    } catch (e) { out.refusCorrection = e.message; }
    await db.execute("UPDATE ventes SET statut = 'EN_ATTENTE' WHERE id = ?", [v4.id]);

    // 5. Annulation de la vente à crédit : le code du gérant est exigé.
    const annulationCtx = { filialeId: F, utilisateurId: U };
    try { await ventes.annuler(annulationCtx, v2.id, 'Erreur de saisie', 'A1B2C3'); out.sansCode = 'NON'; }
    catch (e) { out.sansCode = e.message; }

    const { calculerEmpreinte } = await import('/src/infrastructure/auth/empreinteLocale.ts');
    await db.execute(
      "INSERT OR REPLACE INTO parametres_filiale (id, filiale_id, nom_commercial, pays, assujetti_tva, taux_tva, prix_saisis, devise, code_annulation, logo_couleur, logo_noir_blanc) VALUES (?, ?, 'Filiale Abidjan', 'Côte d''Ivoire', 1, 18, 'TTC', 'XOF', ?, ?, ?)",
      [crypto.randomUUID(), F, await calculerEmpreinte('A1B2C3'), LOGO_COULEUR, LOGO_NOIR_BLANC],
    );
    try { await ventes.annuler(annulationCtx, v2.id, 'Erreur de saisie', 'ZZZZZZ'); out.mauvaisCode = 'NON'; }
    catch (e) { out.mauvaisCode = e.message; }
    out.statutAvantAnnulation = (await db.get('SELECT statut FROM ventes WHERE id = ?', [v2.id])).statut;

    // Le code se dicte au comptoir : la casse et les espaces ne comptent pas.
    await ventes.annuler(annulationCtx, v2.id, 'Erreur de saisie', 'a1b 2c3');
    out.apresAnnulation = { client: (await lireClient()).solde_actuel, statut: (await db.get('SELECT statut FROM ventes WHERE id = ?', [v2.id])).statut, livraison: (await db.get('SELECT statut FROM livraisons WHERE vente_id = ?', [v2.id])).statut, stockRobinet: (await db.get('SELECT quantite FROM stocks WHERE article_id = ?', [a2])).quantite };

    // 6. Validation de journée
    out.validees = await ventes.valider({ utilisateurId: U }, [v1.id, v2.id, v4.id]);

    /*
     * 7. Rattrapage après coup : le ticket validé revient en attente, et
     * rien n'est contre-passé — la validation n'avait rien déplacé. La vente
     * annulée, elle, ne revient par aucun chemin : sa marchandise est rentrée
     * et son encaissement contre-passé.
     */
    const etatV1 = async () => ({
      statut: (await db.get('SELECT statut FROM ventes WHERE id = ?', [v1.id])).statut,
      stock: (await db.get('SELECT quantite FROM stocks WHERE article_id = ?', [a1])).quantite,
      caisse: (await db.get('SELECT solde_actuel FROM caisses WHERE id = ?', ['caisse-1'])).solde_actuel,
    });
    const avantReouverture = await etatV1();
    await ventes.remettreEnAttente({ utilisateurId: U }, v1.id);
    out.reouverture = { avant: avantReouverture, apres: await etatV1() };
    try { await ventes.remettreEnAttente({ utilisateurId: U }, v2.id); out.refusReouverture = 'NON'; }
    catch (e) { out.refusReouverture = e.message; }
    // Et il se revalide : la journée se referme.
    out.revalidee = await ventes.valider({ utilisateurId: U }, [v1.id]);

    // Deux versements écrits dans la même transaction partagent la
    // milliseconde : le montant tranche, sinon l'ordre serait au hasard.
    out.treso = await db.getAll("SELECT type, categorie, montant FROM mouvements_tresorerie WHERE filiale_id = ? ORDER BY created_at, montant DESC", [F]);
    return out;
  }, { F: filialeId, U: userId, LOGO_COULEUR, LOGO_NOIR_BLANC });

  verifier(/^C01-[A-HJ-NP-Z2-9]{3}-\d{8}-[A-HJ-NP-Z2-9]{6}$/.test(r.v1.numero) && r.v1.ttc === 59000 && r.v1.monnaie === 1000, `vente comptoir ${r.v1.numero} : 59 000 F, monnaie 1 000`);
  // L'argent reste au comptoir jusqu'à la validation : la caisse ne bouge pas
  // à l'encaissement, mais le stock, lui, sort tout de suite.
  verifier(r.stockApresV1 === 90 && r.caisseApresV1 === 0, 'stock −10, et la caisse ne bouge pas : le versement attend la validation');
  verifier(r.v2.ttc === 23600 && r.v2.reste === 23600 && r.clientApresV2.solde_actuel === 23600 && r.clientApresV2.cumul_factures === 23600, 'vente à crédit : créance client 23 600');
  verifier(r.livraison?.statut === 'A_PREPARER' && r.livraison.adresse_livraison === 'Cocody', 'bon de livraison créé');
  // Le numéro revient avec la vente : le bon s'imprime dans la foulée.
  verifier(r.numeroLivraison.rendu === r.numeroLivraison.enBase && /^LIV-/.test(r.numeroLivraison.rendu), `numéro du bon rendu à l'encaissement (${r.numeroLivraison.rendu})`);

  // Correction d'un ticket en attente : 10 sacs ramenés à 6.
  verifier(r.correction.numeroInchange && r.correction.dateInchangee, 'correction : même numéro, même date — c’est le même ticket');
  verifier(r.correction.lignes.length === 1 && r.correction.lignes[0] === 6, 'correction : la ligne porte la nouvelle quantité');
  verifier(r.correction.ttc === 35400, `correction : total recalculé (${r.correction.ttc} F)`);
  // 100 − 10 (vente) + 10 (retour) − 6 (nouvelle sortie) = 94.
  verifier(r.correction.stock === 94, `correction : le stock suit (${r.correction.stock} sacs)`);
  // Plus rien à reprendre : le ticket corrigé n'avait pas encore été versé.
  verifier(r.correction.caisse === 0, 'correction : la caisse reste à zéro, aucun encaissement à reprendre');
  // Entrée, sortie, retour, nouvelle sortie : rien n'est effacé du journal.
  verifier(r.correction.mouvements === 4, `correction : les mouvements de stock se lisent tous (${r.correction.mouvements})`);
  verifier(r.correction.statut === 'EN_ATTENTE', 'correction : le ticket reste en attente');
  verifier(/en attente/.test(r.refusCorrection), `correction refusée sur une vente validée : « ${r.refusCorrection} »`);
  verifier(r.refus === 'VenteInvalideError' && r.nbVentes === 2, 'crédit hors plafond refusé, rien écrit');
  verifier(r.refusStock === 'StockInsuffisantError' && r.stockRobinetForce === -1 && r.v4ttc === 21240, 'stock insuffisant refusé, vente forcée par gérant → stock −1, remise de 2 360 F appliquée');
  verifier(/Aucun code/.test(r.sansCode), `sans code de filiale, aucune annulation : « ${String(r.sansCode).slice(0, 60)}… »`);
  verifier(/incorrect/.test(r.mauvaisCode) && r.statutAvantAnnulation === 'EN_ATTENTE', 'mauvais code : la vente ne bouge pas');
  verifier(r.apresAnnulation.client === 0 && r.apresAnnulation.statut === 'ANNULEE' && r.apresAnnulation.livraison === 'ANNULEE' && r.apresAnnulation.stockRobinet === 1, 'annulation : créance, livraison et stock contre-passés');
  verifier(r.validees === 2, 'validation de journée : 2 ventes en attente validées (l’annulée ignorée)');
  // 35 400 (v1 corrigé) + 21 240 (v4) : c'est la validation qui remplit la caisse.
  verifier(r.reouverture.avant.caisse === 56640, `validation : l’encaissement entre en caisse (${r.reouverture.avant.caisse} F)`);
  verifier(r.reouverture.avant.statut === 'VALIDEE' && r.reouverture.apres.statut === 'EN_ATTENTE',
    'un ticket validé se remet en attente : il se corrige et s’annule de nouveau');
  verifier(r.reouverture.apres.stock === r.reouverture.avant.stock,
    'remise en attente : le stock ne bouge pas — la marchandise est sortie au comptoir');
  // 56 640 − 35 400 : le versement du seul ticket rouvert ressort, l'autre reste.
  verifier(r.reouverture.apres.caisse === 21240,
    `remise en attente : son versement ressort de la caisse (${r.reouverture.apres.caisse} F)`);
  verifier(/annulée ne revient pas/.test(r.refusReouverture), `une vente annulée ne revient pas : « ${String(r.refusReouverture).slice(0, 50)}… »`);
  verifier(r.revalidee === 1, 'et le ticket rouvert se revalide');
  /*
   * Le journal de caisse porte, dans l'ordre : les deux versements de la
   * validation, la reprise du ticket rouvert, puis son nouveau versement.
   * Rien n'est effacé — une réouverture se lit.
   *
   * Ce qu'il ne porte **pas** : la correction du ticket, qui a eu lieu avant
   * tout versement, et l'annulation de la vente à crédit, où rien n'était
   * encaissé. Le journal ne compte plus que des mouvements de caisse réels.
   */
  const treso = r.treso.map((t) => `${t.type}/${t.categorie} ${t.montant}`).join(' | ');
  verifier(treso === 'RECETTE/VENTE 35400 | RECETTE/VENTE 21240 | DEPENSE/REOUVERTURE_VENTE 35400 | RECETTE/VENTE 35400',
    `journal de caisse : la validation verse, la réouverture reprend (${treso})`);
  verifier(r.treso.filter((t) => t.categorie === 'VENTE').length === 3,
    '3 versements : les deux tickets validés, plus le ticket rouvert revalidé');

  console.log('Interface');
  await page.goto(`${BASE_URL}/#/pos`);
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('dialog', { name: 'Réglages du poste de vente' }).waitFor();
  verifier((await page.getByTestId('format-impression').inputValue()) === 'TICKET', 'poste : impression par défaut en ticket');
  verifier(/^[A-HJ-NP-Z2-9]{3}$/.test((await page.getByTestId('code-poste').textContent()).trim()), 'poste : code de la machine affiché dans les réglages');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await page.locator('input[type=search]').waitFor();
  verifier(true, 'poste configuré (caisse + dépôt mémorisés)');

  /*
   * L'écran de vente ne montre plus les articles : ils s'ouvrent dans leur
   * fenêtre (F2), qui reste ouverte tant qu'on choisit, ou entrent par leur
   * code dans le champ de saisie, qui a le focus — la douchette y tape.
   */
  const ticket = page.locator('[data-testid=ticket-lignes]');
  const total = () => page.getByTestId('ticket-total').textContent();
  const attendreTotal = (attendu) => page.waitForFunction(
    (v) => document.querySelector('[data-testid=ticket-total]').textContent.replace(/[\s\u202f\u00a0]/g, '') === v, attendu);
  const focusSurSaisie = () => page.evaluate(() => document.activeElement?.dataset.testid === 'saisie-code');
  verifier((await page.locator('text=CIM-50').count()) === 0 && (await page.getByRole('option').count()) === 0,
    'écran de vente : aucun article affiché d’office');
  verifier(await focusSurSaisie(), 'écran de vente : le champ de saisie du code a le focus');

  await page.keyboard.press('F2');
  const fenetreArticles = page.getByRole('dialog', { name: 'Articles' });
  await fenetreArticles.waitFor();
  await fenetreArticles.getByRole('option', { name: /ROB-01/ }).waitFor();
  verifier((await fenetreArticles.getByRole('option').count()) === 2, 'F2 : la fenêtre des articles s’ouvre sur tout le catalogue du dépôt');
  await page.keyboard.type('cim');
  await page.keyboard.press('Enter');
  await ticket.locator('text=Ciment 50kg').waitFor();
  verifier(await fenetreArticles.isVisible(), 'Entrée ajoute l’article en surbrillance, et la fenêtre reste ouverte pour le suivant');
  await fenetreArticles.getByRole('option', { name: /CIM-50/ }).click();
  const champQuantite = ticket.getByRole('textbox', { name: 'Quantité de Ciment 50kg' });
  await page.waitForFunction(() => document.querySelector('[data-testid=ticket-lignes] input[aria-label="Quantité de Ciment 50kg"]')?.value === '2');
  verifier((await texteDe(fenetreArticles.getByTestId('catalogue-resume'))).includes('Ajouté : Ciment 50kg (2 au ticket)')
    && (await texteDe(fenetreArticles.getByRole('option', { name: /CIM-50/ }))).includes('×2'),
  'F2 + Entrée ajoute l’article, un clic sur la ligne cumule (qté 2), et la fenêtre le dit');
  await page.keyboard.press('Escape');
  await fenetreArticles.waitFor({ state: 'detached' });
  verifier(await focusSurSaisie(), 'Échap : retour au ticket, le focus revient à la saisie');

  // Le code entier va droit au ticket ; un code qui désigne plusieurs articles ouvre la fenêtre sur eux.
  await page.keyboard.type('rob-01');
  await page.keyboard.press('Enter');
  await ticket.locator('text=Robinet mitigeur').waitFor();
  verifier((await page.getByRole('dialog', { name: 'Articles' }).count()) === 0 && (await page.getByTestId('saisie-code').inputValue()) === '',
    'saisie d’un code exact : l’article va au ticket sans fenêtre, le champ se vide pour le suivant');
  await page.getByRole('button', { name: 'Retirer Robinet mitigeur' }).click();
  await ticket.locator('text=Robinet mitigeur').waitFor({ state: 'detached' });
  await page.getByTestId('saisie-code').fill('i');
  await page.getByTestId('saisie-code').press('Enter');
  await fenetreArticles.waitFor();
  await fenetreArticles.getByRole('option', { name: /ROB-01/ }).waitFor();
  verifier((await fenetreArticles.getByRole('combobox', { name: 'Rechercher un article' }).inputValue()) === 'i'
    && (await fenetreArticles.getByRole('option').count()) === 2,
  'code ambigu : la fenêtre des articles s’ouvre sur la recherche, pour choisir');
  await page.keyboard.press('Escape');
  await fenetreArticles.waitFor({ state: 'detached' });
  await attendreTotal('11800F');

  /*
   * Quantité à zéro : la ligne reste. Le caissier efface pour retaper, ou
   * descend d'un cran de trop ; seule la corbeille retire l'article. Tant
   * qu'elle est à zéro, rien ne s'encaisse ni ne se met de côté.
   */
  await champQuantite.fill('');
  await page.getByTestId('ligne-a-zero').waitFor();
  verifier((await champQuantite.inputValue()) === '', 'quantité effacée : le champ reste vide pendant la frappe, sans « 0 » à effacer');
  verifier((await ticket.locator('text=Ciment 50kg').count()) === 1, 'quantité à zéro : la ligne reste au ticket');
  verifier(await page.getByRole('button', { name: 'ENCAISSER (F11)' }).isDisabled()
    && await page.getByTestId('encaisser-especes').isDisabled()
    && await page.getByTestId('mettre-en-brouillon').isDisabled(),
  'ligne à zéro : encaisser, espèces et brouillon sont fermés');
  await page.keyboard.press('F11');
  await page.locator('[aria-live] > div', { hasText: 'Une ligne est à zéro' }).first().waitFor();
  verifier((await page.getByRole('dialog', { name: 'Encaissement' }).count()) === 0, 'F11 sur une ligne à zéro : rien ne s’ouvre, et l’écran dit pourquoi');
  await champQuantite.fill('1,5');
  await attendreTotal('8850F');
  verifier(true, 'quantité décimale tapée à la virgule : 1,5 × 5 900 = 8 850 F');
  await champQuantite.fill('2');
  await attendreTotal('11800F');
  await page.locator('[data-testid=ligne-a-zero]').waitFor({ state: 'detached' });
  verifier(true, 'quantité retapée : la ligne repart, le ticket redevient encaissable');

  /*
   * Changer de dépôt sans rouvrir les réglages du poste : la caisse ne bouge
   * pas, le catalogue montre le stock du dépôt choisi.
   */
  await page.evaluate(async (F) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const { DepotsRepository } = await import('/src/infrastructure/powersync/repositories/DepotsRepository.ts');
    await new DepotsRepository(db).create(F, { code: 'DEP-02', nom: 'Magasin annexe', adresse: '', responsable: '' });
  }, filialeId);
  const reglagesAvant = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('quinca-reglages-poste')).state.parFiliale)[0]);
  await page.getByTestId('choix-depot').click();
  const menuDepot = page.getByRole('menu', { name: 'Dépôt de vente' });
  await menuDepot.getByRole('menuitemradio', { name: /Magasin annexe/ }).waitFor();
  verifier((await texteDe(menuDepot)).includes('Le ticket en cours sortira du dépôt choisi'), 'choix du dépôt : la fenêtre prévient que le ticket suivra');
  verifier((await page.getByRole('dialog', { name: 'Réglages du poste de vente' }).count()) === 0, 'choix du dépôt : une petite fenêtre, pas les réglages du poste');
  await menuDepot.getByRole('menuitemradio', { name: /Magasin annexe/ }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid=choix-depot]').textContent.includes('Magasin annexe'));
  await page.getByTestId('ouvrir-articles').click();
  await fenetreArticles.getByRole('option', { name: /CIM-50/ }).filter({ hasText: 'Rupture' }).waitFor();
  verifier((await texteDe(fenetreArticles)).includes('Stock du dépôt Magasin annexe'), 'la fenêtre des articles montre le stock du dépôt choisi');
  await page.keyboard.press('Escape');
  await fenetreArticles.waitFor({ state: 'detached' });
  const reglagesApres = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('quinca-reglages-poste')).state.parFiliale)[0]);
  verifier(reglagesApres.caisseId === reglagesAvant.caisseId && reglagesApres.depotId !== reglagesAvant.depotId,
    'dépôt changé : le catalogue montre son stock, la caisse du poste n’a pas bougé');
  verifier((await page.textContent('[data-testid=ticket-total]')).replace(/[\s\u202f\u00a0]/g, '') === '11800F', 'dépôt changé : le ticket en cours est intact');
  await page.getByTestId('choix-depot').click();
  await menuDepot.getByRole('menuitemradio', { name: /Dépôt principal/ }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid=choix-depot]').textContent.includes('Dépôt principal'));
  verifier(true, 'et on revient au dépôt principal d’un clic');

  // La remise se saisit en francs, sur la vente entière : plus de pourcentage,
  // et plus rien à ventiler article par article.

  await page.getByTestId('remise-globale').fill('1000');
  await attendreTotal('10800F');
  verifier(true, 'remise de 1 000 F : le total tombe de 11 800 à 10 800');
  verifier((await page.getByTestId('remise-globale').inputValue()) === '1\u202f000', 'remise : les milliers se groupent pendant la frappe');
  verifier((await page.locator('[data-testid=ticket-lignes] input[max="100"]').count()) === 0,
    'la ligne du ticket n’a plus de champ de remise : elle se décide sur la vente');

  await page.getByTestId('remise-globale').fill('99000');
  await page.locator('[data-testid=remise-plafonnee]').waitFor();
  verifier((await total()).replace(/[\s\u202f\u00a0]/g, '') === '0F', 'une remise plus grande que le ticket est ramenée au ticket');

  // Mise de côté : rien n'est vendu, et le ticket se retrouve tel quel.
  await page.getByTestId('remise-globale').fill('1000');
  await attendreTotal('10800F');
  await page.getByTestId('mettre-en-brouillon').click();
  await page.locator('text=Panier vide').waitFor();
  verifier(true, 'mise en brouillon : le comptoir est libre pour le client suivant');

  await page.getByTestId('ouvrir-brouillons').click();
  const boite = page.getByRole('dialog', { name: 'Ventes en brouillon' });
  await boite.locator('[data-testid=liste-brouillons] li').first().waitFor();
  verifier((await texteDe(boite)).includes('toutes les caisses de la filiale'),
    'brouillons : l’écran dit qu’ils sont partagés entre les caisses');
  await boite.getByTestId('reprendre-brouillon').first().click();
  await attendreTotal('10800F');
  verifier((await page.getByTestId('remise-globale').inputValue()) === '1\u202f000', 'reprise du brouillon : lignes et remise retrouvées');

  // La suppression suit la reprise : la liste se vide dès que la requête vivante
  // repasse, et on l'attend plutôt que de la supposer.
  await page.getByTestId('ouvrir-brouillons').click();
  await page.locator('[data-testid=liste-brouillons]').waitFor({ state: 'detached' });
  verifier((await texteDe(page.getByRole('dialog', { name: 'Ventes en brouillon' }))).includes('Aucune vente mise de côté'),
    'le brouillon repris ne reste pas en double dans la liste');
  await page.keyboard.press('Escape');

  // Un brouillon venu d'une autre caisse arrive par la synchronisation : ici on
  // écrit la ligne directement, c'est exactement ce que PowerSync dépose.
  await page.evaluate(async (F) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const article = await db.get('SELECT id, code, designation, unite, prix_vente, tva FROM articles WHERE code = ?', ['CIM-50']);
    await db.execute(`INSERT OR REPLACE INTO ventes_brouillons
      (id, libelle, filiale_id, client_id, lignes, remise, remise_auto, total_ttc, articles, utilisateur_id, poste, created_at, updated_at)
      VALUES ('br-autre', 'Ticket de la caisse 2', ?, NULL, ?, 0, 0, 5900, 1, NULL, 'ZZZ', datetime('now'), datetime('now'))`,
      [F, JSON.stringify([{ article_id: article.id, code: article.code, designation: article.designation,
        unite: article.unite, prix_unitaire_ttc: article.prix_vente, tva_percent: article.tva, quantite: 1, remise_percent: 0 }])]);
  }, filialeId);
  await page.waitForFunction(() => document.querySelector('[data-testid=ouvrir-brouillons]').textContent.includes('1'));
  verifier(true, 'un brouillon pris sur une autre caisse apparaît ici');
  await page.getByTestId('ouvrir-brouillons').click();
  const venuDAilleurs = await texteDe(page.getByRole('dialog', { name: 'Ventes en brouillon' }));
  verifier(venuDAilleurs.includes('Ticket de la caisse 2') && venuDAilleurs.includes('d’une autre caisse'),
    'la liste dit d’où vient le ticket, pour savoir à qui on le prend');
  await page.getByTestId('reprendre-brouillon').first().click();
  // Un ticket est déjà à l'écran : on prévient avant de l'écraser.
  await page.getByRole('dialog', { name: 'Reprendre ce brouillon' })
    .getByRole('button', { name: 'Remplacer le ticket' }).click();
  await attendreTotal('5900F');
  verifier(true, 'le ticket de l’autre caisse se reprend ici, après avoir prévenu');
  const reste = await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    return (await db.getAll('SELECT id FROM ventes_brouillons')).length;
  });
  verifier(reste === 0, 'repris, il disparaît pour tout le monde : la table est vide');

  /*
   * Révocation de la ligne partagée. PowerSync ne garde une écriture faite
   * dans une table synchronisée que si le serveur la renvoie ; quand le flux
   * ne couvre pas `ventes_brouillons`, il efface la ligne au checkpoint
   * suivant. Le geste se reproduit ici tel quel. Le ticket doit rester : c'est
   * le panier d'un client qui attend au comptoir.
   */
  await page.keyboard.press('F9');
  await page.locator('text=Panier vide').waitFor();
  const revoque = await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const { id } = await db.get('SELECT id FROM ventes_brouillons');
    await db.execute('DELETE FROM ventes_brouillons WHERE id = ?', [id]);
    return id;
  });
  await page.waitForFunction(() => document.querySelector('[data-testid=ouvrir-brouillons]').textContent.includes('1'));
  verifier(true, 'ligne partagée révoquée : le ticket reste sur le poste au lieu de s’évaporer');
  await page.getByTestId('ouvrir-brouillons').click();
  await page.getByTestId('brouillon-non-partage').waitFor();
  verifier(true, 'et la liste le dit — « reste sur ce poste », plutôt qu’un partage qui n’a pas lieu');
  await page.keyboard.press('Escape');

  /*
   * La copie ne doit pas survivre au brouillon lui-même : une autre caisse le
   * reprend, la ligne partagée s'efface partout, et une copie oubliée le
   * ferait réapparaître ici — où il serait encaissé une seconde fois. Elle
   * s'efface donc dès que la ligne partagée est revenue du serveur, et pas
   * avant (ici, une date de synchronisation postérieure à sa création).
   */
  const apresSync = await page.evaluate(async (id) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const { BrouillonsRepository } = await import('/src/infrastructure/powersync/repositories/BrouillonsRepository.ts');
    const repository = new BrouillonsRepository(db);
    const compter = async () => (await db.getAll('SELECT id FROM brouillons_locaux')).length;
    const plusTard = new Date(Date.now() + 86400000);
    await repository.oublierCopiesConfirmees(plusTard);
    const sansLignePartagee = await compter();
    await db.execute(
      `INSERT OR REPLACE INTO ventes_brouillons (id, libelle, filiale_id, lignes, total_ttc, articles, created_at, updated_at)
       SELECT id, libelle, filiale_id, lignes, total_ttc, articles, created_at, updated_at FROM brouillons_locaux WHERE id = ?`,
      [id],
    );
    await repository.oublierCopiesConfirmees(plusTard);
    const avecLignePartagee = await compter();
    await db.execute('DELETE FROM ventes_brouillons');
    await db.execute('DELETE FROM brouillons_locaux');
    return { sansLignePartagee, avecLignePartagee };
  }, revoque);
  verifier(apresSync.sansLignePartagee === 1, 'une copie dont la ligne partagée manque survit à la synchronisation');
  verifier(apresSync.avecLignePartagee === 0, 'et s’efface dès que la ligne partagée est revenue du serveur');
  await page.waitForFunction(() => !document.querySelector('[data-testid=ouvrir-brouillons]').textContent.match(/\d/));

  await page.keyboard.press('F10');
  await page.locator('text=Panier vide').waitFor();

  // On refait le ticket de la vente, que les assertions suivantes attendent —
  // et on l'encaisse sans quitter la fenêtre des articles : F11 y marche aussi.
  await page.keyboard.press('F2');
  await fenetreArticles.waitFor();
  await page.keyboard.type('cim');
  await page.keyboard.press('Enter');
  await fenetreArticles.getByRole('option', { name: /CIM-50/ }).click();
  await attendreTotal('11800F');

  await page.keyboard.press('F11');
  await page.getByRole('dialog', { name: 'Encaissement' }).waitFor();
  verifier((await page.getByRole('dialog', { name: 'Articles' }).count()) === 0, 'F11 depuis la fenêtre des articles : elle cède la place à l’encaissement');
  await page.getByTestId('montant-percu').fill('12000');
  await page.getByRole('button', { name: 'Valider la vente' }).click();
  await page.getByRole('dialog', { name: 'Vente enregistrée' }).waitFor();
  verifier((await page.textContent('[role=dialog]')).includes('Rendu'), 'encaissement espèces avec rendu monnaie');
  verifier((await page.locator('#zone-impression.ticket').count()) === 1, 'ticket imprimable rendu (format du poste)');
  await page.locator('#zone-impression.ticket img[data-testid=ticket-logo]').waitFor({ state: 'attached' });
  verifier((await page.getAttribute('#zone-impression.ticket img[data-testid=ticket-logo]', 'src')) === LOGO_NOIR_BLANC,
    'ticket 80 mm : le logo noir et blanc en tête, la thermique n’a pas de couleur');

  // Ce qui part sur le papier, et rien d'autre. Le ticket se rend dans une
  // zone à part, masquée à l'écran ; c'est la feuille de style d'impression
  // qui efface l'application et la boîte de dialogue autour. À l'écran tout
  // paraît juste même si cette règle saute — seul le média `print` le dit.
  await page.emulateMedia({ media: 'print' });
  const surLePapier = await page.evaluate(() => ({
    application: getComputedStyle(document.querySelector('#root')).display,
    ticket: getComputedStyle(document.querySelector('#zone-impression')).display,
    dialogue: document.querySelector('[role=dialog][aria-modal=true]').checkVisibility(),
  }));
  await page.emulateMedia({ media: null });
  verifier(surLePapier.ticket === 'block', 'impression : le ticket sort');
  verifier(surLePapier.application === 'none', 'impression : l’application ne le suit pas sur le papier');
  verifier(surLePapier.dialogue === false, 'impression : la boîte « Vente enregistrée » non plus');

  // L'impression système est remplacée par un témoin : en test, aucune boîte d'impression ne doit s'ouvrir.
  await temoinImpression(page);
  await page.getByTestId('imprimer-facture').click();
  const liasse = page.locator('#zone-impression.liasse');
  await liasse.waitFor({ state: 'attached' });
  /*
   * Le poste est réglé en ticket : la facture naît au clic. Sa fiche
   * d'entreprise n'est pas encore lue à cet instant, ni son logo décodé ;
   * imprimer aussitôt les perdait. L'impression doit les attendre.
   */
  await page.waitForFunction(() => window.__logos.length > 0);
  const logosFacture = await page.evaluate(() => window.__logos[0]);
  verifier(logosFacture.feuilles === 2 && logosFacture.logos === 2 && logosFacture.decodes === 2,
    `facture choisie après la vente : chaque exemplaire part avec son logo, décodé (${JSON.stringify(logosFacture)})`);
  verifier((await liasse.locator('img[data-testid=document-logo]').first().getAttribute('src')) === LOGO_COULEUR, 'facture A4 : le logo couleur');
  const facture = liasse.locator('.facture').first();
  const papier = await texteDe(facture);
  // La facture imprime le numéro **court** : c'est celui que le client emporte,
  // dicte au téléphone et présente au comptoir. Le long, lui, reste dans le
  // code-barres et dans la base — c'est lui qui identifie la pièce.
  verifier(/^VNT-[A-HJ-NP-Z2-9]{3}-\d{6}$/.test(await facture.locator('[data-testid=facture-numero]').textContent()), 'facture A4 : numéro court de la vente');
  verifier(papier.includes(r.v1.numero.split('-')[1]), 'facture A4 : le code-barres porte toujours le numéro long');
  verifier(papier.includes('CLIENT DIVERS'), 'facture A4 : cartouche client (vente au comptoir)');
  verifier(papier.includes('CIM-50') && papier.includes('Ciment 50kg') && papier.includes('Dépôt principal'), 'facture A4 : ligne, désignation et dépôt');
  verifier(papier.includes('5 000,00') && papier.includes('10 000,00') && papier.includes('1 800,00'), 'facture A4 : prix unitaire HT, total HT et TVA de la ligne');
  verifier((await facture.locator('[data-testid=facture-net]').textContent()).replace(/\s+/g, ' ') === '11 800', 'facture A4 : net à payer');
  verifier((await facture.locator('[data-testid=facture-paye]').textContent()).replace(/\s+/g, ' ') === '11 800', 'facture A4 : montant payé hors rendu de monnaie');
  verifier((await facture.locator('[data-testid=facture-lettres]').textContent()) === 'onze mille huit cents francs CFA', 'facture A4 : montant en toutes lettres');
  verifier(papier.includes('COMPTANT ✓') || papier.includes('COMPTANT✓'), 'facture A4 : règlement comptant coché');
  verifier((await facture.locator('svg.code-barres rect').count()) > 20, 'facture A4 : code-barres de la facture');
  verifier((await page.locator('#zone-impression.ticket').count()) === 0, 'un seul document à la fois dans la zone d’impression');

  // Le navigateur ne sait pas demander deux copies à l'imprimante : c'est la
  // feuille qui est répétée, et chacune dit à qui elle revient.
  verifier((await liasse.locator('.facture').count()) === 2, 'facture ×2 : deux exemplaires en une seule impression');
  verifier((await liasse.locator('[data-testid=facture-exemplaire]').allTextContents()).join(' | ') === 'Exemplaire client | Exemplaire maison',
    'facture ×2 : le client et la maison, chacun le sien');
  verifier((await liasse.locator('[data-testid=bl-numero]').count()) === 0, 'facture ×2 : aucun bon de livraison dans la liasse');
  verifier((await pagesImprimees(page)) === 2, 'facture ×2 : deux pages A4 sortent de l’imprimante');

  await page.getByTestId('imprimer-facture_bl').click();
  await liasse.locator('[data-testid=bl-numero]').waitFor({ state: 'attached' });
  // Le bon naît au clic : l'impression attend son en-tête, puis part.
  await page.waitForFunction(() => window.__logos.length >= 2);
  const logosBon = await page.evaluate(() => window.__logos[1]);
  verifier(logosBon.feuilles === 3 && logosBon.decodes === 3 && logosBon.enAttente === 0,
    `facture ×2 + bon : les trois feuilles partent complètes, logo compris (${JSON.stringify(logosBon)})`);
  verifier((await liasse.locator('.document').count()) === 3 && (await liasse.locator('.facture').count()) === 2,
    'facture ×2 + bon de livraison : trois feuilles, le bon en dernier');
  const bon = await texteDe(liasse.locator('.document').last());
  // Le titre s'imprime en capitales par la feuille de style, pas dans le texte.
  verifier(bon.includes('Bon de livraison'), 'bon de livraison : titre de la pièce');
  verifier(bon.includes('CIM-50') && bon.includes('Ciment 50kg') && bon.includes('Dépôt principal'), 'bon de livraison : la marchandise, son unité et son dépôt');
  // Le bon accompagne la marchandise ; chiffré, il se lirait comme une seconde
  // demande de paiement.
  verifier(!bon.includes('11 800') && !bon.includes('5 000,00') && !bon.includes('NET À PAYER'), 'bon de livraison : aucun prix');
  verifier(bon.includes('reçu en bon état') && bon.includes('Le magasinier'), 'bon de livraison : les deux signatures de la remise');
  // Sans livraison créée, le bon reprend le numéro de la vente — le court en
  // tête, comme la facture, pour qu'on rapproche les deux feuilles à l'œil.
  verifier(bon.includes(await facture.locator('[data-testid=facture-numero]').textContent()), 'bon de livraison : rattaché au numéro de la facture');
  verifier((await pagesImprimees(page)) === 3, 'facture ×2 + bon : trois pages A4, chacune sur sa feuille');

  await page.getByTestId('imprimer-ticket').click();
  await page.locator('#zone-impression.ticket').waitFor({ state: 'attached' });
  // L'impression attend que la feuille soit complète : elle part un instant après le clic.
  await page.waitForFunction(() => window.__impressions.length >= 3);
  const impressions = await page.evaluate(() => window.__impressions);
  verifier(impressions.length === 3 && impressions[0].includes('liasse') && impressions[2].includes('ticket'), 'chaque choix part bien à l’impression');

  await page.keyboard.press('Escape');
  await page.locator('text=Panier vide').waitFor();
  verifier(true, 'panier vidé après la vente');

  await page.goto(`${BASE_URL}/#/ventes`);
  await page.locator('tbody tr').first().waitFor();
  verifier((await page.locator('tbody tr').count()) === 4, 'page Ventes : 4 tickets du jour');

  // Un client ne retient pas un numéro de ticket ; il retient ce qu'il a payé.
  await page.getByTestId('filtre-montant').fill('35400');
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1);
  verifier((await texteDe(page.locator('tbody tr').first())).includes('35 400'), 'filtre montant TTC : le seul ticket de 35 400 F');
  await page.getByTestId('filtre-montant').fill('999999');
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 0);
  verifier((await page.textContent('main')).includes('Aucune vente'), 'filtre montant TTC : aucun ticket à ce montant');
  await page.getByTestId('effacer-filtre-montant').click();
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 4);
  verifier(true, 'filtre montant TTC : effacé, toute la journée revient');

  console.log('Corriger un ticket en attente');
  // Le ticket du comptoir : 2 sacs, 11 800 F. On passe à 3, puis on revient —
  // la suite du scénario attend le ticket d'origine.
  const corriger = async (quantite, percu, attendu) => {
    await page.locator('tbody tr').first().getByTitle('Détail').click();
    await page.getByTestId('corriger-vente').click();
    const edition = page.getByRole('dialog', { name: /Corriger le ticket/ });
    await edition.locator('[data-testid="quantite-CIM-50"]').waitFor();
    await edition.locator('[data-testid="quantite-CIM-50"]').fill(String(quantite));
    await edition.getByTestId('percu-correction').fill(String(percu));
    await edition.getByTestId('enregistrer-correction').click();
    await page.locator('[aria-live] > div', { hasText: 'corrigé' }).waitFor();
    await page.waitForFunction((t) => document.querySelector('tbody tr')?.textContent.replace(/\s+/g, ' ').includes(t), attendu);
  };
  await corriger(3, 20000, '17 700');
  verifier(true, 'correction par l’écran : 3 sacs, le ticket passe à 17 700 F');
  // Montant remis insuffisant : les règles de caisse tiennent aussi ici.
  await page.locator('tbody tr').first().getByTitle('Détail').click();
  await page.getByTestId('corriger-vente').click();
  const edition = page.getByRole('dialog', { name: /Corriger le ticket/ });
  await edition.locator('[data-testid="quantite-CIM-50"]').fill('10');
  await edition.locator('[data-testid=apercu-correction]').getByText('insuffisant').waitFor();
  verifier(await edition.getByTestId('enregistrer-correction').isDisabled(), 'correction : un montant remis insuffisant bloque l’enregistrement');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await corriger(2, 12000, '11 800');
  verifier(true, 'correction par l’écran : retour à 2 sacs, 11 800 F');

  // Le journal partait à l'imprimante avec le menu et les tuiles ; c'est
  // maintenant un document à part.
  await page.getByTestId('imprimer-journal-ventes').click();
  const journal = page.locator('#zone-impression');
  await journal.locator('[data-testid=ligne-journal-vente]').first().waitFor();
  const feuille = await texteDe(journal);
  verifier((await journal.locator('[data-testid=ligne-journal-vente]').count()) === 4, 'journal des ventes : les 4 tickets de la liste');
  verifier(feuille.includes('Journal des ventes') && feuille.includes('Filiale Abidjan'), 'journal des ventes : titre et en-tête de la maison');
  verifier(/journée du \d{2}\/\d{2}\/\d{4} · toutes caisses/.test(feuille), `journal des ventes : période imprimée sur le document`);
  verifier(feuille.includes('Encaissé') && feuille.includes('Vendu à crédit'), 'journal des ventes : récapitulatif de caisse');
  verifier(feuille.includes('annulée(s), hors totaux'), 'journal des ventes : la vente annulée est signalée et hors totaux');
  verifier(!feuille.includes('Point de Vente') && !feuille.includes('Consolidation'), 'journal des ventes : ni menu ni bandeau de l’application');
  verifier(feuille.includes('Visa du gérant'), 'journal des ventes : emplacement de visa');
  await journal.getByRole('button', { name: "Fermer l'aperçu" }).click();
  await page.locator('tbody tr').first().getByTitle('Détail').click();
  await page.getByRole('dialog').locator('td', { hasText: 'Ciment' }).waitFor();
  verifier(true, 'détail du ticket avec ses lignes');

  // Réédition de la facture d'une vente déjà enregistrée.
  await temoinImpression(page);
  await page.getByTestId('reimprimer-facture-a4').click();
  const reedition = page.locator('#zone-impression .facture');
  await reedition.waitFor({ state: 'attached' });
  const papierRee = await texteDe(reedition);
  verifier(papierRee.includes('Ciment 50kg') && papierRee.includes('Dépôt principal'), 'réédition : lignes et dépôt de la vente stockée');
  verifier((await reedition.locator('[data-testid=facture-net]').textContent()).replace(/\s+/g, ' ') === '11 800', 'réédition : mêmes montants que l’originale');
  verifier((await reedition.locator('[data-testid=facture-mention]').count()) === 0, 'réédition : aucune mention sur une vente valide');
  await page.waitForFunction(() => window.__impressions.length > 0);
  const logosReedition = await page.evaluate(() => window.__logos);
  verifier(logosReedition.length === 1, 'réédition : document envoyé à l’impression');
  verifier(logosReedition[0].logos === 1 && logosReedition[0].decodes === 1, `réédition : la facture ressort avec son logo (${JSON.stringify(logosReedition[0])})`);

  // Annulation depuis l'interface : motif, puis le code que le gérant dicte.
  const enAttenteAvant = await page.locator('tbody tr', { hasText: 'En attente' }).count();
  await page.getByTestId('annuler-vente').click();
  const boiteAnnulation = page.getByRole('dialog', { name: /Annuler la vente/ });
  await boiteAnnulation.waitFor();
  await boiteAnnulation.getByTestId('motif-annulation').fill('Retour d’articles');
  verifier(await boiteAnnulation.getByTestId('confirmer-annulation').isDisabled(), 'annulation : sans le code du gérant, le bouton reste fermé');
  await boiteAnnulation.getByTestId('code-annulation').fill('ZZZZZZ');
  await boiteAnnulation.getByTestId('confirmer-annulation').click();
  await page.locator('[aria-live] > div', { hasText: 'incorrect' }).waitFor();
  verifier((await page.locator('tbody tr', { hasText: 'En attente' }).count()) === enAttenteAvant, 'annulation : un mauvais code ne touche à rien');
  await boiteAnnulation.getByTestId('code-annulation').fill('A1B2C3');
  await boiteAnnulation.getByTestId('confirmer-annulation').click();
  await page.locator('tbody tr').first().locator('text=Annulée').waitFor();
  verifier((await page.locator('tbody tr', { hasText: 'En attente' }).count()) === enAttenteAvant - 1, 'annulation UI : avec le bon code, le ticket passe en Annulée');

  await page.locator('tbody tr').first().getByTitle('Détail').click();
  await temoinImpression(page);
  await page.getByTestId('reimprimer-facture-a4').click();
  await page.locator('#zone-impression .facture [data-testid=facture-mention]').waitFor({ state: 'attached' });
  verifier((await page.locator('[data-testid=facture-mention]').textContent()) === 'FACTURE ANNULÉE', 'réédition : une vente annulée ne ressort pas muette');
  await page.waitForFunction(() => window.__impressions.length > 0);
  await page.keyboard.press('Escape');

  // Seconde vente rapide, puis validation de journée via la boîte de confirmation applicative.
  await page.goto(`${BASE_URL}/#/pos`);
  await page.locator('input[type=search]').waitFor();
  // La douchette tape le code dans le champ de saisie, qui a le focus, puis Entrée.
  await page.waitForFunction(() => document.activeElement?.dataset.testid === 'saisie-code');
  await page.keyboard.type('CIM-50');
  await page.keyboard.press('Enter');
  await ticket.locator('text=Ciment 50kg').waitFor();
  // Livraison demandée au comptoir : son bon doit porter la tournée.
  await page.getByRole('button', { name: 'Ajouter une livraison' }).click();
  await page.getByRole('dialog', { name: 'Livraison' }).waitFor();
  await page.locator('#livraison-form input[name=adresse_livraison]').fill('Riviera 3, face pharmacie');
  await page.locator('#livraison-form input[name=chauffeur]').fill('Yao');
  await page.locator('#livraison-form input[name=vehicule]').fill('4521 CI');
  // Le bouton est au pied de la boîte, rattaché au formulaire par `form=`.
  await page.getByRole('dialog', { name: 'Livraison' }).getByRole('button', { name: 'Valider' }).click();
  await page.keyboard.press('F11');
  await page.getByRole('dialog', { name: 'Encaissement' }).waitFor();
  await page.getByRole('button', { name: 'Valider la vente' }).click();
  await page.getByRole('dialog', { name: 'Vente enregistrée' }).waitFor();
  await temoinImpression(page);
  await page.getByTestId('imprimer-facture_bl').click();
  const bonLivre = page.locator('#zone-impression.liasse .document').last();
  await bonLivre.locator('[data-testid=bl-livraison]').waitFor({ state: 'attached' });
  const tournee = await texteDe(bonLivre);
  const numeroBon = await bonLivre.locator('[data-testid=bl-numero]').textContent();
  verifier(tournee.includes('Bon n°') && /^LIV-[A-HJ-NP-Z2-9]{3}-\d{6}$/.test(numeroBon),
    `bon de livraison : son propre numéro court quand une livraison a été créée (${numeroBon})`);
  verifier(tournee.includes('Riviera 3') && tournee.includes('Yao') && tournee.includes('4521 CI'), 'bon de livraison : adresse, chauffeur et véhicule de la tournée');
  await page.waitForFunction(() => window.__impressions.length > 0);
  await page.keyboard.press('Escape');

  /*
   * Échap aussitôt après le clic : la feuille se ferme pendant que
   * l'impression l'attend. Rien ne doit partir — sans zone d'impression,
   * c'est l'écran de l'application qui sortirait sur le papier.
   */
  await page.goto(`${BASE_URL}/#/ventes`);
  await page.locator('tbody tr').first().getByTitle('Détail').click();
  await temoinImpression(page);
  // Le clic et Échap dans la même tâche : la feuille se ferme forcément avant d'être prête.
  await page.evaluate(() => {
    document.querySelector('[data-testid=reimprimer-facture-a4]').click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  await page.getByRole('dialog').first().waitFor({ state: 'detached' });
  await page.waitForTimeout(500);
  verifier((await page.evaluate(() => window.__impressions.length)) === 0, 'feuille fermée avant d’être prête : rien ne part à l’impression');
  await page.goto(`${BASE_URL}/#/pos`);
  await page.locator('input[type=search]').waitFor();

  /*
   * F8 : la vente en espèces d'un geste. Elle part au compte juste, et les
   * factures sortent d'elles-mêmes — sur ce poste réglé en ticket, justement :
   * le raccourci est fait pour la vente qui veut sa facture.
   */
  await page.locator('text=Panier vide').waitFor();
  await temoinImpression(page);
  await page.keyboard.press('F2');
  await fenetreArticles.waitFor();
  await page.keyboard.type('CIM-50');
  await page.keyboard.press('Enter');
  await ticket.locator('text=Ciment 50kg').waitFor();
  // F8 depuis la fenêtre des articles : on a choisi, on encaisse.
  await page.keyboard.press('F8');
  const venteDirecte = page.getByRole('dialog', { name: 'Vente enregistrée' });
  await venteDirecte.waitFor();
  await page.waitForFunction(() => window.__impressions.length > 0);
  const directe = await page.evaluate(() => window.__impressions);
  verifier(directe.length === 1 && directe[0].includes('liasse'), `F8 : une seule impression, partie sans clic (${JSON.stringify(directe)})`);
  const logosDirects = await page.evaluate(() => window.__logos[0]);
  verifier(logosDirects.feuilles === 2 && logosDirects.decodes === 2, `F8 : les deux factures partent avec leur logo (${JSON.stringify(logosDirects)})`);
  const liasseDirecte = page.locator('#zone-impression.liasse');
  verifier((await liasseDirecte.locator('.facture').count()) === 2 && (await liasseDirecte.locator('[data-testid=bl-numero]').count()) === 0,
    'F8 : facture ×2, sans bon de livraison quand rien n’est livré');
  verifier((await texteDe(venteDirecte)).includes('Espèces') && !(await texteDe(venteDirecte)).includes('Rendu'), 'F8 : vente en espèces au compte juste');
  verifier((await liasseDirecte.locator('[data-testid=facture-paye]').first().textContent()).replace(/\s+/g, ' ') === '5 900', 'F8 : la facture porte le montant payé');
  await page.keyboard.press('Escape');
  await page.locator('text=Panier vide').waitFor();
  verifier(true, 'F8 : le comptoir est libre pour le client suivant');
  await page.goto(`${BASE_URL}/#/ventes`);
  await page.locator('tbody tr', { hasText: 'En attente' }).first().waitFor();
  await page.locator('thead input[type=checkbox]').check();
  await page.getByRole('button', { name: /^Valider \(/ }).click();
  await page.getByRole('dialog', { name: 'Validation de journée' }).waitFor();
  await page.getByRole('dialog', { name: 'Validation de journée' }).getByRole('button', { name: 'Valider' }).click();
  await page.locator('tbody tr', { hasText: 'En attente' }).first().waitFor({ state: 'detached' });
  verifier((await page.locator('tbody tr', { hasText: 'Validée' }).count()) >= 3, 'validation de journée via la boîte de confirmation');

  /*
   * Rattrapage par l'écran : le détail d'un ticket validé n'offre ni
   * correction ni annulation — seulement de le remettre en attente, ce qui
   * rouvre les deux. On le revalide ensuite, pour rendre la page aux
   * assertions suivantes telle qu'elles l'attendent.
   */
  const valide = page.locator('tbody tr', { hasText: 'Validée' }).first();
  const numeroValide = await valide.locator('td').nth(2).textContent();
  await valide.getByTitle('Détail').click();
  const detail = page.getByRole('dialog', { name: new RegExp('^Ticket ') });
  await detail.getByTestId('remettre-en-attente').waitFor();
  verifier((await detail.getByTestId('corriger-vente').count()) === 0 && (await detail.getByTestId('annuler-vente').count()) === 0,
    'un ticket validé ne se corrige ni ne s’annule : la seule porte est « Remettre en attente »');
  await detail.getByTestId('remettre-en-attente').click();
  const boiteReouverture = page.getByRole('dialog', { name: new RegExp('^Remettre le ticket ') });
  verifier((await texteDe(boiteReouverture)).includes('journal d’audit'),
    'la boîte dit ce que la remise en attente fait, et qu’elle laisse une trace');
  await boiteReouverture.getByRole('button', { name: 'Remettre en attente' }).click();
  await page.locator('tbody tr', { hasText: 'En attente' }).first().waitFor();
  verifier((await page.locator('tbody tr', { hasText: numeroValide.trim() }).textContent()).includes('En attente'),
    `le ticket ${numeroValide.trim()} est revenu en attente depuis l’écran`);

  await page.locator('thead input[type=checkbox]').check();
  await page.getByRole('button', { name: /^Valider \(/ }).click();
  await page.getByRole('dialog', { name: 'Validation de journée' }).getByRole('button', { name: 'Valider' }).click();
  await page.locator('tbody tr', { hasText: 'En attente' }).first().waitFor({ state: 'detached' });
  verifier(true, 'et il se revalide, la journée se referme');

  console.log('Pages alimentées par les ventes');
  await page.goto(`${BASE_URL}/#/`);
  await page.locator('main h1', { hasText: 'Filiale Abidjan' }).waitFor();
  await page.locator('[data-testid=kpi-ca-valeur]').waitFor();
  verifier((await page.textContent('main')).includes('Articles les plus vendus'), 'tableau de bord : indicateurs et articles les plus vendus');
  await page.goto(`${BASE_URL}/#/tresorerie`);
  await page.locator('tbody tr', { hasText: 'Vente' }).first().waitFor();
  verifier((await page.locator('tbody tr').count()) >= 3, 'trésorerie : recettes de ventes journalisées');
  await page.goto(`${BASE_URL}/#/livraisons`);
  await page.locator('tbody tr', { hasText: 'Cocody' }).waitFor();
  // Sur la colonne Statut, pas sur la ligne : la cellule Actions porte aussi le
  // mot « Annulée », qui est l'un des changements d'état proposés.
  const statuts = page.locator('tbody tr td:nth-child(8)');
  verifier((await statuts.filter({ hasText: 'Annulée' }).count()) === 1, 'livraisons : bon annulé avec la vente');
  verifier((await page.locator('tbody tr', { hasText: 'Riviera 3' }).count()) === 1, 'livraisons : le bon demandé au comptoir est à préparer');
  await page.goto(`${BASE_URL}/#/audit`);
  await page.locator('main h1', { hasText: 'audit' }).waitFor();
  verifier(true, 'audit : page rendue (journal serveur, vide hors ligne)');

  console.log('Numérotation : un espace de numéros par poste');
  // Le code du poste et ses compteurs tiennent dans une seule entrée, pour
  // qu'un effacement ne laisse jamais le poste recompter sous le même code.
  const codeA = await page.evaluate(() => JSON.parse(localStorage.getItem('quinca-poste') ?? 'null')?.code ?? null);
  verifier(/^[A-HJ-NP-Z2-9]{3}$/.test(codeA) && r.v1.numero.split('-')[1] === codeA,
    `code de ce poste ${codeA} mémorisé sur la machine et porté par le numéro de vente`);

  // Le code doit survivre au redémarrage : sinon deux « postes » successifs sur
  // la même machine retomberaient dans le même espace de numéros.
  await page.reload({ waitUntil: 'networkidle' });
  const tiragesA = await page.evaluate(async () => {
    const { codePoste, numeroPiece } = await import('/src/infrastructure/desktop/identitePoste.ts');
    return { code: codePoste(), numeros: Array.from({ length: 2000 }, () => numeroPiece('ENT', new Date('2026-09-22T09:00:00Z'))) };
  });
  verifier(tiragesA.code === codeA && tiragesA.numeros.every((n) => n.split('-')[1] === codeA), 'le code du poste survit au redémarrage');

  // Deuxième poste : contexte navigateur distinct, donc stockage local distinct.
  const pageB = await browser.newPage({ viewport: { width: 1024, height: 768 } });
  await pageB.goto(`${BASE_URL}/#/login`, { waitUntil: 'networkidle' });
  const tiragesB = await pageB.evaluate(async () => {
    const { codePoste, numeroPiece } = await import('/src/infrastructure/desktop/identitePoste.ts');
    return { code: codePoste(), numeros: Array.from({ length: 2000 }, () => numeroPiece('ENT', new Date('2026-09-22T09:00:00Z'))) };
  });
  verifier(tiragesB.code !== codeA, `deuxième poste, autre code (${codeA} ≠ ${tiragesB.code})`);
  const communs = tiragesA.numeros.filter((n) => tiragesB.numeros.includes(n));
  verifier(communs.length === 0, '2 000 pièces du même jour et du même type sur deux postes : aucun numéro en commun');
  verifier(new Set(tiragesA.numeros).size === 2000, '2 000 pièces sur le même poste : aucun doublon');
  await pageB.close();

  verifier(erreurs.length === 0, `aucune erreur console${erreurs.length ? ' : ' + erreurs.join(' | ') : ''}`);
  await browser.close();
  console.log('OK');
})().catch((e) => { console.error(e.message); process.exit(1); });
