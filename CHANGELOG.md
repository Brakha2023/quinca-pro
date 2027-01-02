# Journal des modifications — QuincaPro

Ce que chaque livraison apporte, et ce qu'il faut faire sur le serveur avant de la mettre sur les
postes. Le plus récent en premier.

Le projet n'est pas encore versionné par étiquettes Git : les sections ci-dessous correspondent aux
**installeurs Windows réellement produits**. À chaque installeur, monter la version dans
`apps/desktop/package.json`, `src-tauri/tauri.conf.json` et `src-tauri/Cargo.toml` — la page de
connexion affiche ce numéro —, puis dater une section ici.

Conventions : **Ajouté** · **Modifié** · **Corrigé** · **Base de données** (à appliquer avant de
déployer les postes) · **Attention** (ce qui change pour les utilisateurs).

---

## 1.5.3 — 2 janvier 2027

Le catalogue se reprend avec son stock : l'import Excel lit le stock initial et le stock minimum,
montre les colonnes attendues puis ce qu'il a trouvé dans le fichier, et demande le dépôt avant
d'écrire quoi que ce soit. La liste des articles dit aussi dans quel dépôt se trouve chaque
article.

**Aucune migration serveur propre à cette version.** Un poste qui passe directement de la 1.5.0
demande toujours celle de la 1.5.2 (voir sa section « Base de données »), à appliquer avant de le
mettre à jour.

### Ajouté

- **La colonne « Dépôt » dans la liste des articles** (Catalogue → Articles). Elle nomme le ou
  les dépôts où l'article a encore du stock, par ordre alphabétique ; au survol, la quantité de
  chacun. Un tiret : il n'en reste nulle part. Un dépôt retombé à zéro n'est plus cité ; un stock
  négatif l'est, puisque l'écart est dans ce dépôt-là. La colonne suit les ventes et les
  transferts en direct, et figure aussi sur le catalogue imprimé.
- **Le stock initial et le stock minimum à l'import du catalogue** (Catalogue → Importer Excel).
  Deux colonnes de plus sont lues : `STOCK_INITIAL` (ou *Stock initial*, *Stock d'ouverture*,
  *Stock*, *Quantité*, *Qte*) et `STOCK_MINIMUM` (ou *Stock_minimun*, *Stock min*, *Seuil*,
  *Seuil d'alerte*). Le stock minimum est posé sur l'article ; le stock initial entre dans le
  dépôt choisi par **un seul bon d'inventaire** pour tout le fichier, numéroté comme ceux du
  menu Stock, valorisé au prix d'achat de chaque ligne, dans la même écriture que les articles
  — l'un ne peut pas rester sans l'autre. Une quantité négative fait écarter la ligne.

### Modifié

- **L'import du catalogue passe par une fenêtre**, comme celui des clients et des
  fournisseurs. Elle affiche d'abord les **colonnes à importer** (leurs autres noms acceptés, ce
  que vaut une colonne absente) et propose un **modèle** à télécharger. Une fois le fichier
  choisi, rien n'est écrit : l'étape **Valider l'importation** montre les colonnes trouvées avec
  leur lettre Excel, le nombre d'articles à créer, un aperçu, les lignes écartées et leur raison,
  et demande le **dépôt** du stock initial — la validation reste grisée tant qu'il n'est pas
  choisi.

### Attention

- Mettre du stock à l'import demande la permission **Saisir un inventaire**. Sans elle, la
  fenêtre le dit, les articles sont créés et leur stock initial n'entre pas ; il se saisit
  ensuite par Stock → Inventaire.
- Un export de l'ancien logiciel qui porte une colonne **STOCK** ou **QUANTITÉ** voit désormais
  cette colonne lue comme stock initial : la fenêtre de validation l'annonce et demande un
  dépôt avant d'écrire.

Aucune migration : la colonne « Dépôt » se lit dans les lignes de stock déjà présentes sur le
poste, et le bon d'ouverture est un inventaire, type que le serveur connaît et dont il recalcule
déjà le stock et le coût moyen (`cumuler_mouvement_stock`).

---

## 1.5.2 — 31 décembre 2026

Les comptes de tiers se lisent facture par facture et se corrigent : chaque facture d'un compte
client ou fournisseur dit si elle est réglée et par quoi, et un versement ou un règlement saisi
de travers se modifie ou s'annule, sans jamais disparaître. S'y ajoutent le solde initial d'une
caisse, les mouvements d'un article filtrés par période et en pages, et le pied des listes A4
qui ne part plus seul sur une feuille de plus.

**Une migration serveur est à appliquer avant de déployer** (voir « Base de données »).

Il n'y a pas eu d'installeur 1.5.1 construit à part : le fichier
`QuincaPro_1.5.1_x64-setup.exe` de `dist-windows/` a l'empreinte de l'installeur 1.5.0 du
30 décembre (SHA-256 `ebb4dc86…5ecaa2`), renommé ; l'application qu'il installe affiche 1.5.0.

### Ajouté

- **Les factures du compte, et leur règlement** (Clients → Compte client, Fournisseurs → Compte
  fournisseur). Sous le relevé, une liste « Factures et règlements » donne pour chaque facture
  son montant, ce qui est réglé, le reste dû et son état — *Réglée*, *Réglée en partie*, *Non
  réglée*, *Annulée* — avec ce qui l'a payée :
  - chez un client : la part payée au comptoir, chaque versement qui désigne la facture (numéro
    et date), et la part couverte par les avances et versements libres du compte ;
  - chez un fournisseur : chaque règlement qui désigne la facture, et la part couverte par les
    acomptes et règlements globaux. Seule la marchandise reçue fait une facture : un bon pas
    encore livré n'y figure pas.

  Le reste dû est celui que montrent déjà la fenêtre de versement et la relance : le solde du
  compte fait foi, et ce qui a été versé sans désigner de facture paie les plus anciennes
  d'abord. Un filtre montre toutes les factures, celles qui restent à régler ou celles qui sont
  réglées ; chez le client, la période du relevé s'applique aussi.
- **Imprimer la liste** : l'état des factures, telle qu'elle est filtrée, avec le reste dû total.
- **Réimprimer une facture avec sa situation** (bouton « Facture » de chaque ligne). La facture
  ressort à l'identique — les chiffres du jour de la vente ou de la réception ne changent pas —,
  coiffée de son état d'aujourd'hui (« FACTURE RÉGLÉE », « FACTURE RÉGLÉE EN PARTIE »,
  « FACTURE NON RÉGLÉE ») et suivie d'un cadre « Situation du règlement » : les paiements reçus,
  le total réglé et le reste dû au jour de l'édition. Elle s'ouvre en aperçu avant d'imprimer.
- **Modifier ou annuler un versement client, un règlement fournisseur** (Clients → Compte client
  et Historique des versements ; Fournisseurs → Compte fournisseur et Historique des
  règlements). Deux boutons sur chaque ligne :
  - **Modifier** : la pièce garde son numéro et prend les nouvelles valeurs — montant, mode,
    caisse, référence ; en plus, la date et les factures réglées d'un versement client, le bon
    payé d'un règlement fournisseur. Le compte bouge de l'écart. La caisse n'est pas réécrite :
    sa ligne d'origine reste, et une ligne « Correction de règlement » datée du jour la rectifie
    (deux lignes si la caisse change, ou si l'on passe des espèces à la banque). L'ancienne
    saisie se relit au journal d'audit.
  - **Annuler**, motif obligatoire : la pièce reste au compte, marquée « Annulé » avec son motif,
    qui et quand, et sort des totaux. La créance du client (la dette envers le fournisseur)
    remonte, les factures qu'elle réglait redeviennent dues, et la caisse est contre-passée par
    une ligne « Annulation de règlement » datée du jour. Au relevé, la pièce reste à sa date,
    barrée, et une ligne d'annulation la reprend à la date de l'annulation. Définitif.
  - Ne se corrigent pas ici : une pièce déjà annulée, et le paiement fait au comptoir avec une
    vente, qui se corrige en annulant la vente. Le serveur refuse les deux.
- **Deux droits pour cela** : « Modifier ou annuler un versement client »
  (`clients.corriger_reglement`) et « Modifier ou annuler un règlement fournisseur »
  (`fournisseurs.corriger_reglement`). Le directeur et le gérant de filiale les reçoivent ; le
  caissier, non. Sans le droit, les boutons n'apparaissent pas.
- **Solde initial d'une caisse** (Trésorerie → Liste des caisses → Nouvelle caisse). Un champ
  « Solde initial », groupé par milliers, dit ce que la caisse contient le jour où on l'ouvre
  dans l'application ; vide, elle part de zéro. Le montant entre au journal comme première ligne
  de la caisse, catégorie « Solde initial », signée de celui qui l'a créée, et la caisse s'affiche
  aussitôt avec ce solde. Il ne se saisit qu'à la création : en modification, la fenêtre rappelle
  le solde actuel, qui ne bouge plus que par les opérations (apport, retrait, transfert). Un
  solde négatif est refusé. Pourquoi une ligne et non un chiffre sur la caisse : le serveur
  recalcule le solde d'une caisse à partir de son journal et ignore celui qu'un poste lui envoie ;
  un solde écrit sur la caisse aurait disparu des autres postes à la synchronisation.

- **Mouvements d'un article par période, et en pages** (Catalogue → Détail d'un article). La
  liste des mouvements de stock prend deux dates, « Du » et « Au », facultatives, jours compris
  en entier ; la période est rappelée dans le titre, et « Tous les mouvements » l'efface. Elle se
  lit par pages de 25, avec le total (« 1 à 25 sur 34 mouvements ») et le nombre par page à
  choisir. Elle montrait jusqu'ici les 30 derniers mouvements, sans moyen d'aller plus loin. Une
  date de début après la date de fin est signalée. La fiche imprimée suit : avec une période,
  tous ses mouvements ; sans période, les 30 derniers comme avant.

### Corrigé

- **Reste à payer d'un bon reçu en partie.** Payer un bon de commande en le désignant comptait
  le reste sur le total commandé, alors que la réception le compte sur ce qui a été reçu : un
  bon livré à moitié et payé pour sa moitié affichait encore l'autre moitié à payer. Les deux
  comptent maintenant sur le reçu.
- **Le pied des listes A4 partait seul sur une feuille de plus**, dans tous les menus (relevés,
  journaux, états du stock, listes de comptes, tableau des droits…). Une liste de trois lignes
  sortait sur deux feuilles, la seconde ne portant que les entêtes et la ligne de pied ; et sur
  une longue liste, ce pied d'identification n'était répété sur aucune feuille. Cause : le
  moteur d'impression de Chromium, donc de WebView2 sous Windows, ne répète plus les pieds de
  tableau dès que la feuille de style nomme une page (`page: a4-portrait`), et aucune règle CSS
  ne le contourne. Le format du papier — ticket, A4 debout, A4 couchée, écran imprimé par Ctrl+P —
  se choisit désormais au moment d'imprimer (`formatPage.ts`), sans page nommée : une liste
  courte tient sur sa feuille et le pied revient au bas de chaque feuille. Marges et
  orientation inchangées.

### Base de données — à appliquer avant de déployer les postes

1. `20261231000000_corriger_reglements.sql` — sur `reglements_clients` et
   `reglements_fournisseurs` : l'annulation (`annule_le`, `annule_par`, `motif_annulation`,
   motif exigé) et la trace de la dernière modification (`modifie_le`, `modifie_par`). Le serveur
   refuse (`23514`) de modifier une pièce annulée, et d'annuler ou de changer le montant d'un
   paiement fait au comptoir avec une vente. Les cumuls des clients et des fournisseurs suivent
   désormais aussi la **modification** d'une pièce — ils ne suivaient que sa création et son
   effacement — et ne comptent plus les pièces annulées. Les deux droits sont donnés aux rôles
   livrés directeur et gérant. Rejouable. Sans elle, un poste à jour qui corrige un règlement
   envoie des colonnes que le serveur ne connaît pas : l'envoi est réessayé et retient la file
   d'envoi du poste derrière lui jusqu'à ce que la migration soit appliquée (le bandeau du
   schéma le signale).
2. Outils `supabase/outils/verifier_cumuls.sql` et `reparer_cumuls.sql` : ils écartent les
   règlements annulés, et demandent donc cette migration.

Aucune règle de synchronisation à changer : les colonnes nouvelles suivent `SELECT *`. Le solde
initial d'une caisse ne demande rien au serveur : c'est une ligne de journal ordinaire, que le
calcul existant du solde (`cumuls_serveur`) prend en compte.

### Attention

- **Mettre à jour tous les postes** après la migration. Un poste resté en 1.5.0 fonctionne, mais
  montre une pièce annulée comme un règlement ordinaire dans ses relevés et son lettrage ; les
  soldes, eux, viennent du serveur et restent justes.
- Les **rôles sur mesure** ne reçoivent pas les deux droits d'office : les cocher dans
  Paramètres → Rôles pour qui doit corriger.
- Un poste resté en 1.5.0 affiche la ligne de solde initial d'une caisse ouverte ailleurs sous
  son code nu, `SOLDE_INITIAL`, au lieu de « Solde initial ». Le montant et le solde sont justes.

---

## 1.5.0 — 30 décembre 2026

Deux chantiers font cette version. **Le superadministrateur tient la maison depuis
l'application** : il ouvre, modifie, ferme et rouvre les établissements, crée les comptes du
personnel et des rôles propres à un établissement — ce qui se faisait jusqu'ici à la main, dans
le tableau de bord Supabase ou le SQL Editor. **Le point de vente est repris** : l'écran ne montre
plus le catalogue, `F8` encaisse en espèces et imprime d'un geste, un article sans stock suffisant
ne se vend plus, et le prix se négocie au ticket sans jamais descendre au prix d'achat.

Entre les deux, un travail de fond sur les droits : les permissions s'appliquent bouton par
bouton, un compte désactivé ne peut plus rien, même auprès du serveur, le compte du
superadministrateur ne se touche que par un superadministrateur, et les fonctions internes du
serveur ne sont plus des routes de l'API.

### Base de données — à appliquer avant de déployer les postes

Dans l'ordre, dans le SQL Editor de Supabase :

1. `20261227000000_comptes_roles_etablissement.sql` — `creer_compte()`, et les rôles propres à
   un établissement (`roles.filiale_id`).
2. `20261227100000_creer_etablissement.sql` — `creer_etablissement()` : l'établissement, son
   dépôt et sa caisse principaux d'un seul geste. L'écriture directe dans `filiales` se réserve
   au superadministrateur.
3. `20261227200000_modifier_fermer_etablissement.sql` — modifier, fermer, rouvrir.
4. `20261228000000_proteger_compte_superadmin.sql` — le compte d'un superadministrateur ne se
   modifie que par un superadministrateur actif ; son empreinte hors ligne ne s'écrit que depuis
   sa propre session.
5. `20261228100000_compte_desactive_empreinte.sql` — un compte désactivé ne lit plus que sa
   fiche et n'écrit plus rien (refus `28000`) ; une empreinte hors ligne n'appartient qu'à son
   titulaire.
6. `20261228200000_fermer_fonctions_internes.sql` — quatre fonctions faites pour le serveur seul
   (`rafraichir_fenetre_historique`, `recalculer_acces_filiales`, `appliquer_cumul_client`,
   `appliquer_cumul_fournisseur`) quittent l'API. Le rendez-vous quotidien de pg_cron continue
   de les appeler ; rien ne change pour la synchronisation des postes.
7. `20261228300000_codes_refus_declencheurs.sql` — les refus des déclencheurs portent un code :
   le poste les met de côté (`echecs_envoi`) au lieu de rejouer sans fin et de bloquer toute sa
   file d'envoi derrière eux.
8. `20261228400000_retirer_vente_forcee.sql` — retire `ventes.forcer_stock` des rôles qui la
   portaient. Facultative : rien ne casse sans elle, l'application ne lit plus ce code.
9. `20261230000000_imputations_reglements_clients.sql` — la table
   `imputations_reglements_clients` : la part d'un versement client affectée à chaque facture
   qu'il règle. Le serveur refuse (`23514`) une imputation hors du compte du client ou au-delà
   du versement. La fenêtre d'historique en tient compte : une facture soldée par versement
   quitte les postes à son heure, ses imputations la suivent.

Puis **redéployer `supabase/sync-streams.yaml` dans PowerSync**. Le flux envoie désormais les
établissements fermés (l'écran *Établissements* doit les montrer pour qu'on les rouvre), les
comptes de direction au seul superadministrateur, et les imputations des versements. Sans lui,
un établissement fermé disparaît de l'écran au lieu d'y attendre, le superadministrateur ne voit
pas les comptes de direction qu'il crée, et un versement imputé perd ses factures sur le poste
qui l'a saisi — le temps que le flux les lui rende.

Sans la migration 9, un versement imputé est refusé par le serveur et mis de côté
(*Envois refusés*), et l'écran *État de synchronisation* signale la table absente.

Sans les migrations 1 à 3, les écrans *Établissements* et *Nouveau compte* s'affichent, mais
leur enregistrement est refusé : les fonctions qu'ils appellent n'existent pas sur le serveur.

### Ajouté

- **La barre de menu porte l'identité de la fiche entreprise**, au lieu de « QCF / CISSÉ &
  FRÈRES / Quincaillerie - SASU » écrits en dur :
  - en tête, le **logo** chargé dans *Paramètres → Entreprise & filiales* — le principal, à défaut
    celui d'en-tête, puis le noir et blanc —, sur une carte blanche pour rester lisible sur le fond
    sombre. Un établissement sans logo montre celui de la maison mère ; sans aucun logo, les
    initiales du nom commercial, comme sur les pièces ;
  - dessous, le **nom commercial** de l'établissement courant (sinon de la maison mère), puis la
    raison sociale si elle dit autre chose, et la forme juridique si la raison sociale ne la porte
    pas déjà.

  Barre repliée comprise ; tout changement de la fiche se voit aussitôt, sans redémarrer. Les
  initiales ne comptent plus « & » : « Cissé & Frères » donne CF, pas C&F — sur les pièces aussi.
- **Deux raccourcis en bas à gauche du point de vente** : *Ventes* ouvre le journal des ventes,
  *Règlement client* encaisse le versement d'un client en compte sans quitter la caisse — on
  choisit le client (celui du ticket est proposé), puis s'ouvre la fenêtre de règlement du menu
  *Clients*, factures à régler comprises, avec la caisse du poste déjà choisie. Le ticket en cours
  est gardé dans les deux cas ; le solde du client qu'il affiche est relu après le versement.
  Chaque bouton suit sa permission (`ventes.lire`, `clients.reglement`). La fenêtre de règlement
  accepte désormais une caisse proposée (`caisseId`), posée seulement une fois la liste des
  caisses arrivée.
- **Un versement client règle une ou plusieurs factures.** La fenêtre de règlement (menu
  *Clients*) liste les factures du client qui restent dues, avec ce qu'il reste sur chacune. On
  coche celles que le versement paie : le montant se répartit de la plus ancienne à la plus
  récente, chacune jusqu'à son reste dû, et chaque part se corrige à la main. Ce qui n'est imputé
  à aucune facture reste une avance, comme avant. Une facture ne reçoit pas plus que son reste,
  ni l'ensemble plus que le versement : l'écran le dit et grise *Encaisser*. Le relevé, l'historique
  des versements et le reçu nomment les factures réglées ; le reçu donne la part de chacune.
- **Paramètres → Établissements**, réservé au superadministrateur. **Ouvrir** une maison mère ou
  une filiale crée en un geste l'établissement, son dépôt et sa caisse principaux — sans eux, son
  point de vente refusait de s'ouvrir. **Modifier** change le nom, le type et les coordonnées,
  pas le code, qui entre dans celui des rôles propres à l'établissement. **Fermer** ne détruit
  rien : l'établissement sort des listes de choix et du périmètre des directeurs, ses données
  quittent les postes et reviennent s'il **rouvre**. La fenêtre de fermeture dit d'abord ce qui
  l'empêche — des comptes actifs, des transferts en route, le dernier établissement ouvert —,
  puis ce qui y reste en stock, en caisse, en créances et en dettes. La fermeture se confirme en
  tapant le code de l'établissement.
- **Nouveau compte**, dans *Paramètres → Utilisateurs*, réservé au superadministrateur. Le
  compte se crée en ligne avec un mot de passe provisoire, que l'application fait changer à la
  première connexion. Jusqu'ici, un compte naissait dans le tableau de bord Supabase.
- **Un rôle peut être propre à un établissement.** Il n'est proposé, et le serveur ne l'accepte,
  que pour un compte de cet établissement. Les cinq rôles livrés restent communs à toute la
  maison.
- **`F8` au point de vente** : une vente en espèces au compte juste, enregistrée et ses factures
  imprimées, sans passer par la fenêtre d'encaissement.
- **La fenêtre des articles** (`F2`, ou le bouton *Articles (F2)*) : recherche, stock du dépôt, et
  l'article entre au ticket d'un clic ou d'`Entrée`.
- **Le dépôt de vente se change d'un clic** sur son nom, en haut du point de vente, sans toucher
  à la caisse.
- **Le prix se négocie au ticket.** La colonne *Prix unit.* est un champ, ouvert à tout caissier,
  sans le droit de remise. Un prix modifié doit **dépasser le prix d'achat** : au prix d'achat ou
  en dessous, la ligne passe en rouge, dit le prix à dépasser et bloque l'encaissement (`F8`,
  `F11`, *ENCAISSER*, *ESPÈCES*) ; le brouillon reste possible. Le prix du catalogue — de vente
  ou VIP — passe toujours, même s'il est lui-même sous le prix d'achat : c'est le gérant qui l'a
  fixé. Sous un prix modifié, la ligne rappelle *Catalogue : 5 900 F*. La base revérifie à
  l'enregistrement de la vente, avec les prix d'achat du moment (`PrixSousAchatError`).

### Modifié

- **Un article sans stock suffisant ne se vend plus, quel que soit le rôle.** En rupture dans
  le dépôt de vente, il n'entre pas au ticket ; au-delà du stock, sa ligne passe en rouge, dit ce
  qui reste et bloque l'encaissement. La sortie de stock refuse tout dépassement
  (`StockInsuffisantError`), au cas où le stock aurait bougé entre la saisie et l'encaissement.
  La permission *Vendre malgré un stock insuffisant* (`ventes.forcer_stock`) disparaît : le
  catalogue compte **43 permissions**.
- **L'écran de vente n'affiche plus les articles.** Ils entrent par leur code, à la douchette,
  ou par la fenêtre des articles. Le ticket prend toute la place.
- **Une quantité ramenée à zéro garde la ligne** au ticket : seule la corbeille retire un
  article. Une ligne à zéro bloque l'encaissement et le dit.
- **Les permissions sont tenues bouton par bouton** : remise, prix, caisses, règlements,
  livraisons, annulation d'une vente. Le menu et les pages lisent la même table des accès
  (`core/parametres/acces.ts`) : une entrée visible ne mène plus à une page qui refuse.
- **« Crédit client » ne disparaît plus de l'encaissement quand il est fermé.** Il reste grisé,
  et la phrase dessous dit pourquoi — pas de client au ticket, ou un plafond de crédit à 0 — et
  où le fixer (`motifCreditFerme`). Le bouton caché faisait croire à une panne. Même chose à la
  correction d'une vente. Un plafond atteint laisse le bouton ouvert : la vente qui le dépasse est
  refusée, avec le chiffre.
- **Le chèque n'est plus proposé au comptoir.** Ce qui ne se règle pas comptant part au compte
  du client, où le chèque reste accepté au règlement. Les ventes déjà réglées par chèque le
  gardent.
- **Les préfixes de Paramètres → Numérotation s'appliquent enfin aux pièces**, pour vingt-deux
  natures. L'écran en offrait huit, dont trois ne commandaient aucune pièce.
- **Les soldes des clients et des fournisseurs s'écrivent avec leur signe et leur sens en toutes
  lettres** : `-` ce qui reste dû, `+` une avance déjà versée. Chez un client : « -150 000 F dû »,
  « +25 000 F avoir » ; chez un fournisseur : « -425 000 F à payer », « +50 000 F avoir » ; un
  compte soldé, « 0 F », n'a ni signe ni mot (`core/commun/solde.ts`). La base ne change pas :
  l'écran écrit l'inverse de son signe, qui reste positif pour ce qui est dû.
- **Les imports Excel de clients et de fournisseurs suivent le signe de l'écran.** Dans une colonne
  « Solde initial » (« Solde », « Ancien solde »…), `-` est ce qui reste dû, `+` une avance : le
  signe est retourné à la lecture. Une colonne qui dit par son nom ce qui est dû — « Créance »,
  « Dû », « Dette », « À payer », « Reste à payer » — se lit sans retourner : un montant positif y
  reste une dette, comme sur une balance sortie d'un autre logiciel. Quand les deux sont là,
  « Solde initial » l'emporte (`core/commun/importTiers` : `soldeOuvertureImport`). Les modèles
  téléchargeables et les consignes des deux fenêtres d'import suivent. La fiche fournisseur demande le sens du solde d'ouverture, comme la
  fiche client.
- **Les réglages du poste** — caisse, dépôt, impression — ne se perdent plus d'un démarrage à
  l'autre.

### Corrigé

- **Les factures et documents A4 sortaient sans leur en-tête** — ni logo, ni nom de la maison, ni
  numéro de pièce —, alors que l'aperçu à l'écran les montrait. En cause, la règle d'impression
  écrite pour Ctrl+P, qui retire la barre du haut de l'application : elle visait toute balise
  `<header>`, et l'en-tête des pièces en est une. Elle ne vise plus que l'écran de l'application.
  Touchait la réédition depuis le menu **Ventes**, la facture du comptoir et tous les documents
  A4 (journaux, relevés, bons) ; le ticket 80 mm n'était pas concerné.
- **Une facture payée par un versement restait « à payer »** dans la fiche client, la relance et
  l'ancienneté des créances du pilotage : ces écrans lisaient la part laissée à crédit le jour de
  la vente, qu'aucun versement ne diminue. Ils montrent désormais le **reste dû** : la part à
  crédit, moins ce que des versements ont imputé à la facture, et borné par le solde du compte —
  ce qui a été versé sans désigner de facture paie les plus anciennes d'abord. Un client qui a
  tout soldé ne reçoit plus de relance pour des factures réglées. Les versements déjà enregistrés
  sont pris en compte par ce calcul, sans reprise de données.
- **Le logo** s'imprime sur le ticket 80 mm, et ne manque plus sur une facture choisie après la
  vente, sortie par `F8` ou réimprimée.
- **Un compte désactivé gardait, par l'API, la lecture et l'écriture de toute sa filiale** — de
  toute l'entreprise pour un directeur, qui pouvait se rétablir lui-même. Il ne peut plus rien.
  Si c'est lui qui tenait la session d'un poste partagé, le badge le dit et les écritures de ses
  collègues attendent sans se perdre.
- **Le compte du superadministrateur** pouvait être modifié, désactivé ou doté d'une empreinte
  hors ligne par un directeur général, par l'API. Seul un superadministrateur y touche
  désormais.
- **Un refus sans code d'un déclencheur bloquait toute la file d'envoi d'un poste** (« Envoi
  bloqué »), ventes comprises. Le refus est mis de côté avec son motif, la file repart.
- **`rafraichir_fenetre_historique(0)`, appelable avec la seule clé anon**, retirait
  l'historique soldé de tous les postes jusqu'au lendemain. La fonction n'est plus une route.
- **Le script de l'installeur Windows** embarque les fichiers pas encore ajoutés à Git — il
  appliquait `git diff HEAD`, qui les ignore, et un module nouveau manquait au build. Il ne copie
  plus dans `dist-windows` que l'installeur de la version construite, et non tous ceux que le
  cache Docker a gardés.

### Attention

- **Le serveur d'abord, les postes ensuite** : les migrations et le flux ci-dessus, puis
  l'installeur sur chaque poste. Un poste resté en 1.4.0 continue de travailler, mais sans les
  nouveaux écrans ni les blocages du point de vente — et son écran des rôles propose encore
  *Vendre malgré un stock insuffisant*.
- **Le caissier ne saisit plus de remise** (rôle livré *Caissier*) ; la remise inscrite à la
  fiche du client continue de s'appliquer. Il peut en revanche **baisser un prix jusqu'au prix
  d'achat exclu**, sans droit particulier, et la remise globale, réservée à `ventes.remise`,
  n'est pas bornée par le prix d'achat.
- **Le prix d'achat s'affiche au ticket** quand un prix est refusé : l'écran de caisse ne doit
  pas être tourné vers le client.
- **Un gérant ne vend plus au-delà du stock** : la marchandise arrivée sans bon d'entrée se
  saisit d'abord (entrée en stock ou inventaire), puis se vend.
- **Un prix d'achat non renseigné compte pour zéro** : tout prix négocié au-dessus de 0 F passe.
  Renseigner les prix d'achat, c'est aussi ce qui fait le rapport des marges.
- **Un fichier d'import préparé pour la 1.4.0 avec une colonne « Solde » se lit à l'envers** : ses
  soldes dus y sont positifs, la 1.5.0 les prendrait pour des avances. Retourner le signe de la
  colonne, ou la renommer « Créance » (clients) ou « Dette » (fournisseurs), avant l'import. Les
  colonnes « Créance », « Dû », « Dette », « À payer » se lisent comme avant.

---

## 1.4.0 — 23 novembre 2026

Trois idées traversent cette version. **L'argent ne bouge qu'à un geste nommé** : il entre en
caisse à la validation de journée, il en sort à l'approbation d'une dépense — jamais tout seul au
passage d'un écran. **Rien ne s'efface** : une correction se contre-passe et se lit, qu'il s'agisse
d'un ticket, d'un bon d'entrée ou d'une dépense déjà approuvée. **Un total appelle une liste** :
chaque chiffre du tableau de bord porte le raccourci qui le détaille, et les deux plus lourds — ce
qu'on nous doit, ce que nous devons — nomment enfin les comptes qui les font.

L'habillage bleu nuit / orange, commencé au tableau de bord en 0.4.0, couvre par ailleurs
**toute l'application**. Les écrans gardaient des cartes blanches qui se fondaient les unes dans
les autres ; leurs blocs portent le même bandeau à icône, et leurs chiffres les mêmes tuiles
teintées que le tableau de bord.

### Modifié

- **La remise d'un fournisseur se donne sur le bon entier, en francs.** « Je vous fais 15 000 sur
  le tout » : c'est ainsi qu'elle se négocie, jamais article par article ni en pourcentage. Le
  **bon de commande** la saisit donc comme l'entrée en stock le faisait déjà, et la répartit **au
  prorata de la valeur des lignes** (`repartirRemiseGlobale`, le reste d'arrondi allant à la ligne
  la plus lourde, là où un franc se voit le moins). Les lignes n'ont plus de remise à elles : la
  part qui leur revient s'affiche, elle ne se saisit pas.

  Chaque ligne conserve sa part en francs et son montant en est net : le net du bon est la somme de
  ses lignes, sans rien reconstituer. C'est aussi ce qui permet de **réceptionner partiellement**
  sans fausser le coût — la part se proratise à la quantité reçue, là où un pourcentage de pièce
  devait être réappliqué à chaque réception.

  Les bons enregistrés **avant** ce changement portaient des pourcentages, un sur la pièce et un
  par ligne. Ils continuent de se calculer et de s'imprimer comme à leur création : le code lit les
  deux modèles et n'écrit plus que les francs. Un relevé fournisseur qui changerait de total après
  une mise à jour ne serait plus un relevé.

- **Les blocs ont un entête.** Une quarantaine de tableaux, listes et formulaires de saisie —
  l'état des caisses, le journal de caisse, les comptes clients et fournisseurs, les proformas,
  les bons de commande, les alertes de stock, les mouvements, le catalogue, les sept historiques,
  le rapport des marges, l'effectif et les paies, les comptes et les rôles, la journée de caisse,
  les bons de livraison, le journal d'audit — étaient des rectangles blancs qu'il fallait lire
  pour savoir où l'on était. Chacun porte désormais son bandeau bleu nuit, son icône et, pour les
  listes filtrées, **le périmètre en clair** : qui, quand, et quel filtre. C'est la même phrase
  que celle imprimée en bas de la feuille — l'écran et le papier disent la même chose.
- **Chaque historique porte l'icône de son onglet** : on retrouve l'écran à son signe, qu'on
  regarde le sous-menu ou le bandeau de la liste.
- **L'entête du ticket de caisse passe au même bleu nuit** que les autres (il était le seul
  `primary-700` de l'application). Sa structure ne bouge pas : il doit tenir la hauteur de
  l'écran, avec une liste qui défile entre un entête et un pied figés.
- **Les écrans de saisie se distinguent de leur historique.** Versement, retrait, entrée en caisse,
  dépense, transferts : le formulaire et la liste du dessous étaient deux blocs blancs collés l'un
  à l'autre. Ils sont maintenant deux cartes nommées.
- **Les chiffres prennent les teintes de la maison.** Les tuiles passent au composant
  `Indicateur` du tableau de bord : la teinte dit la **nature** du chiffre — l'argent qui entre,
  ce qu'on doit, ce qu'on détient —, jamais s'il est bon. Le rapport des marges reprend les
  teintes exactes du tableau de bord pour les mêmes grandeurs : les deux écrans affichent le même
  total, autant qu'ils se ressemblent.
- **Les quatre aplats dégradés de l'écran *Alertes* disparaissent.** Ils étaient les seuls de ce
  style dans l'application, et leur orange était décoratif alors que l'orange de la maison ne porte
  que ce sur quoi on agit. Chaque tuile reprend l'icône de la liste qu'elle annonce.
- **Les listes *Ruptures* et *Stocks faibles*** se distinguaient par la couleur de leur titre ; un
  bandeau de carte ne se teinte pas, c'est l'icône qui porte la distinction — et elle se lit avant
  le titre.
- `Indicateur` quitte `features/pilotage/` pour `components/ui/` : cinq modules s'en servent, ce
  n'est plus une pièce du tableau de bord.

### Ajouté

- **La dépense s'engage, puis s'approuve.** Nouveau menu **Dépense**, à côté de Trésorerie : une
  dépense est d'abord *engagée* par qui la constate, puis *approuvée* par qui en a le droit — et
  c'est l'approbation, elle seule, qui fait sortir l'argent de la caisse, par une ligne de journal
  portant la pièce et sa catégorie, datée du jour de l'approbation. Tant qu'elle attend, la dépense
  existe, se lit, se corrige et ne coûte rien.

  Saisir et approuver sont **deux droits** (`tresorerie.mouvement` et `depenses.valider`), sans quoi
  l'attente ne protégerait rien : le caissier engage, le gérant autorise. La pièce garde le nom des
  deux — une autorisation sans nom n'en est pas une. Le bénéficiaire est obligatoire à la saisie, et
  l'écran montre le solde de la caisse avant et après, découvert annoncé sans être interdit.

  Une dépense en attente se **corrige** ou se **refuse** (motif obligatoire, conservé au dossier).
  Une dépense approuvée se **remet en attente** : son montant rentre en caisse, et la reprise se lit
  au journal sous *Réouverture de dépense*. Une dépense refusée n'a jamais rien sorti : il n'y a
  rien à y reprendre.

  À côté, **Trésorerie → Dépense** reste la dépense réglée sur-le-champ, débitée à
  l'enregistrement. Les deux écrans se renvoient l'un à l'autre, partagent les mêmes catégories et
  écrivent dans le même journal de caisse.

- **L'argent d'une vente entre en caisse à la validation de journée**, et non plus à
  l'encaissement. Le comptoir sort la marchandise, enregistre le règlement et fixe les montants du
  ticket ; l'argent reste entre les mains du caissier jusqu'à ce que la journée soit arrêtée et
  comptée. *Ventes → Valider* écrit alors une recette par ticket, datée du jour de la validation :
  **ce qui est versé est ce qui a été compté**. La fenêtre de confirmation annonce la somme avant
  de valider, et la tuile *En attente de validation* dit en permanence ce qui reste à verser.

  C'est le symétrique exact de la dépense, dans l'autre sens : là, l'argent entre à un geste nommé ;
  ici, il sort au sien.

- **Un ticket validé se remet en attente.** L'erreur se voit parfois après coup : *Ventes → détail
  d'un ticket → Remettre en attente* (droit `ventes.valider`) rend au ticket — et à lui seul, pas à
  la journée — son droit d'être corrigé et annulé. Son versement ressort de la caisse, ce qui se lit
  au journal sous *Réouverture de vente* ; le stock ne bouge pas, et l'opération est inscrite au
  journal d'audit. Quand le ticket ne date pas du jour, la confirmation le dit avec sa date : la
  correction remonterait sur une journée de caisse déjà close.

- **Un bon d'entrée se reprend pour correction, ou s'annule.** Deux boutons par ligne dans
  *Stock → Entrée → Historique*. La reprise rouvre le bon dans l'écran de saisie — lignes,
  fournisseur, remise, date de livraison — avec sa **référence figée** : c'est le même papier, et la
  rouvrir irait créer un second bon. Enregistrer la correction annule l'ancien bon et écrit le
  nouveau ; les deux restent au journal.

  L'annulation affiche **article par article ce qu'elle retirera du stock** avant de la demander,
  et prévient quand le stock passerait sous zéro (la marchandise est déjà repartie : un inventaire
  soldera l'écart) ou quand le **coût moyen** du dépôt gardera la trace de l'achat annulé. Elle
  refuse en revanche un bon déjà annulé, et un bon dont la pièce fournisseur a reçu un règlement —
  le message dit alors où aller l'annuler, sinon le paiement resterait sans facture.

- **Le poids des articles, en tonnes.** Champ facultatif de la fiche article : `0,05` pour un sac de
  ciment de 50 kg. La tonne et non le kilo, parce que c'est l'unité du camion et du devis de
  transport. Renseigné, il fait **apparaître de lui-même** une colonne *Poids* et un *Poids total*
  sur les bons d'entrée et les bons de commande — à l'écran, sur le document imprimé et dans
  l'export Excel — dès qu'un article pesé entre dans le bon, et les fait disparaître quand il en
  sort. Aucune case à cocher : la colonne suit les articles choisis.

  Non renseigné, le poids vaut **inconnu et non zéro** : un bon à moitié renseigné annonce « Poids
  total (articles pesés seulement) » plutôt qu'un tonnage amputé sur lequel on chargerait un camion.
  Le tonnage n'est jamais stocké — il se recalcule à chaque affichage et ne peut donc pas divorcer
  des quantités —, et le document réédité lit le poids **du jour** : c'est le sac qu'on charge qui
  intéresse le transporteur, là où le code, la désignation et l'unité restent la photo d'origine.

- **Les répertoires clients et fournisseurs s'importent depuis Excel**, soldes d'ouverture compris.
  C'est ce qu'on fait le jour où la maison passe à QuincaPro, plutôt que de ressaisir cent fiches et
  autant d'occasions de se tromper d'un chiffre sur une créance. Consignes affichées **avant** le
  choix du fichier, modèle déjà rempli à télécharger, ordre des colonnes libre, titres et totaux
  écartés d'eux-mêmes, et import **refusé** plutôt que décalé s'il manque la ligne d'entêtes.

  Une fiche déjà au répertoire n'est **jamais écrasée** — rapprochement sur le code quand le fichier
  en porte un, sur le nom sinon, casse et accents indifférents : relancer le même fichier n'ajoute
  rien et ne double aucune créance. Les lignes écartées sont listées une à une avec leur raison, et
  tout passe dans une seule transaction. Le mécanisme est partagé (`core/commun/importTiers`) ;
  chaque module ne déclare que ses noms de colonnes admis.

  **Attention au signe, il s'inverse d'un répertoire à l'autre** : chez un client, un solde positif
  est ce qu'il nous doit ; chez un fournisseur, c'est ce que **nous lui devons**.

- **Un raccourci par carte au tableau de bord.** Un tableau de bord répond à « combien » et s'arrête
  là : pour savoir *lesquels*, il fallait rouvrir le menu, trouver le module puis l'onglet. Chaque
  tuile et chaque carte porte désormais un lien **orange** — la couleur d'action de la maison — vers
  l'écran qui détaille son chiffre : les créances vers la relance clients, les dettes vers la
  relance fournisseurs, le stock vers le suivi, le résultat vers les dépenses.

  Ces raccourcis **ne s'affichent que s'ils mènent quelque part** : en vue groupe, les écrans de
  module n'ont pas de filiale sur laquelle travailler, et un raccourci qui ouvre une page vide fait
  perdre le clic qu'il promettait de gagner.

- **Qui nous doit le plus, à qui nous devons le plus.** Deux cartes jumelles nomment les comptes qui
  font les deux totaux, soldes ouverts par ordre décroissant. Elles lisent la même colonne et les
  mêmes filtres que les tuiles correspondantes, pour que la somme des lignes retombe sur le total
  affiché au-dessus ; la queue de liste n'est pas repliée en « Autres », qui ne désignerait personne
  parmi des lignes qui se cliquent.

  **Cliquer une ligne déplie ses douze derniers mois** — ce qui lui a été facturé contre ce qui a
  été réglé. C'est la question que pose tout gros solde : *depuis quand, et est-ce qu'il paie ?* Un
  client qui doit deux millions parce qu'il achète deux millions par mois et règle chaque mois n'est
  pas le dossier de celui qui doit autant sans avoir rien versé depuis six mois ; une phrase sous le
  dessin le dit en clair. Les deux séries sont **côte à côte et jamais empilées** — additionner le
  facturé et le réglé n'aurait aucun sens, c'est leur écart qui se lit —, et les mois sans mouvement
  gardent leur place : un trou de six mois est précisément ce qu'on vient voir. Côté fournisseur, le
  facturé est le **reçu**, daté de la réception : une dette naît quand la marchandise arrive, pas
  quand on la commande.

- **Un numéro court sur les pièces.** Le numéro d'une vente était
  `C01-6WR-20261020-RMTPJS` : vingt-six caractères tirés au hasard, que
  personne ne dicte au téléphone et que personne ne recopie sur un cahier. Les
  pièces portent désormais **deux numéros** :

      VNT-AN8-000075        ← imprimé en tête, c'est celui qu'on lit
      C01-6WR-20261020-…    ← dans le code-barres, c'est l'identité de la pièce

  Le court s'imprime en tête de la facture, du bon de livraison et des bons de
  stock, s'affiche dans la liste des ventes, et **se cherche** : la recherche
  des ventes et celle des bons acceptent l'un ou l'autre numéro.

  Le compteur est **propre à la machine**, et c'est le code du poste
  (`AN8`) qui le rend unique. Un compteur commun à la filiale — `VNT-000075`
  tout court — ne peut pas être attribué hors ligne : deux caisses qui vendent
  au même moment, sans réseau, tireraient toutes les deux le 76. Le compteur
  est rangé **avec le code du poste, dans une seule entrée** du stockage
  local, pour qu'un effacement ne laisse jamais une machine recompter sous un
  code qu'elle a déjà utilisé.

  Un bon dont la référence est **saisie à la main** — le numéro du bon de
  livraison du fournisseur — ne reçoit pas de numéro court : cette référence
  *est* le numéro de la pièce, lui en adjoindre un second en imprimerait deux.

  Les pièces déjà enregistrées n'en ont pas et s'impriment avec leur numéro
  long, comme avant.

### Base de données

Quatre migrations, à appliquer **avant** de déployer les postes, dans l'ordre de leur nom :

| Migration | Ce qu'elle fait |
| --- | --- |
| `20261107000000_numero_court_pieces.sql` | `ventes.numero_court`, `livraisons.numero_court`, `mouvements_stock.reference_courte`, plus deux index de recherche. |
| `20261115000000_depenses.sql` | La table `depenses` et son cycle (engagée / approuvée / refusée), ses index, son déclencheur d'audit, ses politiques RLS, et une mise à jour de `rafraichir_fenetre_historique` : une dépense **en attente reste dans la fenêtre quel que soit son âge**, sinon la pièce à approuver disparaîtrait de l'écran du gérant. |
| `20261122000000_commande_remise_globale.sql` | `commandes_fournisseurs.remise_montant` et `lignes_commande_fournisseur.remise_montant` : la remise en francs et la part de chaque ligne. |
| `20261122100000_article_poids.sql` | `articles.poids_tonnes` : le poids unitaire, facultatif, en tonnes. |

**Puis redéployer les règles de synchronisation** (`supabase/sync-streams.yaml`) : la table
`depenses` y est ajoutée. Sans ce redéploiement, les dépenses saisies restent sur le poste et
n'arrivent chez personne — ni chez le gérant qui doit les approuver.

Tant que `numero_court_pieces` n'est pas passée, le poste signale le serveur comme non conforme au
démarrage et toute vente créée part en échec d'envoi : le serveur refuse une colonne qu'il ne
connaît pas. Les trois autres **ne déclenchent pas la sonde**, et c'est plus sournois : PowerSync
révoque au point de contrôle suivant toute colonne que le serveur ignore. Un poids saisi, une
remise de commande, une dépense engagée vivraient quelques heures sur le poste, puis
disparaîtraient sans un mot — c'est exactement ce qui était arrivé aux brouillons le mois dernier.

### Attention

- **La caisse ne monte plus à l'encaissement.** C'est le changement qui se verra le premier au
  comptoir : l'argent entre en caisse à la **validation de journée**, pas à la vente. Tant que la
  journée n'est pas validée, le chiffre *Encaissé* et le solde de la caisse divergent — et l'écart
  est exactement ce qui est encore au comptoir. Les postes qui ne validaient pas tous les jours
  devront prendre l'habitude : c'est ce geste qui permet de rapprocher le tiroir de l'application.
- **Les ventes en attente d'avant la mise à jour ne sont pas versées deux fois.** Elles ont déjà
  leur argent en caisse ; la validation le constate et ne réécrit rien.
- **Le droit d'approuver une dépense n'est donné à aucun rôle livré.** `depenses.valider` est né
  après le jeu de permissions par défaut (`20260927000000_roles_permissions.sql`) : ni le gérant ni
  même le directeur général ne l'ont. Seul le **superadministrateur** peut approuver, parce qu'il a
  tout par nature. À cocher dans *Paramètres → Rôles & permissions* juste après la mise à jour, sur
  le rôle du gérant — sans quoi les dépenses engagées s'empileront sans que personne puisse les
  autoriser.
- **Le signe du solde d'ouverture s'inverse entre les deux imports.** Positif chez un client, c'est
  ce qu'il nous doit ; positif chez un fournisseur, c'est ce que nous lui devons. Une reprise faite
  à l'envers se corrige fiche par fiche.

### Modifié — ce qui sort de l'imprimante

Les pièces papier suivent maintenant les **modèles de la maison** : blocs aux coins arrondis,
bandeau en tête de chaque tableau et de chaque cartouche, filets intérieurs clairs, cadre
extérieur net. Un seul sens à retenir pour les bandeaux : **gris** sur les pièces de travail
qu'on classe et qu'on annote, **noir** sur la facture, la seule qui parte chez le client. Les
vingt-sept documents de l'application partagent cette feuille de style : ils changent tous.

- **La facture A4 est redessinée.** Elle porte son nom et son numéro en gros, la filiale en
  pastille, la date et l'heure en repères, le cartouche client à bandeau noir, le bloc *Détails
  des montants* avec le **net à payer en blanc sur noir**, le montant en toutes lettres sur fond
  clair, les conditions de règlement dans leur cadre, et un pied de page qui rappelle où l'on se
  présente.
- **La facture prend enfin l'en-tête de la maison.** Elle ignorait Paramètres → Entreprise et
  imprimait un « Q.C.F » écrit en dur : une maison qui changeait de nom l'imprimait quand même.
  Elle affiche désormais le logo chargé, le filigrane réglé pour sa nature, et les mentions
  légales en pied, comme les vingt-six autres pièces.
- **Le numéro de la pièce est encadré sous son titre** sur les bons : c'est par lui qu'on
  rapproche un bon d'une facture dans un classeur.
- **Le bon de livraison porte un code-barres** et **trois cadres de signature** au lieu de deux :
  le magasinier qui charge, le gestionnaire de stock qui vise la sortie, le client qui reçoit.
  C'est le visa du milieu qui permet de savoir, devant une contestation, si la marchandise est
  sortie du dépôt ou n'y est jamais passée.
- **Le bon de stock numérote ses lignes** — devant un écart on se dit « ligne 3 », pas « la ligne
  du ciment » —, écrit son total **en toutes lettres** quand il est valorisé, et offre deux cadres
  de signature au lieu de deux intitulés posés sur un trait.
- **Les cartouches portent leur intitulé sur un bandeau** (Périmètre, Période, Dépôt, Tarifs,
  Expéditeur…) : on voit ce que le bloc contient avant de le lire. Les blocs qui commencent par un
  chiffre — « 7 vente(s) · 103 825 F TTC » — n'en prennent pas : le chiffre est déjà le titre.
- **Le journal des ventes a son trait de visa** : « Visa du gérant » était posé seul, sans ligne
  où signer.

### Corrigé

- **La correction d'un bon d'entrée figeait le poste.** Le défaut le plus grave de cette version,
  et il rendait la fonction **inutilisable** : le poste se bloquait au clic, sans message. La
  méthode qui calcule l'impact d'une annulation repartait lire par `this.db` alors qu'elle était
  appelée depuis l'intérieur d'une transaction d'écriture : la transaction tenait le verrou, la
  nouvelle lecture l'attendait, et plus rien n'avançait. Et même si elle était passée, elle aurait
  lu l'état d'**avant** la transaction — la correction aurait écrit ses mouvements sur un stock
  périmé.

  La lecture prend désormais son lecteur en paramètre (`impactsDuBon(lecteur, …)`), la façade
  publique `impactCorrectionEntree` servant l'écran. La règle est inscrite au README : **dans un
  `writeTransaction`, le lecteur se passe, il ne se suppose pas.** TypeScript ne protège pas de
  cette faute — `this.db` satisfait le type attendu —, c'est donc une règle de maison, pas un
  garde-fou du compilateur.

- **La sonde de schéma était aveugle à ce qu'elle cherchait.** Elle interrogeait PostgREST en
  `head: true`, donc sans corps de réponse — alors que le refus de PostgREST *est* un corps JSON
  (`{"code":"42703","message":"column … does not exist"}`). Le poste recevait un 400 nu : ni code,
  ni message, donc ni « colonne absente » ni nom de colonne, et le bandeau se contentait d'un
  « n'a pas pu être vérifiée () » qui ne disait rien. Elle demande maintenant `limit(0)` : deux
  octets de corps, et le diagnostic revient.

- **Les signatures de bas de page n'avaient pas de ligne où se poser.** Le filet était tracé
  *au-dessus* des deux intitulés (« Le caissier », « Le gérant ») : il séparait le pied du corps
  au lieu d'offrir une ligne, et il ne restait aucune place pour écrire. Sept pièces étaient
  concernées, dont le reçu de versement et l'état des caisses.
- **Le numéro sous le code-barres se coupait en deux lignes** sur la facture : recopié au
  téléphone quand la douchette ne lit pas, c'est pourtant sa seule raison d'être.
- **Le journal de caisse laissait sa colonne « Solde » hors de l'écran.** La carte rognait ce qui
  dépassait et le tableau n'avait pas de défilement horizontal : en dessous de 1500 px de large, le
  solde courant après chaque opération — ce pour quoi on ouvre un journal — était inatteignable.
  La liste des caisses, juste au-dessus, défilait pourtant depuis toujours. Les listes des
  **familles** et des **dépôts** avaient le même défaut, corrigé au passage.

### Laissé tel quel, volontairement

- **Les groupes de champs des Paramètres** (identité de l'entreprise, fiscalité, numérotation…)
  gardent leur petit titre en capitales grises : ce sont des sections d'un formulaire, pas des
  blocs de contenu, et un bandeau bleu nuit sur chacune ferait d'un écran de réglages un tableau
  de bord. Seules les deux vraies listes du module — les comptes et les rôles — ont reçu le leur.
- **Les barres de filtres** et les écrans d'attente (« Choisissez un client… ») restent blancs :
  un outil n'est pas un bloc de contenu, et une absence de contenu n'a pas de titre à porter.
- **Les cartes d'article du point de vente** et les **compteurs de statut des livraisons** restent
  des boutons : on clique dessus pour vendre, ou pour filtrer.
- **Les coques de page** (le cadre blanc qui porte la barre d'onglets d'un module) restent
  blanches : ce sont des cadres, et les cartes vivent dedans.

### Tests

- **La chaîne complète passe à 849 assertions, aucun échec.** Chaque nouveauté est éprouvée dans le
  navigateur, pas seulement en test unitaire : `depenses.e2e.cjs` (nouveau scénario : engager,
  approuver, refuser, remettre en attente, et la caisse qui suit), `stock.e2e.cjs` (reprise et
  annulation d'un bon, poids qui apparaît et disparaît), `articles.e2e.cjs` (le poids saisi, et le
  `null` d'un article non pesé), `fournisseurs.e2e.cjs` (import, poids sur le bon de commande, la
  colonne dans l'export Excel), `clients.e2e.cjs` (import, lignes écartées, second passage sans
  doublon), `pos.e2e.cjs` (validation de journée, réouverture d'un ticket) et `pilotage.e2e.cjs`
  (raccourcis, cartes de tiers, graphe d'activité).
- **La règle du raccourci est gardée par un test.** Trois assertions vérifient qu'en vue groupe
  aucune tuile ne propose de raccourci, qu'un compte s'y déplie quand même, et qu'« Ouvrir son
  compte » y reste proposé — il bascule le périmètre en chemin.
- **Le poids est éprouvé là où il peut déraper** (`poids.test.ts`) : `0,1 × 3` vaut bien `0,3` et
  non `0,30000000000000004`, un poids de zéro reste un article *pesé*, et un tonnage signé suit une
  quantité négative (un ajustement de −20 sacs à 50 kg pèse −1 t).
- **Les douze mois d'un compte** (`activiteTiers.test.ts`) : mois silencieux comblés, fenêtre
  calculée en UTC — sinon la liste sautait un mois entre minuit et une heure à Abidjan —, et
  « rien de réglé depuis N mois » qui vaut `null` plutôt qu'un chiffre inventé quand la période
  entière est muette.
- **La correction d'un bon** (`correction.test.ts`) : le coût brut reconstitué depuis une ligne qui
  porte un coût *net* de remise — rouvrir un bon avec son net *et* sa remise retrancherait le rabais
  une seconde fois —, le passage sous zéro, et les deux refus motivés.
- **Les imports** (`importTiers`, `importFournisseurs.test.ts`) : entêtes reconnus, montants écrits
  de trois façons, dates illisibles laissées vides, et rapprochement insensible à la casse et aux
  accents.
- **Le numéro court est éprouvé de bout en bout** : format et série par nature
  (`numerotation.test.ts`, `identitePoste.test.ts`), reprise d'un poste d'avant
  la série courte, compteur mémorisé aussitôt, recherche d'un bon par l'un ou
  l'autre numéro (`bonsStockQuery.test.ts`), et à l'écran la facture, le bon de
  livraison et le bon d'entrée (`pos.e2e.cjs`, `stock.e2e.cjs`).
- **`stock.e2e.cjs` lisait « Origine : Principal » dans le bon de transfert.** Le cartouche aligne
  désormais intitulés et valeurs en deux colonnes, et le deux-points vient de la feuille de style :
  l'assertion vérifie les deux mots, non le séparateur qui les joignait.
- **`verrou.e2e.cjs` lisait le nom de la filiale sans l'avoir attendu.** L'écran verrouillé le
  reçoit d'une requête vivante distincte, qui arrive après « Poste verrouillé » et après le
  dernier utilisateur : l'assertion passait presque toujours et échouait de loin en loin — une
  fois dans la chaîne complète, jamais en lançant le scénario seul. Elle attend désormais.

---

## 0.4.0 — 3 novembre 2026

Le comptoir, revu là où il coûtait du temps : la remise, la saisie des montants, et les clients
qu'on fait patienter. Puis le magasin, où l'on ne retrouvait pas ses bons.

Puis deux choses qu'on ne voit qu'à l'usage, quand la maison grossit. Les **listes** : un catalogue
de milliers de références s'affichait d'un bloc, et les journaux s'arrêtaient en silence au plafond
de leur requête — elles se lisent maintenant page par page, et disent ce qu'elles ne montrent pas.
Les **boutons** : entre le clic et l'aperçu il s'écoulait des secondes pendant lesquelles rien ne
bougeait, on recliquait, et le travail partait deux fois.

Un nouveau menu, **Rapports**, dit enfin où se fait la marge. Et une erreur de calcul qui s'y
cachait — celle des ventes annulées après coup — est corrigée au tableau de bord comme au rapport.

L'impression, enfin, a été reprise de bout en bout : des feuilles qui se couchent quand elles
débordent, des pages qui disent d'où elles sortent, et ce que montre l'aperçu est ce qui sort de
l'imprimante.

### Modifié

- **La remise se donne en francs, sur la vente entière.** Plus de pourcentage, et plus de remise
  article par article : c'est ainsi qu'elle se négocie au comptoir — « je te fais 5 000 » — et le
  caissier n'a plus à ventiler à la main ce qu'il vient d'accorder d'un mot. Une remise plus grande
  que le ticket est ramenée au total : on ne rend pas d'argent sur une vente.
- **Le taux négocié d'un client reste**, mais converti : il propose un montant, recalculé à chaque
  article ajouté, jusqu'à ce que le caissier écrive le sien — qui tient alors.
- **La colonne `ventes.total_remise` porte désormais la remise toutes taxes**, celle que le client
  lit sur son ticket, au lieu de son équivalent hors taxes. Les deux se confondent quand la TVA est
  nulle ; les ventes déjà enregistrées ne sont pas retouchées.
- **Les proformas gardent leur taux** — un devis annonce une condition commerciale — et la
  conversion en francs se fait à la reprise au point de vente.
- **Le versement de trésorerie ne touche plus aucun compte client.** Le guichet encaisse de
  l'argent au nom de celui qui l'apporte, et rien d'autre : le champ *Client en compte* disparaît
  de *Trésorerie → Versement*, qui renvoie désormais vers *Clients → Compte client*. Régler une
  créance demande de voir les factures du client et d'imputer le règlement sur son solde ; deux
  chemins pour une même somme laissaient un client crédité deux fois, et l'écart ne se découvrait
  qu'à la relance. Les versements déjà imputés à un compte restent tels quels — ce sont des
  règlements, ils continuent de figurer au relevé du client. La liste du bas, elle, montre
  toujours les deux : ce qui est entré au guichet est entré au guichet.

### Ajouté

- **Un menu *Rapports*, et le premier d'entre eux : la marge par catégorie d'articles.** Le tableau
  de bord dit combien la maison a gagné sur une période ; il ne dit pas *où*. Le rapport éclate le
  même total — chiffre d'affaires hors taxes, coût d'achat, marge et taux de marge, par **catégorie
  d'articles** puis **article par article**, avec un graphique qui met les catégories en regard
  (en bleu ce que la marchandise a coûté, en orange ce qu'elle a rapporté). On y apprend ce qu'un
  total cache : la famille qui fait le chiffre sans faire la marge, et celle qui dort en rapportant
  beaucoup. Les articles **vendus à perte** sont signalés en tête, nommés et chiffrés — prix du
  catalogue oublié, remise de trop, ou prix d'achat qui a monté.
  Filtres : dates libres (*Ce mois*, *Mois dernier*, *Cette année*), catégorie, recherche sur le
  code ou la désignation, et un classement au choix (marge, chiffre d'affaires, taux, quantité).
  **Ce qui s'affiche est ce qui s'imprime** : *Imprimer / PDF* sort la feuille A4 couchée —
  périmètre en tête, totaux, tableau des catégories, détail par article, et deux cases à signer —
  et *Exporter Excel* rend un classeur de deux feuilles. Le rapport se lit hors ligne et se
  recalcule à chaque vente. Il demande la permission *Consulter la consolidation et les rapports*
  (directeur et gérant l'ont déjà ; un caissier ne voit ni l'entrée de menu ni la page, car elle
  donne les prix d'achat). Un directeur sans filiale choisie lit le groupe entier.
  **La remise accordée au comptoir est répartie sur les lignes de la vente** : sans cela le rapport
  aurait annoncé une marge que personne n'a gagnée. Son chiffre d'affaires est donc exactement
  celui du tableau de bord. Aucune migration.
- **La maison ajoute ses propres catégories de dépense et de recette** (Trésorerie → Dépense ou
  Entrée en caisse, le **+** à côté de la liste). Gardiennage, patente, dédouanement, honoraires :
  ce que l'application ne pouvait pas prévoir finissait dans « Autre dépense », et l'état des
  dépenses par catégorie ne disait plus rien. La catégorie se crée **la pièce en main**, au
  guichet, et elle est aussitôt choisie dans le formulaire en cours. La même fenêtre la renomme ou
  la retire de la liste de saisie ; retirée, elle continue de nommer les dépenses déjà
  enregistrées. Le code du journal est fixé à la création (*Frais de dédouanement* →
  `FRAIS_DE_DEDOUANEMENT`) et ne change plus, même après un renommage : c'est lui qui rattache
  l'historique sur tous les postes. Les catégories intégrées ne se modifient pas, et celles que
  l'application produit elle-même (vente, règlement, transfert) ne peuvent pas être reprises.
  Il faut la permission *Saisir une recette ou une dépense*.
- **Les dépenses — et les autres opérations de caisse — se filtrent et s'impriment.** Sous chaque
  formulaire de la trésorerie (versement, retrait, entrée en caisse, dépense, transfert inter
  caisse), les quinze dernières lignes laissent place à une vraie liste : période (*Aujourd'hui*,
  *Ce mois*), caisse, catégorie, recherche sur la désignation, la pièce, le bénéficiaire ou
  l'opérateur. Le compteur donne le nombre d'opérations retenues et leur total. *Imprimer / PDF*
  sort la feuille A4 de ce qui est affiché — périmètre en tête, **ventilation par catégorie** avec
  la part de chacune, liste pièce par pièce, total, et deux cases à signer — et *Exporter Excel*
  rend un classeur de deux feuilles. Aucune migration.
- **Une fiche client ou fournisseur jamais utilisée se supprime** (la corbeille, dans les deux
  répertoires) : doublon, raison sociale mal orthographiée, client de passage saisi pour rien.
  Dès qu'une vente, un règlement, un devis, une livraison, une commande ou une entrée en stock la
  nomme, l'application refuse et dit ce qui la retient — *Sommeil* et *Désactiver* restent là pour
  ce cas. Un **compte qui porte de l'argent** est retenu lui aussi, même sans aucune pièce : un
  solde d'ouverture est une créance ou une dette, l'effacer la ferait disparaître sans écriture.
  Comme pour un article, la vérification passe par le serveur — le poste ne garde que douze mois
  d'activité et ne peut pas prouver seul qu'une fiche n'a jamais servi ; hors ligne, l'application
  le dit au lieu d'effacer. Aucune migration.
- **Le stock se valorise à l'achat et à la vente** (Stock → Suivi de stock). Le bandeau donne les
  trois chiffres du périmètre affiché — *au coût*, l'argent immobilisé aux coûts moyens des
  dépôts ; *à la vente*, ce que le même stock rapporterait au prix du catalogue ; et la *marge
  potentielle* avec son taux, qui n'est pas un bénéfice puisque rien n'est vendu. Le tableau les
  détaille ligne par ligne (coût moyen, valeur d'achat, prix de vente, valeur de vente), et l'état
  du stock s'imprime désormais sur une **feuille couchée**, les deux valorisations côte à côte.
  Un article sans prix de vente compte pour zéro à la vente : l'application ne devine pas un prix.
  Aucune migration.
- **Le stock qui dort se voit** (Stock → Alertes, bloc *Rotation du stock*). Deux listes en face
  l'une de l'autre : **stock dormant**, les articles en stock sans aucune sortie depuis 30, 60, 90
  ou 180 jours au choix, rangés du plus cher au moins cher — c'est la somme immobilisée qui décide,
  pas le nombre d'articles ; et **stock actif**, ce qui est sorti sur la période, du plus sorti au
  moins sorti. Le bandeau dit combien dort et **quelle part du stock** cela représente. Une sortie,
  ici, est une vente, un déstockage ou une consommation en production : ni la casse, qui est une
  perte, ni un transfert entre dépôts, qui ne fait que déplacer la marchandise. Un article sans
  stock n'y figure pas — il ne dort pas, il manque, et les alertes s'en occupent déjà. La feuille
  A4 *Stock dormant et stock actif* s'imprime avec la dernière sortie de chaque article et un visa
  du gérant, et l'export Excel rend un classeur de deux feuilles. Aucune migration.
- **Une entrée d'achat porte la marchandise au compte du fournisseur.** Quand un fournisseur est
  désigné dans *Stock → Entrée*, la validation crée la pièce d'achat correspondante (réceptionnée,
  restant à payer) et la dette apparaît aussitôt sur son compte, à son relevé et dans la liste des
  règlements à faire — la marchandise reçue est la marchandise due. Le bon d'entrée et la pièce
  fournisseur portent **le même numéro** ; si ce numéro est déjà pris, la pièce reçoit le sien et
  cite le bon d'entrée en note. Une entrée sans fournisseur, comme un retour client, n'engage
  toujours rien. Un achat à ventiler (TVA, acompte) se saisit comme avant dans
  *Fournisseurs → Achat*.
- **La remise d'une entrée se donne en francs, sur le bon entier.** « Je vous fais 15 000 sur le
  tout » : c'est ainsi qu'elle se négocie avec un fournisseur. Le rabais est redescendu sur les
  lignes **au prorata de leur valeur** — le coût moyen du dépôt se calcule article par article —
  et la somme des parts égale toujours la remise accordée, au franc près. Le pied de la saisie et
  le bon imprimé affichent le brut, la remise et le net ; une remise plus grosse que le bon est
  refusée, elle donnerait un coût d'achat négatif. La **remise de ligne en pourcentage disparaît**
  de l'écran d'entrée (elle restait sans effet dans *Fournisseurs → Achat*) ; les bons déjà
  enregistrés continuent de s'imprimer avec la leur.
- **La date et l'heure de livraison se saisissent.** La marchandise arrive souvent la veille au
  soir et n'est saisie que le lendemain : l'entrée accepte désormais l'arrivée réelle, qui s'écrit
  sur le bon (« Livré le »), se lit dans sa colonne de l'historique des entrées et date la pièce
  portée au compte du fournisseur. Laissée vide, c'est l'heure de la saisie qui fait foi, comme
  avant.
- **Chaque écran de stock montre ses propres bons.** *Entrée*, *Sortie / Casse*, *Transfert entre
  dépôts*, *Transfert entre filiales* et *Inventaire* gagnent la bascule **Saisie / Historique**
  que *Production* avait déjà. L'historique liste une ligne par **bon** — la pièce qui a été signée,
  pas le mouvement article par article — avec sa date, son dépôt, ses articles, sa valeur et qui
  l'a saisi ; l'icône d'imprimante le réédite tel quel. On filtre par période, par dépôt, ou en
  cherchant un numéro, un article ou un motif : un bon dont une seule ligne répond reste affiché
  entier, avec tous ses totaux. Un transfert n'est compté qu'une fois bien qu'il écrive deux
  mouvements par article, et un inventaire affiche l'**écart net** signé plutôt qu'une quantité.
  Le journal complet, toutes natures mêlées, reste l'onglet *Mouvements*. Aucune migration.
- **Ventes en brouillon, partagées entre les caisses.** La touche F9 met le ticket de côté et
  libère le comptoir pour le client suivant ; la liste des tickets en attente les rend avec leur
  remise. Commencé à la caisse 1, un ticket se reprend à la caisse 2 : la liste dit d'où il vient
  et qui l'a mis de côté. Rien n'est vendu, rien ne sort du stock, aucun numéro n'est tiré — un
  brouillon n'entre dans aucun chiffre.
- **Saisie des montants groupée par milliers.** Remise et montant reçu : « 1250000 » s'affiche
  **1 250 000** pendant la frappe. Un zéro de trop se voit tout de suite au lieu de se découvrir au
  comptage du soir.
- **Retrouver un ticket par son montant.** L'écran *Ventes* gagne un champ *Montant TTC* : un
  client ne retient pas un numéro de ticket, mais il retient ce qu'il a payé. Le montant retenu
  s'écrit sur le journal imprimé.
- **Corriger un ticket en attente** (Ventes → ouvrir le ticket → *Corriger*) : quantités, articles,
  remise, client, règlement. Le numéro, la date et la caisse ne changent pas — c'est le même ticket,
  pas une vente de plus. La marchandise revient en stock et en ressort, l'encaissement est repris
  puis refait, le compte du client suit : tout se lit dans les journaux, une correction ne s'efface
  pas. Une vente **validée** ne se corrige plus, elle s'annule.
- **Le code du gérant, pour annuler une vente.** L'annulation demande désormais un code de six
  caractères en plus du motif, dicté au comptoir par le gérant. Il appartient à la filiale, se règle
  dans **Paramètres → Sécurité**, n'est jamais enregistré en clair, et se vérifie sur le poste même
  sans réseau.
- **Le caissier choisit ce qu'il imprime, à la fin de la vente** : *facture ×2 + bon de livraison*,
  *facture ×2*, ou *ticket 80 mm*. Les deux exemplaires sont réellement envoyés à l'imprimante —
  rien à régler dans la fenêtre du système — et chacun dit à qui il revient, *Exemplaire client* et
  *Exemplaire maison*. Le choix proposé d'office suit le réglage du poste ; si une livraison a été
  demandée au comptoir, c'est la liasse avec le bon qui est proposée.
- **Le bon de livraison s'imprime enfin.** Il accompagne la marchandise et ne porte aucun prix :
  code, désignation, quantité, unité, dépôt, le numéro de la facture, et deux emplacements de
  signature — le magasinier et le client, qui reconnaît avoir reçu en bon état. Quand une livraison
  a été créée avec la vente, le bon porte son numéro, l'adresse, la date prévue, le chauffeur et le
  véhicule. Son logo et son filigrane se règlent comme les autres pièces, dans
  Paramètres → Documents & impressions.
- **Un article jamais utilisé se supprime** (Catalogue, la corbeille) : faute de frappe, doublon,
  ligne d'import malheureuse. Dès qu'une ligne de vente, un mouvement de stock, une commande, un
  devis, un brouillon ou du stock dans un dépôt le nomme, la suppression est refusée et le message
  dit ce qui le retient — « Désactiver » reste là pour ce cas, et n'efface rien de son histoire.
  La vérification passe par le serveur : le poste ne garde que douze mois d'activité, il ne peut
  pas prouver seul qu'un article n'a jamais servi. Hors ligne, l'application le dit au lieu
  d'effacer. Aucune migration.

### Corrigé

- **Une vente annulée ne fausse plus la marge du mois.** Quand un ticket était annulé un jour — ou
  un mois — après avoir été fait, sa sortie de stock restait dans la période de la vente tandis que
  le retour tombait dans celle de l'annulation. Le mois de la vente affichait alors un coût sans sa
  recette, soit une perte venue de nulle part, et le mois de l'annulation le même montant en gain.
  Sur un ticket de peinture de 150 000 F, c'étaient 108 000 F de marge offerts au mois suivant. Le
  défaut touchait la *Consolidation* — les tuiles comme l'histogramme — et le *Rapport des marges*.
  Une vente annulée ne pèse désormais dans aucun mois, ni par son chiffre d'affaires ni par son
  coût. Les chiffres déjà affichés se corrigent d'eux-mêmes : rien à ressaisir, aucune migration.
- **Les polices ne viennent plus d'Internet.** *Inter* et *JetBrains Mono* étaient chargées depuis
  Google à chaque démarrage : pour une application qui tient à fonctionner hors ligne, c'était une
  promesse à moitié tenue — à la première coupure, toute l'interface changeait de caractères. Les
  deux polices sont désormais dans l'installeur (188 Ko, latin seulement), et l'application
  n'appelle plus aucun serveur extérieur pour s'afficher. Les pièces imprimées, elles, n'étaient
  pas concernées : elles s'écrivent en Arial, qui est sur la machine.
- **Ctrl+P ne tronque plus l'écran courant.** Chaque écran a son bouton *Imprimer / PDF*, qui reste
  le bon chemin ; mais pour qui tape Ctrl+P, la liste sortait amputée de ses dernières colonnes,
  sans rien qui le signale — un tableau garde sa largeur naturelle et c'est son cadre qui défile,
  or un cadre qui défile ne défile plus sur du papier, il coupe. L'écran s'imprime maintenant
  couché, sans la barre latérale ni les boutons, et réduit de ce qu'il faut : **ce qui tient à
  l'écran tient sur la feuille**.
- **Une page détachée d'une liste dit d'où elle sort.** Les neuf listes reprises ci-dessous
  portaient leur total au pied du tableau, et rien d'autre : la page 2 d'une liste de trois pages
  ne disait ni ce qu'elle listait, ni pour quelle filiale, ni à quelle date. Le total redescend
  avec les lignes qu'il additionne, et le pied — répété au bas de chaque page par l'imprimante —
  porte désormais l'identification de la feuille, comme sur les autres listes de la maison.
- **Les listes imprimées ne coupent plus une ligne en deux.** La situation des comptes clients, la
  balance générale fournisseurs, les historiques de versements et de règlements, les relevés de
  compte client et fournisseur, la liste du personnel, la feuille de présence et la fiche
  d'émargement sortaient en tableau nu : un saut de page pouvait trancher une ligne par le milieu,
  et une liste large débordait de la feuille. Elles reprennent le gabarit des autres listes —
  caractères resserrés, et une ligne reste entière sur sa page.
- **Ce que montre l'aperçu est ce qui sort de l'imprimante.** Par économie d'encre, le navigateur
  supprime les fonds : les bandes grises des entêtes de colonnes, le bandeau du titre et surtout le
  cadre **FACTURE ANNULÉE** sortaient en blanc. Une facture annulée doit se reconnaître de loin
  dans un classeur ; ces fonds s'impriment désormais. Et les marges d'une feuille A4 passent de
  4 mm à 10 mm — 4 mm, c'est la marge du ticket de caisse, qui tient sur 72 mm de rouleau ; sur une
  A4, beaucoup d'imprimantes ne savent rien poser à moins de 5 mm du bord. La feuille imprimée fait
  désormais exactement la largeur de son aperçu, colonne pour colonne.
- **Les tableaux ne coupent plus les mots en quatre.** Sur une fenêtre étroite, une désignation
  d'article, une raison sociale ou un numéro de bon se brisaient sur trois lignes et la liste
  devenait illisible. Chaque tableau garde désormais sa **largeur naturelle** et c'est son cadre
  qui défile horizontalement : une ligne reste une ligne. Les colonnes de texte libre (adresse,
  motif, articles d'un bon) gardent leur largeur bornée et leurs points de suspension, avec le
  texte entier en infobulle.
- **Un achat réceptionné dans *Fournisseurs* marque enfin sa provenance** sur les mouvements de
  stock qu'il crée, comme le fait une entrée saisie dans *Stock → Entrée*. Jusqu'ici le journal ne
  savait pas de qui venait cette marchandise : le filtre par fournisseur de l'onglet *Mouvements*
  l'ignorait, et une fiche fournisseur paraissait effaçable alors qu'elle avait livré. Les
  mouvements déjà enregistrés ne sont pas retouchés.

### Modifié — l'habillage de l'application

- **L'application prend les couleurs de la maison.** Barre latérale **bleu nuit** au lieu du bleu
  vif, logo QCF en tête, et un **orange** qui ne sert plus qu'à montrer du doigt : l'écran où l'on
  se trouve dans le menu, l'onglet courant, le bouton qui fait la chose (*Nouvel article*,
  *Nouvelle caisse*). Un orange qui servirait à décorer ne montrerait plus rien.
- **Les chiffres se retrouvent à leur couleur.** Une rangée de huit tuiles blanches se relisait en
  entier pour trouver la bonne ; chacune porte désormais sa teinte et sa pastille — l'argent qui
  entre en bleu, la marge en orange, la trésorerie en vert, les créances en rouge. La teinte dit
  la nature du chiffre, jamais s'il est bon : c'est à l'évolution de le dire.
- **Les blocs d'un écran ont une tête.** Les cartes du tableau de bord prennent un bandeau bleu
  nuit avec leur icône, au lieu de se fondre les unes dans les autres sur le fond gris.

### Ajouté — pagination des listes

- **Les listes se lisent page par page.** Le catalogue de la maison compte des milliers de
  références : les afficher d'un coup rendait la page lourde à ouvrir et interminable à parcourir,
  et l'on descendait sans jamais savoir où l'on en était. Chaque liste se lit désormais par pages
  de 50 — 25, 100 ou 200 au choix —, avec une barre qui dit ce qu'on lit (« 51 à 100 sur 312
  articles ») et les numéros de page. Un filtre ou une recherche ramène en première page : rester
  en page sept donnerait un tableau vide alors que la liste ne l'est pas.
- **Vingt écrans suivent** : catalogue, clients et fournisseurs (répertoires, comptes, versements,
  règlements, proformas, commandes), stock (suivi, mouvements, alertes, inventaire, bons), ventes,
  livraisons, trésorerie, historiques, journal d'audit et le détail du rapport des marges. Les
  listes courtes — familles, dépôts, employés, caisses, utilisateurs, rôles — n'ont rien gagné à
  être coupées et restent d'un seul tenant.
- **L'impression et l'export ne sont pas paginés** : ce qui part sur le papier ou dans Excel reste
  la liste entière, quelle que soit la page qu'on regardait.
- **Une liste arrêtée par le plafond de sa requête le dit.** Les journaux ne lisent que les
  dernières centaines de lignes — un poste ne garde pas tout —, et une liste qui s'arrête pile sur
  ce plafond le signale au lieu de laisser croire que le compte est bon.

### Modifié — les boutons qui font attendre

- **Un bouton qui travaille le dit, et ne se laisse plus cliquer deux fois.** Entre le clic sur
  *Imprimer* et l'aperçu d'un catalogue de mille références, il s'écoule une à trois secondes
  pendant lesquelles rien ne bougeait : on recliquait, et le travail partait deux fois — deux
  boîtes d'enregistrement pour un même export, deux suppressions demandées au serveur. Les
  soixante-douze boutons qui font attendre — impressions, exports Excel, imports, validations de
  bons, enregistrements de fiches, suppressions vérifiées auprès du serveur — se désarment
  désormais pendant leur travail, montrent un tourniquet à la place de leur icône et disent ce
  qu'ils font : *Impression…*, *Export…*, *Validation…* Ils reviennent **quoi qu'il arrive**, y
  compris quand l'opération échoue.
- Les boutons immédiats — *Fermer*, *Annuler*, le choix d'un onglet, l'ajout d'une ligne — n'ont
  rien gagné à être habillés et restent tels quels.

### Modifié — impression

- **Une feuille trop large se couche d'elle-même.** Jusqu'ici l'orientation se décidait à la main,
  document par document : la situation des comptes clients et le suivi de stock sortaient debout
  sur une A4 où leurs colonnes ne tenaient pas, et le navigateur les resserrait en coupant les mots.
  Chaque feuille est maintenant mesurée avant d'être imprimée, et passe en **paysage** si son
  tableau le plus large déborde. Les pièces étroites — reçus, factures, bons — ne bougent pas.

### Modifié — tableaux à l'écran

- **Un tableau a maintenant un haut et une ligne courante.** L'entête portait le même gris pâle
  qu'une ligne de total et s'y confondait ; il prend un fond bleuté de la couleur de la maison et
  un trait plus épais qui ferme le bandeau. La ligne survolée, ou celle qui tient le clavier,
  s'éclaire à son tour, avec un filet en tête de ligne pour la seconde. Les lignes qui portent déjà
  une couleur — une alerte de stock, un total — gardent la leur : la teinte se pose par-dessus au
  lieu de l'effacer. Les 58 tableaux de l'application suivent, d'un seul réglage.

### Modifié — menu Stock

- **Le menu Stock s'ouvre sur les alertes.** *Alertes* passe en tête du sous-menu et devient
  l'écran d'accueil de `Stock` : ce qui manque se voit avant qu'on saisisse quoi que ce soit. Les
  autres sous-écrans gardent leur ordre et leur adresse — `#/stock/suivi` reste `#/stock/suivi`.
- **La liste des transferts inter-filiales est passée derrière *Historique***, dans l'onglet
  *Transfert entre filiales*. C'est de là que se fait toujours une réception : un clic de plus
  qu'avant.

### Attention

- **Aucune vente ne peut être annulée tant que le gérant n'a pas posé le code d'annulation de sa
  filiale** (Paramètres → Sécurité). C'est le premier geste après la mise à jour : sans lui, une
  vente saisie par erreur ne se rattrape que par une correction, et pas du tout si elle est validée.

### Base de données

- Appliquer `supabase/migrations/20261102100000_categories_tresorerie.sql` (table
  `categories_tresorerie`, les catégories de recette ou de dépense ajoutées par une filiale ;
  les catégories intégrées restent dans le code de l'application, pour qu'elles ne puissent pas
  disparaître sous les mouvements qui les portent). Écriture réservée à la permission
  *Saisir une recette ou une dépense*.
- **Redéployer les règles de synchronisation** (PowerSync → Sync Streams → Deploy) après cette
  migration : c'est une table nouvelle, et sans redéploiement elle ne descendra pas sur les postes
  — les catégories ajoutées s'afficheraient alors sous leur code (`FRAIS_DE_DEDOUANEMENT`) dans le
  journal de caisse des autres machines.
- Appliquer `supabase/migrations/20261102000000_entree_remise_globale_livraison.sql` (deux colonnes
  sur `mouvements_stock` : `remise_montant`, la part de la remise du bon portée par la ligne, et
  `date_livraison`, l'arrivée réelle de la marchandise). Les règles de synchronisation n'ont pas à
  être redéployées : le flux lit `SELECT * FROM mouvements_stock`.
- Appliquer `supabase/migrations/20261030000000_code_annulation.sql` (une colonne
  `parametres_filiale.code_annulation`, qui ne garde qu'une empreinte PBKDF2 du code — jamais le
  code lui-même). Les règles de synchronisation n'ont pas à être redéployées : le flux lit
  `SELECT * FROM parametres_filiale` et la publication PowerSync porte la nouvelle colonne d'office.
- Appliquer `supabase/migrations/20261029000000_ventes_brouillons.sql` (table `ventes_brouillons`,
  une ligne par ticket mis de côté, portée par la filiale).
- **Redéployer les règles de synchronisation** (PowerSync → Sync Streams → Deploy) : sans cela un
  brouillon restera sur la machine qui l'a pris, sans message d'erreur — c'est exactement ce qu'on
  cherchait à corriger.
- Les brouillons ont leur **table** et non un statut sur `ventes` : un statut serait entré dans
  toutes les requêtes qui disent `statut <> 'ANNULEE'` (chiffre d'affaires, marge, encaissé,
  impayés, cumuls du compte client calculés par trigger), et une seule oubliée gonflait le chiffre
  d'affaires en silence.

---

## 0.3.1 — 28 octobre 2026

Ce qui bouge entre les filiales se voit au tableau de bord, marchandise comprise.

### Ajouté

- **La marchandise en route au tableau de bord.** Un transfert de stock entre filiales sort la
  marchandise d'un dépôt sans la faire entrer dans un autre : la valeur du stock ne la compte plus.
  La tuile l'annonce sous le montant (« + 1 250 000 F en route, dans aucun dépôt »), le bandeau de
  vigilance réclame la confirmation de réception, et la filiale destinataire lit « à recevoir »
  avec « à faire entrer en stock ». Même règle que pour les espèces : au groupe, un bon n'est
  annoncé qu'une fois, du côté du départ.
- **Les bons de livraison en cours au bandeau de vigilance.** Ceux qui restent à préparer ou qui
  sont partis chez le client, à côté de ceux qui sont en retard : un engagement pris se suit, même
  quand il n'est pas encore en faute.
- La feuille A4 et l'export Excel du tableau de bord reprennent les quatre colonnes.

---

## 0.3.0 — 26 octobre 2026

L'identité de la maison se règle depuis l'application, et l'argent qui voyage entre filiales
cesse d'être invisible : il figure au tableau de bord des deux côtés, et il part avec une pièce
signée.

### Ajouté

- **Paramètres « Entreprise », filiale par filiale.** Sept sections : identité (raison sociale,
  forme juridique, RCCM, n° CC, compte contribuable), coordonnées, logos et filigrane, fiscalité
  (assujettissement à la TVA, taux, prix saisis TTC ou HT, devise, mentions légales), formats de
  documents par nature de pièce, préfixes de numérotation, rôles, utilisateurs et préférences du
  poste. Les **vingt-sept documents A4** de l'application prennent leur en-tête ici : l'identité de
  la maison se règle une fois.
- **Les fonds en route au tableau de bord.** Des espèces parties d'une caisse et pas encore
  encaissées ailleurs ne sont dans aucune caisse. La tuile Trésorerie les annonce sous le montant
  (« + 300 000 F en route, pas encore en caisse ») sans jamais les y ajouter, et le bandeau de
  vigilance réclame la confirmation de réception.
- **La filiale destinataire voit ce qui lui arrive.** Elle lit « 300 000 F à recevoir » et
  « à encaisser à la réception ». Les deux colonnes décrivent le même billet vu des deux bouts :
  elles ne s'additionnent jamais, et en vue groupe un bon n'est annoncé qu'une fois.
- **Bordereau de transfert de fonds.** La pièce qui voyage avec l'argent : montant en chiffres et en
  toutes lettres, porteur à nommer à la main, et **deux cachets signés du gérant ou du directeur**
  — l'un autorise la sortie des fonds, l'autre reconnaît avoir reçu la somme. Un transfert annulé
  s'imprime pour le classement, barré d'un « ne vaut pas remise de fonds » et sans case à signer.
- **Drapeaux sur la page de connexion**, dessinés en SVG : Windows n'a pas les glyphes d'émoji
  correspondants et afficherait « CI ».
- **Guide de l'utilisateur**, seize chapitres en A4, livré en PDF à côté de l'installeur.
- **`supabase/outils/reinitialiser_essais.sql`** : vide les données saisies et pose trois comptes
  d'essai, en gardant la charpente (filiales, dépôts, caisses, familles, rôles, fiches d'entreprise).

### Corrigé

- **Le directeur arrivait sur une page vide.** En vue consolidée, le tableau de bord n'avait aucune
  filiale à montrer ; il mène maintenant à la consolidation.
- **Le périmètre ne commandait pas l'écran.** Changer de filiale dans le sélecteur ne changeait ni
  la consolidation ni le tableau de bord.
- **La maison mère était introuvable dans le sélecteur.** Elle n'est pas une holding : c'est la
  filiale où siège la direction, et elle vend comme les autres.
- **Un formulaire perdait la saisie en cours** quand une mise à jour arrivait par la
  synchronisation.

### Base de données

- Appliquer `supabase/migrations/20261025000000_configuration_entreprise.sql` (table
  `parametres_filiale`, une fiche par filiale, permission `parametres.entreprise`).
- **Redéployer les règles de synchronisation** (PowerSync → Sync Streams → Deploy) : sans cela les
  postes n'auront pas la fiche, et l'écran Paramètres le dira.

### Attention

- Les documents imprimés prennent l'en-tête de la fiche d'entreprise. Tant qu'elle n'est pas
  remplie, ils sortent avec le nom de la filiale et ses initiales — complétez
  **Paramètres → Entreprise** avant de faire circuler des pièces.

---

## 0.2.0 — 20 octobre 2026

Six défauts d'architecture local-first relevés en audit, traités l'un après l'autre. Aucun n'était
visible à l'écran ; tous pouvaient faire perdre des données.

### Ajouté

- **Tableau de bord du gérant et du directeur.** Le même écran pour deux périmètres —
  une filiale, ou le groupe entier —, commandé par une période unique (aujourd'hui,
  7 jours, ce mois, 12 mois) avec l'évolution par rapport à la période précédente de
  même durée. Huit chiffres : chiffre d'affaires, **marge commerciale**, **résultat
  estimé**, trésorerie, créances, dettes fournisseurs, valeur du stock et bons de
  livraison en attente — plus un bandeau de ce qui réclame une décision. Quatre
  graphiques : chiffre d'affaires et marge barre par barre, état du stock (rupture,
  dormant, sous le minimum, actif), chiffre d'affaires par famille et par client,
  ancienneté des impayés. Le tout s'imprime en A4, et la vue groupe s'exporte en Excel.
- **Rôles et permissions (module Paramètres).** Les droits ne se déduisent plus du profil : on crée un
  rôle depuis l'application (« Chef de rayon », « Contrôleur de gestion »…), on coche ses permissions
  module par module, et on l'affecte à un compte. Le menu ne montre que ce que le rôle ouvre, et une
  URL tapée à la main est refusée avec son motif. Cinq rôles sont livrés (superadministrateur,
  directeur général, gérant de filiale, caissier, magasinier) ; les comptes existants reçoivent celui
  qui correspond à leur profil. Le tableau des droits et la liste des comptes s'impriment en A4 avec
  deux visas et s'exportent en Excel.
- **Compte superadministrateur livré.** `superadmin@cisse-freres.ci` / `SuperAdmin@2026` — mot de passe
  public, que l'application exige de changer à la première connexion avant de laisser faire quoi que ce
  soit d'autre.
- **Cumuls calculés par Postgres.** Le stock d'un dépôt, le solde d'une caisse, puis les comptes des
  clients et des fournisseurs sont désormais calculés par le serveur, par deltas tirés des journaux et
  des pièces. Deux postes hors ligne qui vendent le même article, ou au même client, s'additionnent au
  lieu de s'écraser. Le poste continue de tenir ses valeurs en local pour l'affichage immédiat, mais
  ne les envoie plus.
- **Un espace de numéros par poste.** Les numéros de pièces deviennent
  `PREFIXE-POSTE-AAAAMMJJ-XXXXXX` : un code tiré une fois par machine, et un suffixe de 6 caractères
  au lieu de 4. Risque qu'un numéro soit tiré deux fois : de ~76 % par an et par caisse à 0,14 %.
- **Écritures refusées mises de côté.** Un refus définitif du serveur (doublon, champ obligatoire,
  règle de sécurité) ne fait plus disparaître l'écriture en silence : elle est conservée sur le poste
  avec son motif en clair, le bandeau de synchronisation la signale, et un gérant décide — réessayer
  ou abandonner.
- **Contrôle de l'horloge du poste.** L'écart avec le serveur est mesuré sur le jeton signé par
  Supabase, à chaque connexion. Au-delà de 2 minutes, bandeau d'avertissement ; au-delà de 15 minutes,
  **la caisse ne s'ouvre pas** — un ticket mal daté ne se rattrape pas.
- **Contrôle d'accord avec le serveur au démarrage.** Les colonnes attendues sont sondées sur
  Supabase, les flux attendus lus dans l'état de synchronisation. Une migration oubliée est annoncée
  nommément (« `mouvements_stock` n'a pas la colonne `remise_percent` ») au lieu de bloquer la file
  d'envoi en silence.
- **Code du poste** visible dans Point de vente → Changer, à coller sur la machine.

### Ajouté

- **Alertes de stock : filtres, impression et export Excel.** Le sous-menu Stock → Alertes se filtre
  par nature (ruptures, stocks faibles, ou les deux), par dépôt, par famille et par recherche. Le
  bouton *Imprimer / PDF* sort un document A4 du périmètre retenu — la liste de commande, avec pour
  chaque article la quantité à commander et son coût estimé, le total à engager, et un visa du gérant.
  *Exporter Excel* produit le même périmètre en classeur.

  La quantité à commander vise le stock maximum quand il est renseigné, sinon deux fois le minimum ; un
  stock négatif creuse la commande d'autant au lieu d'être ignoré. Le document signale aussi les
  articles **sans seuil**, qui ne déclencheront jamais d'alerte.

  Filtrer par dépôt ne fait plus disparaître un article absent de ce dépôt : il y figure en rupture,
  ce qui est précisément l'information recherchée.

- **Menu Historiques.** Les pièces déjà passées sont réunies sous un même menu : ventes, commandes
  fournisseurs, entrées en stock (achat), transferts inter-dépôt, productions, déstockages et casses,
  inventaires. Chaque section donne la même chose — une liste de pièces filtrée par période, par dépôt
  et par recherche, le total en bas, *Imprimer / PDF* et *Exporter Excel* — et rouvre la pièce
  d'origine d'un clic pour la rééditer.

  Les écrans de saisie n'ont pas bougé : l'historique relit, il ne saisit pas.

- **Les sorties de stock gardent leur valeur.** Un transfert, un déstockage ou une casse n'enregistrait
  aucun coût : le bon ne disait pas ce qu'il avait coûté, et le coût moyen d'aujourd'hui ne le dirait
  plus jamais exactement. Chaque sortie retient désormais le coût moyen du dépôt au moment où elle
  part — une casse de trois sacs se chiffre enfin.

- **Facture d'achat fournisseur.** Un achat réceptionné produit désormais sa facture A4 : n° et
  code-barres, date et heure, opérateur, dépôt, nature de la pièce, cartouche fournisseur (RC, CC,
  adresse, contact), lignes valorisées, totaux (brut HT, remise, net HT, TVA, net à payer), **net à
  payer en toutes lettres** et conditions de règlement à cocher. Elle s'imprime aussitôt la saisie
  validée, et se réédite depuis la fiche du fournisseur ou depuis les bons de commande.

  Elle ne porte que la marchandise **reçue** : une commande livrée à moitié ne se facture pas en
  entier, et le document annonce la réception partielle.

- **Liste des caisses : tableau, filtres, impression et export Excel.** Les cartes ne tenaient plus
  dès qu'une maison a dix ou quinze caisses. Trésorerie → Liste des caisses est désormais un **état des
  caisses** : une ligne par caisse avec solde d'ouverture, entrées, sorties, solde de clôture et solde
  du jour, le total en bas, et des filtres (recherche, caisses actives / fermées / mouvementées /
  soldes négatifs, période). *Imprimer / PDF* sort l'état A4 du périmètre retenu, *Exporter Excel* le
  même périmètre ; le journal de caisse s'exporte aussi en classeur.

  Sur une période passée, le solde du jour et le solde de clôture ne disent pas la même chose : les
  deux colonnes sont là, et l'écart se lit.

- **Transfert de stock entre filiales.** Nouveau sous-menu Stock → *Transfert entre filiales* : la
  marchandise sort du dépôt de départ dès l'envoi et le bon reste **en transit** ; la filiale
  destinataire la fait entrer dans le dépôt de son choix à l'arrivée. L'expéditeur peut annuler tant
  que rien n'est arrivé (la marchandise rentre au dépôt de départ). Le bon est visible des deux côtés.

  Le **bon de transfert A4** s'imprime à tout moment depuis l'historique : numéro et code-barres,
  expéditeur et destinataire avec leurs dépôts, transporteur, lignes valorisées au coût du dépôt de
  départ, total, et **un cachet pour chaque filiale**. L'historique se filtre par période, par sens
  (envois / réceptions), par filiale et par statut, et s'exporte en Excel.

  Les catalogues étant propres à chaque filiale, c'est le **code article** qui fait le lien : à la
  réception, un article inconnu de la filiale destinataire est créé avec le prix de vente de
  l'expéditeur — la marchandise est déjà dans la cour, elle ne peut pas être refusée — et l'écran
  annonce nommément les créations à vérifier.

### Corrigé

- **Impressions de listes : catalogue, journal des ventes, état du stock.** « Imprimer » envoyait la
  page entière à l'imprimante — menu latéral et barre d'outils compris — et la liste s'arrêtait à ce
  qui tenait dans la fenêtre : un catalogue de 104 articles sortait sur une seule feuille tronquée.
  Les trois écrans produisent désormais un document A4 à part, avec l'en-tête de la maison, le
  périmètre de la liste (filtres en vigueur), un récapitulatif, et un tableau qui se poursuit de page
  en page — entêtes de colonnes répétées en haut, identification répétée en bas.
  « Imprimer → Enregistrer au format PDF » donne un PDF propre, sans bibliothèque supplémentaire.

  Le **journal des ventes** porte le récapitulatif de caisse (chiffre d'affaires, encaissé ventilé par
  mode de paiement, vendu à crédit, en attente de validation, ventes annulées hors totaux) et un
  emplacement de visa. L'**état du stock** porte la valorisation au coût moyen, le compte des ruptures
  et des stocks faibles, et signale les quantités négatives à régulariser.

### Modifié

- **Le journal d'audit n'est plus synchronisé** sur les postes : il se consulte sur le serveur, en
  ligne. Seul écran de l'application à exiger le réseau, et il le dit quand il ne l'a pas.
- **L'activité ne descend plus que sur douze mois glissants**, sauf ce qui n'est pas soldé — vente non
  réglée, commande ouverte, livraison à faire, transfert en transit restent sur le poste quel que soit
  leur âge. Les écrans d'historique l'indiquent.
- Les codes de tiers (`CLI-`, `FOU-`, `EMP-`) passent de 5 à 6 caractères.
- La **marge** n'était calculée nulle part : elle l'est désormais à partir du coût
  d'achat que chaque sortie de vente garde depuis la livraison précédente. Les pièces
  enregistrées avant cette règle retombent sur le coût moyen actuel du dépôt, faute de
  mieux, et les écrans le disent.
- Les trois vérifications écrites en dur dans l'interface — valider une vente, vendre malgré un stock
  insuffisant, décider du sort d'une écriture refusée — deviennent des permissions (`ventes.valider`,
  `ventes.forcer_stock`, `sync.decider`) : elles se retirent ou s'accordent rôle par rôle.
- **Page de connexion.** La mention « Architecture PowerSync · Local-First » laisse la place aux
  drapeaux des pays où la maison et ses fournisseurs travaillent. Le numéro de version affiché vient
  désormais du manifeste : il ne peut plus mentir.

### Corrigé

- **Un poste dont les rôles n'étaient pas encore arrivés se retrouvait vide** — menu compris, pour le
  superadministrateur comme pour les autres. Les rôles se synchronisent comme le reste et peuvent
  arriver après le premier démarrage ; faute de mieux, le poste retombe désormais sur les permissions
  de son profil et un bandeau dit laquelle des deux situations c'est (rôles pas encore descendus, ou
  aucun rôle affecté). Un écran vide au comptoir n'est pas une option.

### Base de données

À appliquer **avant** de déployer les postes (les quatre premières l'ont été le 18/10/2026) :

| Migration | Ce qu'elle fait |
| --- | --- |
| `20260921000000_remise_ligne` | remise par ligne sur les entrées et les bons de commande |
| `20260922000000_cumuls_serveur` | stock et solde de caisse calculés par Postgres |
| `20260923000000_horodater_lignes_vente` | `created_at` sur `lignes_vente` (sans quoi son flux ne peut pas être borné) |
| `20260924000000_fenetre_historique` | colonne `dans_fenetre` + rafraîchissement quotidien (pg_cron) |
| `20260925000000_cumuls_tiers` | comptes clients et fournisseurs calculés par Postgres |
| `20260926000000_transfert_stock_filiales` | bons de transfert de stock entre filiales (`transferts_stock`, `lignes_transfert_stock`) |
| `20260927000000_roles_permissions` | rôles, permissions, compte superadministrateur livré (`roles`, `roles_permissions`, `utilisateurs.role_id`) |

⚠ `20260927000000` crée un compte dont le mot de passe est public : se connecter avec
`superadmin@cisse-freres.ci` / `SuperAdmin@2026` et en changer tout de suite (l'application l'exige).

Puis, dans le dashboard PowerSync : coller `supabase/sync-streams.yaml` → **Validate** → **Deploy**.
Et vérifier que le rendez-vous quotidien `rafraichir_fenetre_historique()` existe (pg_cron), sans quoi
la fenêtre d'historique reste figée.

Outils : `supabase/outils/verifier_cumuls.sql` (lecture seule) compare les cumuls stockés aux journaux
et aux pièces ; `supabase/outils/reparer_cumuls.sql` les remet d'accord, hors heures d'ouverture.

### Attention

- Un poste dont l'horloge est fausse de plus d'un quart d'heure **ne peut plus vendre** tant qu'elle
  n'est pas réglée.
- Changer de filiale sur un poste est refusé tant qu'une écriture mise de côté attend une décision.

---

## 2026-10-12 — installeur Windows

### Ajouté

- **Catalogue** : import fidèle des exports Excel (`ETAT_LISTEARTICLE`), détection des en-têtes au
  lieu d'un décalage fixe, et fiche article imprimable (mouvements, indicateurs, code-barres).
- **Point de vente** : choix du format à l'impression — ticket 80 mm ou facture A4 — mémorisé par
  machine ; réédition de la facture depuis le module Ventes, mention « annulée » comprise.
- **Stock** : fournisseur renseignable sur une entrée ; bons de mouvement imprimables (entrée, sortie,
  transfert, inventaire) avec stock avant/après, code-barres et signatures.
- **Remise de ligne** à la saisie d'une entrée et d'un bon de commande, et **export Excel** des bons.

### Corrigé

- Une remise absente ou illisible produisait `NaN`, qui aurait empoisonné le coût moyen pondéré sans
  retour possible. Trois protections : champ borné à la frappe, schéma de validation, règle métier.
- Le champ de remise acceptait 150 % et préfixait les chiffres tapés d'un `0`.
- Le filtre par fournisseur du journal de stock ne faisait rien (dépendance oubliée dans un mémo).
- Fiche article : une boucle de requêtes sans fin sur la période affichée.
- La couverture en jours était calculée sur une vente quotidienne déjà arrondie.
- **Une file d'envoi bloquée par le serveur s'affichait « Synchronisé » en vert** pendant qu'elle
  grossissait. Le bandeau distingue maintenant hors ligne, synchronisé et envoi bloqué.

---

## 2026-10-09 — module Trésorerie

Sous-menu complet : versement, retrait, entrée, transferts entre caisses et entre filiales, dépense,
et journal de caisse avec reçus imprimables.

---

## 2026-09-18 — premier installeur Windows

- Compilation croisée NSIS via Docker (`apps/desktop/scripts/windows/build.sh`) et checklist de
  recette (`CHECKLIST-WINDOWS.md`).
- **Fournisseurs** : fiche à onglets, compte, historique, bons de commande, relance.
- **Clients** : fiche enrichie, proforma transformée en facture, compte, versements lettrés, relance.
- **Employés** : fiches (photo, contrat), pointage, paie, paiement.
- **Stock** : production (matières → produits, coût de revient).

---

## 2026-09-17 — le poste partagé

- **Verrouillage du poste** au lieu d'une déconnexion qui effaçait la base locale.
- **Déverrouillage hors ligne** par n'importe quel utilisateur de la filiale, grâce à une empreinte
  PBKDF2 synchronisée dans sa fiche (jamais le mot de passe).
- Confirmations applicatives : `window.confirm` est inerte dans la WebView Tauri.
- Totaux TTC arrondis au franc ; une livraison ne se réactive plus si la vente est annulée.

---

## 2026-09-16 — socle local-first (phases 0 et 1)

- Schéma Postgres, règles de synchronisation PowerSync (Sync Streams edition 3), types partagés.
- Périmètre par utilisateur (`acces_filiales`) : un gérant voit sa filiale, le directeur voit tout.
- Domaines portés sur PowerSync : Catalogue, Stock, Clients, Ventes, Fournisseurs, Trésorerie,
  Livraisons, Audit, Dashboard, Consolidation.
- Structure en couches (`core/` sans React → `infrastructure/` → `presentation/`), typage strict.
- Scénario e2e de synchronisation réelle Supabase/PowerSync.
