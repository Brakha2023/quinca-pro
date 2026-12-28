import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ACCES_ECRANS, accesCoherents, permissionDuChemin } from './acces';
import { PERMISSIONS } from './permissions';
import { ROLES_SYSTEME } from './roles';

/**
 * La table des accès, et surtout sa **complétude**.
 *
 * `permissionDuChemin` rend `null` — donc « ouvert » — pour un segment qu'elle
 * ne connaît pas. C'est un choix : un écran oublié reste joignable, comme
 * avant la garde, plutôt que de laisser quelqu'un devant une porte close. Mais
 * ce choix ne vaut que si l'oubli est impossible, et c'est ce fichier qui s'en
 * charge : il lit les routes déclarées dans `App.tsx` et exige que chacune
 * figure à la table. Ajouter une page sans dire qui peut l'ouvrir fait échouer
 * le test, pas silencieusement passer la page.
 */

/**
 * Les chemins déclarés dans le routeur, lus à la source.
 *
 * Deux routes sont écartées, et ce sont les seules : `/login`, qui précède
 * toute notion de droits, et `/`, qui n'est pas une page mais la coquille —
 * menu, en-tête, bandeau de synchronisation — dans laquelle les pages
 * s'affichent. Son contenu par défaut est le tableau de bord, ouvert à tous
 * de propos délibéré.
 */
const HORS_GARDE = ['/login', '/'];

function routesDeclarees(): string[] {
  const source = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8');
  return [...source.matchAll(/<Route\s+path="([^"]+)"/g)]
    .map((m) => m[1]!)
    .filter((chemin) => !HORS_GARDE.includes(chemin));
}

describe('table des accès aux écrans', () => {
  it('ne cite que des permissions qui existent au catalogue', () => {
    // Une permission mal orthographiée fermerait l'écran à tout le monde,
    // superadministrateur excepté — et sans rien dire, puisque `peut()` se
    // contente de ne pas la trouver.
    expect(accesCoherents()).toBe(true);
    for (const acces of ACCES_ECRANS) {
      expect(PERMISSIONS, `${acces.segment} → ${acces.permission}`).toContain(acces.permission);
    }
  });

  it('couvre toutes les routes du routeur', () => {
    const oubliees = routesDeclarees().filter((chemin) => permissionDuChemin(chemin) === null);

    // Si ce test tombe en ajoutant une page, c'est qu'il reste à décider qui
    // l'ouvre : ajoutez la ligne à `ACCES_ECRANS`.
    expect(oubliees, `routes sans permission : ${oubliees.join(', ')}`).toEqual([]);
  });

  it('lit bien les routes du routeur — sans quoi le test précédent ne prouverait rien', () => {
    // Un garde-fou qui ne lit plus sa source passe au vert en ne vérifiant
    // rien. On s'assure donc que la lecture rend des routes connues.
    const routes = routesDeclarees();
    expect(routes.length).toBeGreaterThan(15);
    expect(routes).toContain('pos');
    expect(routes).toContain('employes/:section');
  });

  it('porte la phrase propre aux écrans qui en avaient une', () => {
    // Ces trois phrases vivaient dans les pages, où la garde de route les a
    // rendues inatteignables. Les perdre aurait remplacé « La consolidation ne
    // vous est pas ouverte » par un « cet écran » qui vaut pour n'importe
    // lequel — une régression invisible aux types comme au lint.
    const refus = Object.fromEntries(ACCES_ECRANS.map((a) => [a.segment, a.refus]));
    expect(refus.consolidation).toBe('La consolidation ne vous est pas ouverte.');
    expect(refus.rapports).toBe('Les rapports de gestion ne vous sont pas ouverts.');
    expect(refus.parametres).toBe('Les paramètres ne vous sont pas ouverts.');
    // Les autres s'accommodent du message général : la garde le fournit.
    expect(refus.employes).toBeUndefined();
  });

  it('écrit ses phrases de refus en phrases', () => {
    for (const { segment, refus } of ACCES_ECRANS) {
      if (!refus) continue;
      expect(refus.endsWith('.'), `${segment} : « ${refus} »`).toBe(true);
      expect(refus[0], segment).toBe(refus[0]!.toUpperCase());
    }
  });

  it('ne garde aucune route que le routeur ne déclare plus', () => {
    const segments = new Set(routesDeclarees().map((c) => c.split('/')[0]));
    const fantomes = ACCES_ECRANS.filter((a) => !segments.has(a.segment)).map((a) => a.segment);

    // Une ligne qui ne correspond plus à rien laisse croire à une protection
    // qui ne s'applique nulle part.
    expect(fantomes, `segments sans route : ${fantomes.join(', ')}`).toEqual([]);
  });
});

describe('les onglets gardés', () => {
  /** Les identifiants d'onglets déclarés par un module, lus à la source. */
  function ongletsDe(module: string): string[] {
    const source = readFileSync(new URL(`../../presentation/pages/${module}/onglets.ts`, import.meta.url), 'utf8');
    return [...source.matchAll(/\{ id: '([a-z-]+)'/g)].map((m) => m[1]!);
  }

  /** Le dossier de page qui porte les onglets de chaque segment gardé par section. */
  const MODULES: Record<string, string> = {
    stock: 'Stock',
    employes: 'Employes',
    clients: 'Clients',
    fournisseurs: 'Fournisseurs',
    tresorerie: 'Tresorerie',
  };

  it('ne nomme que des onglets qui existent', () => {
    // Une section mal orthographiée ne s'appliquerait **jamais** : le chemin
    // retomberait sur le droit du module, l'onglet s'ouvrirait, et rien ne le
    // dirait. C'est le défaut le plus probable de cette table.
    const fantomes: string[] = [];
    for (const acces of ACCES_ECRANS) {
      if (!acces.section) continue;
      const module = MODULES[acces.segment];
      expect(module, `aucun dossier d'onglets connu pour « ${acces.segment} »`).toBeDefined();
      if (!ongletsDe(module!).includes(acces.section)) fantomes.push(`${acces.segment}/${acces.section}`);
    }
    expect(fantomes, `sections inexistantes : ${fantomes.join(', ')}`).toEqual([]);
  });

  it('lit bien les onglets — sans quoi le test précédent ne prouverait rien', () => {
    expect(ongletsDe('Stock')).toEqual(
      expect.arrayContaining(['alertes', 'suivi', 'entree', 'sortie', 'transfert', 'inventaire', 'production']),
    );
    expect(ongletsDe('Employes')).toEqual(expect.arrayContaining(['effectif', 'pointage', 'paie', 'paiement']));
  });

  it('laisse l’onglet d’accueil de chaque module ouvert avec le module', () => {
    // Le premier onglet est celui où mène l'entrée de menu du parent. S'il
    // exigeait plus que le module, l'entrée s'afficherait et refuserait —
    // un clic qui mène à une porte close.
    for (const [segment, module] of Object.entries(MODULES)) {
      const accueil = ongletsDe(module)[0]!;
      const droitDuModule = ACCES_ECRANS.find((a) => a.segment === segment && !a.section)!.permission;
      expect(permissionDuChemin(`/${segment}/${accueil}`), `${segment}/${accueil}`).toBe(droitDuModule);
    }
  });

  it('garde les gestes lourds du stock, du personnel et des fonds', () => {
    expect(permissionDuChemin('/stock/inventaire')).toBe('stock.inventaire');
    expect(permissionDuChemin('/stock/transfert-filiale')).toBe('stock.transferer_filiale');
    expect(permissionDuChemin('/employes/pointage')).toBe('employes.pointage');
    expect(permissionDuChemin('/employes/paie')).toBe('employes.paie');
    expect(permissionDuChemin('/employes/paiement')).toBe('employes.paie');
    expect(permissionDuChemin('/clients/proformas')).toBe('clients.proforma');
    expect(permissionDuChemin('/fournisseurs/commandes')).toBe('fournisseurs.commande');
    expect(permissionDuChemin('/tresorerie/transfert-filiale')).toBe('tresorerie.transfert');
  });

  it('laisse les vues de lecture s’ouvrir avec leur module', () => {
    // Ces onglets ne font que montrer. « Liste des caisses » et « Historique
    // des règlements » en particulier : les rattacher à `tresorerie.caisses` ou
    // `fournisseurs.reglement` — qui nomment des gestes — fermerait la
    // consultation à qui a le droit de consulter.
    expect(permissionDuChemin('/tresorerie/caisses')).toBe('tresorerie.lire');
    expect(permissionDuChemin('/fournisseurs/reglements')).toBe('fournisseurs.lire');
    expect(permissionDuChemin('/stock/mouvements')).toBe('stock.lire');
    expect(permissionDuChemin('/clients/compte')).toBe('clients.lire');
  });

  it('ne laisse aucun rôle livré devant un module dont tous les onglets se ferment', () => {
    // Un parent affiché dont chaque enfant est filtré est une entrée morte.
    for (const role of ROLES_SYSTEME) {
      const detenues = role.permissions === '*' ? PERMISSIONS : role.permissions;
      for (const [segment, module] of Object.entries(MODULES)) {
        const droitDuModule = ACCES_ECRANS.find((a) => a.segment === segment && !a.section)!.permission;
        if (!detenues.includes(droitDuModule)) continue;
        const ouverts = ongletsDe(module).filter((o) => detenues.includes(permissionDuChemin(`/${segment}/${o}`)!));
        expect(ouverts.length, `${role.nom} entre dans ${segment} sans aucun onglet`).toBeGreaterThan(0);
      }
    }
  });
});

describe('permissionDuChemin', () => {
  it('rend la permission du premier segment', () => {
    expect(permissionDuChemin('/employes')).toBe('employes.lire');
    expect(permissionDuChemin('/audit')).toBe('audit.lire');
  });

  it('fait hériter du module l’onglet que la table ne nomme pas', () => {
    // La règle en deux temps : une section nommée l'emporte, une section
    // inconnue hérite du droit d'entrer dans le module. C'est ce qui permet de
    // ne nommer que les onglets qui demandent davantage, et de laisser les
    // vues de lecture s'ouvrir ensemble.
    expect(permissionDuChemin('/parametres/securite')).toBe('parametres.lire');
    expect(permissionDuChemin('/stock/suivi')).toBe('stock.lire');
    // Et une section nommée gouverne son onglet.
    expect(permissionDuChemin('/stock/inventaire')).toBe('stock.inventaire');
  });

  it('accepte un chemin tel que le menu le porte, sans barre de tête ni avec dièse', () => {
    expect(permissionDuChemin('employes')).toBe('employes.lire');
    // L'application est en `HashRouter` : un chemin peut arriver avec son dièse.
    expect(permissionDuChemin('#/audit')).toBe('audit.lire');
    expect(permissionDuChemin('/clients?onglet=comptes')).toBe('clients.lire');
  });

  it('laisse le tableau de bord ouvert à tous', () => {
    // C'est la page d'atterrissage : s'il se refusait, un caissier dont le
    // rôle n'ouvre rien d'autre n'aurait nulle part où aller. L'écran filtre
    // lui-même ses chiffres de gestion (`consolidation.lire`).
    expect(permissionDuChemin('/')).toBeNull();
    expect(permissionDuChemin('')).toBeNull();
  });

  it('laisse ouvert un segment inconnu, au lieu de fermer par défaut', () => {
    expect(permissionDuChemin('/ecran-qui-nexiste-pas')).toBeNull();
  });
});

describe('ce que les rôles livrés ouvrent réellement', () => {
  /** Les écrans qu'un rôle système peut ouvrir, d'après ses permissions. */
  function ecransOuverts(code: string): string[] {
    const role = ROLES_SYSTEME.find((r) => r.code === code)!;
    const permissions = role.permissions === '*' ? PERMISSIONS : role.permissions;
    return ACCES_ECRANS.filter((a) => permissions.includes(a.permission)).map((a) => a.segment);
  }

  it('ferme au caissier le personnel, l’audit et les chiffres de gestion', () => {
    const ouverts = ecransOuverts('role_caissier');

    // Ce sont les trois fuites que la garde colmate : `employes.paie` est
    // décrite au catalogue comme donnant « à voir toutes les rémunérations »,
    // et jusqu'ici une URL tapée à la main suffisait.
    expect(ouverts).not.toContain('employes');
    expect(ouverts).not.toContain('audit');
    expect(ouverts).not.toContain('consolidation');
    expect(ouverts).not.toContain('rapports');
    expect(ouverts).not.toContain('parametres');
    // Et lui laisse son comptoir.
    expect(ouverts).toEqual(expect.arrayContaining(['pos', 'ventes', 'clients', 'tresorerie', 'articles', 'stock']));
  });

  it('ferme au magasinier la caisse et le personnel', () => {
    const ouverts = ecransOuverts('role_magasinier');

    expect(ouverts).not.toContain('tresorerie');
    expect(ouverts).not.toContain('depenses');
    expect(ouverts).not.toContain('employes');
    expect(ouverts).not.toContain('pos');
    expect(ouverts).toEqual(expect.arrayContaining(['stock', 'articles', 'fournisseurs', 'livraisons']));
  });

  it('laisse au gérant tout sauf les paramètres', () => {
    const ouverts = ecransOuverts('role_gestionnaire');

    expect(ouverts).not.toContain('parametres');
    expect(ouverts).toEqual(expect.arrayContaining(['employes', 'audit', 'consolidation', 'tresorerie']));
  });

  it('n’enferme aucun rôle livré dehors : chacun ouvre au moins un écran', () => {
    // Un rôle qui n'ouvre rien laisse son porteur sur le tableau de bord, sans
    // menu. Mieux vaut le savoir ici qu'un samedi matin.
    for (const role of ROLES_SYSTEME) {
      expect(ecransOuverts(role.code).length, role.nom).toBeGreaterThan(0);
    }
  });
});

/**
 * **Aucune permission décorative.**
 *
 * Le catalogue est la liste de ce qu'un gérant peut accorder ou retirer. Une
 * permission qu'il coche sans que rien ne la lise est pire qu'une permission
 * absente : l'écran des rôles promet un droit qui ne s'applique nulle part, et
 * personne ne s'en aperçoit — ni les types, ni le lint, ni aucun autre test.
 * Dix-neuf d'entre elles étaient dans ce cas.
 *
 * Ce test balaie les sources et exige que chaque code du catalogue soit lu
 * quelque part : par la table des accès, ou par un `peut(…)` dans un écran.
 * Ajouter une permission sans la brancher fait donc échouer la suite.
 */
describe('couverture du catalogue', () => {
  /** Tous les fichiers de source de l'application, tests et catalogue exclus. */
  function sources(): string[] {
    const racine = fileURLToPath(new URL('../../', import.meta.url));
    const fichiers: string[] = [];
    const parcourir = (dossier: string) => {
      for (const entree of readdirSync(dossier, { withFileTypes: true })) {
        const chemin = `${dossier}/${entree.name}`;
        if (entree.isDirectory()) parcourir(chemin);
        else if (/\.tsx?$/.test(entree.name) && !entree.name.includes('.test.') && entree.name !== 'permissions.ts') {
          fichiers.push(chemin);
        }
      }
    };
    parcourir(racine.replace(/\/$/, ''));
    return fichiers;
  }

  /** Les permissions que le code lit vraiment : la table, plus les `peut(…)`. */
  function permissionsLues(): Set<string> {
    const lues = new Set(ACCES_ECRANS.map((a) => a.permission));
    for (const fichier of sources()) {
      const texte = readFileSync(fichier, 'utf8');
      for (const appel of texte.matchAll(/pe(?:ut|utUneDe)\(\s*\[?([^)\]]*)/g)) {
        for (const code of appel[1]!.matchAll(/'([a-z_]+\.[a-z_]+)'/g)) lues.add(code[1]!);
      }
    }
    return lues;
  }

  it('lit bien les sources — sans quoi le test suivant ne prouverait rien', () => {
    const fichiers = sources();
    expect(fichiers.length).toBeGreaterThan(200);
    expect(fichiers.some((f) => f.endsWith('/MainLayout.tsx'))).toBe(true);
  });

  it('branche chaque permission du catalogue quelque part', () => {
    const lues = permissionsLues();
    const decoratives = PERMISSIONS.filter((p) => !lues.has(p));

    expect(
      decoratives,
      `permissions qu'aucun écran ne lit : ${decoratives.join(', ')}`,
    ).toEqual([]);
  });

  it('ne lit aucune permission absente du catalogue', () => {
    // L'inverse compte autant : un code mal orthographié dans un `peut(…)`
    // rend faux, toujours — l'écran se ferme et rien ne dit pourquoi.
    const inconnues = [...permissionsLues()].filter((p) => !PERMISSIONS.includes(p));
    expect(inconnues, `codes hors catalogue : ${inconnues.join(', ')}`).toEqual([]);
  });
});
