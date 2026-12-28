# QuincaPro

Gestion commerciale multi-filiales pour quincaillerie (POS, stock, tiers, trésorerie), **local-first** :
chaque poste travaille sur une base SQLite locale et se synchronise avec le serveur quand le réseau est là.

## Architecture

```
apps/desktop            Application Tauri 2 + React 19 (Vite, Tailwind)
  src/core              Domaine pur par module (articles, stock, clients, ventes, fournisseurs, tresorerie) :
                        entités, schémas zod, règles métier — aucune dépendance React/PowerSync, tests vitest
  src/infrastructure    Adaptateurs : env, Supabase, PowerSync (schéma, connector, repositories transactionnels)
  src/presentation      React : auth, layout, pages, features/<module> (hooks useQuery + composants), stores d'UI
  e2e/                  Scénarios Playwright headless (base locale réelle + UI), `pnpm e2e` / `pnpm e2e:sync`
packages/shared-types   Description unique des tables (types de lignes + schéma SQLite) et énumérations
supabase/               Migrations Postgres, seed, Sync Streams PowerSync
```

Flux de données :

```
UI (useQuery) ──lit──▶ SQLite locale (PowerSync) ◀──télécharge── PowerSync Service ◀── Postgres (Supabase)
UI (repository) ─écrit─▶ SQLite locale ─file CRUD─▶ SupabaseConnector.uploadData ─▶ Postgres (RLS + JWT)
```

- Les lectures ne touchent **jamais** le réseau.
- Les écritures sont appliquées localement puis rejouées vers Supabase par
  [`SupabaseConnector`](apps/desktop/src/infrastructure/powersync/SupabaseConnector.ts).
- Le périmètre synchronisé par utilisateur est défini par [`supabase/sync-streams.yaml`](supabase/sync-streams.yaml) :
  sa filiale pour un gérant/caissier/magasinier, toutes les filiales pour le directeur.
- La sécurité côté serveur repose sur les politiques RLS de la migration (le client n'utilise que la clé `anon` + JWT).

## Prérequis

- Node ≥ 24, pnpm 11 (`corepack enable`)
- Rust stable + prérequis Tauri 2 : https://tauri.app/start/prerequisites/
- Un projet Supabase et une instance PowerSync

## Mise en place du backend

1. **Supabase** : exécuter `supabase/migrations/*.sql` puis `supabase/seed.sql` (SQL Editor ou `psql`).
   En `psql`, l'hôte direct `db.<ref>.supabase.co` n'a qu'une adresse IPv6 : passer par le pooler en mode
   session, `aws-1-<region>.pooler.supabase.com:5432`, utilisateur `postgres.<ref>`.
2. **PowerSync** (dashboard de l'instance) :
   - *Connection* : connecter la base Supabase (le dashboard fournit le SQL du rôle de réplication ;
     la publication `powersync` est créée par la migration) ;
   - *Client Auth* : les JWT Supabase sont signés en ES256 → renseigner **JWKS URI** =
     `https://<ref>.supabase.co/auth/v1/.well-known/jwks.json` puis « Save and Deploy »
     (la case « Use Supabase Auth » ne couvre que l'ancien secret HS256) ;
     sans cela le client reçoit `PSYNC_S2101 … no key matched the token KID` ;
   - *Sync Streams* : coller `supabase/sync-streams.yaml` et déployer. Le périmètre par utilisateur
     vient de la table `acces_filiales` (migration `20260916100000`), maintenue par trigger.
   ⚠ Vérifier que `VITE_POWERSYNC_URL` pointe sur l'instance configurée (dashboard → *Client SDK Setup*).
3. **Premier accès** : la migration `20260927000000` crée un compte superadministrateur —
   `superadmin@cisse-freres.ci` / `SuperAdmin@2026`. ⚠ **Ce mot de passe est public (il est écrit ici).**
   L'application exige d'en changer à la première connexion et ne laisse rien faire d'autre avant.
4. **Établissements** : la graine (`seed.sql`) en pose quatre — la maison mère et trois filiales. Le
   superadministrateur en ouvre d'autres depuis **Paramètres → Établissements → Nouvel établissement**
   (migration `20261227100000`) — type (filiale ou maison mère), nom, code, coordonnées. Il faut le
   réseau : l'établissement naît sur le serveur, par la fonction `creer_etablissement`, qui refuse tout
   autre appelant et l'ouvre d'un seul geste avec un dépôt principal (`DEP-01`) et une caisse principale
   (`C01`). Les déclencheurs en place lui posent sa fiche d'identité (à compléter dans *Entreprise &
   filiales*) et l'ouvrent aux directeurs. Ses articles viennent ensuite de l'import du catalogue.

   Du même écran, il **modifie** un établissement (nom, type, coordonnées — pas le code, qui entre dans
   celui de ses rôles), le **ferme** et le **rouvre** (migration `20261227200000`, en ligne aussi).
   Fermer n'efface rien : l'établissement sort des listes de choix et du périmètre des directeurs, ses
   données quittent les postes et reviennent s'il rouvre. Le serveur refuse tant qu'un compte actif y
   travaille ou qu'un transfert (stock ou espèces) est en route depuis ou vers lui, et ne ferme jamais
   le dernier ouvert ; l'écran le dit avant l'envoi, et chiffre ce qui y reste (stock, caisse,
   créances, dettes). ⚠ Cette migration s'accompagne de `supabase/sync-streams.yaml`, qui envoie
   désormais tout l'annuaire des établissements, fermés compris : **le redéployer dans PowerSync**
   (*Sync Streams*), sans quoi un établissement fermé disparaît de l'écran et ne s'y rouvre plus.
5. **Utilisateurs** : le superadministrateur les crée depuis **Paramètres → Utilisateurs → Nouveau
   compte** (migration `20261227000000`) — nom, e-mail, mot de passe provisoire, établissement (maison
   mère, filiale, ou direction générale) et rôle. Il faut le réseau : le compte naît sur le serveur, par
   la fonction `creer_compte`, qui refuse tout autre appelant. Le titulaire choisit son propre mot de
   passe à sa première connexion.

   Un compte de direction n'est rattaché à aucun établissement : le flux de synchronisation l'envoie
   au seul superadministrateur (`direction_si_superadmin` dans `supabase/sync-streams.yaml`), qui le
   retrouve dans sa liste pour changer son rôle ou le désactiver. Un directeur général voit les comptes
   des établissements, pas ceux des autres directeurs. ⚠ Là aussi, **redéployer le flux dans
   PowerSync** : sans cela, le compte créé n'apparaît pas dans la liste.

   Le tableau de bord Supabase reste possible (*Authentication → Add user*) avec les métadonnées
   `{ "nom": "…", "prenom": "…", "profil": "DIRECTEUR|GERANT|CAISSIER|MAGASINIER", "filiale_id": "<uuid ou vide pour DIRECTEUR>" }`,
   et facultativement `"role": "role_gestionnaire"` pour imposer le rôle. Le profil `utilisateurs` est créé
   automatiquement par trigger, avec le rôle nommé ou, à défaut, celui qui correspond au profil.

   ⚠ **Couper les inscriptions libres** (*Authentication → Sign In / Providers → Allow new users to sign
   up* : désactivé). Ce même trigger croit les métadonnées qu'on lui donne : un compte qui s'inscrirait
   lui-même avec `"role": "role_superadmin"` deviendrait superadministrateur. La création depuis
   l'application et depuis le dashboard ne passe pas par l'inscription, elle n'en souffre pas.
6. Copier `apps/desktop/.env.example` en `apps/desktop/.env` et renseigner les URLs/clés.

## Développement

```sh
pnpm install
pnpm desktop           # lance Tauri + Vite (fenêtre native)
pnpm --filter @quinca/desktop dev   # Vite seul, dans le navigateur (http://localhost:1420)

pnpm --filter @quinca/desktop e2e        # scénarios locaux (Chromium headless, sans backend) — nécessite un Vite lancé ;
                                         # E2E_BASE_URL=http://localhost:1421 pour ne pas gêner `pnpm desktop` sur 1420
                                         # dont `revue` : toutes les requêtes SQL s'exécutent, tous les écrans se rendent
                                         # sur une base vide, et la vue consolidée est contrôlée en profil directeur
E2E_EMAIL=… E2E_PASSWORD=… pnpm --filter @quinca/desktop e2e:sync   # aller-retour réel Supabase/PowerSync
pnpm check-types       # tsc sur tout le monorepo
pnpm lint              # eslint
pnpm build             # build web (dist/) ; `pnpm --filter @quinca/desktop tauri build` pour l'installeur
pnpm build:windows     # installeur Windows x64 (NSIS) depuis macOS/Linux, via Docker
apps/desktop/scripts/windows/build.sh   # installeur Windows (NSIS x64) depuis macOS/Linux, via Docker → apps/desktop/dist-windows/
```

L'installeur Windows est produit par compilation croisée (`cargo-xwin` + NSIS dans un conteneur Debian,
caches dans des volumes Docker) ; il n'est pas signé (avertissement SmartScreen). Recette à dérouler sur
un PC Windows : `apps/desktop/scripts/windows/CHECKLIST-WINDOWS.md`.

## Conventions

- Toute nouvelle fonctionnalité lit/écrit via PowerSync (`useQuery`, repositories) — jamais via des mocks.
- Les identifiants sont des UUID générés côté client ; les numéros de pièces (tickets, règlements)
  embarquent le code caisse pour rester uniques hors ligne.
- Les types de lignes viennent de `@quinca/shared-types` (`Row<'articles'>`) ; les énumérations aussi.
  Toute évolution de schéma = migration SQL **et** mise à jour de `packages/shared-types/src/tables.ts`.
- Pas de logique métier dans les pages : elle vit dans `core/` (testable sans React).
- Jamais `alert()` / `confirm()` / `prompt()` : la WebView de Tauri ne les affiche pas (`confirm` renvoie
  `false`). Utiliser `useNotifier()` et `useConfirmation()`.
- Les montants TTC encaissés sont arrondis au franc (`arrondirFcfa`) ; seuls les HT/TVA gardent 2 décimales.
- **Dans un `writeTransaction`, le lecteur se passe, il ne se suppose pas.** Une méthode appelée depuis
  une transaction reçoit `tx` en paramètre et lit par lui. Repartir par `this.db` fige le poste — la
  transaction tient le verrou d'écriture, la nouvelle lecture l'attend — et, si elle passait, elle lirait
  l'état d'avant la transaction. Une méthode utile aux deux (l'écran la lit hors transaction, une
  écriture la rappelle dedans) prend son lecteur en paramètre : voir `impactsDuBon` et sa façade publique
  `impactCorrectionEntree` dans `StockRepository`.

### Fonctionnement hors ligne (postes partagés)

- **Mise en service d'un poste : Internet obligatoire une fois** (connexion d'un utilisateur de la
  filiale, synchronisation initiale). Ensuite le poste porte la base de **sa filiale** — commune à
  tous ses utilisateurs — et fonctionne sans réseau : lectures et écritures en SQLite local, file
  d'envoi rejouée automatiquement au retour de la connexion.
- **« Se déconnecter » verrouille le poste** : session et base locale conservées, synchronisation en
  arrière-plan (l'écran verrouillé affiche la filiale, le dernier utilisateur et la file d'envoi).
  Rien n'est jamais perdu.
- **N'importe quel utilisateur de la filiale déverrouille le poste, même hors ligne**, avec son mot de
  passe : vérifié par Supabase en ligne ; hors ligne, par l'empreinte PBKDF2 (300 000 itérations,
  jamais le mot de passe) que l'app publie dans `utilisateurs.empreinte_hors_ligne` à chaque
  connexion en ligne et que PowerSync diffuse aux postes de la filiale. Condition : l'utilisateur
  s'est connecté **en ligne au moins une fois** (sur n'importe quel poste) depuis cette version.
  Un compte désactivé (`est_actif`) est refusé même hors ligne, et face au serveur depuis la
  migration `20261228100000` : il ne lit plus que sa fiche et n'écrit plus rien. Si c'est lui qui
  porte la session d'un poste partagé, la file d'envoi attend, intacte, et le bandeau affiche
  « Compte désactivé · N en attente » : un compte actif qui se reconnecte en ligne la fait partir.
- **Attribution** : chaque écriture porte l'`utilisateur_id` de celui qui travaille ; l'envoi au
  serveur est signé par la session du poste (dernier utilisateur connecté en ligne), et l'audit
  serveur attribue l'action à l'`utilisateur_id` de la ligne (repli sur la session).
- **Changer de périmètre** (utilisateur d'une autre filiale ; le directeur voit tout et est toujours
  accepté) exige le réseau et une file d'envoi vide : la base locale est alors remplacée.
- Sécurité : les empreintes de la filiale sont présentes sur chaque poste → mots de passe robustes
  et chiffrement disque des postes recommandés. Chacune ne s'écrit que depuis la session de son
  titulaire (migration `20261228100000`) : écrite par un autre, elle est ignorée.

## État d'avancement

- **Phase 0 — fondations** : faite (structure, typage strict, connector PowerSync, auth, schéma Postgres, Sync Streams).
- **Phase 1 — métier local-first** : faite. Catalogue (articles, familles, dépôts, import d'un export Excel, fiche article imprimable), Stock (entrées,
  sorties, transferts, inventaire, journal, alertes), Clients (créances, règlements), Point de vente (vente atomique,
  crédit, livraison, ticket), Ventes (journée, validation, annulation), Fournisseurs (achats réceptionnés, dettes,
  paiements), Trésorerie (caisses, opérations, transferts), Livraisons, Audit, Dashboard et Consolidation.
  Chaque écriture métier est une transaction SQLite locale rejouée vers Supabase ; les lectures sont temps réel.
- **Rôles et permissions (RBAC)** : faits. Rôles créés depuis l'application, permissions fines par module, menu
  et pages gouvernés par le rôle, compte superadministrateur livré.
- **Phase 2 — desktop prod** : à faire (CSP Tauri, impression thermique, plugins Rust, auto-update, signature,
  build Windows testé).
- **Phase 3 — pilotage avancé** : exports Excel, rapports périodiques, recherche accentuée.

### Point de vente

Vente au comptoir ou à crédit (F2 recherche, F11 encaisse, F10 vide le panier), livraison optionnelle,
facturation d'une proforma. **Après chaque vente, la sortie papier se choisit** : *Ticket* 80 mm pour
l'imprimante thermique de caisse, ou *Facture A4* pour l'imprimante bureautique — cartouches facture
(n°, date, heure, opérateur de saisie) et client (RC, CC, adresse, contact), code-barres du numéro,
lignes en HT (code, désignation, quantité, prix unitaire, remise en montant, total, TVA, dépôt), cadre
cachet/signature, récapitulatif (payé, reste à payer, avoir / brut HT, remise, net HT, TVA, net à payer),
montant en toutes lettres et conditions de règlement cochées. Le format habituel du poste se règle dans
*Réglages du poste de vente* (il devient le bouton principal) ; l'autre reste à un clic.
La même facture se réédite depuis **Ventes → détail d'un ticket → Facture A4**, avec les montants
d'origine (jamais recalculés) ; une vente annulée ressort barrée d'un bandeau « FACTURE ANNULÉE ».

**L'encaissement ne met pas l'argent en caisse.** Il sort la marchandise du stock, enregistre le
règlement du client et fixe les montants du ticket, qui reste *en attente* ; l'argent demeure au
comptoir, entre les mains du caissier. Il entre dans la caisse désignée à la **validation de journée**
(*Ventes → Valider*), par une recette `VENTE` au journal de caisse par ticket, datée du jour de la
validation — ce qui est versé est donc ce qui a été arrêté et compté. L'indicateur *En attente de
validation* annonce le montant restant à verser, et *Encaissé* se lit sur les ventes : les deux
divergent tant que la journée n'est pas validée, et c'est voulu.

Une vente validée se **remet en attente** (*Ventes → détail d'un ticket → Remettre en attente*, droit
`ventes.valider`) quand une erreur se voit après coup : le ticket redevient corrigible et annulable, et
son versement **ressort de la caisse**, ce qui se lit au journal sous *Réouverture de vente*. Une vente
annulée, elle, ne revient par aucun chemin : sa marchandise est rentrée et son encaissement
contre-passé — on refait le ticket.

### Dépenses

Menu **Dépense** : une dépense s'**engage** d'abord, puis s'**approuve** — et c'est l'approbation qui
fait sortir l'argent de la caisse, par une ligne de journal portant la pièce et sa catégorie, datée du
jour de l'approbation. Tant qu'elle attend, la dépense existe, se lit, se corrige et ne coûte rien.
C'est le symétrique de la vente, dans l'autre sens : là, l'argent entre à la validation ; ici, il sort.

Saisir et approuver sont **deux droits** (`tresorerie.mouvement` et `depenses.valider`), sans quoi
l'attente ne protégerait rien : le caissier engage, le gérant autorise. La pièce garde le nom de qui l'a
engagée et de qui l'a approuvée — une autorisation sans nom n'en est pas une. Le bénéficiaire est
obligatoire à la saisie, et l'écran montre le solde de la caisse avant et après, découvert annoncé.

Une dépense en attente se **corrige** ou se **refuse** (avec motif, conservé au dossier). Une dépense
approuvée se **remet en attente** : son montant rentre alors en caisse, et la reprise se lit au journal
sous *Réouverture de dépense* — une sortie d'argent ne s'efface pas, elle se contre-passe. Une dépense
refusée n'a rien sorti de la caisse : il n'y a rien à y reprendre, et qui change d'avis l'engage de
nouveau. Les indicateurs distinguent ce qui est **sorti** de caisse de ce qui est **engagé sans être
payé** — encore en caisse, mais déjà promis.

À côté, **Trésorerie → Dépense** reste la dépense réglée sur-le-champ : la caisse est débitée à
l'enregistrement, sans approbation à demander. Les deux écrans se renvoient l'un à l'autre, pour qu'on
sache lequel ouvrir.

### Catalogue

Onglets **Articles**, **Familles**, **Dépôts**.

**Import d'un export de catalogue** (`.xls` ou `.xlsx`) : la ligne d'entêtes est repérée dans la feuille
— le nombre de lignes de titre varie d'un export à l'autre — puis chaque colonne est suivie par son nom
(`CODE`, `DESIGNATION`, `P. ACHAT`, `P. VENTE`, `FAMILLE`, et leurs synonymes courants), dans n'importe
quel ordre. Les entêtes répétés en tête de page et les lignes de totaux sont écartés, les familles
inconnues créées, les codes déjà présents **ignorés et non écrasés** (chaque rejet est motivé ligne par
ligne). Sans ligne d'entêtes, l'import est refusé plutôt que décalé.

**Poids unitaire, en tonnes** (champ facultatif de la fiche article) : `0,05` pour un sac de ciment de
50 kg, `2,5` pour une tonne de fer. L'unité est la tonne et non le kilo, parce que c'est celle du camion
et du devis de transport. Renseigné, il fait **apparaître de lui-même** une colonne *Poids* et un
*Poids total* sur les bons d'entrée et les bons de commande — à l'écran, sur le document imprimé et dans
l'export Excel — dès qu'un article pesé entre dans le bon, et les fait disparaître quand il en sort.
Aucune case à cocher : la colonne suit les articles sélectionnés.

Non renseigné, le poids reste `null` et **non zéro** : un article dont on ignore le poids ne pèse pas
rien. C'est cette distinction qui permet d'annoncer « Poids total (articles pesés seulement) » sur un bon
à moitié renseigné, plutôt qu'un tonnage amputé sur lequel on chargerait un camion. Le tonnage n'est
jamais stocké : il se recalcule (quantité × poids) à chaque affichage, et ne peut donc pas divorcer des
quantités du bon. Le document imprimé lit le poids **du jour** et non celui de la commande : c'est le
poids réel du sac qu'on charge qui intéresse le transporteur, là où le code, la désignation et l'unité
restent la photo d'origine du bon.

**Fiche article** (bouton *Détail*, ou clic sur la désignation) : tarifs et marges (vente et VIP), stock
dépôt par dépôt avec coût moyen et valorisation, état du stock face aux seuils (rupture / sous le
minimum / surstock), activité commerciale sur 30 jours, 3 mois ou 12 mois (quantité vendue, chiffre
d'affaires, dernier prix pratiqué, écoulement moyen, couverture du stock) et derniers mouvements.
Le bouton *Imprimer la fiche* en sort un rapport A4 — identification, tarifs, stock par dépôt, ventes
mois par mois, mouvements, code-barres Code 39 de l'article.

### Bons de mouvement (module Stock)

Chaque mouvement enregistré produit une **pièce imprimable** : bon d'entrée (achat ou retour client),
bon de sortie (déstockage ou casse), bon de transfert entre dépôts, fiche d'inventaire, bon de
production. Le bouton *Imprimer le bon* apparaît dans l'écran de saisie juste après la validation, et
le journal des **Mouvements** permet de rééditer n'importe quelle pièce par sa référence. Le bon porte
l'entête (référence, date, opérateur, dépôt — les deux pour un transfert —, fournisseur, motif), les
lignes avec quantité signée, **stock avant et après**, coût unitaire et valeur, le total valorisé
quand les coûts sont renseignés, le code-barres de la référence et deux signatures. Un transfert
génère deux mouvements par article : le bon ne compte la ligne qu'une fois.

Depuis octobre 2026, **une sortie garde le coût moyen du dépôt au moment où elle part** (transfert,
déstockage, casse, production, vente). Sans lui, un bon de casse ne disait pas ce qu'il avait coûté, et
le coût moyen d'aujourd'hui ne le dirait plus jamais exactement. Les pièces écrites avant ce changement
n'ont pas de coût : les historiques retombent alors sur le coût moyen actuel du dépôt, faute de mieux.

### Cumuls : qui calcule quoi

Le stock d'un dépôt et le solde d'une caisse sont **calculés par Postgres**, par application de deltas
tirés des journaux (`mouvements_stock`, `mouvements_tresorerie`), qui sont en ajout seul et donc
toujours exacts. Deux postes hors ligne qui vendent le même article arrivent dans n'importe quel ordre
et donnent le même résultat — alors qu'en envoyant chacun sa valeur absolue, le dernier arrivé écrasait
l'autre et sa vente disparaissait du stock.

Toute ligne de journal portant un `caisse_id` compte dans le solde, quel que soit le mode de paiement :
carte, chèque et virement y entrent comme les espèces. Un poste qui voudrait n'y mettre que le liquide
ne tiendrait pas — le calcul du serveur redescendrait et effacerait la nuance.

Le poste continue de tenir ces valeurs dans sa base locale : l'écran réagit immédiatement et la vente
hors ligne contrôle le disponible. Mais il ne les **envoie** plus (`sansCumulsServeur`), et deux
déclencheurs de garde refusent toute valeur de cumul venue d'un poste — un poste resté sur une ancienne
version ne peut donc pas casser le calcul. La valeur du serveur redescend et remplace la projection locale.

**Les comptes des clients et des fournisseurs suivent la même règle**, avec une difficulté en plus :
ils ne dérivent pas d'un journal unique mais de pièces **dont le statut change** — une vente annulée
doit décrocher ce qu'elle avait accroché. Les déclencheurs réagissent donc à l'INSERT *et* à l'UPDATE,
et appliquent la différence entre l'ancienne et la nouvelle contribution de la pièce.

| Cumul | Ce qui l'alimente |
| --- | --- |
| `clients.cumul_factures` | `ventes.total_ttc`, hors ventes annulées |
| `clients.cumul_reglements` | `reglements_clients.montant`, moins ce qui avait été encaissé au comptoir sur une vente annulée |
| `fournisseurs.cumul_factures` | `commandes_fournisseurs.total_recu_ttc` — la valeur **reçue**, pas la commandée |
| `fournisseurs.cumul_reglements` | `reglements_fournisseurs.montant` |

`solde_initial` reste au poste : c'est une donnée de la fiche, pas un cumul. Le serveur le respecte et
recalcule `solde_actuel = solde_initial + factures − règlements` à chaque mouvement.

Deux outils accompagnent la bascule : `supabase/outils/verifier_cumuls.sql` compare les cumuls stockés
aux journaux et aux pièces (lecture seule), `supabase/outils/reparer_cumuls.sql` les remet d'accord.

### Numérotation des pièces hors ligne

Aucun compteur central n'est possible : un poste doit numéroter une vente sans réseau. Le numéro est
donc tiré au hasard, et sa seule protection est le nombre de tirages possibles — un doublon tombe sur
la contrainte `unique (filiale_id, numero)` du serveur et la pièce est refusée.

Le format est `PREFIXE-POSTE-AAAAMMJJ-XXXXXX`, par exemple `ENT-K7Q-20260922-M3Q2PT`, et porte deux
garde-fous qui se multiplient :

- **le code du poste**, tiré une fois par machine et mémorisé dans son stockage local (visible dans
  Point de vente → Changer) : deux postes ne tirent jamais dans le même espace de numéros ;
- **un suffixe de 6 caractères** au lieu de 4, soit 32⁶ ≈ 1,07 milliard de tirages par préfixe, par
  poste et par jour, contre 32⁴ ≈ 1 million auparavant.

À 100 pièces par jour et par caisse (300 jours ouvrés), le risque qu'un numéro soit tiré deux fois
passe ainsi d'environ **76 % par an** à **0,14 %** ; à 200 pièces par jour, de 99,7 % à 0,55 %. Et
deux postes qui tireraient par malchance le même code (3 caractères, moins de 0,02 % de risque à
quatre postes) retombent simplement sur le suffixe à 6 caractères, sans rien casser.

Les ventes prennent le code de leur caisse comme préfixe (`C01-K7Q-…`) ; toutes
les autres pièces prennent leur nature (`ENT`, `SOR`, `INV`, `BC`, `REG`, `VER`…). Les codes de tiers
(`CLI-`, `FOU-`, `EMP-`) passent de 5 à 6 caractères.

Les numéros déjà émis restent valides : rien ne relit leur format, et la colonne est en `text`.

### Quand le serveur refuse les écritures

Deux refus très différents, deux réponses :

**Refus réparable** — colonne absente parce qu'une migration n'a pas été appliquée, serveur
indisponible, réseau coupé. Rejouer finira par marcher, donc PowerSync rejoue. Rien n'est perdu, mais
rien ne remonte non plus, et la file se bloque **entièrement**, pas seulement l'opération fautive.

**Refus définitif** — numéro en doublon, ligne liée absente, champ obligatoire vide, règle de
sécurité (classes Postgres `22` et `23`, et `42501`). Rejouer ne corrigera jamais rien. L'écriture est
alors **mise de côté** dans une table locale `echecs_envoi`, avec son contenu, le message du serveur et
une explication en clair : la file repart, rien n'est perdu, et un gérant décide — *Réessayer* (après
correction côté serveur) ou *Abandonner*. Avant, elle était abandonnée en silence, avec une seule
trace dans la console du navigateur que personne ne lit.

Le bandeau de synchronisation couvre donc : *Hors ligne* (normal, le poste travaille et accumule),
*Synchronisé*, ***Envoi bloqué · N en attente*** (connecté, mais le serveur refuse tout) et
***N écriture(s) mise(s) de côté***, **cliquable** — elle ouvre la liste, le motif, les données et les
deux décisions. Changer de filiale sur ce poste reste refusé tant qu'une écriture attend une décision :
remplacer la base locale les effacerait.

Un détail à connaître pour qui touche à cet écran : PowerSync ne notifie pas les changements d'une
table **locale** (vérifié sur `@powersync/web` 2.3.1), donc un `useQuery` ne se rafraîchirait jamais.
Le dépôt prévient les écrans lui-même, et `useEchecsEnvoi` s'y abonne.

### Ce que le poste télécharge, et ce qu'il laisse au serveur

Chaque poste recevait toute l'activité depuis l'ouverture, pour toujours. Deux corrections, dans
`supabase/sync-streams.yaml` :

**`audit_log` n'est plus synchronisé.** C'est un journal de surveillance écrit par Postgres, qui
recopie la ligne entière à chaque écriture métier — il pesait donc à lui seul une bonne part de la
base locale, pour un écran consulté une fois par mois. La page Audit l'interroge maintenant
directement sur le serveur (`useJournalAudit`) : c'est le seul écran de l'application qui exige le
réseau, et il le dit clairement quand il ne l'a pas. Un journal de surveillance n'a de toute façon
rien à faire sur la machine qu'il surveille.

**L'activité est bornée à douze mois.** Une règle de synchronisation ne peut pas comparer une date à
« il y a douze mois » : elle doit être déterministe (pas de `now()`), et un paramètre envoyé par le
poste ne supporte que l'**égalité** — ni `>=`, ni fonction autour. Une ligne ne peut donc pas quitter
un flux en vieillissant toute seule.

C'est le serveur qui marque les lignes, et le flux se contente d'un `dans_fenetre = true`, qui est
une égalité ([méthode documentée par PowerSync](https://docs.powersync.com/sync/advanced/sync-data-by-time)).
`rafraichir_fenetre_historique()` (migration `20260924000000`) tourne une fois par jour via pg_cron
et n'écrit **que les lignes qui changent d'état** : une poignée par jour, pas une réécriture générale
qui ferait tout retélécharger aux postes. Seul le serveur la lance (migration `20261228200000`) :
pg_cron tourne sous `postgres`, son propriétaire ; ni la clé anon ni un compte connecté ne
l'atteignent plus. La synchronisation ordinaire n'en dépend pas : une ligne neuve naît avec
`dans_fenetre = true`, et PowerSync porte aux postes chaque création, modification ou suppression
dès qu'elle est écrite sur le serveur.

Ce qui **n'est pas** borné : le référentiel (il ne grossit pas avec le temps) et tout ce qui n'est pas
soldé — vente non soldée, commande fournisseur ouverte, livraison à faire, transfert en transit
restent sur le poste quel que soit leur âge. Sans cela, la borne ferait disparaître la pièce en
laissant la créance au compte du client. Les écrans qui listent un historique le disent
(`NoteHistorique`).

La bascule de fenêtre n'est pas un événement métier : `audit_trigger()` ignore une mise à jour qui ne
touche que `dans_fenetre`, sinon le ménage quotidien remplirait le journal de surveillance.

Deux migrations sont nécessaires avant de déployer le YAML : `20260923000000_horodater_lignes_vente`
(c'était la seule table d'activité sans date, et la plus volumineuse — donc la seule impossible à
borner) et `20260924000000_fenetre_historique`. Tant qu'elles ne sont pas passées, le YAML référence
une colonne absente et le dashboard le refusera. L'application, elle, se déploie quand on veut : elle
ne demande rien au serveur sur ce point.

### Le poste et le serveur parlent-ils des mêmes données ?

Le poste écrit dans sa base locale selon le schéma qu'il connaît. Si le serveur n'a pas la même idée
— une migration pas encore appliquée, une colonne renommée — l'écriture part, se fait refuser, et la
file se bloque : l'application a l'air de fonctionner et plus rien ne remonte. C'est exactement ce
qui s'est produit avec `remise_percent`.

Au démarrage, une fois connecté, le poste vérifie les deux côtés :

**Les colonnes**, sondées sur Supabase. Le document OpenAPI de PostgREST aurait tout dit d'un coup,
mais Supabase le réserve à la clé `service_role`, que l'application n'a pas et ne doit pas avoir
(vérifié : `Only the service_role API key can be used for this endpoint`). On demande donc à chaque
table les colonnes qu'on attend d'elle, **sans résultat** (`head`, `limit=0`) : PostgREST valide la
liste avant d'exécuter quoi que ce soit et refuse en nommant ce qui manque — `42703` pour une colonne,
`PGRST205` pour une table. Vingt-neuf requêtes sans corps, une fois par session.

**Les flux**, lus dans l'état de synchronisation PowerSync, qui les porte déjà (`status.syncStreams`) :
si le YAML déployé ne sert pas `referentiel` ou `activite`, le poste travaille sur des données
incomplètes sans le savoir. La comparaison n'a lieu qu'après la première synchronisation, sinon la
liste est vide et tout paraîtrait manquant.

Un désaccord s'affiche en bandeau, nommément (« `mouvements_stock` n'a pas la colonne
`remise_percent` sur le serveur »), avec la cause probable et ce qu'il adviendra des écritures
concernées — refusées, puis mises de côté sur le poste. Rien n'est bloqué : le poste doit pouvoir
continuer à vendre. Hors ligne, aucune sonde n'est tentée et le dernier désaccord connu **reste
affiché** : ce n'est pas le réseau qui l'a créé.

### L'heure du poste

Toutes les dates de l'application viennent de `new Date()` sur la machine : le poste doit pouvoir
vendre sans réseau. Une machine à l'heure fausse produit donc des tickets, des mouvements de stock et
une journée de caisse horodatés faux — et rien ne les refuse, ils s'intercalent simplement au mauvais
endroit dans l'histoire.

L'écart est mesuré sur le **jeton** que Supabase signe : son champ `iat` porte l'heure du serveur, et
un jeton arrive à chaque connexion et à chaque renouvellement (environ toutes les heures). Aucun appel
supplémentaire. L'en-tête `Date` des réponses REST aurait été plus direct, mais il n'est **pas lisible
depuis un navigateur** : il n'est pas dans la liste blanche CORS et Supabase ne l'expose pas
(`access-control-expose-headers` ne le contient pas — vérifié sur le projet). Le jeton, lui, est dans
le corps de la réponse.

| Écart | Ce qui se passe |
| --- | --- |
| < 2 min | rien : l'écart ne change rien de lisible sur une pièce |
| ≥ 2 min | bandeau d'avertissement sur tous les écrans, avec le sens, l'ampleur et le geste à faire |
| ≥ 15 min | **la caisse ne s'ouvre pas** : le point de vente affiche le motif au lieu du ticket |

La mesure est conservée sur la machine : une horloge fausse le reste après extinction, et un poste
hors ligne doit continuer d'être averti. Le bouton « J'ai réglé l'horloge » efface la mesure et rouvre
la caisse — mais le prochain jeton tranche, et referme en quelques secondes si l'heure est toujours
fausse. Les autres écrans restent utilisables même au-delà du seuil : ils horodatent faux eux aussi,
le bandeau le dit, mais bloquer tout le poste ferait plus de dégâts que la dérive.

### Remise globale et export Excel

Une remise de fournisseur se négocie **sur le bon entier et en francs** (« je vous fais 15 000 sur le
tout »), jamais article par article ni en pourcentage. L'**entrée en stock** et le **bon de commande**
la saisissent donc ainsi, et la répartissent **au prorata de la valeur des lignes** — la même règle que
pour une vente (`repartirRemiseGlobale`, le reste d'arrondi allant à la ligne la plus lourde, là où un
franc se voit le moins). Les lignes n'ont pas de remise à elles : la part qui leur revient s'affiche,
elle ne se saisit pas.

Chaque ligne conserve sa part en francs (`remise_montant`), et son montant en est net : le net du bon
est donc la somme de ses lignes, sans rien reconstituer. C'est aussi ce qui permet de **réceptionner
partiellement** sans fausser le coût — la part se proratise à la quantité reçue, là où un pourcentage
de pièce devait être rappliqué à chaque réception. Sur une entrée, le stock est valorisé à ce coût net
(c'est lui qui alimente le coût moyen pondéré) ; à la réception d'un bon de commande, la marchandise
entre au coût net de la remise, TVA comprise.

Les bons enregistrés **avant** ce changement portaient des pourcentages — un sur la pièce, un par
ligne. Ils continuent de se calculer et de s'imprimer comme à leur création : le code lit les deux
modèles et n'écrit plus que les francs (`totauxCommande`). Un relevé fournisseur qui changerait de
total après une mise à jour ne serait plus un relevé.

Les deux écrans exportent les lignes saisies en **classeur Excel** (`.xlsx`). Sous Tauri, la boîte
d'enregistrement du système choisit l'emplacement (plugins `dialog` et `fs`) : les téléchargements du
navigateur ne fonctionnent pas dans la WebView. Hors Tauri, l'export retombe sur un téléchargement
classique.

### Entrées en stock

Une entrée d'achat porte son **fournisseur** (colonne `mouvements_stock.fournisseur_id`) : le journal
des mouvements l'affiche et se filtre par fournisseur. Le champ est facultatif et disparaît sur un
retour client, qui ne vient d'aucun fournisseur. **Il n'engage aucune dette** : une dette fournisseur
naît d'un bon de commande réceptionné (module Fournisseurs), pas d'une entrée libre.

### Transfert de stock entre filiales (module Stock)

La marchandise voyage : la filiale expéditrice sort du dépôt de départ **dès l'envoi**, le bon part
« en transit », et la filiale destinataire fait entrer la marchandise dans le dépôt de son choix
**à l'arrivée**. Entre les deux, les quantités ne sont dans aucun dépôt — c'est le bon qui en répond.
L'expéditeur peut annuler tant que rien n'est arrivé : la marchandise rentre au dépôt de départ, le
motif d'origine est conservé. Pièce `transferts_stock` + `lignes_transfert_stock`, visible des deux
côtés (RLS et flux de synchronisation des deux filiales), comme le transfert d'espèces du module
Trésorerie.

Ce n'est pas un transfert entre dépôts en deux écritures, et pas seulement parce que le camion met un
jour : un poste ne synchronise que le stock de ses filiales, et la RLS lui refuserait d'écrire dans
celui d'une autre.

Les catalogues étant propres à chaque filiale (`articles` est unique par `(filiale_id, code)`), la
ligne du bon emporte le **code**, la désignation, l'unité, le coût moyen du dépôt de départ et le prix
de vente de l'expéditeur. À la réception, la filiale retrouve l'article par son code ; un article
qu'elle ne connaît pas encore est **créé** (prix de vente de l'expéditeur comme amorce) plutôt que de
refuser une marchandise déjà posée dans la cour — l'écran annonce nommément les créations à vérifier.

Le **bon de transfert A4** s'imprime à tout moment depuis l'historique : numéro et code-barres,
expéditeur et destinataire avec leurs dépôts, transporteur, motif, lignes valorisées, total, un
cachet par filiale et l'opérateur de saisie. L'historique se filtre (période, sens, filiale, statut)
et s'exporte en Excel.

### Production (module Stock)

Une production consomme des matières premières (sortie `SORTIE_PRODUCTION` au coût moyen du dépôt) et
fait entrer les articles produits (`ENTREE_PRODUCTION`) au **coût de revient** : coût total des matières
réparti au prorata de la valeur (prix d'achat de référence) ou des quantités, les pertes étant
supportées par les unités bonnes. Pièce `productions` + `lignes_production` (MATIERE / PRODUIT :
prévu, produit, pertes, coût), tout ou rien. Sections du module Stock = routes `/stock/<section>`
(sous-menu de la barre latérale).

### Fournisseurs

Sections (routes `/fournisseurs/<section>`, sous-menu latéral) : **Répertoire** (situation des comptes,
balance générale imprimable), **Nouveau fournisseur** (fiche à onglets : identification et contact,
conditions de règlement et de commande, banque, notes), **Compte fournisseur** (relevé : solde initial,
débits = factures/réceptions, crédits = règlements, solde cumulé ; imprimable), **Historique des
règlements** (filtres, totaux par mode, imprimable), **Bons de commande** (création avec remise/TVA,
bon imprimable, réception partielle ou totale au prix de commande → stock + dette, annulation tant que
rien n'est reçu) et **Relance fournisseur** (e-mail composé à partir des commandes en attente et de
l'avoir éventuel, ouvert dans la messagerie du poste via le plugin Tauri `opener`).
Les documents A4 passent par `DocumentImprimable` (aperçu plein écran, seule la zone d'impression sort).

**Reprise d'un répertoire existant** : *Répertoire → Importer des fournisseurs*, mêmes règles que pour
les clients (voir plus haut) — consignes avant le choix du fichier, modèle téléchargeable, aucune fiche
existante écrasée, tout en une seule transaction. Une différence, et c'est le piège de cet écran : le
solde d'ouverture positif est ce que **la maison doit** au fournisseur, le négatif une avance déjà
versée chez lui. Les entêtes du compte fournisseur sont reconnus en plus de ceux des clients
(« DETTE », « À PAYER »), ainsi que l'interlocuteur, la banque et le compte bancaire.

Le mécanisme est partagé par les deux répertoires (`core/commun/importTiers`) : chaque module ne
déclare que ses noms de colonnes admis et la forme de sa fiche.

### Facture d'achat fournisseur

Toute pièce fournisseur qui a reçu de la marchandise produit une **facture d'achat** A4 : n° de pièce
et code-barres, date et heure, opérateur, dépôt, nature (achat direct ou réception sur bon de
commande), cartouche fournisseur (RC, CC, adresse, contact), lignes avec prix unitaire HT et total HT,
cachet / signature, bloc des totaux (brut HT, remise, net HT, TVA, net à payer), **net à payer en
toutes lettres** — c'est lui qui fait foi en cas de rature — et conditions de règlement à cocher
(espèce, chèque, virement), comptant ou crédit étant déjà connu du compte fournisseur.

Elle ne facture que ce qui est **reçu**, jamais ce qui est commandé : c'est la marchandise entrée en
stock qui fait naître la dette, et une commande livrée à moitié ne se paie pas en entier — le document
le dit alors en toutes lettres (« réception partielle »). Un achat direct est reçu d'un bloc, les deux
quantités se confondent.

Elle s'imprime aussitôt après la saisie d'un achat, et se réédite depuis la fiche du fournisseur ou
depuis **Bons de commande** (un bon non réceptionné n'a encore que son bon ; dès la première
réception, les deux documents sont proposés).

### Clients

Sections (routes `/clients/<section>`, sous-menu latéral) : **Répertoire** (situation des comptes : solde
initial, facture, règlement, solde, disponibilité, plafond ; totaux ; tableau imprimable), **Nouveau
client** (fiche : groupe, civilité, n° compte, RC/CC, solde d'ouverture *dû* ou *avance* avec date d'effet,
remise appliquée d'office aux tickets, plafond, période de règlement, prises min/max), **Proforma à
facture** (devis sans stock ni caisse, imprimable, **facturé au point de vente** : le ticket est chargé
avec client et remise, la vente passe la proforma FACTUREE dans la même transaction), **Compte client**
(relevé : facture / règlement / disponibilité / solde cumulé, imprimable), **Historique des versements**
(*bon payé* = règlement d'une vente, *avance payée* = acompte ; lettrage FIFO apport / utilisé /
disponibilité par client ; reçu et historique imprimables) et **Relance clients** (débiteurs, e-mail
composé à partir des factures impayées et du retard selon la période de règlement).

**Reprise d'un répertoire existant** : *Répertoire → Importer des clients* lit un classeur Excel ou CSV,
**soldes d'ouverture compris** — c'est ce qu'on fait le jour où la maison passe à QuincaPro, plutôt que
de ressaisir cent fiches et autant d'occasions de se tromper d'un chiffre sur une créance. Les consignes
s'affichent **avant** le choix du fichier, et un modèle déjà rempli se télécharge d'ici.

Une ligne d'entêtes, puis un client par ligne : seule la colonne **Nom** (ou *Raison sociale*, *Client*)
est obligatoire, l'ordre des colonnes est libre, et les titres au-dessus comme les totaux en dessous sont
écartés d'eux-mêmes. Le **solde** est positif quand le client doit, négatif quand il a versé une avance ;
« 150 000 », « 150000 F » et « 150.000 » sont lus pareil, et la **date d'arrêté** se donne en jj/mm/aaaa
ou en vraie date Excel — ce qui n'est pas lisible reste vide plutôt que deviné, une date fausse
déplacerait une créance d'un exercice à l'autre.

Un client **déjà au répertoire n'est jamais écrasé** : le rapprochement se fait sur le code quand le
fichier en porte un, sur le nom sinon (casse et accents indifférents). Relancer le même fichier deux fois
n'ajoute rien et ne double aucune créance. Les lignes écartées sont listées une à une avec leur raison,
et tout passe dans une seule transaction — cent fiches à moitié reprises seraient pires que pas de
reprise du tout.

### Employés

Sections (routes `/employes/<section>`, sous-menu latéral) : **Effectif** (liste, fiche, liste imprimable),
**Nouveau employé** (matricule auto `EMP-XXXXX`, identité, sexe, téléphone, fonction, dates, type de
contrat, salaire de base ou taux journalier, statut, **photo** réduite à 320 px et **contrat joint**
PDF/image ≤ 1 Mo — stockés en base sous forme de data URL pour rester disponibles hors ligne),
**Pointage** (présent / absent / justifié par jour, un seul pointage par employé et par jour, « tous
présents », feuille de présence du mois), **Paie / salaire** (génération du mois depuis les pointages :
1/26 du salaire retenu par absence non justifiée, journaliers payés aux jours présents ; primes et
retenues ; **avances sur salaire** sorties de caisse et retenues sur la paie ; paiement individuel ou
groupé en caisse, catégorie SALAIRE ; une paie payée n'est plus recalculée) et **Paiement de salaire**
(fiche d'émargement sans / avec montants, bulletins de paie).

### Trésorerie

Sections (routes `/tresorerie/<section>`, sous-menu latéral) :

- **Liste des caisses** : tableau dense d'**état des caisses** — une ligne par caisse (code, libellé,
  responsable, solde d'ouverture, entrées, sorties, solde de clôture, solde du jour) et le total en bas.
  Filtres : recherche (code, libellé, responsable), caisses retenues (actives, fermées, mouvementées
  sur la période, soldes négatifs) et période. **Imprimer / PDF** sort l'état A4 du périmètre retenu
  (périmètre écrit en clair, total, double signature) ; **Exporter Excel** le même périmètre. Création,
  modification et désactivation depuis la ligne (une caisse non vide ne se désactive pas).

  Le **solde d'ouverture** se déduit du solde actuel en remontant les mouvements : sur une période
  passée, les mouvements postérieurs comptent pour l'ouverture mais pas dans les totaux de la période,
  et le solde du jour diffère alors de la clôture — l'écart est l'information.

  Cliquer une ligne ouvre en dessous le **journal de cette caisse** : solde d'ouverture, recettes,
  dépenses, solde de clôture et solde actuel, journal chronologique avec solde courant après chaque
  opération, **imprimable** (A4, période, soldes, totaux, double signature) et **exportable en Excel**.
- **Versement** : encaissement au guichet. Si le remettant est un client en compte, le versement passe
  par son compte (créance et cumuls mis à jour, comme dans le module Clients) ; sinon c'est une recette
  de caisse `VERSEMENT`. Reçu imprimé aussitôt.
- **Retrait** : sortie d'espèces au profit d'un bénéficiaire nommé (`RETRAIT`). Au-delà du solde, une
  confirmation prévient que la caisse passera en négatif.
- **Entrée en caisse** : apport, remboursement ou autre recette, avec déposant et pièce justificative.
- **Transfert inter caisse** : entre deux caisses de la filiale, une sortie et une entrée portant la
  même référence.
- **Transfert inter filiale** : les fonds sortent de la caisse de départ dès l'envoi et le transfert
  reste **en transit** ; la filiale destinataire l'**encaisse** à l'arrivée dans la caisse de son choix.
  L'expéditeur peut l'**annuler** tant qu'il n'est pas arrivé (la caisse source est recréditée, le motif
  d'origine est conservé). La ligne est visible des deux côtés (`transferts_filiales`).
- **Dépense** : catégories de dépense, bénéficiaire, référence, pièce de dépense imprimable.

Le **reçu de caisse** (versement, retrait, entrée, dépense) reprend le modèle du reçu QCF : cartouche du
tiers, date, code reçu, montant encadré en FCFA, désignation, observation, double signature et opérateur.
Il ajoute le **montant en toutes lettres** (ce qui fait foi en cas de rature) et un **code-barres Code 39**
de la pièce, dessiné en SVG sans police ni bibliothèque.

### Historiques

Menu **Historiques** (routes `/historiques/<section>`, sous-menu latéral) : les pièces déjà passées,
réunies au même endroit. Sept sections — ventes, commandes fournisseurs, entrées en stock (achat),
transferts inter-dépôt, productions, déstockages et casses, inventaires — qui répondent toutes de la
même façon : une liste de **pièces** (pas de lignes), filtrée par période, par dépôt là où il veut dire
quelque chose et par recherche libre, avec le total en bas, **imprimable en A4** et **exportable en
Excel** — et d'où l'on rouvre la pièce d'origine pour la rééditer.

Les quatre sections tirées du journal des mouvements regroupent les lignes par **référence** : un bon
d'entrée de deux cents articles fait une ligne de liste, pas deux cents. Le regroupement se fait en
SQL. Un transfert ne retient que sa sortie — son entrée porte la même référence et doublerait le bon.

Rien n'est dupliqué : les écrans de saisie restent dans leurs modules, et l'historique rouvre leurs
pièces (ticket de vente, bon de commande ou facture d'achat, bon de stock, fiche de production).

### Tableau de bord (Dashboard et Consolidation)

Le **même** tableau de bord pour deux lecteurs : un gérant le lit sur sa filiale
(`/`), un directeur sur le groupe entier (`/consolidation`). Mêmes calculs, même
disposition, même code — deux tableaux de bord qui se ressemblent finiraient par ne
plus dire la même chose du même chiffre.

Une période commande tout l'écran (aujourd'hui · 7 jours · ce mois · 12 mois) ;
chaque tuile et chaque graphique parlent de la même tranche de temps, et les
évolutions se comparent à la **période précédente de même durée** (un mois entamé au
15 se compare aux quinze jours d'avant, pas au mois entier).

**Huit chiffres**, dans l'ordre des questions d'un patron de quincaillerie : chiffre
d'affaires TTC · marge commerciale · résultat estimé · trésorerie, puis créances
clients · dettes fournisseurs · valeur du stock · bons de livraison en attente.
Chacun porte ce qui l'explique : nombre de ventes et panier moyen, taux de marge et
coût d'achat, part dormante du stock, livraisons en retard. Un bandeau rassemble ce
qui réclame une décision aujourd'hui (ruptures, retards, impayés anciens, trésorerie
négative, dépenses qui dépassent la marge).

**Un raccourci par carte.** Un tableau de bord répond à « combien » et s'arrête là : pour savoir
*lesquels*, il fallait rouvrir le menu, trouver le module puis l'onglet. Chaque tuile et chaque carte
porte désormais un lien **orange** — la couleur d'action de la maison — vers l'écran qui détaille son
chiffre : les créances vers la relance clients, les dettes vers la relance fournisseurs, le stock vers
le suivi de stock, le chiffre d'affaires vers les ventes.

Ces raccourcis **ne s'affichent que s'ils mènent quelque part** : en vue groupe, les modules n'ont pas
de filiale sur laquelle travailler (`/clients` y répond « Sélectionnez une filiale »), et un raccourci
qui ouvre une page vide fait perdre le clic qu'il promettait de gagner. Un e2e garde cette règle.

**Qui doit quoi** : deux cartes jumelles nomment les comptes qui font les deux totaux — *Qui nous doit
le plus* et *À qui nous devons le plus*, soldes ouverts par ordre décroissant. Elles lisent la même
colonne et les mêmes filtres que les tuiles correspondantes (`solde_actuel > 0` et fiche active), pour
que la somme des lignes retombe sur le total affiché au-dessus. La queue de liste n'est pas repliée en
« Autres » : ces lignes se cliquent, et « Autres » ne désigne personne.

**Le graphe d'activité d'un compte** : cliquer une ligne déplie ses douze derniers mois — ce qui lui a
été facturé contre ce qui a été réglé. C'est la question que pose tout gros solde : *depuis quand, et
est-ce qu'il paie ?* Un client qui doit deux millions parce qu'il achète deux millions par mois et
règle chaque mois n'est pas le dossier de celui qui doit autant sans avoir rien versé depuis six mois ;
une phrase sous le dessin le dit en clair (« Rien de réglé depuis 4 mois »).

Les deux séries sont **côte à côte et jamais empilées** : l'histogramme du chiffre d'affaires empile le
coût et la marge parce que leur somme *est* le chiffre d'affaires, alors qu'additionner le facturé et le
réglé n'aurait aucun sens. C'est l'écart entre les deux barres qui se lit. Les mois sans mouvement
gardent leur place — un trou de six mois dans les règlements est précisément ce qu'on vient voir.
Côté fournisseur, le facturé est le **reçu** daté de la réception : une dette naît quand la marchandise
arrive, pas quand on la commande. Depuis la consolidation, « Ouvrir son compte » bascule d'abord le
périmètre sur la filiale du compte.

| Grandeur | Comment elle se calcule |
| --- | --- |
| **Marge commerciale** | CA hors taxes − coût d'achat de la marchandise sortie. Le coût vient du **journal des mouvements** : chaque `SORTIE_VENTE` garde le coût moyen que portait le dépôt **au moment de la vente** (voir « Entrées en stock »). Les pièces antérieures à cette règle retombent sur le coût moyen actuel. Un retour client se retranche. |
| **Résultat estimé** | Marge − dépenses d'exploitation passées en caisse (transport, loyer, salaires, fournitures, électricité, entretien, repas, autres). Ni les règlements fournisseurs — déjà dans le coût d'achat — ni les transferts, versements et retraits, qui ne sont pas des charges. **Estimé** : il ne voit pas une charge réglée autrement, ni un amortissement. |
| **États du stock** | Un article, un seul état, par ordre d'urgence : **rupture** (quantité nulle) → **dormant** (en stock, sans mouvement depuis 90 jours) → **sous le minimum** → **actif**. Un article dormant *et* sous son minimum reste dormant : le recommander serait l'erreur. |
| **Ancienneté des impayés** | Sur les **factures** (ventes dont il reste à payer), seules à porter une date : 0-30 / 31-60 / 61-90 / plus de 90 jours. Le total peut différer du solde des comptes clients, qui comprend aussi les reports d'ouverture — l'écart est affiché, pas masqué. |

**Quatre graphiques**, en HTML et CSS, sans dépendance :

- **chiffre d'affaires et marge** — une barre par jour (ou par mois sur douze mois),
  coupée en deux : le coût d'achat en bas, la marge en haut. La hauteur donne
  l'activité, la part haute le gain. Une journée vendue à perte descend sous la ligne
  de zéro ; un repli « Voir les données » donne le tableau chiffré ;
- **état du stock** — deux barres, par valeur et par nombre d'articles. Deux, parce
  qu'une seule mentirait : une rupture ne vaut rien et n'apparaîtrait jamais sur une
  barre valorisée, alors que c'est l'état le plus urgent ;
- **chiffre d'affaires par famille** et **qui achète** — barres horizontales, une
  seule couleur, la queue repliée dans « Autres » ;
- **ancienneté des impayés** — quatre colonnes, un seul bleu qui fonce avec l'âge :
  les tranches sont ordonnées, pas distinctes.

Les couleurs ne sont pas choisies à l'œil : chaque jeu a passé un contrôle de
lisibilité (bande de clarté, saturation, écart entre voisines sous daltonisme,
contraste sur fond blanc) — voir `features/pilotage/graphismes.ts`. Tout graphique
répond au survol **et au clavier**, et aucune valeur n'est accessible au seul survol.

La vue groupe ajoute la comparaison des filiales entre elles et le détail ligne à
ligne (d'où l'on ouvre une filiale). Les deux vues s'impriment en A4 — chiffres
seulement, pas de graphiques : sur du papier noir et blanc, une barre orange et une
barre bleue se ressemblent — et la vue groupe s'exporte en Excel.

### Rôles et permissions (module Paramètres)

Menu **Paramètres** (routes `/parametres/<section>`) : *Établissements*, *Rôles & permissions* et
*Utilisateurs* — dans l'ordre où l'on s'en sert : on ouvre un établissement, on y définit des rôles,
on y crée des comptes. Tout le monde lit la liste des établissements, fermés compris ; seul le
superadministrateur en ouvre, modifie, ferme ou rouvre un (voir « Mise en place du backend », étape 4).

Deux notions cohabitent, et il faut les garder distinctes.

| | Ce que c'est | Qui la porte | Qui l'applique |
| --- | --- | --- | --- |
| **Portée des données** (`utilisateurs.profil`) | ce que le poste reçoit | le rôle, recopiée sur la fiche par déclencheur | sync rules (`acces_filiales`) et RLS |
| **Permissions** | ce qu'on peut faire dans ce périmètre | le rôle, une ligne par permission | l'application, et la RLS pour les deux permissions de paramétrage |

Un rôle se crée depuis l'écran (nom, description, portée, établissement), ses permissions se cochent
module par module, et il s'affecte à un compte.

**Un rôle sert dans toute la maison, ou dans un seul établissement** — la maison mère ou une filiale
(`roles.filiale_id`, migration `20261227000000`). Le second n'est proposé qu'aux comptes de cet
établissement, et le serveur refuse de le donner ailleurs. Son code porte celui de l'établissement
(`role_bke_chef_de_comptoir`) : deux filiales peuvent avoir chacune leur « Chef de comptoir ». Un rôle
qui voit toutes les filiales n'appartient à aucune ; les rôles livrés servent partout. Dans les
fenêtres de compte, l'établissement se choisit **avant** le rôle, puisque c'est lui qui décide des
rôles proposés. **Le menu ne montre que ce que le rôle ouvre** ; une URL tapée
à la main est refusée avec son motif.

**Quand le rôle manque, l'application ne se ferme pas.** Les rôles arrivent par la synchronisation :
un poste neuf, ou des règles de synchronisation pas encore redéployées, les voient arriver avec un
peu de retard. Dans cet intervalle le poste retombe sur les permissions du **profil** — exactement ce
que la migration a donné aux comptes existants — et un bandeau dit laquelle des deux situations c'est :
les rôles ne sont pas encore arrivés (et où regarder : PowerSync → Sync Streams → Deploy), ou aucun
rôle n'a été affecté à ce compte. Le secours fait travailler, il ne fait pas administrer : il n'accorde
jamais `parametres.roles`, et jamais les droits du superadministrateur. Le serveur reste de toute
façon la seule barrière réelle.

Cinq rôles sont livrés avec l'application (migration `20260927000000`) : superadministrateur
(toutes les permissions, par nature — on ne peut rien lui retirer), directeur général (tout sauf la
définition des rôles), gérant de filiale (toute l'exploitation, rien des paramètres), caissier,
magasinier. Leur code, leur portée et leur nature sont figés ; leur nom, leur description et leurs
permissions, non. Les comptes qui existaient avant la migration reçoivent le rôle correspondant à
leur profil.

Le catalogue des permissions vit dans `apps/desktop/src/core/parametres/permissions.ts`, **pas** dans
un CHECK Postgres : ajouter une permission ne demande pas de migration. Le serveur ne vérifie que la
forme (`module.action`) ; un code qu'une version plus ancienne de l'application ne connaît pas est
simplement ignoré par elle. Les jeux de permissions des rôles livrés sont en revanche écrits aux deux
endroits (`ROLES_SYSTEME` et la migration), comme les énumérations et leurs CHECK — un test unitaire
vérifie la cohérence du côté application.

Garde-fous côté serveur, qui ne dépendent pas de l'interface : un rôle livré ne se supprime pas, un
rôle encore porté non plus, le superadministrateur ne se désactive pas et ne reçoit aucune ligne de
permission, et **il doit rester au moins un superadministrateur actif** (déclencheur de contrainte
différé : un échange de rôles entre deux comptes dans la même transaction passe, la suppression du
dernier non). Écrire sur `roles` / `roles_permissions` demande la permission `parametres.roles`,
vérifiée par la RLS via `a_permission()`. Depuis la migration `20261227000000` : **le rôle
superadministrateur ne se donne et ne se retire que par un superadministrateur** (le directeur général,
qui administre les comptes, pouvait se le donner) ; un rôle ne se rattache pas à un établissement tant
que des comptes d'ailleurs le portent ; seul le superadministrateur crée des comptes. Depuis la
migration `20261227100000` : seul le superadministrateur crée un établissement, et seul lui écrit
dans `filiales` (la RLS l'ouvrait à tout compte de direction ; aucun écran ne s'en servait). Depuis la
migration `20261227200000` : seul lui le modifie, le ferme ou le rouvre, et un établissement ne se
ferme pas tant qu'un compte actif y travaille, qu'un transfert est en route, ou qu'il est le dernier
ouvert. Depuis la migration `20261228000000` : **le compte d'un superadministrateur ne se modifie que
par un superadministrateur actif** (adresse, nom, état, rôle, « mot de passe à changer »), et son
empreinte hors ligne ne s'écrit que depuis sa propre session. Le directeur général, qui administre les
comptes, pouvait par l'API en changer l'adresse, le désactiver dès qu'il y en avait un second, ou y
poser une empreinte de son choix pour ouvrir son poste hors ligne. L'écran ne lui tend plus aucun
geste sur ce compte. Depuis la migration `20261228100000` : **un compte désactivé ne peut plus rien
par l'API** — il ne lit plus que sa fiche (et la configuration ouverte à tous : établissements,
rôles, paramètres) ; chacune de ses écritures est refusée avec le code `28000`, que le poste ne
met pas de côté : sa file attend un compte actif. Un directeur désactivé pouvait se réactiver
lui-même, et tout compte désactivé gardait la lecture et l'écriture de sa filiale. **L'empreinte
hors ligne d'un compte, quel qu'il soit, ne s'écrit que depuis sa propre session** : un gérant qui
administre les comptes pouvait poser celle d'une collègue, puis ouvrir son poste hors ligne sous
son nom. Écrite par un autre, elle est ignorée sans erreur — sur un poste partagé, l'empreinte de
qui vient de se connecter peut partir avec le jeton du suivant, et un refus bloquerait la file.
Depuis la migration `20261228200000` : **les fonctions internes du serveur ne sont plus des routes
de l'API** (`rafraichir_fenetre_historique`, `recalculer_acces_filiales`, `appliquer_cumul_client`
et `_fournisseur`). Avec la seule clé anon, `rafraichir_fenetre_historique(0)` retirait de tous les
postes l'historique soldé jusqu'au passage quotidien suivant. pg_cron et les déclencheurs (ventes,
règlements, commandes, comptes, établissements), qui les appellent avec les droits du propriétaire,
n'en sont pas gênés ; la migration le vérifie, et s'arrête sans rien changer sinon.
Depuis la migration `20261228300000` : **les refus des déclencheurs portent un code** (fiche
utilisateur, rôles, permissions, dernier superadministrateur). Sans code, Postgres lève `P0001`, que
le poste rejouait sans fin : une modification de rôle refusée bloquait toute sa file d'envoi, ventes
comprises. Elle est désormais mise de côté avec son motif, et la file repart. Les messages n'ont pas
changé ; les fonctions appelées en direct (`creer_compte`, établissements) gardent `P0001`, dont le
poste affiche le message tel quel.

Le tableau des droits (rôles × permissions) et la liste des comptes s'impriment en A4 avec deux
visas, et s'exportent en Excel : ce sont les pièces qu'on fait valider et qu'on classe.

**Mots de passe.** Un compte dont `doit_changer_mot_de_passe` est levé ne peut rien faire tant qu'il
n'en a pas choisi un autre (boîte sans sortie). Le changement passe par Supabase — donc en ligne — et
renouvelle au passage l'empreinte de déverrouillage hors ligne du poste.

## Backlog technique connu

- **Recherche accentuée** : `LIKE` SQLite n'est insensible à la casse que pour l'ASCII (« koné » ne trouve pas « KONÉ »).
  Prévu : colonne `cle_recherche` (minuscules sans accents) sur `articles`, `clients`, `fournisseurs`, calculée
  côté client à l'écriture et par trigger côté serveur, et utilisée par toutes les recherches.
- **Exports Excel** : les téléchargements navigateur (`<a download>`, blob) sont inertes dans la WebView de
  Tauri ; prévu en phase 2 via les plugins `dialog` + `fs` (enregistrer sous…).
