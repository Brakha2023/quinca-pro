// Scénario Fournisseurs : achat réceptionné (stock + dette) et paiement (caisse) sur la base locale, puis UI.
const { ouvrirNavigateur, simulerSession, verifier, BASE_URL } = require('./browser.cjs');

(async () => {
  const { browser, page, erreurs } = await ouvrirNavigateur();
  const { filialeId, userId } = await simulerSession(page);

  console.log('Repository (base locale)');
  const r = await page.evaluate(async ({ F, U }) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const { FournisseursRepository } = await import('/src/infrastructure/powersync/repositories/FournisseursRepository.ts');
    const { DepotsRepository } = await import('/src/infrastructure/powersync/repositories/DepotsRepository.ts');
    const { ArticlesRepository } = await import('/src/infrastructure/powersync/repositories/ArticlesRepository.ts');
    const { articleFormSchema } = await import('/src/core/articles/index.ts');
    const { fournisseurFormSchema, achatSchema, reglementFournisseurSchema } = await import('/src/core/fournisseurs/index.ts');
    await db.execute("INSERT OR REPLACE INTO caisses (id, code, nom, filiale_id, solde_actuel, est_active) VALUES ('caisse-1', 'C01', 'Caisse principale', ?, 100000, 1)", [F]);
    const depotId = await new DepotsRepository(db).create(F, { code: 'DEP-01', nom: 'Dépôt principal', adresse: '', responsable: '' });
    const a1 = await new ArticlesRepository(db).create(F, articleFormSchema.parse({ code: 'CIM-50', designation: 'Ciment 50kg', prix_achat: 4500, prix_vente: 5500 }));
    const repo = new FournisseursRepository(db);
    const ctx = { filialeId: F, utilisateurId: U };
    const fid = await repo.create(F, fournisseurFormSchema.parse({ raison_sociale: 'SODIPRO', telephone: '2721', solde_initial: 20000, email: 'compta@sodipro.ci', interlocuteur: 'M. Koné', numero_rc: 'CI-ABJ-2020-B-1234', periode_reglement: 'J30' }));
    const { numero } = await repo.enregistrerAchat(ctx, achatSchema.parse({ fournisseur_id: fid, depot_id: depotId, reference: 'FAC-2026-77', tva_percent: 0, lignes: [{ article_id: a1, quantite: 100, cout_unitaire: 4500 }] }));
    const f1 = await db.get('SELECT cumul_factures, solde_actuel FROM fournisseurs WHERE id = ?', [fid]);
    const stock = await db.get('SELECT quantite, cout_moyen FROM stocks WHERE article_id = ?', [a1]);
    const mvt = await db.get('SELECT type, reference FROM mouvements_stock WHERE article_id = ?', [a1]);
    const achat = await db.get('SELECT id, statut, total_ttc, reste_a_payer FROM commandes_fournisseurs WHERE numero = ?', [numero]);
    await repo.enregistrerReglement(ctx, fid, reglementFournisseurSchema.parse({ montant: 300000, type_reglement: 'ESPECES', caisse_id: 'caisse-1', commande_id: achat.id }));
    const f2 = await db.get('SELECT cumul_reglements, solde_actuel FROM fournisseurs WHERE id = ?', [fid]);
    const achat2 = await db.get('SELECT montant_paye, reste_a_payer FROM commandes_fournisseurs WHERE id = ?', [achat.id]);
    const caisse = await db.get('SELECT solde_actuel FROM caisses WHERE id = ?', ['caisse-1']);
    const treso = await db.getAll("SELECT type, categorie, montant FROM mouvements_tresorerie WHERE filiale_id = ?", [F]);

    // Bon de commande : rien en stock ni en dette ; réception partielle puis solde.
    const { bonCommandeSchema, receptionSchema, construireReleve, commandeFromRow, reglementFournisseurFromRow } = await import('/src/core/fournisseurs/index.ts');
    const a2 = await new ArticlesRepository(db).create(F, articleFormSchema.parse({ code: 'PJAV', designation: 'Pied de lavabo', prix_achat: 5500, prix_vente: 8000, poids_tonnes: 0.025 }));
    const bon = await repo.creerBonCommande(ctx, bonCommandeSchema.parse({ fournisseur_id: fid, depot_id: depotId, remise_montant: 11000, tva_percent: 0, notes: 'Livraison le matin', lignes: [{ article_id: a2, quantite: 20, prix_unitaire_ht: 5500 }] }));
    const bon1 = await db.get('SELECT statut, total_ttc, total_recu_ttc, reste_a_payer FROM commandes_fournisseurs WHERE id = ?', [bon.id]);
    const stockPjavAvant = await db.getOptional('SELECT quantite FROM stocks WHERE article_id = ?', [a2]);
    const detteAvantReception = (await db.get('SELECT solde_actuel FROM fournisseurs WHERE id = ?', [fid])).solde_actuel;
    const ligne = await db.get('SELECT id FROM lignes_commande_fournisseur WHERE commande_id = ?', [bon.id]);
    const rec1 = await repo.receptionner(ctx, bon.id, receptionSchema.parse({ depot_id: depotId, reference: 'BL-2026-9', lignes: [{ ligne_id: ligne.id, quantite_recue: 8 }] }));
    const bon2 = await db.get('SELECT statut, total_recu_ttc, reste_a_payer FROM commandes_fournisseurs WHERE id = ?', [bon.id]);
    const stockPjav1 = await db.get('SELECT quantite, cout_moyen FROM stocks WHERE article_id = ?', [a2]);
    let tropRecu = false;
    try { await repo.receptionner(ctx, bon.id, receptionSchema.parse({ depot_id: depotId, reference: '', lignes: [{ ligne_id: ligne.id, quantite_recue: 13 }] })); } catch (e) { tropRecu = /au-delà/.test(e.message); }
    const rec2 = await repo.receptionner(ctx, bon.id, receptionSchema.parse({ depot_id: depotId, reference: '', lignes: [{ ligne_id: ligne.id, quantite_recue: 12 }] }));
    const bon3 = await db.get('SELECT statut, total_recu_ttc FROM commandes_fournisseurs WHERE id = ?', [bon.id]);
    const f3 = await db.get('SELECT * FROM fournisseurs WHERE id = ?', [fid]);
    const releve = construireReleve(
      { solde_initial: f3.solde_initial, date_effet_solde: f3.date_effet_solde },
      (await db.getAll('SELECT * FROM commandes_fournisseurs WHERE fournisseur_id = ?', [fid])).map(commandeFromRow),
      (await db.getAll('SELECT * FROM reglements_fournisseurs WHERE fournisseur_id = ?', [fid])).map(reglementFournisseurFromRow),
    );
    let annulationRefusee = false;
    try { await repo.annulerCommande(bon.id); } catch (e) { annulationRefusee = /non réceptionné/.test(e.message); }
    return { numero, f1, stock, mvt, achat, f2, achat2, caisse: caisse.solde_actuel, treso, fid,
      bon1, stockPjavAvant, detteAvantReception, rec1, bon2, stockPjav1, tropRecu, rec2, bon3, dette3: f3.solde_actuel, releve, annulationRefusee };
  }, { F: filialeId, U: userId });

  verifier(r.numero === 'FAC-2026-77' && r.f1.cumul_factures === 450000 && r.f1.solde_actuel === 470000, 'achat : dette = ouverture 20 000 + 450 000');
  verifier(r.stock.quantite === 100 && r.stock.cout_moyen === 4500 && r.mvt.type === 'ENTREE_ACHAT' && r.mvt.reference === 'FAC-2026-77', 'stock entré au coût d’achat, mouvement référencé');
  verifier(r.achat.statut === 'LIVREE' && r.achat.total_ttc === 450000 && r.achat.reste_a_payer === 450000, 'pièce d’achat LIVREE');
  verifier(r.f2.cumul_reglements === 300000 && r.f2.solde_actuel === 170000, 'règlement : dette réduite');
  verifier(r.achat2.montant_paye === 300000 && r.achat2.reste_a_payer === 150000, 'achat partiellement payé');
  verifier(r.caisse === -200000, 'caisse débitée (100 000 − 300 000 = −200 000 : alerte affichée dans l’UI)');
  verifier(r.treso.length === 1 && r.treso[0].type === 'DEPENSE' && r.treso[0].categorie === 'REGLEMENT_FOURNISSEUR', 'dépense de trésorerie journalisée');
  verifier(r.bon1.statut === 'ENVOYEE' && r.bon1.total_ttc === 99000 && r.bon1.total_recu_ttc === 0 && r.bon1.reste_a_payer === 0 && !r.stockPjavAvant && r.detteAvantReception === 170000, 'bon de commande : 20 × 5 500 − 10 % = 99 000, ni stock ni dette');
  verifier(r.rec1.total_ttc === 39600 && r.rec1.statut === 'PARTIELLE' && r.bon2.total_recu_ttc === 39600 && r.bon2.reste_a_payer === 39600, 'réception partielle 8/20 : 39 600 reçus et dus');
  verifier(r.stockPjav1.quantite === 8 && r.stockPjav1.cout_moyen === 4950, 'stock entré au prix de commande remisé (4 950)');
  verifier(r.tropRecu, 'réception au-delà du commandé refusée');
  verifier(r.rec2.statut === 'LIVREE' && r.bon3.total_recu_ttc === 99000 && r.dette3 === 269000, 'solde de la commande : LIVREE, dette 170 000 + 99 000');
  verifier(r.releve.length === 4 && r.releve[0].solde === 20000 && r.releve[r.releve.length - 1].solde === 269000, 'relevé de compte : solde initial → factures/règlement → solde actuel (269 000)');
  verifier(r.annulationRefusee, 'un bon réceptionné ne peut plus être annulé');

  console.log('Interface');
  await page.goto(`${BASE_URL}/#/fournisseurs`);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('tbody tr', { hasText: 'SODIPRO' }).waitFor();
  await page.locator('tbody tr', { hasText: 'SODIPRO' }).getByTitle('Fiche fournisseur').click();
  await page.getByRole('dialog').locator('td', { hasText: 'FAC-2026-77' }).waitFor();
  verifier(true, 'fiche fournisseur : achat listé');
  await page.getByRole('dialog').getByRole('button', { name: 'Réceptionner un achat' }).click();
  await page.locator('input[placeholder^="Ajouter un article"]').fill('cim');
  await page.locator('ul li button', { hasText: 'CIM-50' }).click();
  await page.locator('tbody input[type=number]').first().fill('20');
  await page.getByRole('button', { name: 'Réceptionner', exact: true }).click();
  await page.locator('[aria-live]', { hasText: 'réceptionné' }).waitFor();
  verifier(true, 'achat saisi via l’UI');

  // La facture d'achat s'affiche dans la foulée : c'est la pièce qu'on classe
  // avec le bon de livraison du fournisseur.
  const facture = page.locator('#zone-impression');
  await facture.locator('[data-testid=ligne-facture]').first().waitFor();
  const papierFacture = (await facture.textContent()).replace(/\s+/g, ' ');
  verifier(papierFacture.includes("Facture d'achat fournisseur"), 'facture d’achat : titre du document');
  verifier(papierFacture.includes('SODIPRO') && papierFacture.includes('Filiale Abidjan'), 'facture : fournisseur et en-tête de la maison');
  verifier(papierFacture.includes('Conditionnement') && papierFacture.includes('Achat'), 'facture : nature de la pièce au cartouche');
  verifier((await facture.getByTestId('facture-net').textContent()).replace(/\s/g, '') === '90000F', 'facture : net à payer (20 × 4 500)');
  verifier(papierFacture.includes('Quatre-vingt-dix mille francs CFA'), 'facture : net à payer en toutes lettres, en tête de phrase');
  verifier(papierFacture.includes('Conditions de règlement'), 'facture : conditions de règlement à cocher');
  verifier((await facture.locator('svg.code-barres rect').count()) > 20, 'facture : code-barres du numéro de pièce');
  verifier(!papierFacture.includes('Point de Vente') && !papierFacture.includes('Consolidation'), 'facture : ni menu ni bandeau de l’application');
  // Fermer l'aperçu referme la saisie d'achat ; la fiche fournisseur reste dessous.
  await facture.getByRole('button', { name: "Fermer l'aperçu" }).click();
  await page.keyboard.press('Escape');

  await page.locator('tbody tr', { hasText: 'SODIPRO' }).locator('text=359 000 F').waitFor();
  verifier(true, 'dette mise à jour en temps réel (269 000 + 90 000)');

  const sousMenu = page.locator('[data-testid=sous-menu-fournisseurs]');
  await sousMenu.waitFor();
  verifier((await sousMenu.locator('a').count()) === 6, 'sous-menu Fournisseurs : 6 sections');

  await page.getByRole('button', { name: 'Balance générale' }).click();
  await page.locator('#zone-impression .document-titre', { hasText: 'Balance générale' }).waitFor();
  verifier((await page.locator('#zone-impression tbody tr:not(:last-child)').count()) === 1, 'balance générale fournisseurs : aperçu imprimable');
  verifier((await page.textContent('#zone-impression .document-liste-pied')).includes('Balance générale fournisseurs'),
    'balance générale : pied répété à chaque page');
  await page.keyboard.press('Escape');

  await sousMenu.getByRole('link', { name: 'Nouveau fournisseur' }).click();
  await page.getByRole('dialog', { name: 'Nouveau fournisseur' }).waitFor();
  await page.locator('#fournisseur-form input[name=raison_sociale]').fill('CIM IVOIRE SA');
  await page.locator('#fournisseur-form input[name=email]').fill('ventes@cimivoire.ci');
  // Une avance déjà versée se saisit comme chez les clients : un montant, puis son sens.
  await page.locator('#fournisseur-form input[name=solde_initial]').fill('10000');
  await page.locator('#fournisseur-form [data-testid=sens-solde]').selectOption('AVANCE');
  await page.getByRole('dialog').getByRole('button', { name: 'Banque' }).click();
  await page.locator('#fournisseur-form input[name=banque]').fill('SGBCI');
  await page.getByRole('dialog').getByRole('button', { name: 'Complément' }).click();
  await page.locator('#fournisseur-form textarea[name=notes]').fill('Livraison uniquement le matin');
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await page.waitForURL(/#\/fournisseurs\/compte\?id=/);
  await page.locator('[data-testid=compte-indicateurs]').waitFor();
  verifier(true, 'fiche à onglets créée → ouverture du compte fournisseur');
  await page.locator('tbody tr', { hasText: 'Solde initial' }).locator('text=+10 000 F avoir').waitFor();
  const avance = await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    return (await db.get("SELECT solde_initial FROM fournisseurs WHERE raison_sociale = 'CIM IVOIRE SA'")).solde_initial;
  });
  const tuilesFournisseur = (await page.textContent('[data-testid=compte-indicateurs]')).replace(/[\u202f\u00a0]/g, ' ');
  verifier(avance === -10000 && tuilesFournisseur.includes('+10 000 F avoir') && !/-\d/.test(tuilesFournisseur),
    `avance versée chez le fournisseur : −10 000 en base, « +10 000 F avoir » à l’écran (${avance} · ${tuilesFournisseur.slice(0, 120)})`);

  await sousMenu.getByRole('link', { name: 'Compte fournisseur' }).click();
  await page.locator('[data-testid=select-fournisseur]').selectOption(r.fid);
  const releveCompte = page.getByTestId('releve-compte');
  await releveCompte.locator('tbody tr', { hasText: 'Solde initial' }).waitFor();
  await releveCompte.locator('tbody tr', { hasText: 'Règlement' }).waitFor();
  const lignesReleve = await releveCompte.locator('tbody tr').allTextContents();
  verifier(lignesReleve.length === 5, `compte fournisseur : solde initial + 3 factures + 1 règlement (${lignesReleve.length} lignes : ${lignesReleve.map((l) => l.slice(0, 40)).join(' | ')})`);
  await page.getByRole('button', { name: 'Imprimer le relevé' }).click();
  await page.locator('#zone-impression .document-titre', { hasText: 'Relevé de compte' }).waitFor();
  await page.keyboard.press('Escape');

  console.log('Compte fournisseur : les factures et leur règlement');
  // FAC-2026-77 : 450 000, dont 300 000 réglés en la désignant ; le reste
  // de la dette porte sur les factures plus récentes, puis sur elle.
  const montantTexteF = async (loc) => (await loc.textContent()).replace(/[\u202f\u00a0]/g, ' ');
  const factureAchat = page.locator('[data-testid=facture-compte][data-numero="FAC-2026-77"]');
  // Les règlements se lisent après les pièces : la ligne se complète.
  await factureAchat.locator('text=/Règlement RGF-/').waitFor();
  const texteAchat = await montantTexteF(factureAchat);
  verifier((await factureAchat.getAttribute('data-statut')) === 'PARTIELLE' && texteAchat.includes('150 000 F')
    && /Règlement RGF-\S+ du \d{2}\/\d{2}\/\d{4} · 300 000 F/.test(texteAchat),
    `compte fournisseur : FAC-2026-77 « réglée en partie », reste 150 000, le règlement qui la désigne (${texteAchat})`);
  verifier((await page.locator('[data-testid=facture-compte]').count()) === 3, 'compte fournisseur : une ligne par facture reçue (3)');
  await factureAchat.getByTestId('imprimer-facture-compte').click();
  await page.locator('#zone-impression [data-testid=situation-reglement]').waitFor();
  verifier((await page.textContent('#zone-impression [data-testid=facture-mention]')) === 'FACTURE RÉGLÉE EN PARTIE'
    && (await montantTexteF(page.locator('#zone-impression [data-testid=situation-reste]'))).includes('150 000 F')
    && (await page.locator('#zone-impression [data-testid=facture-numero]').textContent()) === 'FAC-2026-77',
    'facture d’achat rééditée depuis le compte : « FACTURE RÉGLÉE EN PARTIE » et la situation (reste 150 000)');
  await page.keyboard.press('Escape');
  await page.getByTestId('imprimer-factures-compte').click();
  const etatAchats = await montantTexteF(page.locator('#zone-impression [data-testid=document-factures-compte]'));
  verifier(etatAchats.includes('FAC-2026-77') && etatAchats.includes('Réglée en partie') && etatAchats.includes('Non réglée'),
    'état des factures fournisseur imprimable');
  await page.keyboard.press('Escape');

  await sousMenu.getByRole('link', { name: 'Historique des règlements' }).click();
  await page.locator('tbody tr', { hasText: 'RGF-' }).waitFor();
  await page.locator('main', { hasText: 'Total réglé' }).locator('text=300 000 F').first().waitFor();
  verifier(true, 'historique des règlements : total 300 000');

  await sousMenu.getByRole('link', { name: 'Bons de commande' }).click();
  await page.locator('tbody tr', { hasText: 'BC-' }).waitFor();
  await page.getByRole('button', { name: 'Nouvelle commande' }).click();
  await page.getByRole('dialog', { name: 'Nouveau bon de commande' }).waitFor();
  await page.getByRole('dialog').locator('[data-testid=select-fournisseur]').selectOption(r.fid);
  await page.locator('input[placeholder^="Ajouter un article au bon"]').fill('pjav');
  await page.locator('ul li button', { hasText: 'PJAV' }).click();
  await page.locator('[data-testid=bon-lignes] input[type=number]').first().fill('10');

  /*
    * La remise se négocie en francs sur le bon entier : 5 500 sur 55 000, et
    * non « 10 % », que personne n'annonce au téléphone. Elle est répartie au
    * prorata des lignes, qui n'ont plus de remise à elles.
    */
  await page.getByTestId('remise-globale').fill('5500');
  await page.locator('[data-testid=remise-totale]', { hasText: '5 500 F' }).waitFor();
  verifier(true, 'bon de commande : la remise se saisit en francs sur le bon entier');
  verifier((await page.getByTestId('part-remise-PJAV').textContent()).replace(/\s/g, '') === '5500F',
    'bon de commande : la part portée par la ligne se lit, sans se saisir');

  /*
   * Le poids de l'article fait paraître de lui-même la colonne et le tonnage
   * du bon : 10 pieds de lavabo à 25 kg, soit 0,25 t. C'est le chiffre que le
   * transporteur réclame, et personne n'a de case à cocher pour l'obtenir.
   */
  verifier((await page.getByTestId('poids-PJAV').textContent()).replace(/\s/g, '') === '0,25t',
    'bon de commande : la colonne Poids paraît et pèse la ligne (10 × 25 kg)');
  verifier((await page.getByTestId('tonnage-commande').textContent()).replace(/\s/g, '') === '0,25t',
    'bon de commande : le tonnage du bon est récapitulé avec les montants');

  const telechargement = page.waitForEvent('download');
  await page.getByTestId('exporter-excel').click();
  const fichier = await telechargement;
  const xlsx = require('xlsx');
  const classeur = xlsx.readFile(await fichier.path());
  const feuille = xlsx.utils.sheet_to_json(classeur.Sheets[classeur.SheetNames[0]]);
  verifier(feuille.length === 1 && feuille[0]['Part de remise'] === 5500 && feuille[0].Montant === 55000 && feuille[0]['Total HT'] === 49500,
    `export Excel du bon : la part de remise et le net, en francs (${fichier.suggestedFilename()})`);
  verifier(feuille[0]['Poids (t)'] === 0.25, `export Excel du bon : le poids de la ligne suit (${feuille[0]['Poids (t)']} t)`);

  await page.getByRole('button', { name: 'Créer le bon' }).click();
  await page.locator('[aria-live]', { hasText: 'Bon de commande BC-' }).waitFor();
  await page.locator('tbody tr', { hasText: 'Envoyée' }).waitFor();
  verifier(true, 'bon de commande créé via l’UI');
  await page.locator('tbody tr', { hasText: 'Envoyée' }).getByTitle('Imprimer le bon').click();
  await page.locator('#zone-impression .document-titre', { hasText: 'Bon de commande fournisseur' }).waitFor();
  await page.locator('#zone-impression', { hasText: 'CI-ABJ-2020-B-1234' }).locator('text=49 500 F').first().waitFor();
  verifier(true, 'bon imprimable : total de ligne net de la part de remise');
  const papierBc = (await page.locator('#zone-impression').textContent()).replace(/\s+/g, ' ');
  verifier(papierBc.includes('Poids') && papierBc.includes('0,25 t'),
    'bon imprimable : le tonnage est sur la feuille, pour le transporteur');
  await page.keyboard.press('Escape');
  await page.locator('tbody tr', { hasText: 'Envoyée' }).getByTitle('Réceptionner').click();
  await page.getByRole('dialog').locator('input[type=number]').fill('4');
  await page.getByRole('button', { name: 'Valider la réception' }).click();
  await page.locator('[aria-live]', { hasText: 'Partielle' }).waitFor();
  await page.locator('tbody tr', { hasText: 'Partielle' }).waitFor();
  verifier(true, 'réception partielle via l’UI (4/10)');

  // La facture ne porte que la marchandise reçue : 4 × 5 500 − 10 % = 19 800,
  // et non les 10 commandés. C'est le reçu qui fait la dette.
  await page.locator('tbody tr', { hasText: 'Partielle' }).getByTitle("Imprimer la facture d'achat").click();
  const facturePartielle = page.locator('#zone-impression');
  await facturePartielle.locator('[data-testid=ligne-facture]').first().waitFor();
  const papierPartiel = (await facturePartielle.textContent()).replace(/\s+/g, ' ');
  verifier((await facturePartielle.getByTestId('facture-net').textContent()).replace(/\s/g, '') === '19800F',
    'facture d’une réception partielle : seules les quantités reçues sont facturées');
  verifier(papierPartiel.includes('Réception partielle'), 'facture : la réception partielle est annoncée sur la feuille');
  verifier(papierPartiel.includes('Réception sur bon de commande'), 'facture : nature « réception sur bon de commande »');
  verifier(papierPartiel.includes('Dix-neuf mille huit cents francs CFA'), 'facture partielle : montant en lettres accordé au net à payer');
  await facturePartielle.getByRole('button', { name: "Fermer l'aperçu" }).click();

  await sousMenu.getByRole('link', { name: 'Relance fournisseur' }).click();
  await page.locator('[data-testid=select-fournisseur]').selectOption(r.fid);
  await page.locator('input[type=checkbox]').first().waitFor();
  await page.locator('textarea', { hasText: /en attente de livraison/ }).waitFor();
  const corps = await page.locator('textarea').inputValue();
  verifier(corps.includes('Bonjour M. Koné') && corps.includes('restent en attente de livraison') && /BC-[A-HJ-NP-Z2-9]{3}-\d{8}-[A-HJ-NP-Z2-9]{6}/.test(corps), 'relance : e-mail composé avec la commande en attente');
  await page.locator('input[type=checkbox]').first().uncheck();
  verifier(!(await page.locator('textarea').inputValue()).includes('en attente de livraison'), 'relance recomposée quand on décoche la commande');

  console.log('Suppression d’une fiche fournisseur jamais utilisée');
  // Le poste ne garde que douze mois : c'est le serveur qui tranche. Comptage
  // PostgREST simulé par interception REST (en-tête `Content-Range`).
  let usagesServeur = 0;
  const comptages = [];
  await page.route('**/rest/v1/{commandes_fournisseurs,reglements_fournisseurs,mouvements_stock}*', (route) => {
    comptages.push(route.request().url());
    route.fulfill({ status: 200, headers: { 'content-range': `*/${usagesServeur}`, 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range' } });
  });

  await page.evaluate(async (F) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const { FournisseursRepository } = await import('/src/infrastructure/powersync/repositories/FournisseursRepository.ts');
    const { fournisseurFormSchema } = await import('/src/core/fournisseurs/index.ts');
    const repo = new FournisseursRepository(db);
    await repo.create(F, fournisseurFormSchema.parse({ raison_sociale: 'Doublon à effacer' }));
    await repo.create(F, fournisseurFormSchema.parse({ raison_sociale: 'Compte ouvert', solde_initial: 90000 }));
  }, filialeId);

  await page.goto(`${BASE_URL}/#/fournisseurs`);
  await page.locator('tbody tr', { hasText: 'Doublon à effacer' }).waitFor();
  const corbeille = (nom) => page.locator('tbody tr', { hasText: nom }).getByTitle('Supprimer définitivement (fiches jamais utilisées)').click();
  const avis = (texte) => page.locator('[aria-live] > div', { hasText: texte });
  const boutonsRendus = () => page.waitForFunction(() => [...document.querySelectorAll('[data-testid^="supprimer-fournisseur-"]')].every((b) => !b.disabled));

  // SODIPRO a livré et été payé : le poste tranche seul.
  await corbeille('SODIPRO');
  const refus = avis('SODIPRO');
  await refus.waitFor();
  await boutonsRendus();
  const texteRefus = (await refus.textContent()).replace(/\s+/g, ' ');
  verifier(texteRefus.includes('commande(s) ou achat(s)') && texteRefus.includes('entrée(s) en stock à son nom'),
    `fournisseur utilisé : le refus nomme ses pièces et ses entrées (${texteRefus.slice(0, 90)}…)`);
  verifier(comptages.length === 0, 'fournisseur utilisé : aucune requête au serveur, la réponse est locale');

  await corbeille('Compte ouvert');
  const refusCompte = avis('Compte ouvert');
  await refusCompte.waitFor();
  await boutonsRendus();
  verifier((await refusCompte.textContent()).includes('compte mouvementé'), 'compte non soldé : la fiche est retenue');

  await corbeille('Doublon à effacer');
  const confirmation = page.getByRole('dialog');
  await confirmation.waitFor();
  verifier(comptages.length === 3 && comptages.some((u) => /mouvements_stock/.test(u)),
    `le serveur est interrogé, entrées en stock comprises (${comptages.length} comptages)`);
  await confirmation.getByRole('button', { name: 'Supprimer' }).click();
  await avis('supprimé').waitFor();
  await page.locator('tbody tr', { hasText: 'Doublon à effacer' }).waitFor({ state: 'detached' });
  verifier(true, 'fournisseur supprimé : la fiche quitte le répertoire');

  // Le serveur a le dernier mot : livré il y a trois ans, le poste n'en a plus
  // la trace — la fiche ne s'efface pas pour autant.
  usagesServeur = 4;
  await page.evaluate(async (F) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const { FournisseursRepository } = await import('/src/infrastructure/powersync/repositories/FournisseursRepository.ts');
    const { fournisseurFormSchema } = await import('/src/core/fournisseurs/index.ts');
    await new FournisseursRepository(db).create(F, fournisseurFormSchema.parse({ raison_sociale: 'Vieux partenaire' }));
  }, filialeId);
  await page.locator('tbody tr', { hasText: 'Vieux partenaire' }).waitFor();
  await corbeille('Vieux partenaire');
  const refusServeur = avis('Vieux partenaire');
  await refusServeur.waitFor();
  await boutonsRendus();
  verifier((await refusServeur.textContent()).includes('4 commande(s) ou achat(s)') && (await page.getByRole('dialog').count()) === 0,
    'le serveur retient une fiche dont le poste n’a plus la trace, sans même demander confirmation');

  /*
   * Reprise d'un répertoire existant. Placée en fin de scénario : elle ajoute
   * des fiches, et les comptes qui précèdent tombent juste sans elle.
   */
  console.log('Importer un répertoire de fournisseurs');
  await page.context().setOffline(false);
  await page.goto(`${BASE_URL}/#/fournisseurs/repertoire`);
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('importer-fournisseurs').click();
  const boiteImport = page.getByRole('dialog', { name: 'Importer des fournisseurs' });
  const consignes = (await boiteImport.getByTestId('consignes-import').textContent()).replace(/\s+/g, ' ');
  // Le signe est celui de l'écran, comme chez les clients : les consignes
  // doivent dire ce que veut dire un négatif ici.
  verifier(consignes.includes('la maison doit'),
    'les consignes disent qu’un solde positif est ce que la maison doit au fournisseur');
  verifier(consignes.includes('avance déjà versée'),
    'les consignes disent qu’un solde négatif est une avance versée chez lui');
  verifier(consignes.includes('ne modifie jamais') && consignes.includes('ne double aucune dette'),
    'les consignes disent qu’une fiche déjà au répertoire n’est pas touchée');

  const XLSX = require('xlsx');
  const classeurFournisseurs = (() => {
    const feuille = XLSX.utils.aoa_to_sheet([
      ['BALANCE FOURNISSEURS AU 31/12/2026', null, null, null, null],
      // « A PAYER » dit déjà ce qui est dû : un positif y est une dette, sans signe à retourner.
      ['CODE', 'RAISON SOCIALE', 'A PAYER', 'ARRETE AU', 'REPRESENTANT'],
      ['IMP-F1', 'SOCIMAT CI', '425 000', '31/12/2026', 'M. Diarra'],
      [null, 'QUINCAILLERIE DU PONT', -50000, '31/12/2026', null],
      // Déjà au répertoire : la fiche existante ne doit pas bouger.
      [null, 'SODIPRO', 999999, null, null],
      ['TOTAL', null, 1374999, null, null],
    ]);
    const livre = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(livre, feuille, 'Fournisseurs');
    return XLSX.write(livre, { type: 'buffer', bookType: 'xls' });
  })();
  await page.setInputFiles('[data-testid=fichier-fournisseurs]', { name: 'FOURNISSEURS.xls', mimeType: 'application/vnd.ms-excel', buffer: classeurFournisseurs });
  await page.locator('[aria-live]', { hasText: '2 fournisseur(s) repris' }).waitFor();
  verifier(true, 'import : 2 fournisseurs repris, titre et total écartés');
  await boiteImport.getByTestId('lignes-ignorees').waitFor();
  verifier((await boiteImport.getByTestId('lignes-ignorees').textContent()).includes('déjà au répertoire'),
    'import : la fiche déjà connue est écartée, et la raison est dite ligne par ligne');
  await page.keyboard.press('Escape');

  const reprisF = await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const r = await db.getAll("SELECT code, raison_sociale, solde_initial, solde_actuel, date_effet_solde, interlocuteur FROM fournisseurs WHERE raison_sociale IN ('SOCIMAT CI', 'QUINCAILLERIE DU PONT') ORDER BY raison_sociale");
    const connue = await db.get("SELECT solde_initial FROM fournisseurs WHERE raison_sociale = 'SODIPRO'");
    return { r, connue };
  });
  // Triés par raison sociale : « QUINCAILLERIE » vient avant « SOCIMAT ».
  const [pont, socimat] = reprisF.r;
  verifier(socimat.solde_initial === 425000 && socimat.solde_actuel === 425000 && socimat.code === 'IMP-F1'
    && socimat.date_effet_solde === '2026-12-31' && socimat.interlocuteur === 'M. Diarra',
    'import : la dette d’ouverture, le code, la date d’arrêté et l’interlocuteur sont repris');
  // Une avance déjà versée se garde en négatif : c'est de l'argent que la
  // maison a chez le fournisseur, et le signe est tout le sens de la ligne.
  verifier(pont.solde_initial === -50000 && pont.solde_actuel === -50000 && /^FOU-/.test(pont.code),
    'import : l’avance reste négative, et un code est attribué quand le fichier n’en donne pas');
  verifier(reprisF.connue.solde_initial === 20000,
    'import : la fiche déjà au répertoire n’a pas été écrasée');

  console.log('Facture fournisseur réglée par un acompte global');
  // 170 000 payés sans désigner de facture : 20 000 de dette d'ouverture,
  // puis les 150 000 qui restaient sur FAC-2026-77, la plus ancienne.
  await page.evaluate(async ({ F, U, fid }) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const { FournisseursRepository } = await import('/src/infrastructure/powersync/repositories/FournisseursRepository.ts');
    const { reglementFournisseurSchema } = await import('/src/core/fournisseurs/index.ts');
    await new FournisseursRepository(db).enregistrerReglement({ filialeId: F, utilisateurId: U }, fid,
      reglementFournisseurSchema.parse({ montant: 170000, type_reglement: 'VIREMENT', caisse_id: 'caisse-1', commande_id: '' }));
  }, { F: filialeId, U: userId, fid: r.fid });
  await page.goto(`${BASE_URL}/#/fournisseurs/compte?id=${r.fid}`);
  const achatRegle = page.locator('[data-testid=facture-compte][data-numero="FAC-2026-77"][data-statut=REGLEE]');
  await achatRegle.waitFor();
  verifier((await montantTexteF(achatRegle)).includes('Acomptes et règlements globaux · 150 000 F'),
    'acompte global : FAC-2026-77 passe « Réglée », la part payée par le compte est dite');
  await achatRegle.getByTestId('imprimer-facture-compte').click();
  await page.locator('#zone-impression [data-testid=situation-reglement]').waitFor();
  verifier((await page.textContent('#zone-impression [data-testid=facture-mention]')) === 'FACTURE RÉGLÉE',
    'facture d’achat rééditée : « FACTURE RÉGLÉE »');
  await page.keyboard.press('Escape');
  await page.locator('#zone-impression').waitFor({ state: 'detached' });

  console.log('Règlement fournisseur modifié, puis annulé');
  const lireF = (fid) => page.evaluate(async (fid) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    return {
      reglements: await db.getAll('SELECT id, numero, montant, type_reglement, commande_id, modifie_le, annule_le, motif_annulation FROM reglements_fournisseurs WHERE fournisseur_id = ? ORDER BY created_at', [fid]),
      dette: (await db.get('SELECT solde_actuel FROM fournisseurs WHERE id = ?', [fid])).solde_actuel,
      caisse: (await db.get("SELECT solde_actuel FROM caisses WHERE id = 'caisse-1'")).solde_actuel,
      achat: await db.get("SELECT montant_paye, reste_a_payer FROM commandes_fournisseurs WHERE numero = 'FAC-2026-77'"),
      corrections: await db.getAll("SELECT type, categorie, montant, reference FROM mouvements_tresorerie WHERE categorie IN ('CORRECTION_REGLEMENT_FOURNISSEUR', 'ANNULATION_REGLEMENT_FOURNISSEUR') ORDER BY created_at"),
    };
  }, fid);
  const avantF = await lireF(r.fid);
  const especes = avantF.reglements.find((x) => x.montant === 300000);
  const virement = avantF.reglements.find((x) => x.montant === 170000);
  await page.getByTestId(`modifier-reglement-${especes.numero}`).click();
  await page.getByRole('dialog').getByText(`Modifier le règlement ${especes.numero}`).waitFor();
  // La caisse et le bon se posent une fois leurs listes arrivées.
  await page.waitForFunction((bon) => document.querySelector('#rgf-form select[name=caisse_id]')?.value === 'caisse-1'
    && document.querySelector('#rgf-form select[name=commande_id]')?.value === bon, especes.commande_id);
  verifier((await page.locator('#rgf-form input[name=montant]').inputValue()) === '300000'
    && (await page.locator('#rgf-form select[name=commande_id]').inputValue()) === especes.commande_id,
    'modifier : le règlement s’ouvre sur son montant, sa caisse et le bon qu’il paie, toujours proposé');
  await page.locator('#rgf-form input[name=montant]').fill('250000');
  await page.getByTestId('valider-reglement-fournisseur').click();
  await page.locator('[aria-live]', { hasText: `Règlement ${especes.numero} modifié` }).waitFor();
  const modifieF = await lireF(r.fid);
  const especesApres = modifieF.reglements.find((x) => x.id === especes.id);
  verifier(especesApres.numero === especes.numero && especesApres.montant === 250000 && especesApres.modifie_le
    && modifieF.dette === avantF.dette + 50000 && modifieF.achat.montant_paye === avantF.achat.montant_paye - 50000,
    'règlement modifié sous le même numéro : 250 000 ; la dette et le reste du bon remontent de 50 000');
  verifier(modifieF.corrections.length === 1 && modifieF.corrections[0].type === 'RECETTE' && modifieF.corrections[0].montant === 50000
    && modifieF.caisse === avantF.caisse + 50000,
    'caisse rectifiée : les 50 000 payés de trop reviennent, par une ligne de correction');

  await page.getByTestId(`annuler-reglement-${virement.numero}`).click();
  await page.getByTestId('motif-annulation-reglement').fill('Virement rejeté par la banque');
  await page.getByTestId('confirmer-annulation-reglement').click();
  await page.locator('[aria-live]', { hasText: `Règlement ${virement.numero} annulé` }).waitFor();
  await page.locator('[data-testid=releve-compte] tr[data-etat=ANNULATION]', { hasText: 'Virement rejeté par la banque' }).waitFor();
  const annuleF = await lireF(r.fid);
  verifier(annuleF.reglements.find((x) => x.id === virement.id).annule_le && annuleF.dette === modifieF.dette + 170000
    && annuleF.corrections.length === 2 && annuleF.corrections[1].categorie === 'ANNULATION_REGLEMENT_FOURNISSEUR' && annuleF.corrections[1].montant === 170000
    && annuleF.caisse === modifieF.caisse,
    'annulé : la dette remonte de 170 000, l’annulation est au journal ; un virement ne touche pas le solde local de la caisse');
  verifier((await page.locator('[data-testid=releve-compte] tr[data-etat=ANNULE]', { hasText: virement.numero }).count()) === 1
    && (await page.getByTestId(`annuler-reglement-${virement.numero}`).count()) === 0,
    'relevé : le règlement annulé reste, barré, et ne se corrige plus');
  await page.locator('[data-testid=facture-compte][data-numero="FAC-2026-77"][data-statut=PARTIELLE]').waitFor();
  verifier(true, 'compte : FAC-2026-77 n’est plus réglée');

  await sousMenu.getByRole('link', { name: 'Historique des règlements' }).click();
  const ligneAnnuleeF = page.getByTestId(`reglement-${virement.numero}`);
  await ligneAnnuleeF.getByTestId('badge-annule').waitFor();
  verifier((await page.locator('text=1 annulé(s), hors total').count()) === 1 && (await ligneAnnuleeF.getByTestId(`modifier-reglement-${virement.numero}`).count()) === 0,
    'historique des règlements : marqué « Annulé », hors total, sans geste');

  console.log('Sans le droit, pas de correction');
  await simulerSession(page, { permissions: ['fournisseurs.lire', 'fournisseurs.reglement'] });
  await page.goto(`${BASE_URL}/#/fournisseurs/compte?id=${r.fid}`);
  await page.getByTestId('ouvrir-reglement-fournisseur').waitFor();
  await page.locator('[data-testid=releve-compte] tr[data-etat=ANNULE]').waitFor();
  verifier((await page.locator('[data-testid^=modifier-reglement-], [data-testid^=annuler-reglement-]').count()) === 0,
    'rôle sans « Modifier ou annuler un règlement fournisseur » : le relevé ne propose aucun geste');

  verifier(erreurs.length === 0, `aucune erreur console${erreurs.length ? ' : ' + erreurs.join(' | ') : ''}`);
  await browser.close();
  console.log('OK');
})().catch((e) => { console.error(e.message); process.exit(1); });
