import { estPermission } from './permissions';

/**
 * Quelle permission ouvre quel écran.
 *
 * **Pourquoi cette table existe.** Le menu cachait déjà les entrées qu'un rôle
 * n'ouvre pas, et le commentaire qui décrivait ce champ affirmait « la page
 * elle-même refuse, car une URL se tape à la main ». Elle ne refusait pas :
 * aucune route n'était gardée. `RequireAuth` ne vérifie que l'authentification
 * — qui est là —, jamais l'autorisation — ce qu'il a le droit de voir. Un
 * caissier qui tapait `#/employes` voyait toutes les rémunérations, et le
 * raccourci d'un écran vers un autre passait de même à côté du menu.
 *
 * **Pourquoi dans le domaine.** La table vivait dans `MainLayout`, mêlée aux
 * icônes et aux libellés. Le menu et la garde de route doivent dire la même
 * chose : s'ils divergent, l'entrée disparaît mais la page s'ouvre, ou
 * l'inverse. Une seule table, lue par les deux, et une fonction pure qu'un
 * test peut interroger sans monter React.
 *
 * **Ce que cette garde n'est pas.** Elle ne protège pas les données : le poste
 * détient déjà, dans son SQLite local, tout ce que les règles de
 * synchronisation lui ont envoyé. La vraie barrière est la RLS du serveur,
 * qui décide ce qui descend. Cette table est là pour qu'un écran ne s'ouvre
 * pas à qui n'a rien à y faire — elle ferme la porte, pas le coffre.
 */
export interface AccesEcran {
  /** Premier segment du chemin, sans la barre : `/stock/inventaire` → `stock`. */
  segment: string;
  /**
   * Section — l'onglet, dans l'adresse `/<segment>/<section>`.
   *
   * Absente, la ligne vaut pour **tout le module** : c'est le droit d'y entrer.
   * Présente, elle ne vaut que pour cet onglet-là et l'emporte sur celle du
   * module. Plusieurs des gestes les plus lourds de l'application ne sont pas
   * des boutons mais des onglets entiers — saisir un inventaire, pointer les
   * présences, payer les salaires, transférer des fonds entre filiales. Les
   * garder ici les protège tous du même mouvement, et filtre le sous-menu par
   * la même occasion.
   *
   * Un onglet que la table ne nomme pas hérite du droit d'entrer dans son
   * module : les onglets de simple lecture s'ouvrent donc ensemble, comme
   * avant.
   */
  section?: string;
  permission: string;
  /**
   * La phrase que lit celui à qui l'écran se ferme.
   *
   * Trois écrans avaient la leur, écrite pour eux : « La consolidation ne vous
   * est pas ouverte » dit mieux les choses qu'un « cet écran » qui vaudrait
   * pour n'importe lequel. Ces refus vivaient dans les pages, où ils sont
   * devenus inatteignables dès que la route s'est gardée ; la phrase les suit
   * ici plutôt que de se perdre. Les autres écrans s'accommodent du message
   * général — et peuvent recevoir le leur le jour où quelqu'un l'écrit.
   */
  refus?: string;
}

export const ACCES_ECRANS: readonly AccesEcran[] = [
  { segment: 'pos', permission: 'pos.encaisser' },
  { segment: 'ventes', permission: 'ventes.lire' },
  { segment: 'articles', permission: 'articles.lire' },
  { segment: 'stock', permission: 'stock.lire' },
  { segment: 'clients', permission: 'clients.lire' },
  { segment: 'fournisseurs', permission: 'fournisseurs.lire' },
  { segment: 'tresorerie', permission: 'tresorerie.lire' },
  /*
   * La dépense se lit avec la trésorerie : c'est le même argent, et le même
   * droit d'en connaître le détail. L'approbation, elle, demande
   * `depenses.valider` — c'est l'écran qui le vérifie, pas la porte.
   */
  { segment: 'depenses', permission: 'tresorerie.lire' },
  { segment: 'livraisons', permission: 'livraisons.lire' },
  { segment: 'employes', permission: 'employes.lire' },
  /*
   * Les rapports lisent les mêmes chiffres de gestion que la consolidation,
   * prix d'achat et marges compris : un seul droit pour les deux.
   */
  { segment: 'consolidation', permission: 'consolidation.lire', refus: 'La consolidation ne vous est pas ouverte.' },
  { segment: 'rapports', permission: 'consolidation.lire', refus: 'Les rapports de gestion ne vous sont pas ouverts.' },
  { segment: 'historiques', permission: 'historiques.lire' },
  { segment: 'audit', permission: 'audit.lire' },
  { segment: 'parametres', permission: 'parametres.lire', refus: 'Les paramètres ne vous sont pas ouverts.' },

  /*
   * Les onglets qui demandent plus que de savoir lire.
   *
   * Ceux qu'on ne trouve pas ici — « Alertes », « Suivi de stock »,
   * « Mouvements », « Répertoire », « Compte client »… — sont des vues de
   * lecture : elles s'ouvrent avec le module.
   *
   * Deux onglets ont été volontairement laissés de côté, et il faut dire
   * pourquoi : « Liste des caisses » (`/tresorerie/caisses`) et « Historique
   * des règlements » (`/fournisseurs/reglements`) ressemblent à
   * `tresorerie.caisses` et `fournisseurs.reglement`, mais ces permissions
   * nomment des **gestes** — « Gérer les caisses », « Payer un fournisseur » —
   * là où ces onglets ne font que montrer. Les rattacher ici fermerait la
   * consultation à qui a le droit de consulter ; leurs boutons se gardent dans
   * la page.
   */
  { segment: 'stock', section: 'entree', permission: 'stock.entree' },
  { segment: 'stock', section: 'sortie', permission: 'stock.sortie' },
  { segment: 'stock', section: 'transfert', permission: 'stock.transferer' },
  { segment: 'stock', section: 'transfert-filiale', permission: 'stock.transferer_filiale' },
  { segment: 'stock', section: 'inventaire', permission: 'stock.inventaire' },
  { segment: 'stock', section: 'production', permission: 'stock.production' },

  { segment: 'employes', section: 'nouveau', permission: 'employes.ecrire' },
  { segment: 'employes', section: 'pointage', permission: 'employes.pointage' },
  /* Établir la paie et la régler : le même droit, qui donne à voir toutes les rémunérations. */
  { segment: 'employes', section: 'paie', permission: 'employes.paie' },
  { segment: 'employes', section: 'paiement', permission: 'employes.paie' },

  { segment: 'clients', section: 'nouveau', permission: 'clients.ecrire' },
  { segment: 'clients', section: 'proformas', permission: 'clients.proforma' },

  { segment: 'fournisseurs', section: 'nouveau', permission: 'fournisseurs.ecrire' },
  { segment: 'fournisseurs', section: 'commandes', permission: 'fournisseurs.commande' },

  { segment: 'tresorerie', section: 'transfert-filiale', permission: 'tresorerie.transfert' },
];

const cle = (segment: string, section?: string) => (section ? `${segment}/${section}` : segment);

const PAR_CHEMIN = new Map(ACCES_ECRANS.map((a) => [cle(a.segment, a.section), a]));

/** Les deux premiers morceaux d'un chemin, dièse et paramètres écartés. */
function morceaux(chemin: string): [string | undefined, string | undefined] {
  const parts = chemin.replace(/^#/, '').split('?')[0]!.split('/').filter(Boolean);
  return [parts[0], parts[1]];
}

/**
 * Ce qui garde un écran : sa permission et, s'il en a une, la phrase par
 * laquelle il se refuse. `null` quand l'écran n'exige rien.
 */
export function accesDuChemin(chemin: string): AccesEcran | null {
  const [segment, section] = morceaux(chemin);
  if (!segment) return null;
  // L'onglet d'abord, le module ensuite : une section nommée l'emporte, une
  // section inconnue hérite du droit d'entrer.
  return PAR_CHEMIN.get(cle(segment, section)) ?? PAR_CHEMIN.get(segment) ?? null;
}

/**
 * La permission qu'exige un chemin, ou `null` s'il n'en exige aucune.
 *
 * `null` vaut **ouvert**, pour le menu comme pour la garde, et ce choix est
 * délibéré : le tableau de bord (`/`) est la page d'atterrissage de tout le
 * monde — s'il se refusait, un caissier n'aurait nulle part où aller. Et un
 * écran que cette table aurait oublié reste joignable, comme aujourd'hui,
 * plutôt que de laisser quelqu'un devant une porte close un samedi matin. Le
 * test `acces.test.ts` garantit qu'aucune route n'est oubliée ; c'est lui, et
 * non un refus par défaut, qui tient la liste complète.
 */
export function permissionDuChemin(chemin: string): string | null {
  return accesDuChemin(chemin)?.permission ?? null;
}

/** Vrai si toutes les permissions citées par la table existent au catalogue. */
export const accesCoherents = (): boolean => ACCES_ECRANS.every((a) => estPermission(a.permission));
