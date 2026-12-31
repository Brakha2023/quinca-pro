// Scénario Clients : règlement atomique sur la base locale, puis parcours UI.
const { ouvrirNavigateur, simulerSession, verifier, feuillesImprimees, BASE_URL } = require('./browser.cjs');

(async () => {
  const { browser, page, erreurs } = await ouvrirNavigateur();
  const { filialeId, userId } = await simulerSession(page);

  console.log('Repository (base locale)');
  const r = await page.evaluate(async ({ F, U }) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const { ClientsRepository } = await import('/src/infrastructure/powersync/repositories/ClientsRepository.ts');
    const { clientFormSchema, reglementFormSchema } = await import('/src/core/clients/index.ts');
    await db.execute("INSERT OR REPLACE INTO caisses (id, code, nom, filiale_id, solde_actuel, est_active) VALUES ('caisse-1', 'C01', 'Caisse principale', ?, 10000, 1)", [F]);
    await db.execute("INSERT OR REPLACE INTO depots (id, code, nom, filiale_id, est_actif) VALUES ('depot-1', 'DEP-01', 'Dépôt principal', ?, 1)", [F]);
    const repo = new ClientsRepository(db);
    const ctx = { filialeId: F, utilisateurId: U };
    const id = await repo.create(F, clientFormSchema.parse({ raison_sociale: 'SARL KONÉ', mobile: '0707070707', solde_initial: 50000, plafond_credit: 200000 }));
    const c0 = await db.get('SELECT code, solde_actuel FROM clients WHERE id = ?', [id]);
    const numero = await repo.enregistrerReglement(ctx, id, reglementFormSchema.parse({ montant: 30000, type_reglement: 'ESPECES', caisse_id: 'caisse-1' }));
    const c1 = await db.get('SELECT cumul_reglements, solde_actuel FROM clients WHERE id = ?', [id]);
    await repo.enregistrerReglement(ctx, id, reglementFormSchema.parse({ montant: 25000, type_reglement: 'CHEQUE', caisse_id: 'caisse-1', reference: 'CHQ 123' }));
    const c2 = await db.get('SELECT solde_actuel FROM clients WHERE id = ?', [id]);
    const caisse = await db.get('SELECT solde_actuel FROM caisses WHERE id = ?', ['caisse-1']);
    const treso = await db.getAll("SELECT type, categorie, montant FROM mouvements_tresorerie WHERE filiale_id = ? ORDER BY created_at", [F]);

    // Proforma → facture au point de vente (la vente clôture la proforma dans la même transaction).
    const { ProformasRepository } = await import('/src/infrastructure/powersync/repositories/ProformasRepository.ts');
    const { VentesRepository } = await import('/src/infrastructure/powersync/repositories/VentesRepository.ts');
    const { StockRepository } = await import('/src/infrastructure/powersync/repositories/StockRepository.ts');
    const { ArticlesRepository } = await import('/src/infrastructure/powersync/repositories/ArticlesRepository.ts');
    const { articleFormSchema } = await import('/src/core/articles/index.ts');
    const { proformaSchema } = await import('/src/core/ventes/index.ts');
    const { lettrerVersements, clientFromRow } = await import('/src/core/clients/index.ts');
    const a1 = await new ArticlesRepository(db).create(F, articleFormSchema.parse({ code: 'CIM-50', designation: 'Ciment 50kg', prix_achat: 4500, prix_vente: 5500, tva: 0 }));
    await new StockRepository(db).enregistrerEntree(ctx, { depot_id: 'depot-1', type: 'ENTREE_ACHAT', reference: '', motif: '', lignes: [{ article_id: a1, quantite: 50, cout_unitaire: 4500 }] });
    const proformas = new ProformasRepository(db);
    const pro = await proformas.enregistrer(ctx, proformaSchema.parse({ client_id: id, remise_percent: 0, lignes: [{ article_id: a1, code: 'CIM-50', designation: 'Ciment 50kg', unite: 'SAC', prix_unitaire_ttc: 5500, tva_percent: 0, quantite: 10, remise_percent: 0 }] }));
    const pro1 = await db.get('SELECT statut, total_ttc FROM proformas WHERE id = ?', [pro.id]);
    const stockAvant = (await db.get('SELECT quantite FROM stocks WHERE article_id = ?', [a1])).quantite;
    const client = clientFromRow(await db.get('SELECT * FROM clients WHERE id = ?', [id]));
    const ventes = new VentesRepository(db);
    const vctx = { ...ctx, caisseId: 'caisse-1', caisseCode: 'C01', depotId: 'depot-1', proformaId: pro.id };
    const lignes = [{ article_id: a1, code: 'CIM-50', designation: 'Ciment 50kg', unite: 'SAC', prix_unitaire_ttc: 5500, tva_percent: 0, quantite: 10, remise_percent: 0 }];
    const vente = await ventes.enregistrer(vctx, { lignes, remise_globale_percent: 0, client, paiement: { mode_paiement: 'CREDIT', montant_percu: 0 }, livraison: null, notes: '' });
    const pro2 = await db.get('SELECT statut, vente_id FROM proformas WHERE id = ?', [pro.id]);
    const stockApres = (await db.get('SELECT quantite FROM stocks WHERE article_id = ?', [a1])).quantite;
    const c3 = await db.get('SELECT solde_actuel FROM clients WHERE id = ?', [id]);
    let refacturee = false;
    try { await ventes.enregistrer(vctx, { lignes, remise_globale_percent: 0, client: clientFromRow(await db.get('SELECT * FROM clients WHERE id = ?', [id])), paiement: { mode_paiement: 'CREDIT', montant_percu: 0 }, livraison: null, notes: '' }); }
    catch (e) { refacturee = /déjà été facturée/.test(e.message); }
    const nbVentes = (await db.get('SELECT COUNT(*) AS n FROM ventes')).n;
    // Lettrage : les deux avances (30 000 + 25 000) couvrent la vente à crédit de 55 000 − solde initial… ici la vente de 55 000.
    const lettrage = lettrerVersements(await db.getAll('SELECT id, date_reglement, montant, vente_id FROM reglements_clients WHERE client_id = ?', [id]), await db.getAll('SELECT id, date_vente, total_ttc, reste_a_payer, statut FROM ventes WHERE client_id = ?', [id]));
    return { code: c0.code, soldeInitial: c0.solde_actuel, numero, c1, c2: c2.solde_actuel, caisse: caisse.solde_actuel, treso, clientId: id,
      pro1, stockAvant, pro2, venteId: vente.id, venteNumero: (await db.get('SELECT numero FROM ventes WHERE id = ?', [vente.id])).numero,
      stockApres, c3: c3.solde_actuel, refacturee, nbVentes, lettrage };
  }, { F: filialeId, U: userId });

  verifier(/^CLI-[A-HJ-NP-Z2-9]{6}$/.test(r.code) && r.soldeInitial === 50000, `code auto ${r.code}, solde d'ouverture repris en créance`);
  verifier(/^REG-[A-HJ-NP-Z2-9]{3}-\d{8}-[A-HJ-NP-Z2-9]{6}$/.test(r.numero) && r.c1.cumul_reglements === 30000 && r.c1.solde_actuel === 20000, 'règlement : cumul et créance mis à jour');
  verifier(r.c2 === -5000, 'second règlement → avoir de 5 000 (acompte)');
  verifier(r.caisse === 40000, 'seules les espèces alimentent la caisse (10 000 + 30 000), le chèque non');
  verifier(r.treso.length === 2 && r.treso.every((t) => t.type === 'RECETTE' && t.categorie === 'REGLEMENT_CLIENT'), '2 recettes de trésorerie journalisées');
  verifier(r.pro1.statut === 'EN_COURS' && r.pro1.total_ttc === 55000 && r.stockAvant === 50, 'proforma 10 × 5 500 = 55 000, sans effet sur le stock');
  verifier(r.pro2.statut === 'FACTUREE' && r.pro2.vente_id === r.venteId && r.stockApres === 40 && r.c3 === 50000, 'facturée à crédit : proforma FACTUREE, stock 50 → 40, créance −5 000 + 55 000 = 50 000');
  verifier(r.refacturee && r.nbVentes === 1, 'une proforma ne peut pas être facturée deux fois');
  verifier(r.lettrage.filter((v) => v.nature === 'AVANCE_PAYEE').every((v) => v.disponibilite === 0) && r.lettrage.reduce((s, v) => s + v.utilise, 0) === 55000, 'lettrage : les 2 avances (55 000) sont entièrement utilisées par la vente à crédit');

  console.log('Interface');
  await page.goto(`${BASE_URL}/#/clients`);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('tbody tr', { hasText: 'SARL KONÉ' }).waitFor();
  await page.locator('tbody tr', { hasText: 'SARL KONÉ' }).locator('text=En cours').waitFor();
  verifier(true, 'statut de crédit affiché (créance 50 000 dans le plafond)');

  const sousMenu = page.locator('[data-testid=sous-menu-clients]');
  await sousMenu.waitFor();
  verifier((await sousMenu.locator('a').count()) === 6, 'sous-menu Clients : 6 sections');

  await sousMenu.getByRole('link', { name: 'Nouveau client' }).click();
  await page.getByRole('dialog', { name: 'Nouveau client' }).waitFor();
  await page.locator('#client-form input[name=raison_sociale]').fill('Client Test UI');
  await page.locator('#client-form input[name=email]').fill('pas-un-email');
  await page.getByRole('button', { name: 'Créer' }).click();
  await page.locator('#client-form p.text-red-600', { hasText: 'Email invalide' }).waitFor();
  verifier(true, 'validation email');
  await page.locator('#client-form input[name=email]').fill('client@test.ci');
  await page.locator('#client-form input[name=plafond_credit]').fill('100000');
  await page.locator('#client-form input[name=solde_initial]').fill('20000');
  await page.locator('[data-testid=sens-solde]').selectOption('AVANCE');
  await page.locator('#client-form input[name=remise_percent]').fill('5');
  await page.getByRole('button', { name: 'Créer' }).click();
  await page.waitForURL(/#\/clients\/compte\?id=/);
  await page.locator('[data-testid=compte-client-indicateurs]').waitFor();
  await page.locator('tbody tr', { hasText: 'Solde initial' }).locator('text=+20 000 F avoir').waitFor();
  verifier(true, 'client créé (avance d’ouverture 20 000) puis compte client ouvert : le relevé dit « +20 000 F avoir »');
  // Un solde s'écrit avec son signe, celui de la base, et son sens en toutes lettres.
  const tuilesClient = (await page.textContent('[data-testid=compte-client-indicateurs]')).replace(/[\u202f\u00a0]/g, ' ');
  verifier(tuilesClient.includes('+20 000 F avoir') && !/-\d/.test(tuilesClient),
    `compte client : l’avance s’écrit « + », suivie de « avoir » (${tuilesClient.slice(0, 160)})`);

  await sousMenu.getByRole('link', { name: 'Répertoire' }).click();
  await page.locator('tbody tr', { hasText: 'Client Test UI' }).waitFor();
  await page.locator('tbody tr', { hasText: 'Client Test UI' }).getByTitle('Règlement / approvisionnement').click();
  await page.locator('#reglement-form input[name=montant]').fill('15000');
  await page.locator('#reglement-form select[name=caisse_id]').selectOption({ label: 'Caisse principale' });
  await page.getByRole('button', { name: 'Encaisser', exact: true }).click();
  await page.locator('[aria-live]', { hasText: 'Règlement REG-' }).waitFor();
  await page.locator('tbody tr', { hasText: 'Client Test UI' }).locator('text=+35 000 F avoir').waitFor();
  verifier(true, 'règlement encaissé via l’UI, solde mis à jour en temps réel (avoir 20 000 + 15 000 = « +35 000 F avoir »)');

  await page.locator('tbody tr', { hasText: 'SARL KONÉ' }).getByTitle('Fiche client').click();
  await page.getByRole('dialog').locator('td', { hasText: 'CHQ 123' }).waitFor();
  await page.getByRole('dialog').locator('[data-testid=factures-client] tbody tr').first().waitFor();
  verifier(true, 'fiche client : factures et règlements listés');
  await page.keyboard.press('Escape');

  console.log('Versement imputé sur une facture');
  // SARL KONÉ doit 50 000 : la vente à crédit de 55 000, moins l'avoir de 5 000.
  const montantTexte = async (loc) => (await loc.textContent()).replace(/[\u202f\u00a0]/g, ' ');
  await page.locator('tbody tr', { hasText: 'SARL KONÉ' }).getByTitle('Règlement / approvisionnement').click();
  const aRegler = page.locator('[data-testid=factures-a-regler]');
  await aRegler.waitFor();
  const ligneFacture = aRegler.locator('tbody tr', { hasText: r.venteNumero });
  verifier((await montantTexte(ligneFacture)).includes('50 000 F'), 'versement : la facture à crédit est proposée avec son reste dû (50 000)');
  await page.locator('#reglement-form input[name=montant]').fill('60000');
  await page.getByTestId(`imputer-${r.venteNumero}`).check();
  const resume = page.getByTestId('resume-imputation');
  await resume.waitFor();
  const resume1 = await montantTexte(resume);
  verifier(resume1.includes('Imputé sur les factures : 50 000 F') && resume1.includes('Reste en avance : 10 000 F'),
    `répartition automatique bornée au reste dû, le surplus en avance (${resume1})`);
  await page.getByTestId(`montant-imputation-${r.venteNumero}`).fill('55000');
  await page.getByTestId('erreur-imputation').waitFor();
  verifier((await page.getByRole('button', { name: 'Encaisser', exact: true }).isDisabled())
    && (await montantTexte(page.getByTestId('erreur-imputation'))).includes('ne doit plus que 50 000 F'),
    'imputation au-delà du reste dû : refusée, « Encaisser » grisé');
  // Changer le montant refait la répartition (la correction à la main s'efface).
  await page.locator('#reglement-form input[name=montant]').fill('20000');
  await page.getByTestId('erreur-imputation').waitFor({ state: 'detached' });
  verifier((await montantTexte(resume)).includes('Imputé sur les factures : 20 000 F'), 'nouveau montant : la répartition se refait (20 000 sur la facture)');
  await page.locator('#reglement-form select[name=caisse_id]').selectOption({ label: 'Caisse principale' });
  await page.getByRole('button', { name: 'Encaisser', exact: true }).click();
  await page.locator('[aria-live]', { hasText: `Facture réglée : ${r.venteNumero}` }).waitFor();
  verifier(true, 'versement imputé enregistré : la notification nomme la facture réglée');
  await page.locator('tbody tr', { hasText: 'SARL KONÉ' }).getByTitle('Fiche client').click();
  const ligneFiche = page.getByRole('dialog').locator('[data-testid=factures-client] tbody tr', { hasText: r.venteNumero });
  await ligneFiche.locator('text=30 000 F').waitFor();
  verifier(true, 'fiche client : le reste à payer de la facture tombe à 30 000 après le versement');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Imprimer le tableau' }).click();
  await page.locator('#zone-impression .document-titre', { hasText: 'Situation des comptes clients' }).waitFor();
  verifier((await page.locator('#zone-impression tbody tr:not(:last-child)').count()) === 2, 'tableau des comptes clients : aperçu imprimable');
  verifier((await page.textContent('#zone-impression .document-liste-pied')).includes('Situation des comptes clients'),
    'feuille des comptes clients : pied répété à chaque page');
  // Neuf colonnes ne tiennent pas debout sur une A4 : la feuille se couche
  // d'elle-même, personne n'a eu à le demander.
  verifier((await page.getAttribute('#zone-impression .document', 'data-orientation')) === 'paysage',
    'feuille des comptes clients : couchée d’elle-même, le tableau débordant en portrait');
  // Deux clients tiennent sur une feuille. Le pied partait seul sur une
  // seconde, tant qu'une page nommée réglait le format (voir `formatPage.ts`).
  const comptesImprimes = await feuillesImprimees(page);
  verifier(comptesImprimes.pages === 1 && comptesImprimes.paysage,
    `feuille des comptes clients : une seule feuille couchée, pied compris (${comptesImprimes.pages} feuille(s))`);
  await page.keyboard.press('Escape');

  await sousMenu.getByRole('link', { name: 'Historique des versements' }).click();
  await page.locator('tbody tr', { hasText: 'Avance payée' }).first().waitFor();
  await page.locator('[data-testid=select-client]').selectOption(r.clientId);
  await page.locator('tbody tr', { hasText: 'Client Test UI' }).first().waitFor({ state: 'detached' });
  await page.locator('tbody tr', { hasText: 'CHQ 123' }).waitFor();
  verifier((await page.locator('tbody tr', { hasText: 'Avance payée' }).count()) === 2, 'versements de SARL KONÉ : 2 avances lettrées');
  verifier((await page.locator('tbody tr', { hasText: `Facture réglée : ${r.venteNumero}` }).count()) === 1, 'historique : le versement imputé nomme sa facture');
  await page.locator('tbody tr', { hasText: 'CHQ 123' }).getByTitle('Reçu de versement').click();
  await page.locator('#zone-impression .document-titre', { hasText: 'Reçu de versement' }).waitFor();
  verifier(true, 'reçu de versement imprimable');
  await page.keyboard.press('Escape');
  await page.locator('tbody tr', { hasText: `Facture réglée : ${r.venteNumero}` }).getByTitle('Reçu de versement').click();
  const recuFactures = page.locator('#zone-impression [data-testid=recu-factures-reglees]');
  await recuFactures.waitFor();
  const recuTexte = (await recuFactures.textContent()).replace(/[\u202f\u00a0]/g, ' ');
  verifier(recuTexte.includes(r.venteNumero) && recuTexte.includes('20 000 F'), 'reçu du versement imputé : la facture réglée et le montant imputé');
  await page.keyboard.press('Escape');

  console.log('Compte client : les factures et leur règlement');
  // La facture de 55 000 : 20 000 par le versement imputé, 5 000 par l'avoir
  // du compte ; il reste 30 000, le solde du compte.
  await page.goto(`${BASE_URL}/#/clients/compte?id=${r.clientId}`);
  const factureCompte = page.locator(`[data-testid=facture-compte][data-numero="${r.venteNumero}"]`);
  // Les imputations se lisent après les factures : la ligne se complète.
  await factureCompte.locator('text=/Versement REG-/').waitFor();
  const texteFactureCompte = await montantTexte(factureCompte);
  verifier((await factureCompte.getAttribute('data-statut')) === 'PARTIELLE' && texteFactureCompte.includes('Réglée en partie')
    && texteFactureCompte.includes('30 000 F') && /Versement REG-\S+ du \d{2}\/\d{2}\/\d{4} · 20 000 F/.test(texteFactureCompte)
    && texteFactureCompte.includes('Avances et versements du compte · 5 000 F'),
    `compte client : la facture « réglée en partie », reste 30 000, le versement imputé et l’avoir nommés (${texteFactureCompte})`);
  await page.getByTestId('filtre-factures-compte').selectOption('REGLEES');
  await factureCompte.waitFor({ state: 'detached' });
  await page.getByTestId('filtre-factures-compte').selectOption('A_REGLER');
  await factureCompte.waitFor();
  verifier((await montantTexte(page.getByTestId('total-reste-factures'))).includes('30 000 F'), 'filtre « À régler » : la facture, et le reste dû total de 30 000');
  await page.getByTestId('imprimer-factures-compte').click();
  const etatImprime = page.locator('#zone-impression [data-testid=document-factures-compte]');
  await etatImprime.waitFor();
  const texteEtat = await montantTexte(etatImprime);
  verifier(texteEtat.includes(r.venteNumero) && texteEtat.includes('Réglée en partie') && texteEtat.includes('30 000 F'),
    'état des factures imprimable : la facture, son état et son reste dû');
  const etatFeuilles = await feuillesImprimees(page);
  verifier(etatFeuilles.pages === 1, `état des factures : une seule feuille, pied compris (${etatFeuilles.pages} feuille(s))`);
  await page.keyboard.press('Escape');
  await etatImprime.waitFor({ state: 'detached' });
  await factureCompte.getByTestId('imprimer-facture-compte').click();
  await page.locator('#zone-impression .facture-entete').waitFor();
  await page.locator('#zone-impression [data-entete=pret]').waitFor();
  const mentionFacture = await page.textContent('#zone-impression [data-testid=facture-mention]');
  const resteSituation = await montantTexte(page.locator('#zone-impression [data-testid=situation-reste]'));
  verifier(mentionFacture === 'FACTURE RÉGLÉE EN PARTIE' && resteSituation.includes('30 000 F')
    && (await page.locator('#zone-impression [data-testid=situation-paiement]').count()) === 2,
    `facture rééditée depuis le compte : « ${mentionFacture} », situation avec ses 2 paiements et le reste dû (${resteSituation})`);
  const factureFeuilles = await feuillesImprimees(page);
  verifier(factureFeuilles.pages === 1 && !factureFeuilles.paysage,
    `facture rééditée : une feuille A4 debout (${factureFeuilles.pages} feuille(s))`);
  await page.keyboard.press('Escape');
  await page.locator('#zone-impression').waitFor({ state: 'detached' });
  verifier(true, 'Échap ferme l’aperçu de la facture');
  // Sans aperçu ouvert, Ctrl+P imprime l'écran lui-même : feuille couchée.
  verifier((await feuillesImprimees(page)).paysage, 'Ctrl+P sur l’écran du compte : feuille couchée');

  await sousMenu.getByRole('link', { name: 'Proforma à facture' }).click();
  await page.locator('tbody tr', { hasText: 'Facturée' }).waitFor();
  await page.getByRole('button', { name: 'Nouvelle proforma' }).click();
  await page.getByRole('dialog', { name: 'Nouvelle proforma' }).waitFor();
  await page.getByRole('dialog').locator('[data-testid=select-client]').selectOption(r.clientId);
  await page.locator('input[placeholder^="Ajouter un article à la proforma"]').fill('cim');
  await page.locator('ul li button', { hasText: 'CIM-50' }).click();
  await page.locator('[data-testid=proforma-lignes] input[type=number]').first().fill('3');
  await page.getByRole('button', { name: 'Créer la proforma' }).click();
  await page.locator('[aria-live]', { hasText: 'Proforma PRO-' }).waitFor();
  await page.locator('tbody tr', { hasText: 'En cours' }).waitFor();
  verifier(true, 'proforma créée via l’UI (3 × 5 500)');
  await page.locator('tbody tr', { hasText: 'En cours' }).getByTitle('Imprimer').click();
  await page.locator('#zone-impression .document-titre', { hasText: 'Facture proforma' }).waitFor();
  await page.locator('#zone-impression', { hasText: 'SARL KONÉ' }).locator('text=16 500 F').first().waitFor();
  verifier(true, 'proforma imprimable : client et net à payer 16 500');
  await page.keyboard.press('Escape');
  await page.locator('tbody tr', { hasText: 'En cours' }).getByTitle('Facturer au point de vente').click();
  await page.waitForURL(/#\/pos$/);
  // Premier passage au point de vente sur ce poste : réglages caisse/dépôt.
  await page.getByRole('dialog', { name: 'Réglages du poste de vente' }).waitFor();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await page.locator('[data-testid=bandeau-proforma]').waitFor();
  await page.locator('[data-testid=ticket-lignes]').locator('text=Ciment 50kg').waitFor();
  verifier(true, 'facturation : ticket chargé au point de vente avec le bandeau proforma');
  await page.keyboard.press('F11');
  await page.getByRole('dialog', { name: 'Encaissement' }).waitFor();
  await page.getByRole('button', { name: 'Valider la vente' }).click();
  await page.getByRole('dialog', { name: 'Vente enregistrée' }).waitFor();
  await page.keyboard.press('Escape');
  await page.goto(`${BASE_URL}/#/clients/proformas`);
  await page.locator('tbody tr', { hasText: 'Facturée' }).nth(1).waitFor();
  verifier((await page.locator('tbody tr', { hasText: 'En cours' }).count()) === 0, 'proforma passée « Facturée » après l’encaissement');

  await sousMenu.getByRole('link', { name: 'Relance clients' }).click();
  await page.locator('[data-testid=liste-debiteurs] button', { hasText: 'SARL KONÉ' }).click();
  await page.locator('textarea', { hasText: /restent impayées/ }).waitFor();
  const corps = await page.locator('textarea').inputValue();
  verifier(corps.includes('Bonjour SARL KONÉ') && /C01-[A-HJ-NP-Z2-9]{3}-\d{8}-[A-HJ-NP-Z2-9]{6} du/.test(corps) && corps.includes('solde de votre compte'), 'relance : e-mail composé avec la facture impayée et le solde');

  await page.goto(`${BASE_URL}/#/pos`);
  await page.locator('button', { hasText: 'Client comptoir' }).click();
  await page.locator('input[placeholder^="Rechercher un client"]').fill('test ui');
  await page.locator('button', { hasText: 'Client Test UI' }).click();
  await page.locator('text=Client Test UI').first().waitFor();
  await page.locator('[data-testid=remise-globale]').waitFor();
  // Le taux négocié reste au client ; le comptoir, lui, ne manipule que des
  // francs : 5 % d'un sac à 5 500 font 275 F, proposés d'office.
  verifier((await page.textContent('label[for=remise-vente]')).includes('5 % client'),
    'le taux négocié du client est rappelé au comptoir');
  await page.getByTestId('saisie-code').fill('CIM-50');
  await page.getByTestId('saisie-code').press('Enter');
  await page.waitForFunction(() => document.querySelector('[data-testid=remise-globale]').value === '275');
  verifier(true, 'remise client (5 %) convertie en francs sur le ticket');
  verifier(true, 'POS : sélection d’un client applique sa remise (5 %) d’office');

  console.log('Suppression d’une fiche client jamais utilisée');
  // Même règle que pour un article : la base du poste ne garde que douze mois
  // d'activité, c'est donc le serveur qui tranche. Son comptage est simulé ici
  // par interception REST — PostgREST le rend dans l'en-tête `Content-Range`.
  let usagesServeur = 0;
  const comptages = [];
  await page.route('**/rest/v1/{ventes,reglements_clients,proformas,livraisons,ventes_brouillons}*', (route) => {
    comptages.push(route.request().url());
    route.fulfill({ status: 200, headers: { 'content-range': `*/${usagesServeur}`, 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range' } });
  });

  // Deux fiches neuves : un doublon pur, et une autre dont le compte porte une
  // avance d'ouverture — l'argent suffit à retenir une fiche sans pièce.
  await page.evaluate(async (F) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const { ClientsRepository } = await import('/src/infrastructure/powersync/repositories/ClientsRepository.ts');
    const { clientFormSchema } = await import('/src/core/clients/index.ts');
    const repo = new ClientsRepository(db);
    await repo.create(F, clientFormSchema.parse({ raison_sociale: 'Doublon à effacer' }));
    await repo.create(F, clientFormSchema.parse({ raison_sociale: 'Compte ouvert', solde_initial: 75000 }));
  }, filialeId);

  // Le scénario s'était terminé au comptoir : on revient au répertoire.
  await page.goto(`${BASE_URL}/#/clients`);
  await page.locator('tbody tr', { hasText: 'Doublon à effacer' }).waitFor();
  const corbeille = (nom) => page.locator('tbody tr', { hasText: nom }).getByTitle('Supprimer définitivement (fiches jamais utilisées)').click();
  const avis = (texte) => page.locator('[aria-live] > div', { hasText: texte });
  const boutonsRendus = () => page.waitForFunction(() => [...document.querySelectorAll('[data-testid^="supprimer-client-"]')].every((b) => !b.disabled));

  // SARL KONÉ a vendu et réglé : le poste tranche seul, sans déranger le serveur.
  await corbeille('SARL KONÉ');
  const refus = avis('SARL KONÉ');
  await refus.waitFor();
  await boutonsRendus();
  const texteRefus = (await refus.textContent()).replace(/\s+/g, ' ');
  verifier(texteRefus.includes('vente(s)') && texteRefus.includes('Désactivez-le'),
    `client utilisé : le refus dit ce qui le retient et quoi faire (${texteRefus.slice(0, 80)}…)`);
  verifier(comptages.length === 0, 'client utilisé : aucune requête au serveur, la réponse est locale');

  // Un compte à 75 000 F d'avance : aucune pièce, mais de l'argent.
  await corbeille('Compte ouvert');
  const refusCompte = avis('Compte ouvert');
  await refusCompte.waitFor();
  await boutonsRendus();
  verifier((await refusCompte.textContent()).includes('compte mouvementé') && comptages.length === 0,
    'compte non soldé : la fiche est retenue sans même interroger le serveur');

  // Le doublon, lui, n'a jamais servi : le serveur le confirme.
  await corbeille('Doublon à effacer');
  const confirmation = page.getByRole('dialog');
  await confirmation.waitFor();
  verifier((await confirmation.textContent()).includes('ne se défait pas'), 'fiche neuve : confirmation demandée, une fois la vérification faite');
  verifier(comptages.length === 5 && comptages.some((u) => /reglements_clients/.test(u)) && comptages.some((u) => /ventes_brouillons/.test(u)),
    `le serveur est interrogé sur toute l’activité du client (${comptages.length} comptages)`);
  await confirmation.getByRole('button', { name: 'Supprimer' }).click();
  await avis('supprimé').waitFor();
  await page.locator('tbody tr', { hasText: 'Doublon à effacer' }).waitFor({ state: 'detached' });
  verifier(true, 'client supprimé : la fiche quitte le répertoire');

  console.log('Hors ligne : on ne supprime pas, on le dit');
  const avantCoupure = comptages.length;
  await page.context().setOffline(true);
  await corbeille('Client Test UI');
  const horsLigne = avis('Client Test UI');
  await horsLigne.waitFor();
  await boutonsRendus();
  verifier(comptages.length === avantCoupure, 'hors ligne : aucune requête tentée');
  verifier(/désactivez la fiche|Désactivez-le/.test(await horsLigne.textContent()), 'hors ligne : le message renvoie à la mise en sommeil, qui marche sans réseau');
  await page.context().setOffline(false);

  /*
   * Reprise d'un répertoire existant. Placée en fin de scénario : elle ajoute
   * des clients, et les comptes qui précèdent tombent juste sans elle.
   */
  console.log('Importer un répertoire de clients');
  await page.context().setOffline(false);
  await page.goto(`${BASE_URL}/#/clients/repertoire`);
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('importer-clients').click();
  const boite = page.getByRole('dialog', { name: 'Importer des clients' });
  const consignes = (await boite.getByTestId('consignes-import').textContent()).replace(/\s+/g, ' ');
  // Les consignes se lisent **avant** de choisir le fichier : c'est la seule
  // façon qu'elles servent. On vérifie qu'elles disent l'essentiel.
  verifier(consignes.includes('Seule') && consignes.includes('Nom'),
    'les consignes disent la seule colonne obligatoire');
  verifier(consignes.includes('Positif') && consignes.includes('Négatif'),
    'les consignes disent le sens du solde : négatif, le client doit ; positif, il a une avance');
  verifier(consignes.includes('ne modifie jamais') && consignes.includes('ne double aucune créance'),
    'les consignes disent qu’un client déjà au répertoire n’est pas touché');

  const XLSX = require('xlsx');
  const classeurClients = (() => {
    const feuille = XLSX.utils.aoa_to_sheet([
      ['LISTE DES CLIENTS AU 31/12/2026', null, null, null],
      // « SOLDE » s'écrit comme à l'écran : `-` le client doit, `+` une avance.
      ['CODE', 'NOM', 'SOLDE', 'DATE SOLDE'],
      ['IMP-001', 'ETS KOUAME ET FILS', '-150 000', '31/12/2026'],
      [null, 'MADAME ADJOUA', 25000, '31/12/2026'],
      // Déjà au répertoire, écrite sans accent et en majuscules : elle doit
      // être reconnue quand même, et sa fiche ne doit pas bouger.
      [null, 'SARL KONE', 999999, null],
      ['TOTAL', null, 874999, null],
    ]);
    const livre = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(livre, feuille, 'Clients');
    return XLSX.write(livre, { type: 'buffer', bookType: 'xls' });
  })();
  await page.setInputFiles('[data-testid=fichier-clients]', { name: 'CLIENTS.xls', mimeType: 'application/vnd.ms-excel', buffer: classeurClients });
  await page.locator('[aria-live]', { hasText: '2 client(s) repris' }).waitFor();
  verifier(true, 'import : 2 clients repris, titre et total écartés');
  await boite.getByTestId('lignes-ignorees').waitFor();
  verifier((await boite.getByTestId('lignes-ignorees').textContent()).includes('déjà au répertoire'),
    'import : le client déjà connu est écarté, et la raison est dite ligne par ligne');
  await page.keyboard.press('Escape');

  const repris = await page.evaluate(async () => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const r = await db.getAll("SELECT code, raison_sociale, solde_initial, solde_actuel, date_effet_solde FROM clients WHERE raison_sociale IN ('ETS KOUAME ET FILS', 'MADAME ADJOUA') ORDER BY raison_sociale");
    const connue = await db.get("SELECT solde_initial FROM clients WHERE raison_sociale = 'SARL KONÉ'");
    return { r, connue };
  });
  // Triés par raison sociale : « ETS KOUAME » vient avant « MADAME ADJOUA ».
  const [kouame, adjoua] = repris.r;
  verifier(kouame.solde_initial === 150000 && kouame.solde_actuel === 150000 && kouame.code === 'IMP-001' && kouame.date_effet_solde === '2026-12-31',
    'import : le solde « -150 000 » du fichier est repris en créance, avec son code et sa date d’arrêté');
  // Une avance écrite « + » dans le fichier se garde en négatif en base : c'est
  // le client qui a de l'argent chez nous.
  verifier(adjoua.solde_initial === -25000 && adjoua.solde_actuel === -25000 && /^CLI-/.test(adjoua.code),
    'import : l’avance « +25000 » du fichier est négative en base, et un code est attribué quand le fichier n’en donne pas');
  verifier(repris.connue.solde_initial === 50000,
    'import : la fiche déjà au répertoire est reconnue malgré l’accent, et n’est pas écrasée');

  console.log('Facture réglée après un versement sur le compte');
  // Les 30 000 qui restent, versés en désignant la facture : elle est réglée.
  const solde = await page.evaluate(async ({ F, U, clientId, venteId }) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const { ClientsRepository } = await import('/src/infrastructure/powersync/repositories/ClientsRepository.ts');
    const { reglementFormSchema } = await import('/src/core/clients/index.ts');
    await new ClientsRepository(db).enregistrerReglement({ filialeId: F, utilisateurId: U }, clientId,
      reglementFormSchema.parse({ montant: 30000, type_reglement: 'ESPECES', caisse_id: 'caisse-1' }), null, [{ vente_id: venteId, montant: 30000 }]);
    return (await db.get('SELECT solde_actuel FROM clients WHERE id = ?', [clientId])).solde_actuel;
  }, { F: filialeId, U: userId, clientId: r.clientId, venteId: r.venteId });
  await page.goto(`${BASE_URL}/#/clients/compte?id=${r.clientId}`);
  const factureReglee = page.locator(`[data-testid=facture-compte][data-numero="${r.venteNumero}"][data-statut=REGLEE]`);
  await factureReglee.waitFor();
  verifier(solde === 0 && (await montantTexte(factureReglee)).includes('Réglée'), 'versement du reste : la facture passe « Réglée » dans le compte');
  await factureReglee.getByTestId('imprimer-facture-compte').click();
  await page.locator('#zone-impression [data-entete=pret]').waitFor();
  verifier((await page.textContent('#zone-impression [data-testid=facture-mention]')) === 'FACTURE RÉGLÉE'
    && (await montantTexte(page.locator('#zone-impression [data-testid=situation-reste]'))).includes('0 F')
    && (await page.locator('#zone-impression [data-testid=situation-paiement]').count()) === 3,
    'facture rééditée : « FACTURE RÉGLÉE », reste dû 0, les deux versements et l’avoir');
  await page.keyboard.press('Escape');
  await page.locator('#zone-impression').waitFor({ state: 'detached' });

  console.log('Versement modifié, puis annulé');
  // Le versement de 30 000 qui vient de solder la facture.
  const lire = (clientId) => page.evaluate(async (clientId) => {
    const { db } = await import('/src/infrastructure/powersync/database.ts');
    const v = await db.get('SELECT id, numero, montant, modifie_le, annule_le, motif_annulation FROM reglements_clients WHERE client_id = ? ORDER BY created_at DESC LIMIT 1', [clientId]);
    return {
      v,
      solde: (await db.get('SELECT solde_actuel FROM clients WHERE id = ?', [clientId])).solde_actuel,
      caisse: (await db.get("SELECT solde_actuel FROM caisses WHERE id = 'caisse-1'")).solde_actuel,
      imputations: await db.getAll('SELECT montant FROM imputations_reglements_clients WHERE reglement_id = ?', [v.id]),
      corrections: await db.getAll("SELECT type, categorie, montant, reference FROM mouvements_tresorerie WHERE categorie IN ('CORRECTION_REGLEMENT_CLIENT', 'ANNULATION_REGLEMENT_CLIENT') ORDER BY created_at"),
    };
  }, clientId);
  const avant = await lire(r.clientId);
  const numeroCorrige = avant.v.numero;
  await page.getByTestId(`modifier-reglement-${numeroCorrige}`).click();
  await page.getByRole('dialog').getByText(`Modifier le versement ${numeroCorrige}`).waitFor();
  // Ses factures arrivent cochées, une fois ses imputations lues.
  await page.waitForFunction((sel) => document.querySelector(sel)?.checked === true, `[data-testid="imputer-${r.venteNumero}"]`);
  // Sa caisse se pose une fois la liste des caisses arrivée.
  await page.waitForFunction(() => document.querySelector('#reglement-form select[name=caisse_id]')?.value === 'caisse-1');
  verifier((await page.locator('#reglement-form input[name=montant]').inputValue()) === '30000'
    && (await page.getByTestId(`montant-imputation-${r.venteNumero}`).inputValue()).replace(/\D/g, '') === '30000',
    'modifier : le versement s’ouvre sur son montant, sa caisse, sa facture cochée avec ses 30 000');
  await page.locator('#reglement-form input[name=montant]').fill('10000');
  await page.getByTestId('resume-imputation').getByText(/Imputé sur les factures : 10\s000/).waitFor();
  verifier((await montantTexte(page.getByTestId('solde-apres-reglement'))).includes('20 000 F'),
    'modifier : le solde annoncé se compte sans le versement d’origine (30 000 − 10 000 = 20 000 dus)');
  await page.getByTestId('valider-reglement').click();
  await page.locator('[aria-live]', { hasText: `Versement ${numeroCorrige} modifié` }).waitFor();
  const modifie = await lire(r.clientId);
  verifier(modifie.v.numero === numeroCorrige && modifie.v.montant === 10000 && modifie.v.modifie_le && modifie.solde === 20000
    && modifie.imputations.length === 1 && modifie.imputations[0].montant === 10000,
    'versement modifié sous le même numéro : 10 000, imputés sur la facture ; le client doit de nouveau 20 000');
  verifier(modifie.corrections.length === 1 && modifie.corrections[0].type === 'DEPENSE' && modifie.corrections[0].montant === 20000
    && modifie.corrections[0].reference === numeroCorrige && modifie.caisse === avant.caisse - 20000,
    'caisse rectifiée : une ligne de correction de 20 000 en sortie, sous le numéro du versement');
  await page.locator(`[data-testid=facture-compte][data-numero="${r.venteNumero}"][data-statut=PARTIELLE]`).waitFor();
  verifier(true, 'compte : la facture repasse « réglée en partie »');

  await page.getByTestId(`annuler-reglement-${numeroCorrige}`).click();
  // Les factures du versement se lisent un instant après l'ouverture.
  await page.getByTestId('effets-annulation').getByText(r.venteNumero).waitFor();
  const effets = await montantTexte(page.getByTestId('effets-annulation'));
  verifier(effets.includes(r.venteNumero) && effets.includes('10 000 F') && effets.includes('redevient due'),
    `annuler : les effets sont annoncés avant de confirmer (${effets})`);
  verifier(await page.getByTestId('confirmer-annulation-reglement').isDisabled(), 'annuler : sans motif, la confirmation reste grisée');
  await page.getByTestId('motif-annulation-reglement').fill('Saisi en double');
  await page.getByTestId('confirmer-annulation-reglement').click();
  await page.locator('[aria-live]', { hasText: `Versement ${numeroCorrige} annulé` }).waitFor();
  await page.locator('tr[data-etat=ANNULATION]', { hasText: 'Saisi en double' }).waitFor();
  verifier((await page.locator('tr[data-etat=ANNULE]', { hasText: numeroCorrige }).count()) === 1
    && (await page.getByTestId(`modifier-reglement-${numeroCorrige}`).count()) === 0,
    'relevé : le versement reste, barré, suivi de son annulation motivée ; il ne se corrige plus');
  const annule = await lire(r.clientId);
  verifier(annule.v.annule_le && annule.v.motif_annulation === 'Saisi en double' && annule.solde === 30000 && annule.imputations.length === 0
    && annule.corrections.length === 2 && annule.corrections[1].categorie === 'ANNULATION_REGLEMENT_CLIENT' && annule.corrections[1].montant === 10000
    && annule.caisse === avant.caisse - 30000,
    'annulé : la créance remonte à 30 000, ses imputations tombent, la caisse rend les 10 000');
  const factureRouverte = page.locator(`[data-testid=facture-compte][data-numero="${r.venteNumero}"][data-statut=PARTIELLE]`);
  await factureRouverte.waitFor();
  verifier(!(await montantTexte(factureRouverte)).includes(numeroCorrige), 'compte : la facture ne nomme plus le versement annulé');

  await sousMenu.getByRole('link', { name: 'Historique des versements' }).click();
  await page.locator('[data-testid=select-client]').selectOption(r.clientId);
  const ligneAnnulee = page.getByTestId(`versement-${numeroCorrige}`);
  await ligneAnnulee.getByTestId('badge-annule').waitFor();
  verifier((await ligneAnnulee.textContent()).includes('Saisi en double') && (await ligneAnnulee.getByTestId(`annuler-reglement-${numeroCorrige}`).count()) === 0
    && (await page.locator('text=1 annulé(s), hors total').count()) === 1,
    'historique des versements : marqué « Annulé » avec son motif, hors total, sans geste');

  console.log('Sans le droit, pas de correction');
  await simulerSession(page, { permissions: ['clients.lire', 'clients.reglement'] });
  await page.goto(`${BASE_URL}/#/clients/compte?id=${r.clientId}`);
  await page.getByTestId('ouvrir-reglement-client').waitFor();
  await page.locator('tr[data-etat=ANNULE]').waitFor();
  verifier((await page.locator('[data-testid^=modifier-reglement-], [data-testid^=annuler-reglement-]').count()) === 0,
    'rôle sans « Modifier ou annuler un versement client » : le relevé ne propose aucun geste');

  verifier(erreurs.length === 0, `aucune erreur console${erreurs.length ? ' : ' + erreurs.join(' | ') : ''}`);
  await browser.close();
  console.log('OK');
})().catch((e) => { console.error(e.message); process.exit(1); });
