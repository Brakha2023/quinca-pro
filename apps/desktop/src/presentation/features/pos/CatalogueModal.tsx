import { useEffect, useMemo, useRef, useState } from 'react';
import { MagnifyingGlassIcon } from '@heroicons/react/24/outline';
import { calculerTotaux, peutAjouter } from '../../../core/ventes';
import Modal from '../../components/ui/Modal';
import { formaterFcfa } from '../../hooks/useFormatage';
import { usePOSStore } from '../../stores/pos.store';
import { useFamilles } from '../articles/hooks';
import { useAjoutAuTicket, useCatalogue, useRechercheArticle, type ArticleCatalogue } from './hooks';

interface Props {
  filialeId: string;
  depotId: string;
  /** Nom du dépôt de vente : c'est son stock que la liste montre. */
  depot: string;
  /** Ce que le caissier avait tapé au comptoir sans désigner un seul article. */
  rechercheInitiale?: string;
  /** Prix VIP pour le client du ticket. */
  prixVip: boolean;
  onClose: () => void;
}

const ID_LISTE = 'catalogue-articles';

function Stock({ article }: { article: ArticleCatalogue }) {
  const stock = article.stock_disponible;
  const ton = stock <= 0 ? 'bg-red-100 text-red-700' : stock <= article.stock_min ? 'bg-orange-100 text-orange-700' : 'bg-green-100 text-green-700';
  return <span className={`px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${ton}`}>{stock <= 0 ? 'Rupture' : `${stock} ${article.unite}`}</span>;
}

/**
 * La fenêtre des articles (F2) : chercher, filtrer par famille, ajouter.
 *
 * Elle reste ouverte tant qu'on choisit : un client de quincaillerie emporte
 * rarement un seul article, et rouvrir la liste à chaque ligne coûterait une
 * touche de plus par article. Chaque ligne dit ce que le ticket en porte déjà.
 *
 * Tout se fait sans quitter le champ de recherche : ↑ ↓ pour se déplacer,
 * Entrée pour ajouter, Échap pour revenir au ticket. Entrée sans avoir bougé
 * prend le premier article — le code exact en tête, d'où la douchette — lu en
 * base, et non dans une liste qui n'a peut-être pas fini de suivre la frappe.
 * F8, F9 et F11 restent ceux du ticket (voir `TicketPanel`).
 *
 * Un article en rupture reste dans la liste — le client demande, le caissier
 * doit pouvoir répondre —, mais il est grisé et ne va pas au ticket : le
 * choisir dit pourquoi, au pied de la fenêtre. De même pour celui dont tout le
 * stock est déjà au ticket.
 */
export default function CatalogueModal({ filialeId, depotId, depot, rechercheInitiale = '', prixVip, onClose }: Props) {
  const { lignes, remise } = usePOSStore();
  const ajouterAuTicket = useAjoutAuTicket(depot, prixVip);
  const [recherche, setRecherche] = useState(rechercheInitiale);
  const [familleId, setFamilleId] = useState('');
  const { familles } = useFamilles(filialeId, { actives: true });
  const { articles, isLoading } = useCatalogue(filialeId, depotId, { recherche, familleId: familleId || null });
  const { premierResultat } = useRechercheArticle(filialeId, depotId);
  /** Ligne en surbrillance, et si le caissier l'a choisie lui-même (flèches ou clic). */
  const [actif, setActif] = useState(0);
  const [choisi, setChoisi] = useState(false);
  /** Le dernier article ajouté depuis la fenêtre : le pied le confirme. */
  const [dernier, setDernier] = useState<{ id: string; designation: string } | null>(null);
  /** Le dernier article refusé, faute de stock : le pied dit pourquoi. */
  const [refus, setRefus] = useState<string | null>(null);
  const champ = useRef<HTMLInputElement>(null);
  const liste = useRef<HTMLUListElement>(null);

  const auTicket = useMemo(() => new Map(lignes.map((l) => [l.article_id, l.quantite])), [lignes]);
  const totaux = calculerTotaux(lignes, remise);

  // Nouvelle recherche, nouvelle liste : la surbrillance repart du premier.
  const filtrer = (changement: { recherche?: string; familleId?: string }) => {
    if (changement.recherche !== undefined) setRecherche(changement.recherche);
    if (changement.familleId !== undefined) setFamilleId(changement.familleId);
    setActif(0);
    setChoisi(false);
  };

  useEffect(() => {
    liste.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [actif]);

  // F2, fenêtre ouverte : retour au champ de recherche, son texte prêt à être remplacé.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F2') return;
      e.preventDefault();
      champ.current?.focus();
      champ.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const ajouter = (article: ArticleCatalogue) => {
    const raison = ajouterAuTicket(article);
    setRefus(raison);
    if (!raison) setDernier({ id: article.id, designation: article.designation });
  };

  const valider = async () => {
    // La liste a pu raccourcir sous la surbrillance (stock synchronisé) : on reste sur la dernière ligne.
    const article = choisi ? articles[Math.min(actif, articles.length - 1)] : await premierResultat(recherche, familleId || null);
    if (!article) return;
    ajouter(article);
    // Le texte reste, sélectionné : le code suivant le remplace d'une frappe.
    champ.current?.select();
  };

  const deplacer = (pas: number) => {
    if (articles.length === 0) return;
    setActif((i) => Math.min(Math.max(i + pas, 0), articles.length - 1));
    setChoisi(true);
  };

  const quantiteDernier = dernier ? auTicket.get(dernier.id) : undefined;

  return (
    <Modal
      titre="Articles"
      sousTitre={`Stock du dépôt ${depot} · ↑ ↓ pour choisir, Entrée pour ajouter, Échap pour revenir au ticket`}
      largeur="max-w-4xl"
      onClose={onClose}
      outils={
        <div className="space-y-3">
          <div className="relative">
            <MagnifyingGlassIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-neutral-400" />
            <input
              ref={champ}
              type="search"
              role="combobox"
              aria-label="Rechercher un article"
              aria-expanded="true"
              aria-controls={ID_LISTE}
              aria-activedescendant={articles[actif] ? `article-${articles[actif].id}` : undefined}
              autoFocus
              value={recherche}
              onChange={(e) => filtrer({ recherche: e.target.value })}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); deplacer(1); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); deplacer(-1); }
                else if (e.key === 'Enter') { e.preventDefault(); void valider(); }
              }}
              placeholder="Code ou désignation — Entrée ajoute l'article en surbrillance"
              className="w-full pl-12 pr-4 py-3 bg-white border border-neutral-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {[{ id: '', nom: 'Tous' }, ...familles].map((f) => (
              <button
                key={f.id || 'tous'}
                type="button"
                onClick={() => { filtrer({ familleId: f.id }); champ.current?.focus(); }}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap ${familleId === f.id ? 'bg-primary-600 text-white' : 'bg-white text-neutral-700 border border-neutral-200 hover:bg-neutral-50'}`}
              >
                {f.nom}
              </button>
            ))}
          </div>
        </div>
      }
      pied={
        <>
          <p className="mr-auto self-center text-sm text-neutral-600" aria-live="polite" data-testid="catalogue-resume">
            {refus
              ? <><strong className="text-red-700" data-testid="catalogue-refus">{refus}</strong> · </>
              : dernier
                ? <>Ajouté : <strong className="text-neutral-900">{dernier.designation}</strong>{quantiteDernier ? ` (${quantiteDernier} au ticket)` : ''} · </>
                : null}
            {totaux.nombre_articles} article(s) au ticket · <span className="font-mono font-semibold text-neutral-900">{formaterFcfa(totaux.total_ttc)}</span>
          </p>
          <button type="button" onClick={onClose} className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white font-medium rounded-lg">
            Revenir au ticket (Échap)
          </button>
        </>
      }
    >
      <div className="min-h-[45vh]">
        {isLoading ? (
          <p className="text-center py-20 text-neutral-400">Chargement…</p>
        ) : articles.length === 0 ? (
          <div className="text-center py-20 text-neutral-400">
            <p className="text-lg font-medium">Aucun article{recherche.trim() ? ` pour « ${recherche.trim()} »` : ''}</p>
            <p className="text-sm mt-1">Essayez une autre recherche ou une autre famille.</p>
          </div>
        ) : (
          <ul ref={liste} id={ID_LISTE} role="listbox" aria-label="Articles du dépôt" className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
            {articles.map((a, index) => {
              const quantite = auTicket.get(a.id);
              const selectionne = index === actif;
              // Plus rien à vendre : rupture, ou tout le stock déjà au ticket.
              const epuise = !peutAjouter(lignes, a.id, a.stock_disponible);
              return (
                // Le clavier reste dans le champ de recherche (combobox) : la
                // ligne se choisit à la souris, l'option active s'annonce par
                // `aria-activedescendant`, et le clic ne vole pas le focus.
                <li
                  key={a.id}
                  id={`article-${a.id}`}
                  role="option"
                  aria-selected={selectionne}
                  aria-disabled={epuise || undefined}
                  title={epuise ? 'Plus de stock à vendre dans ce dépôt' : undefined}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { setActif(index); setChoisi(true); ajouter(a); champ.current?.focus(); }}
                  className={`grid grid-cols-[6.5rem_1fr_auto_8rem_4.5rem] items-center gap-3 px-4 py-2.5 transition-colors ${epuise ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${selectionne ? 'bg-primary-50' : 'hover:bg-neutral-50'}`}
                >
                  <span className="text-xs font-mono text-primary-700 truncate">{a.code}</span>
                  <span className="text-sm font-medium text-neutral-900 truncate">{a.designation}</span>
                  <Stock article={a} />
                  <span className="text-right">
                    {/* Le prix que le ticket prendra : VIP pour un client en compte. */}
                    <span className="block text-sm font-bold font-mono text-neutral-900">{formaterFcfa(prixVip && a.prix_vip != null ? a.prix_vip : a.prix_vente)}</span>
                    {a.prix_vip != null && (
                      <span className="block text-xs text-neutral-500">{prixVip ? 'prix VIP' : `VIP ${formaterFcfa(a.prix_vip)}`}</span>
                    )}
                  </span>
                  <span className="text-right">
                    {quantite !== undefined && (
                      <span className="px-2 py-0.5 rounded-full bg-primary-100 text-primary-800 text-xs font-semibold font-mono" title="Quantité déjà au ticket">×{quantite}</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}
