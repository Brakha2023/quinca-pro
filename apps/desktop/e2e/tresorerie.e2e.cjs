// Scénario Trésorerie : versement, retrait, entrée, transferts (caisse et filiale), dépense,
// catégories ajoutées par la maison, listes filtrées et imprimables, puis journal
// de caisse (solde d'ouverture, clôture) et sous-menu.
const { ouvrirNavigateur, simulerSession, verifier, BASE_URL } = require('./browser.cjs');

/** Texte d'une zone, espaces normalisés : `formaterFcfa` sépare les milliers par une espace insécable. */
const texteDe = async (page, selecteur) => (await page.textContent(selecteur)).replace(/\s+/g, ' ');

(async () => {
  const { browser, page, erreurs } = await ouvrirNavigateur();
  const { filialeId, userId } = await simulerSession(page);

  console.log('Repository (base locale)');
  const r = await page.evaluate(async ({ F, U }) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const { TresorerieRepository } = await import('/src/infrastructure/powersync/repositories/TresorerieRepository.ts');
    const { versementSchema, retraitSchema, transfertFilialeSchema, transfertCaisseSchema, operationSchema, soldeOuverture, construireJournalCaisse } = await import('/src/core/tresorerie/index.ts');
    const AUTRE = 'filiale-bouake';
    await db.execute("INSERT OR REPLACE INTO filiales (id, code, nom, type, est_active) VALUES (?, 'BKE', 'Filiale Bouaké', 'FILIALE', 1)", [AUTRE]);
    await db.execute("INSERT OR REPLACE INTO caisses (id, code, nom, filiale_id, solde_actuel, est_active) VALUES ('c1', 'C01', 'Caisse principale', ?, 500000, 1)", [F]);
    await db.execute("INSERT OR REPLACE INTO caisses (id, code, nom, filiale_id, solde_actuel, est_active) VALUES ('c2', 'C02', 'Coffre', ?, 0, 1)", [F]);
    await db.execute("INSERT OR REPLACE INTO caisses (id, code, nom, filiale_id, solde_actuel, est_active) VALUES ('c3', 'C03', 'Caisse Bouaké', ?, 0, 1)", [AUTRE]);

    const repo = new TresorerieRepository(db);
    const ctx = { filialeId: F, utilisateurId: U };

    const versement = await repo.enregistrerVersement(ctx, versementSchema.parse({ caisse_id: 'c1', remettant: 'QCF SASU NIAKARA', montant: 375500, designation: 'Bon payé' }));
    const retrait = await repo.enregistrerRetrait(ctx, retraitSchema.parse({ caisse_id: 'c1', beneficiaire: 'Cissé Ibrahim', montant: 100000, motif: 'Dépôt en banque' }));
    await repo.enregistrerOperation(ctx, operationSchema.parse({ caisse_id: 'c1', type: 'RECETTE', categorie: 'APPORT', montant: 50000, tiers: 'Gérante', description: 'Fonds de caisse' }));
    await repo.enregistrerOperation(ctx, operationSchema.parse({ caisse_id: 'c1', type: 'DEPENSE', categorie: 'TRANSPORT', montant: 15000, tiers: 'Transporteur', description: 'Livraison ciment' }));
    await repo.transferer(ctx, transfertCaisseSchema.parse({ caisse_source_id: 'c1', caisse_destination_id: 'c2', montant: 200000, motif: 'Sécurisation' }));
    const apresLocal = await db.getAll("SELECT id, solde_actuel FROM caisses WHERE filiale_id = ? ORDER BY code", [F]);

    // Transfert inter-filiale : les fonds sortent tout de suite, la destination encaisse ensuite.
    const numeroTrf = await repo.envoyerVersFiliale(ctx, transfertFilialeSchema.parse({ caisse_source_id: 'c1', filiale_destination_id: AUTRE, montant: 60000, motif: 'Appro. Bouaké' }));
    const trf = await db.get('SELECT * FROM transferts_filiales WHERE numero = ?', [numeroTrf]);
    const soldeApresEnvoi = (await db.get("SELECT solde_actuel FROM caisses WHERE id = 'c1'")).solde_actuel;

    // La filiale expéditrice ne peut pas encaisser à la place de la destinataire.
    let refusEncaissement = false;
    try { await repo.recevoirTransfert(ctx, trf.id, 'c2'); } catch (e) { refusEncaissement = /destinataire/.test(e.message); }

    const ctxBouake = { filialeId: AUTRE, utilisateurId: U };
    await repo.recevoirTransfert(ctxBouake, trf.id, 'c3');
    const trfRecu = await db.get('SELECT statut, caisse_destination_id, date_reception FROM transferts_filiales WHERE id = ?', [trf.id]);
    const soldeBouake = (await db.get("SELECT solde_actuel FROM caisses WHERE id = 'c3'")).solde_actuel;
    let refusDouble = false;
    try { await repo.recevoirTransfert(ctxBouake, trf.id, 'c3'); } catch (e) { refusDouble = /déjà/.test(e.message); }

    // Annulation d'un envoi resté en transit : la caisse source est recréditée.
    const numeroAnnule = await repo.envoyerVersFiliale(ctx, transfertFilialeSchema.parse({ caisse_source_id: 'c1', filiale_destination_id: AUTRE, montant: 25000, motif: 'Erreur de saisie' }));
    const trf2 = await db.get('SELECT * FROM transferts_filiales WHERE numero = ?', [numeroAnnule]);
    const soldeAvantAnnulation = (await db.get("SELECT solde_actuel FROM caisses WHERE id = 'c1'")).solde_actuel;
    await repo.annulerTransfert(ctx, trf2.id, 'Fonds non partis');
    const trf2Annule = await db.get('SELECT statut, motif FROM transferts_filiales WHERE id = ?', [trf2.id]);
    const soldeApresAnnulation = (await db.get("SELECT solde_actuel FROM caisses WHERE id = 'c1'")).solde_actuel;

    // Catégorie ajoutée par la maison : le code est dérivé du libellé, et un
    // second ajout du même nom est refusé (la contrainte serveur est unique).
    const codeCategorie = await repo.creerCategorie(F, { libelle: 'Frais de dédouanement', type: 'DEPENSE' });
    let refusCategorie = false;
    try { await repo.creerCategorie(F, { libelle: 'frais de DEDOUANEMENT', type: 'DEPENSE' }); }
    catch (e) { refusCategorie = /existe déjà/.test(e.message); }

    // Journal de caisse de c1 sur la journée : l'ouverture se déduit du solde actuel.
    const mouvements = await db.getAll("SELECT id, type, montant, categorie, description, reference, date_operation FROM mouvements_tresorerie WHERE caisse_id = 'c1'");
    const soldeC1 = (await db.get("SELECT solde_actuel FROM caisses WHERE id = 'c1'")).solde_actuel;
    const ouverture = soldeOuverture(soldeC1, mouvements);
    const journal = construireJournalCaisse(ouverture, mouvements);

    return {
      versement, retrait, apresLocal, trf, soldeApresEnvoi, refusEncaissement, trfRecu, soldeBouake, refusDouble,
      trf2Annule, soldeAvantAnnulation, soldeApresAnnulation, ouverture, journal, soldeC1,
      codeCategorie, refusCategorie,
    };
  }, { F: filialeId, U: userId });

  const solde = (id) => r.apresLocal.find((c) => c.id === id).solde_actuel;
  verifier(/^VER-[A-HJ-NP-Z2-9]{3}-\d{8}-[A-HJ-NP-Z2-9]{6}$/.test(r.versement) && /^RET-[A-HJ-NP-Z2-9]{3}-\d{8}-[A-HJ-NP-Z2-9]{6}$/.test(r.retrait), 'numéros de pièce VER / RET générés hors ligne');
  verifier(solde('c1') === 610500 && solde('c2') === 200000, 'caisse : 500 000 + 375 500 − 100 000 + 50 000 − 15 000 − 200 000 = 610 500, coffre 200 000');
  verifier(r.trf.statut === 'EN_TRANSIT' && r.soldeApresEnvoi === 550500, 'envoi inter-filiale : fonds sortis tout de suite, transfert en transit');
  verifier(r.refusEncaissement, 'seule la filiale destinataire peut encaisser');
  verifier(r.trfRecu.statut === 'RECU' && r.trfRecu.caisse_destination_id === 'c3' && r.soldeBouake === 60000, 'réception : caisse d’arrivée créditée, transfert reçu');
  verifier(r.refusDouble, 'un transfert déjà reçu ne peut pas être encaissé deux fois');
  verifier(r.trf2Annule.statut === 'ANNULE' && /Erreur de saisie — Annulé/.test(r.trf2Annule.motif), 'annulation : motif d’origine conservé');
  verifier(r.soldeApresAnnulation === r.soldeAvantAnnulation + 25000, 'annulation : caisse source recréditée');
  verifier(r.journal.cloture === r.soldeC1, 'journal : la clôture retombe sur le solde réel de la caisse');
  // Recettes : 375 500 versement + 50 000 apport + 25 000 recrédit d'annulation.
  // Dépenses : 100 000 retrait + 15 000 transport + 200 000 coffre + 60 000 et 25 000 inter-filiale.
  verifier(r.journal.totalRecettes === 450500 && r.journal.totalDepenses === 400000, 'journal : totaux recettes / dépenses de la caisse principale');
  verifier(r.journal.lignes.every((l, i, a) => i === 0 || a[i - 1].date <= l.date), 'journal : mouvements du plus ancien au plus récent');
  verifier(r.codeCategorie === 'FRAIS_DE_DEDOUANEMENT' && r.refusCategorie, 'catégorie ajoutée : code dérivé du libellé, et pas deux fois le même');

  console.log('Interface');
  await page.goto(`${BASE_URL}/#/tresorerie`);
  await page.reload({ waitUntil: 'networkidle' });
  const sousMenu = page.locator('[data-testid=sous-menu-trésorerie]');
  await sousMenu.waitFor();
  verifier((await sousMenu.locator('a').count()) === 7, 'sous-menu Trésorerie : 7 sections');
  // Gérer les caisses est un droit à part (`tresorerie.caisses`) : on vérifie
  // ici qu'il s'ouvre à qui le porte, et dans le scénario des paramètres qu'il
  // se ferme à qui ne le porte pas. Sans ce côté-ci, un verrou toujours fermé
  // passerait inaperçu — le bouton aurait disparu pour tout le monde.
  await page.locator('[data-testid=nouvelle-caisse]').waitFor();
  verifier(true, 'le droit de gérer les caisses ouvre « Nouvelle caisse »');

  // Liste des caisses : filtre, soldes, journal.
  await page.locator('[data-testid=caisse-C01]').waitFor();
  await page.locator('[data-testid=filtre-caisse]').selectOption({ label: 'Caisse principale' });
  await page.locator('[data-testid=filtre-debut]').fill(new Date().toISOString().slice(0, 10));
  await page.locator('[data-testid=ligne-journal]').first().waitFor();
  // Les requêtes vivantes se rejouent quand le filtre change : on attend la valeur
  // stable plutôt que de photographier un état intermédiaire.
  await page.locator('[data-testid=solde-ouverture]', { hasText: '500 000 F' }).waitFor();
  verifier(true, 'solde d’ouverture du jour : 500 000 (avant les opérations du scénario)');
  const montant = async (testId) => (await page.locator(`[data-testid=${testId}]`).textContent()).replace(/[^\d-]/g, '');
  verifier((await montant('solde-cloture')) === (await montant('solde-actuel')), 'solde de clôture = solde actuel sur une période qui va jusqu’à aujourd’hui');

  // Liste des caisses : tableau dense, totaux en bas, filtres, impression, export.
  console.log('État des caisses');
  const lignesCaisses = (n) => page.waitForFunction((attendu) => document.querySelectorAll('[data-testid^="caisse-"]').length === attendu, n);
  await lignesCaisses(2);
  const compteurCaisses = page.getByTestId('compteur-caisses');
  const resumeCaisses = async () => (await compteurCaisses.textContent()).replace(/\s+/g, ' ');
  // Ouvertures du jour : 500 000 + 0 ; clôtures : 550 500 + 200 000.
  verifier((await resumeCaisses()).includes('2 caisse(s)') && (await resumeCaisses()).includes('750 500 F'), `liste : 2 caisses et la clôture totalisée (${await resumeCaisses()})`);
  verifier((await texteDe(page, '[data-testid=total-caisses]')) === '750 500 F', 'liste : ligne de total des soldes du jour');
  const ligneCoffre = await texteDe(page, '[data-testid=caisse-C02]');
  verifier(ligneCoffre.includes('Coffre') && ligneCoffre.includes('200 000 F'), `liste : une ligne par caisse, ouverture → clôture (${ligneCoffre.trim()})`);

  await page.getByTestId('recherche-caisse').fill('coffre');
  await lignesCaisses(1);
  verifier((await resumeCaisses()).includes('1 caisse(s)'), 'recherche : le total suit les caisses retenues');

  await page.getByTestId('recherche-caisse').fill('');
  await lignesCaisses(2);
  await page.getByTestId('filtre-etat-caisse').selectOption('NEGATIVES');
  await page.locator('text=Aucune caisse dans ce périmètre').waitFor();
  verifier(true, 'filtre « soldes négatifs » : aucune caisse à découvert ici');
  await page.getByTestId('filtre-etat-caisse').selectOption('ACTIVES');
  await lignesCaisses(2);

  await page.getByTestId('imprimer-caisses').click();
  const etatCaisses = page.locator('#zone-impression');
  await etatCaisses.locator('[data-testid=ligne-etat-caisse]').first().waitFor();
  const papierCaisses = await texteDe(page, '#zone-impression');
  verifier((await etatCaisses.locator('[data-testid=ligne-etat-caisse]').count()) === 2, 'document : une ligne par caisse retenue');
  verifier(papierCaisses.includes('ÉTAT DES CAISSES') || papierCaisses.includes('État des caisses'), 'document : titre');
  verifier(papierCaisses.includes('Caisses actives ·') && papierCaisses.includes('Filiale Abidjan'), 'document : périmètre retenu et en-tête de la maison');
  verifier((await texteDe(page, '[data-testid=total-cloture]')) === '750 500 F', 'document : total des clôtures');
  verifier(papierCaisses.includes('Caisse principale') && papierCaisses.includes('500 000 F'), 'document : solde d’ouverture de chaque caisse');
  verifier(!papierCaisses.includes('Point de Vente') && !papierCaisses.includes('Consolidation'), 'document : ni menu ni bandeau de l’application');
  await etatCaisses.getByRole('button', { name: "Fermer l'aperçu" }).click();

  const telechargementCaisses = page.waitForEvent('download');
  await page.getByTestId('exporter-caisses').click();
  const fichierCaisses = await telechargementCaisses;
  const classeurCaisses = require('xlsx').readFile(await fichierCaisses.path());
  const feuilleCaisses = require('xlsx').utils.sheet_to_json(classeurCaisses.Sheets[classeurCaisses.SheetNames[0]]);
  verifier(/^etat-des-caisses-\d{4}-\d{2}-\d{2}\.xlsx$/.test(fichierCaisses.suggestedFilename()), `export Excel : fichier ${fichierCaisses.suggestedFilename()}`);
  const principale = feuilleCaisses.find((l) => l.Code === 'C01');
  verifier(feuilleCaisses.length === 2 && principale["Solde d'ouverture"] === 500000 && principale['Total entrées'] === 450500
    && principale['Total sorties'] === 400000 && principale['Solde de clôture'] === 550500,
    'export Excel : ouverture, entrées, sorties et clôture relues depuis le classeur');

  await page.getByRole('button', { name: 'Imprimer le journal' }).click();
  await page.locator('#zone-impression .document-titre', { hasText: 'Journal de caisse' }).waitFor();
  const journalImprime = await texteDe(page, '#zone-impression');
  verifier(journalImprime.includes("Solde d'ouverture") && journalImprime.includes('Totaux') && journalImprime.includes('Caisse principale'), 'journal imprimable : ouverture, totaux, caisse');
  await page.keyboard.press('Escape');

  // Le journal part aussi en classeur, avec la caisse et la période retenues.
  const telechargementJournal = page.waitForEvent('download');
  await page.getByTestId('exporter-journal').click();
  const fichierJournal = await telechargementJournal;
  const feuilleJournal = require('xlsx').utils.sheet_to_json(require('xlsx').readFile(await fichierJournal.path()).Sheets.Journal);
  verifier(/^journal-de-caisse-C01-\d{4}-\d{2}-\d{2}\.xlsx$/.test(fichierJournal.suggestedFilename()), `export Excel du journal : fichier ${fichierJournal.suggestedFilename()}`);
  verifier(feuilleJournal.length === r.journal.lignes.length && feuilleJournal.every((l) => l.Caisse === 'Caisse principale'),
    'export Excel du journal : les mouvements de la caisse retenue, avec leur solde courant');

  // Versement : encaissement d'un remettant hors compte, puis reçu.
  await sousMenu.getByRole('link', { name: 'Versement' }).click();
  await page.locator('[data-testid=versement-montant]').waitFor();
  await page.locator('[data-testid=versement-remettant]').fill('Koffi Yao');
  await page.locator('[data-testid=versement-montant]').fill('120000');
  await page.getByRole('button', { name: /Encaisser/ }).click();
  await page.locator('[aria-live]', { hasText: 'encaissé' }).waitFor();
  await page.locator('#zone-impression .document-titre', { hasText: 'Reçu de versement' }).waitFor();
  const recu = await texteDe(page, '#zone-impression');
  verifier(recu.includes('Koffi Yao') && recu.includes('120 000'), 'reçu de versement : remettant et montant');
  verifier(recu.includes('cent vingt mille francs CFA'), 'reçu : montant en toutes lettres');
  verifier((await page.locator('#zone-impression .code-barres rect').count()) > 20, 'reçu : code-barres de la pièce');
  await page.keyboard.press('Escape');

  // Le guichet n'impute plus rien à un compte client : régler une créance
  // demande de voir les factures, et cela se fait dans le module Clients.
  verifier((await page.locator('[data-testid=versement-client]').count()) === 0, 'versement : aucune imputation au compte client depuis la trésorerie');
  verifier((await texteDe(page, '#versement-form')).includes('Clients → Compte client'), 'versement : l’écran renvoie là où le compte client se tient');

  // Retrait au-delà du solde : la confirmation de l'app (jamais confirm() natif) doit s'ouvrir.
  await sousMenu.getByRole('link', { name: 'Retrait', exact: true }).click();
  await page.locator('[data-testid=retrait-beneficiaire]').fill('Cissé Ibrahim');
  await page.locator('[data-testid=retrait-montant]').fill('99000000');
  await page.getByRole('button', { name: /Retirer/ }).click();
  await page.getByRole('dialog', { name: 'Retrait supérieur au solde' }).getByRole('button', { name: 'Retirer quand même' }).click();
  await page.locator('[aria-live]', { hasText: 'Retrait' }).waitFor();
  await page.locator('#zone-impression .document-titre', { hasText: 'Reçu de retrait' }).waitFor();
  verifier((await texteDe(page, '#zone-impression')).includes('Cissé Ibrahim'), 'retrait au-delà du solde : confirmé puis reçu émis');
  await page.keyboard.press('Escape');

  // Transfert inter-filiale depuis l'UI : envoi puis réception côté destinataire.
  await sousMenu.getByRole('link', { name: 'Transfert inter filiale' }).click();
  await page.locator('[data-testid=transfert-filiale-montant]').waitFor();
  await page.locator('[data-testid=transfert-filiale-destination]').selectOption({ label: 'Filiale Bouaké' });
  await page.locator('[data-testid=transfert-filiale-montant]').fill('30000');
  await page.getByRole('button', { name: 'Envoyer les fonds' }).click();
  await page.getByRole('dialog', { name: 'Envoyer les fonds' }).getByRole('button', { name: 'Envoyer', exact: true }).click();
  await page.locator('[aria-live]', { hasText: 'envoyé' }).waitFor();
  await page.locator('tbody tr', { hasText: 'En transit' }).first().waitFor();
  verifier(true, 'transfert inter-filiale envoyé depuis l’interface');

  // Le bordereau : la pièce qui voyage avec l'argent. Sans elle, entre les deux
  // caisses il ne reste que la parole du porteur.
  await page.locator('[data-testid^=imprimer-bordereau-]').first().click();
  await page.locator('#zone-impression .document-titre', { hasText: 'Bordereau de transfert de fonds' }).waitFor();
  const bordereau = await texteDe(page, '#zone-impression');
  verifier(bordereau.includes('trente mille francs CFA'), 'bordereau : le montant en toutes lettres, qui fait foi');
  verifier((bordereau.match(/Le gérant ou le directeur/g) || []).length === 2,
    'bordereau : deux cachets, signés du gérant ou du directeur de chaque filiale');
  verifier(bordereau.includes('Porteur des fonds'), 'bordereau : le porteur se nomme à la main sur la pièce');
  verifier(bordereau.includes('Filiale Bouaké') && bordereau.includes('désignée à la réception'),
    'bordereau : destinataire nommé, caisse d’arrivée encore inconnue');
  verifier((await page.locator('#zone-impression .code-barres rect').count()) > 20, 'bordereau : code-barres de la pièce');
  await page.keyboard.press('Escape');

  // Dépense : sens et catégories propres à la section.
  await sousMenu.getByRole('link', { name: 'Dépense' }).click();
  await page.locator('[data-testid=depense-montant]').waitFor();
  await page.locator('[data-testid=depense-categorie]').selectOption('LOYER');
  await page.locator('[data-testid=depense-tiers]').fill('Bailleur');
  await page.locator('[data-testid=depense-montant]').fill('80000');
  await page.getByRole('button', { name: 'Enregistrer la dépense' }).click();
  await page.locator('[aria-live]', { hasText: 'Dépense' }).waitFor();
  await page.locator('#zone-impression .document-titre', { hasText: 'Pièce de dépense' }).waitFor();
  verifier((await texteDe(page, '#zone-impression')).includes('Loyer'), 'dépense enregistrée, pièce justificative imprimable');
  await page.keyboard.press('Escape');
  await page.locator('[data-testid=ligne-operation]', { hasText: 'Bailleur' }).first().waitFor();
  verifier(true, 'la dépense apparaît dans la liste de la section');

  // La catégorie qui manque se nomme au guichet, la pièce en main.
  console.log('Catégories ajoutées par la maison');
  await page.getByTestId('depense-categories').click();
  const modaleCategories = page.getByRole('dialog', { name: 'Catégories de dépense' });
  const ligneDedouanement = modaleCategories.getByTestId('categorie-FRAIS_DE_DEDOUANEMENT');
  await ligneDedouanement.waitFor();
  verifier((await ligneDedouanement.locator('input').inputValue()) === 'Frais de dédouanement', 'modale : les catégories de la maison, renommables, celle créée hors ligne comprise');
  await page.getByTestId('categorie-libelle').fill('Gardiennage');
  await modaleCategories.locator('text=GARDIENNAGE').first().waitFor();
  verifier(true, 'modale : le code du journal est annoncé avant l’ajout');
  await page.getByTestId('ajouter-categorie').click();
  await page.locator('[aria-live]', { hasText: 'ajoutée' }).waitFor();
  await page.keyboard.press('Escape');
  verifier((await page.locator('[data-testid=depense-categorie]').inputValue()) === 'GARDIENNAGE', 'la catégorie créée est aussitôt choisie dans le formulaire');

  await page.locator('[data-testid=depense-tiers]').fill('Vigile de nuit');
  await page.locator('[data-testid=depense-montant]').fill('45000');
  await page.getByRole('button', { name: 'Enregistrer la dépense' }).click();
  await page.locator('#zone-impression .document-titre', { hasText: 'Pièce de dépense' }).waitFor();
  verifier((await texteDe(page, '#zone-impression')).includes('Gardiennage'), 'la pièce porte le libellé de la catégorie ajoutée, pas son code');
  await page.keyboard.press('Escape');
  await page.locator('[data-testid=ligne-operation]', { hasText: 'Vigile de nuit' }).first().waitFor();

  // La liste de la section : période, caisse, catégorie, recherche — et ce qui
  // s'affiche est ce qui s'imprime.
  console.log('Dépenses filtrées et imprimées');
  const compteurDepenses = async () => (await page.getByTestId('depense-compteur').textContent()).replace(/\s+/g, ' ');
  verifier((await compteurDepenses()).includes('3 opération(s)') && (await compteurDepenses()).includes('140 000 F'),
    `liste des dépenses : 15 000 transport + 80 000 loyer + 45 000 gardiennage (${await compteurDepenses()})`);

  await page.getByTestId('depense-filtre-categorie').selectOption('LOYER');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=ligne-operation]').length === 1);
  verifier((await compteurDepenses()).includes('1 opération(s)') && (await compteurDepenses()).includes('80 000 F'), 'filtre par catégorie : le total suit les lignes retenues');
  await page.getByTestId('depense-filtre-categorie').selectOption('');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=ligne-operation]').length === 3);

  await page.getByTestId('depense-recherche').fill('vigile');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=ligne-operation]').length === 1);
  verifier((await compteurDepenses()).includes('45 000 F'), 'recherche : la liste et le total suivent');
  await page.getByTestId('depense-recherche').fill('');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=ligne-operation]').length === 3);

  await page.getByTestId('imprimer-depense').click();
  const etatDepenses = page.locator('#zone-impression');
  await etatDepenses.locator('[data-testid=ligne-operation-imprimee]').first().waitFor();
  const papierDepenses = await texteDe(page, '#zone-impression');
  verifier((await etatDepenses.locator('[data-testid=ligne-operation-imprimee]').count()) === 3, 'document des dépenses : une ligne par opération retenue');
  verifier((await texteDe(page, '[data-testid=total-operations-imprime]')) === '140 000 F', 'document des dépenses : total de la période');
  verifier(papierDepenses.includes('toutes les caisses') && papierDepenses.includes('Filiale Abidjan'), 'document des dépenses : périmètre retenu et en-tête de la maison');
  verifier((await etatDepenses.locator('[data-testid=ventilation-categorie]').count()) === 3, 'document des dépenses : ventilation par catégorie');
  verifier(papierDepenses.includes('Gardiennage') && papierDepenses.includes('57 %'), 'document des dépenses : la part de chaque catégorie (loyer 80 000 / 140 000 = 57 %)');
  await etatDepenses.getByRole('button', { name: "Fermer l'aperçu" }).click();

  const telechargementDepenses = page.waitForEvent('download');
  await page.getByTestId('exporter-depense').click();
  const fichierDepenses = await telechargementDepenses;
  const classeurDepenses = require('xlsx').readFile(await fichierDepenses.path());
  const feuilleDepenses = require('xlsx').utils.sheet_to_json(classeurDepenses.Sheets['Opérations']);
  const ventilation = require('xlsx').utils.sheet_to_json(classeurDepenses.Sheets['Par catégorie']);
  verifier(/^depenses-\d{4}-\d{2}-\d{2}\.xlsx$/.test(fichierDepenses.suggestedFilename()), `export Excel des dépenses : fichier ${fichierDepenses.suggestedFilename()}`);
  verifier(feuilleDepenses.length === 3 && feuilleDepenses.every((l) => l.Sens === 'Sortie'), 'export Excel des dépenses : les trois sorties de la période');
  verifier(ventilation.length === 3 && ventilation.reduce((t, l) => t + l.Montant, 0) === 140000, 'export Excel des dépenses : seconde feuille, ventilation par catégorie');

  // Nouvelle caisse avec un solde initial : il entre au journal comme première
  // ligne, et non dans `caisses.solde_actuel` — le serveur remet celui-ci à
  // zéro et le recalcule à partir du journal.
  console.log('Solde initial d’une caisse');
  await sousMenu.getByRole('link', { name: 'Liste des caisses' }).click();
  await page.getByTestId('nouvelle-caisse').click();
  await page.locator('#caisse-form input[name=code]').fill('c04');
  await page.locator('#caisse-form input[name=nom]').fill('Caisse annexe');
  await page.getByTestId('solde-initial-caisse').fill('75000');
  verifier((await page.getByTestId('solde-initial-caisse').inputValue()).replace(/\s/g, ' ') === '75 000', 'solde initial : groupé par milliers pendant la frappe');
  await page.getByRole('button', { name: 'Créer' }).click();
  await page.getByText(/Caisse Caisse annexe créée, solde initial 75\s000 F\./).waitFor();
  await page.locator('[data-testid=caisse-C04]', { hasText: '75 000 F' }).waitFor();
  verifier(true, 'liste : la nouvelle caisse paraît avec son solde initial');

  const fonds = await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const c = await db.get("SELECT id, solde_actuel FROM caisses WHERE code = 'C04'");
    const lignes = await db.getAll('SELECT type, categorie, montant, reference, utilisateur_id FROM mouvements_tresorerie WHERE caisse_id = ?', [c.id]);
    return { c, lignes };
  });
  verifier(fonds.c.solde_actuel === 75000 && fonds.lignes.length === 1 && fonds.lignes[0].type === 'RECETTE'
    && fonds.lignes[0].categorie === 'SOLDE_INITIAL' && fonds.lignes[0].montant === 75000 && fonds.lignes[0].reference === 'C04'
    && fonds.lignes[0].utilisateur_id === userId,
    'base : une seule ligne au journal, « Solde initial », signée de celui qui ouvre la caisse');

  // Le journal « Toutes les caisses » montre déjà la ligne : on attend que le
  // filtre ait réduit le journal à la seule caisse annexe.
  await page.locator('[data-testid=filtre-caisse]').selectOption({ label: 'Caisse annexe' });
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=ligne-journal]').length === 1);
  verifier((await texteDe(page, '[data-testid=ligne-journal]')).includes('Solde initial'), 'journal : la caisse s’ouvre sur sa ligne « Solde initial »');
  await page.locator('[data-testid=solde-actuel]', { hasText: '75 000 F' }).waitFor();
  verifier(true, 'journal : solde actuel de la caisse annexe = son solde initial');

  // En modification, le solde ne se retape pas : il bouge par les opérations.
  await page.getByTestId(`modifier-caisse-${fonds.c.id}`).click();
  await page.getByTestId('note-solde-caisse').waitFor();
  verifier((await page.getByTestId('solde-initial-caisse').count()) === 0, 'modifier une caisse : pas de champ « Solde initial »');
  verifier((await texteDe(page, '[data-testid=note-solde-caisse]')).includes('75 000 F'), 'modifier une caisse : le solde actuel est rappelé');
  await page.getByRole('button', { name: 'Annuler' }).click();

  if (erreurs.length) throw new Error(`Erreurs console :\n${erreurs.join('\n')}`);
  console.log('\nTrésorerie : OK');
  await browser.close();
})().catch(async (e) => { console.error(e.message); process.exit(1); });
