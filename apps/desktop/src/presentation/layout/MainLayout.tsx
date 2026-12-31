import { useState } from 'react';
import { Outlet, useLocation, NavLink } from 'react-router-dom';
import {
  ShoppingCartIcon, CubeIcon, UserIcon,
  TruckIcon, BanknotesIcon, ChartBarIcon, Bars3Icon, XMarkIcon, UserGroupIcon,
  CubeTransparentIcon, LockClosedIcon, CreditCardIcon, ArrowRightStartOnRectangleIcon, ChevronDownIcon, UsersIcon, ClockIcon,
  Cog6ToothIcon, ExclamationTriangleIcon, PresentationChartLineIcon, ReceiptPercentIcon
} from '@heroicons/react/24/outline';
import { permissionDuChemin } from '../../core/parametres';
import { ONGLETS_STOCK, ONGLET_STOCK_DEFAUT, cheminOngletStock } from '../pages/Stock/onglets';
import { SECTIONS_FOURNISSEURS, SECTION_FOURNISSEURS_DEFAUT, cheminFournisseurs } from '../pages/Fournisseurs/onglets';
import { SECTIONS_CLIENTS, SECTION_CLIENTS_DEFAUT, cheminClients } from '../pages/Clients/onglets';
import { SECTIONS_EMPLOYES, SECTION_EMPLOYES_DEFAUT, cheminEmployes } from '../pages/Employes/onglets';
import { SECTIONS_TRESORERIE, SECTION_TRESORERIE_DEFAUT, cheminTresorerie } from '../pages/Tresorerie/onglets';
import { SECTIONS_HISTORIQUES, SECTION_HISTORIQUE_DEFAUT, cheminHistorique } from '../pages/Historiques/onglets';
import { SECTIONS_PARAMETRES, SECTION_PARAMETRES_DEFAUT, cheminParametres } from '../pages/Parametres/onglets';
import FilialeSelector from '../components/FilialeSelector';
import BandeauHorloge from '../components/layout/BandeauHorloge';
import BandeauSchema from '../components/layout/BandeauSchema';
import SyncStatusBadge from '../components/layout/SyncStatusBadge';
import { useAuth } from '../auth/useAuth';
import { useCurrentUtilisateur } from '../auth/useCurrentUtilisateur';
import { useFilialeCourante } from '../auth/useFilialeCourante';
import { useEnseigne } from '../features/parametres/hooks';
import { usePermissions } from '../auth/usePermissions';
import { MotDePasseModal } from '../features/parametres/modales';
import { useConfirmation } from '../confirmation/useConfirmation';

const PROFIL_LABELS: Record<string, string> = {
  DIRECTEUR: 'Directeur général',
  GERANT: 'Gérant de filiale',
  CAISSIER: 'Caissier',
  MAGASINIER: 'Magasinier',
};

function initiales(nom: string, prenom: string | null): string {
  return `${prenom?.[0] ?? ''}${nom[0] ?? ''}`.toUpperCase() || '?';
}

/**
 * Une entrée de menu. Elle ne porte **pas** sa permission : c'est son `href`
 * qui la donne, par la table `ACCES_ECRANS` du domaine (`core/parametres/acces`).
 * La même table garde les routes (`RequirePermission`) — une entrée visible
 * mène donc toujours à une page qui s'ouvre, et une entrée cachée à une page
 * qui refuse. Les tenir séparées, c'était laisser les deux diverger.
 */
interface MenuItem {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Sous-menu : `href` du parent est la première section ; le parent est actif sur tout son préfixe. */
  children?: Array<{ name: string; href: string; icon: React.ComponentType<{ className?: string }> }>;
}

interface MenuSection {
  title: string;
  items: MenuItem[];
}

const menuSections: MenuSection[] = [
  {
    title: 'Pilotage',
    items: [
      { name: 'Consolidation', href: '/consolidation', icon: ChartBarIcon },
      { name: 'Rapports', href: '/rapports', icon: PresentationChartLineIcon },
    ],
  },
  {
    title: 'Exploitation',
    items: [
      { name: 'Point de Vente', href: '/pos', icon: ShoppingCartIcon },
      { name: 'Ventes', href: '/ventes', icon: CreditCardIcon },
      { name: 'Catalogue', href: '/articles', icon: CubeTransparentIcon },
      {
        name: 'Stock',
        href: cheminOngletStock(ONGLET_STOCK_DEFAUT),
        icon: CubeIcon,
        children: ONGLETS_STOCK.map((o) => ({ name: o.label, href: cheminOngletStock(o.id), icon: o.icon })),
      },
    ],
  },
  {
    title: 'Tiers & Finances',
    items: [
      {
        name: 'Clients',
        href: cheminClients(SECTION_CLIENTS_DEFAUT),
        icon: UserIcon,
        children: SECTIONS_CLIENTS.map((s) => ({ name: s.label, href: cheminClients(s.id), icon: s.icon })),
      },
      {
        name: 'Fournisseurs',
        href: cheminFournisseurs(SECTION_FOURNISSEURS_DEFAUT),
        icon: UserGroupIcon,
        children: SECTIONS_FOURNISSEURS.map((s) => ({ name: s.label, href: cheminFournisseurs(s.id), icon: s.icon })),
      },
      {
        name: 'Trésorerie',
        href: cheminTresorerie(SECTION_TRESORERIE_DEFAUT),
        icon: BanknotesIcon,
        children: SECTIONS_TRESORERIE.map((s) => ({ name: s.label, href: cheminTresorerie(s.id), icon: s.icon })),
      },
      /*
        La dépense à approuver vit à côté de la trésorerie, pas dans son
        sous-menu : c'est une pièce qui a son cycle — engagée, approuvée,
        refusée —, comme la vente, et non une opération de guichet.
      */
      { name: 'Dépense', href: '/depenses', icon: ReceiptPercentIcon },
      { name: 'Livraisons', href: '/livraisons', icon: TruckIcon },
    ],
  },
  {
    title: 'Ressources humaines',
    items: [
      {
        name: 'Employés',
        href: cheminEmployes(SECTION_EMPLOYES_DEFAUT),
        icon: UsersIcon,
        children: SECTIONS_EMPLOYES.map((s) => ({ name: s.label, href: cheminEmployes(s.id), icon: s.icon })),
      },
    ],
  },
  {
    title: 'Rapports & Sécurité',
    items: [
      {
        name: 'Historiques',
        href: cheminHistorique(SECTION_HISTORIQUE_DEFAUT),
        icon: ClockIcon,
        children: SECTIONS_HISTORIQUES.map((s) => ({ name: s.label, href: cheminHistorique(s.id), icon: s.icon })),
      },
      { name: 'Audit', href: '/audit', icon: LockClosedIcon },
    ],
  },
  {
    title: 'Administration',
    items: [
      {
        name: 'Paramètres',
        href: cheminParametres(SECTION_PARAMETRES_DEFAUT),
        icon: Cog6ToothIcon,
        children: SECTIONS_PARAMETRES.map((s) => ({ name: s.label, href: cheminParametres(s.id), icon: s.icon })),
      },
    ],
  },
];

export default function MainLayout() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [deplies, setDeplies] = useState<Set<string>>(new Set());
  const location = useLocation();
  const { session, logout } = useAuth();
  const confirmer = useConfirmation();
  const { utilisateur } = useCurrentUtilisateur();
  const { peut, role, isLoading: droitsEnCours, secours } = usePermissions();
  const [motDePasseRepousse, setMotDePasseRepousse] = useState(false);
  const { filialeId, filiale } = useFilialeCourante();
  const { logo, identite } = useEnseigne(filialeId, filiale?.nom);

  /**
   * Le menu ne montre que ce que le rôle ouvre. Tant que le rôle n'est pas
   * descendu sur le poste, on n'affiche rien plutôt que de faire clignoter des
   * entrées qui disparaîtraient ensuite.
   *
   * Un écran que la table ne nomme pas est ouvert à tous — le tableau de bord
   * en est un, et c'est voulu (voir `permissionDuChemin`).
   */
  const ouvert = (href: string) => {
    const permission = permissionDuChemin(href);
    return !permission || peut(permission);
  };

  const sections = droitsEnCours
    ? []
    : menuSections
        .map((section) => ({
          ...section,
          items: section.items
            // Les onglets aussi se filtrent : plusieurs demandent plus que de
            // savoir lire (inventaire, pointage, paie, transfert de fonds).
            .map((item) => (item.children ? { ...item, children: item.children.filter((c) => ouvert(c.href)) } : item))
            .filter((item) => ouvert(item.href)),
        }))
        .filter((section) => section.items.length > 0);

  // Le compte livré avec l'application arrive avec un mot de passe public :
  // il ne doit pas rester en place, et la boîte ne se ferme pas.
  const motDePasseAChanger = utilisateur?.doit_changer_mot_de_passe === 1 && !motDePasseRepousse;

  const handleLogout = async () => {
    const ok = await confirmer({
      titre: 'Verrouiller le poste',
      message: 'La session sera verrouillée : le mot de passe sera demandé pour reprendre. Les opérations non encore envoyées restent sur le poste et partiront automatiquement dès que le réseau sera disponible.',
      libelleConfirmer: 'Verrouiller',
    });
    if (ok) await logout();
  };

  const getCurrentPageName = () => {
    for (const section of menuSections) {
      for (const item of section.items) {
        const enfant = item.children?.find((c) => c.href === location.pathname);
        if (enfant) return `${item.name} · ${enfant.name}`;
        if (item.href === location.pathname) return item.name;
      }
    }
    return 'QuincaPro';
  };

  /** Un parent à sous-menu est actif sur tout le préfixe de ses enfants (ex. `/stock/…`). */
  const estParentActif = (item: MenuItem) => Boolean(item.children && location.pathname.startsWith(item.href.split('/').slice(0, 2).join('/')));

  return (
    <div className="flex h-screen bg-neutral-50">
      {/* Sidebar */}
      <aside 
        className={`bg-primary-900 text-white flex flex-col flex-shrink-0 transition-all duration-300 ease-in-out ${
          isSidebarOpen ? 'w-64' : 'w-20'
        }`}
      >
        {/*
          Logo : celui chargé dans Paramètres → Entreprise & filiales, posé sur
          une carte blanche — un logo est dessiné pour le papier, et une encre
          sombre disparaîtrait sur le bleu de la barre. Faute de logo, le sigle.
          Le nom dessous vient de la même fiche (voir `identiteMenu`).
        */}
        <div className={`border-b border-primary-800 ${isSidebarOpen ? 'p-6' : 'p-4 flex justify-center'}`}>
          {isSidebarOpen ? (
            <div className="text-center">
              {logo ? (
                <div className="mx-auto w-fit rounded-xl bg-white px-3 py-2 shadow-sm">
                  <img src={logo} alt="Logo de l’entreprise" className="max-h-14 max-w-[176px] object-contain" data-testid="menu-logo" />
                </div>
              ) : (
                <p className="text-3xl font-extrabold tracking-tight leading-none" data-testid="menu-sigle">{identite.sigle}</p>
              )}
              <h1 className="mt-2 text-base font-bold tracking-tight leading-tight uppercase break-words" data-testid="menu-nom">{identite.nom}</h1>
              {identite.sousTitre && <p className="text-xs text-primary-300 break-words" data-testid="menu-sous-titre">{identite.sousTitre}</p>}
            </div>
          ) : logo ? (
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-white p-1 shadow-sm">
              <img src={logo} alt="Logo de l’entreprise" className="max-h-full max-w-full object-contain" data-testid="menu-logo" />
            </div>
          ) : (
            <p className="text-xl font-extrabold tracking-tight" title={identite.nom}>{identite.sigle}</p>
          )}
        </div>

        {/* Sélecteur de filiale */}
        {isSidebarOpen && <FilialeSelector />}
        
        {/* Menu */}
        <nav className="flex-1 px-2 py-4 space-y-4 overflow-y-auto">
          {sections.map((section) => (
            <div key={section.title}>
              {isSidebarOpen && (
                <p className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-primary-300/80">
                  {section.title}
                </p>
              )}
              <div className="space-y-1">
                {section.items.map((item) => {
                  const parentActif = estParentActif(item);
                  const actif = parentActif || location.pathname === item.href;
                  const deplie = Boolean(item.children) && isSidebarOpen && (parentActif || deplies.has(item.name));
                  const basculer = () => setDeplies((d) => { const n = new Set(d); if (deplie) n.delete(item.name); else n.add(item.name); return n; });
                  return (
                    <div key={item.name}>
                      <div
                        className={`flex items-center rounded-lg transition-colors ${
                          actif ? 'bg-accent-500 text-white shadow-sm' : 'text-primary-100 hover:bg-primary-800 hover:text-white'
                        }`}
                      >
                        <NavLink
                          to={item.href}
                          title={!isSidebarOpen ? item.name : ''}
                          onClick={() => item.children && setDeplies((d) => new Set(d).add(item.name))}
                          className={`flex-1 flex items-center gap-3 px-3 py-2.5 text-sm font-medium ${!isSidebarOpen ? 'justify-center' : ''}`}
                        >
                          <item.icon className="w-5 h-5 flex-shrink-0" />
                          {isSidebarOpen && <span>{item.name}</span>}
                        </NavLink>
                        {isSidebarOpen && item.children && (
                          <button type="button" aria-label={deplie ? `Replier ${item.name}` : `Déplier ${item.name}`} onClick={basculer} className="p-1.5 mr-1.5 rounded hover:bg-white/20">
                            <ChevronDownIcon className={`w-4 h-4 transition-transform ${deplie ? 'rotate-180' : ''}`} />
                          </button>
                        )}
                      </div>
                      {deplie && (
                        <div className="mt-1 ml-4 pl-3 border-l border-primary-800 space-y-0.5" data-testid={`sous-menu-${item.name.toLowerCase()}`}>
                          {item.children!.map((c) => (
                            <NavLink
                              key={c.href}
                              to={c.href}
                              className={({ isActive }) =>
                                `flex items-center gap-2 px-2 py-1.5 text-sm rounded-md transition-colors ${
                                  isActive ? 'bg-primary-800 font-medium text-white' : 'text-primary-200 hover:bg-primary-800 hover:text-white'
                                }`
                              }
                            >
                              <c.icon className="w-4 h-4 flex-shrink-0" />
                              <span>{c.name}</span>
                            </NavLink>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Profil utilisateur */}
        <div className={`border-t border-primary-800 ${isSidebarOpen ? 'p-4' : 'p-2'}`}>
          <div className={`flex items-center gap-3 ${!isSidebarOpen ? 'justify-center' : ''}`}>
            <div className="w-10 h-10 rounded-full bg-accent-500 flex items-center justify-center text-white font-bold text-sm flex-shrink-0">
              {utilisateur ? initiales(utilisateur.nom, utilisateur.prenom) : '…'}
            </div>
            {isSidebarOpen && (
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-white truncate">
                  {utilisateur ? `${utilisateur.prenom ?? ''} ${utilisateur.nom}`.trim() : session?.user.email}
                </p>
                <p className="text-xs text-primary-300">
                  {role?.nom ?? (utilisateur ? PROFIL_LABELS[utilisateur.profil] ?? utilisateur.profil : 'Profil en cours de synchronisation')}
                </p>
              </div>
            )}
            <button
              onClick={handleLogout}
              title="Verrouiller le poste"
              className="p-2 rounded-lg text-primary-300 hover:bg-primary-800 hover:text-white transition-colors"
            >
              <ArrowRightStartOnRectangleIcon className="w-5 h-5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Header */}
        <header className="h-16 bg-white border-b border-neutral-200 flex items-center justify-between px-6 flex-shrink-0">
          <div className="flex items-center gap-4">
            {/* Bouton Hamburger */}
            <button
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="p-2 rounded-lg hover:bg-neutral-100 transition-colors"
              title={isSidebarOpen ? 'Réduire le menu' : 'Agrandir le menu'}
            >
              {isSidebarOpen ? (
                <XMarkIcon className="w-6 h-6 text-neutral-600" />
              ) : (
                <Bars3Icon className="w-6 h-6 text-neutral-600" />
              )}
            </button>
            
            <h2 className="text-xl font-bold text-primary-900">
              {getCurrentPageName()}
            </h2>
          </div>
          
          <div className="flex items-center gap-4">
            <SyncStatusBadge />
          </div>
        </header>

        <BandeauSchema />
        <BandeauHorloge />

        {/* Page Content (Outlet) */}
        <main className="flex-1 overflow-y-auto p-6">
          {secours && (
            <p className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="bandeau-secours">
              <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 flex-shrink-0" />
              <span>
                {secours === 'ROLES_ABSENTS' ? (
                  <>
                    <strong>Les rôles ne sont pas encore arrivés sur ce poste.</strong> En attendant, vous travaillez avec
                    les droits de votre profil. Si cela dure, c'est que les règles de synchronisation n'ont pas été
                    redéployées côté serveur (PowerSync → Sync Streams → Deploy).
                  </>
                ) : (
                  <>
                    <strong>Aucun rôle ne vous a été affecté.</strong> En attendant, vous travaillez avec les droits de
                    votre profil. Demandez au superadministrateur de vous donner un rôle, depuis Paramètres → Utilisateurs.
                  </>
                )}
              </span>
            </p>
          )}
          <Outlet />
        </main>
      </div>

      {motDePasseAChanger && utilisateur && (
        <MotDePasseModal utilisateurId={utilisateur.id} obligatoire onClose={() => setMotDePasseRepousse(true)} />
      )}
    </div>
  );
}
