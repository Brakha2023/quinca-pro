import { useEffect, useRef, useState } from 'react';
import { usePowerSync } from '@powersync/react';
import { ArchiveBoxIcon, InboxStackIcon, PrinterIcon, QrCodeIcon, Squares2X2Icon, TruckIcon, UserIcon } from '@heroicons/react/24/outline';
import type { ClientRow } from '@quinca/shared-types';
import { usePermissions } from '../../auth/usePermissions';
import { clientFromRow } from '../../../core/clients';
import {
  aUneLigneSansQuantite, calculerTotaux, libelleBrouillon,
  type Brouillon, type FormatImpression, type LivraisonDemande,
} from '../../../core/ventes';
import { BrouillonsRepository } from '../../../infrastructure/powersync/repositories/BrouillonsRepository';
import ChampMontant from '../../components/ui/ChampMontant';
import { formaterFcfa, formaterSolde, tonSolde } from '../../hooks/useFormatage';
import { useRepository } from '../../hooks/useRepository';
import { usePOSStore } from '../../stores/pos.store';
import { useNotifier } from '../../notifications/useNotifier';
import BrouillonsModal from './BrouillonsModal';
import CatalogueModal from './CatalogueModal';
import ClientSelector from './ClientSelector';
import LignesTicket from './LignesTicket';
import LivraisonModal from './LivraisonModal';
import PaiementModal from './PaiementModal';
import { useBrouillons, useRechercheArticle } from './hooks';
import type { ContexteVente } from '../../../infrastructure/powersync/repositories/VentesRepository';

interface Props {
  ctx: ContexteVente;
  /** Nom du dépôt de vente, imprimé sur la facture A4. */
  depot: string;
  format: FormatImpression;
  peutForcerStock: boolean;
}

const LIGNE_A_ZERO = 'Une ligne est à zéro : tapez sa quantité ou retirez-la avant de continuer.';

/**
 * L'écran de vente : à gauche la saisie et les lignes du ticket, à droite le
 * client, les totaux et le règlement.
 *
 * Les articles ne s'étalent plus à l'écran. Ils entrent par leur code — tapé,
 * ou douchetté : le champ de saisie a le focus dès qu'aucune fenêtre n'est
 * ouverte — ou se choisissent dans la fenêtre des articles (F2). Un code qui
 * ne désigne pas un seul article ouvre cette fenêtre, la recherche déjà
 * posée.
 *
 * Raccourcis : F2 articles, F8 vente en espèces avec factures, F9 brouillon,
 * F10 nouvelle vente, F11 encaisser. F8, F9 et F11 marchent aussi depuis la
 * fenêtre des articles : on choisit, puis on encaisse sans revenir au ticket.
 *
 * La remise se saisit **en francs et sur la vente entière** : c'est ainsi
 * qu'elle se négocie au comptoir (voir `calculerTotaux`). Les lignes n'ont plus
 * de champ de remise — une proforma reprise ici peut en porter, et elle reste
 * alors calculée, mais le caissier n'a plus à ventiler à la main.
 */
export default function TicketPanel({ ctx, depot, format, peutForcerStock }: Props) {
  const { lignes, client, remise, remiseAuto, setRemise, ajouterArticle, modifierQuantite, supprimerLigne, viderPanier, reprendreBrouillon } = usePOSStore();
  const { peut } = usePermissions();
  const db = usePowerSync();
  const repository = useRepository(BrouillonsRepository);
  const { brouillons } = useBrouillons(ctx.filialeId);
  const notifier = useNotifier();
  const { rechercherUnique } = useRechercheArticle(ctx.filialeId, ctx.depotId);
  /** `especes` : l'encaissement d'un geste (F8), espèces au compte juste et factures imprimées. */
  const [modal, setModal] = useState<'articles' | 'client' | 'livraison' | 'paiement' | 'especes' | 'brouillons' | null>(null);
  const [livraison, setLivraison] = useState<LivraisonDemande | null>(null);
  /** Le champ de saisie du comptoir, et la recherche passée à la fenêtre des articles. */
  const [saisie, setSaisie] = useState('');
  const [rechercheArticles, setRechercheArticles] = useState('');
  const champSaisie = useRef<HTMLInputElement>(null);
  const prixVip = Boolean(client && client.plafond_credit > 0);
  const totaux = calculerTotaux(lignes, remise);
  const ligneAZero = aUneLigneSansQuantite(lignes);
  /** Le ticket peut s'encaisser ou se mettre de côté. */
  const pret = lignes.length > 0 && !ligneAZero;

  const nouvelleVente = () => { viderPanier(); setLivraison(null); };

  const ouvrirArticles = (recherche = '') => { setRechercheArticles(recherche); setModal('articles'); };

  /**
   * Entrée dans le champ de saisie : le code exact, ou le seul article trouvé,
   * va au ticket ; sinon la fenêtre des articles s'ouvre sur cette recherche,
   * pour choisir parmi les résultats — ou dire qu'il n'y en a aucun.
   */
  const ajouterParCode = async () => {
    const texte = saisie.trim();
    if (!texte) return;
    // Vidé avant la lecture : la douchette peut déjà taper le code suivant.
    setSaisie('');
    const article = await rechercherUnique(texte);
    if (article) ajouterArticle(article, 1, prixVip);
    else ouvrirArticles(texte);
  };

  // Aucune fenêtre ouverte : le focus revient à la saisie, prêt pour la douchette.
  useEffect(() => {
    if (!modal) champSaisie.current?.focus();
  }, [modal]);

  /**
   * Met le ticket de côté. Rien n'est vendu, rien ne sort du stock, aucun
   * numéro n'est tiré : le brouillon attend, et toutes les caisses de la
   * filiale le voient — on change de poste en cours de journée.
   */
  const mettreEnBrouillon = async () => {
    if (!pret) return;
    const libelle = libelleBrouillon(lignes, client);
    try {
      await repository.enregistrer(
        { filialeId: ctx.filialeId, utilisateurId: ctx.utilisateurId },
        { libelle, lignes, clientId: client?.id ?? null, remise, remiseAuto, totalTtc: totaux.total_ttc, articles: totaux.nombre_articles },
      );
      nouvelleVente();
      notifier('succes', `Vente mise en brouillon (${libelle}). Reprenez-la depuis n'importe quelle caisse.`);
    } catch (error) {
      notifier('erreur', error instanceof Error ? error.message : 'Mise en brouillon impossible.');
    }
  };

  /**
   * Reprend un ticket mis de côté. Le client est relu en base plutôt que
   * recopié dans le brouillon : son solde a pu bouger entre-temps, et c'est
   * celui d'aujourd'hui qui décide d'une vente à crédit.
   */
  const reprendre = async (b: Brouillon) => {
    try {
      const row = b.client_id ? await db.getOptional<ClientRow>('SELECT * FROM clients WHERE id = ?', [b.client_id]) : null;
      reprendreBrouillon({ lignes: b.lignes, client: row ? clientFromRow(row) : null, remise: b.remise, remiseAuto: b.remise_auto });
      setLivraison(null);
      setModal(null);
      await repository.supprimer(b.id);
      if (b.client_id && !row) notifier('erreur', 'Le client de ce brouillon est introuvable : le ticket revient au comptoir.');
    } catch (error) {
      notifier('erreur', error instanceof Error ? error.message : 'Reprise impossible.');
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // La fenêtre des articles laisse passer F8, F9 et F11 ; les autres fenêtres gardent tout.
      if (modal && modal !== 'articles') return;
      if (!modal && e.key === 'F2') { e.preventDefault(); ouvrirArticles(); return; }
      if (!modal && e.key === 'F10') { e.preventDefault(); nouvelleVente(); return; }
      if ((e.key !== 'F8' && e.key !== 'F9' && e.key !== 'F11') || lignes.length === 0) return;
      e.preventDefault();
      // Au clavier, le bouton grisé ne se voit pas : on dit pourquoi rien ne part.
      if (ligneAZero) { notifier('erreur', LIGNE_A_ZERO); return; }
      if (e.key === 'F11') setModal('paiement');
      else if (e.key === 'F8') setModal('especes');
      else { setModal(null); void mettreEnBrouillon(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <>
      <div className="h-full flex gap-6 min-h-0">
        {/* Gauche : la saisie, puis ce que le client emporte. */}
        <div className="flex-1 min-w-0 bg-white rounded-xl border border-neutral-200 shadow-sm flex flex-col min-h-0">
          <div className="p-4 border-b border-neutral-200 flex gap-3">
            <div className="relative flex-1">
              <QrCodeIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-neutral-400" aria-hidden />
              <input
                ref={champSaisie}
                type="search"
                value={saisie}
                onChange={(e) => setSaisie(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void ajouterParCode(); } }}
                aria-label="Code article"
                placeholder="Code article ou douchette — Entrée ajoute au ticket"
                className="w-full pl-12 pr-4 py-3 bg-white border border-neutral-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                data-testid="saisie-code"
              />
            </div>
            <button
              type="button"
              onClick={() => ouvrirArticles()}
              className="flex items-center gap-2 px-5 py-3 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-sm font-semibold whitespace-nowrap"
              data-testid="ouvrir-articles"
            >
              <Squares2X2Icon className="w-5 h-5" /> Articles (F2)
            </button>
          </div>
          <LignesTicket lignes={lignes} onQuantite={modifierQuantite} onRetirer={supprimerLigne} onChoisirArticles={() => ouvrirArticles()} />
        </div>

        {/* Droite : à qui l'on vend, combien, et comment on règle. */}
        <div className="w-96 flex-shrink-0 bg-white rounded-xl border border-neutral-200 shadow-sm flex flex-col min-h-0">
          {/*
            Le ticket garde son entête à lui, et ne passe pas par `Carte` : il
            doit tenir la hauteur de l'écran (`h-full min-h-0`) avec un milieu
            qui défile entre un entête et un pied figés, ce qu'une carte
            ordinaire ne fait pas. Seule la teinte est alignée — `primary-900`,
            comme tous les autres bandeaux et comme la barre latérale.
          */}
          <div className="bg-primary-900 text-white px-5 py-3 rounded-t-xl flex items-center justify-between">
            <div>
              <p className="text-xs text-primary-200 uppercase tracking-wide">Ticket en cours</p>
              <p className="text-sm font-mono">{ctx.caisseCode} · {totaux.nombre_articles} article(s)</p>
            </div>
            <p className="text-xl font-bold font-mono" data-testid="ticket-total">{formaterFcfa(totaux.total_ttc)}</p>
          </div>

          <button onClick={() => setModal('client')} className="px-5 py-3 border-b border-neutral-100 flex items-center gap-3 hover:bg-neutral-50 transition-colors w-full text-left">
            <UserIcon className="w-5 h-5 text-primary-600" />
            <div className="flex-1 min-w-0">
              <p className="text-xs text-neutral-500 uppercase font-medium">Client</p>
              <p className="text-sm font-medium text-neutral-900 truncate">{client ? client.raison_sociale : 'Client comptoir'}</p>
            </div>
            {client && Math.round(client.solde_actuel) !== 0 && (
              <span className={`text-xs font-mono whitespace-nowrap ${tonSolde(client.solde_actuel)}`}>{formaterSolde(client.solde_actuel, 'client')}</span>
            )}
          </button>

          <div className="flex-1 overflow-y-auto min-h-0">
            <div className="px-5 py-3 space-y-1.5 text-sm">
              <div className="flex items-center justify-between">
                <label htmlFor="remise-vente" className="text-neutral-600">
                  Remise sur la vente
                  {remiseAuto && client && client.remise_percent > 0 && (
                    <span className="ml-1 text-xs text-neutral-400">({client.remise_percent} % client)</span>
                  )}
                </label>
                <div className="flex items-center gap-1">
                  {/*
                    Accorder une remise est un droit (`ventes.remise`). Sans lui, le
                    champ ne se saisit pas — mais le montant reste **affiché**, et
                    la remise que porte le client continue de s'appliquer : c'est un
                    accord commercial inscrit à sa fiche, pas un geste de caissier.
                    La masquer ferait croire à un prix plein et ferait encaisser
                    plus que le ticket.
                  */}
                  {peut('ventes.remise') ? (
                    <ChampMontant
                      id="remise-vente"
                      valeur={remise}
                      onChange={setRemise}
                      zeroVide
                      placeholder="0"
                      data-testid="remise-globale"
                      className="w-28 rounded border border-neutral-200 px-2 py-1 text-right font-mono text-sm"
                    />
                  ) : (
                    <span className="w-28 px-2 py-1 text-right font-mono text-sm text-neutral-700" data-testid="remise-globale-lecture">
                      {formaterFcfa(remise)}
                    </span>
                  )}
                  <span className="text-xs text-neutral-400">F</span>
                </div>
              </div>
              {remise > totaux.remise_accordee && (
                <p className="text-right text-xs text-orange-600" data-testid="remise-plafonnee">
                  Ramenée à {formaterFcfa(totaux.remise_accordee)} : on ne remise pas plus que le ticket.
                </p>
              )}
              <div className="flex justify-between"><span className="text-neutral-600">Total HT</span><span className="font-mono">{formaterFcfa(totaux.total_net_ht)}</span></div>
              {totaux.total_remise > 0 && <div className="flex justify-between text-orange-600"><span>Remise</span><span className="font-mono">−{formaterFcfa(totaux.total_remise)}</span></div>}
              <div className="flex justify-between"><span className="text-neutral-600">TVA</span><span className="font-mono">{formaterFcfa(totaux.total_tva)}</span></div>
              <div className="flex justify-between text-lg font-bold pt-1 border-t border-neutral-100"><span>TOTAL TTC</span><span className="font-mono text-primary-700">{formaterFcfa(totaux.total_ttc)}</span></div>
              <button onClick={() => setModal('livraison')} className={`w-full mt-1 flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-medium border ${livraison ? 'bg-primary-50 border-primary-300 text-primary-700' : 'border-neutral-200 text-neutral-600 hover:bg-neutral-50'}`}>
                <TruckIcon className="w-4 h-4" /> {livraison ? `Livraison le ${livraison.date_livraison_prevue}` : 'Ajouter une livraison'}
              </button>
            </div>
          </div>

          <div className="p-4 border-t border-neutral-200 space-y-2">
            {ligneAZero && <p className="text-center text-xs text-red-700" data-testid="ticket-bloque">{LIGNE_A_ZERO}</p>}
            <div className="flex gap-2">
              <button onClick={() => setModal('paiement')} disabled={!pret} className="flex-1 py-3 bg-green-600 hover:bg-green-700 disabled:bg-neutral-300 text-white font-semibold rounded-lg transition-colors">
                ENCAISSER (F11)
              </button>
              {/* La vente qui se règle en espèces, au compte juste, et veut sa facture : un geste. */}
              <button
                onClick={() => setModal('especes')}
                disabled={!pret}
                title="Encaisse en espèces au compte juste et imprime les factures"
                className="flex items-center justify-center gap-1.5 px-3 py-3 rounded-lg border-2 border-green-600 text-green-700 hover:bg-green-50 disabled:border-neutral-300 disabled:text-neutral-400 disabled:hover:bg-transparent text-sm font-semibold transition-colors"
                data-testid="encaisser-especes"
              >
                <PrinterIcon className="h-4 w-4" /> ESPÈCES (F8)
              </button>
            </div>
            <div className="flex gap-2">
              <button onClick={mettreEnBrouillon} disabled={!pret} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-50 py-2 text-sm font-medium text-amber-800 transition-colors hover:bg-amber-100 disabled:opacity-50" data-testid="mettre-en-brouillon">
                <ArchiveBoxIcon className="h-4 w-4" /> BROUILLON (F9)
              </button>
              <button onClick={() => setModal('brouillons')} className="flex items-center justify-center gap-1.5 rounded-lg bg-neutral-100 px-3 py-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-200" data-testid="ouvrir-brouillons">
                <InboxStackIcon className="h-4 w-4" />
                {brouillons.length > 0 && <span className="font-mono">{brouillons.length}</span>}
              </button>
            </div>
            <button onClick={nouvelleVente} disabled={lignes.length === 0 && !client} className="w-full py-2 bg-neutral-100 hover:bg-neutral-200 disabled:opacity-50 text-neutral-700 font-medium rounded-lg transition-colors text-sm">
              NOUVELLE VENTE (F10)
            </button>
          </div>
        </div>
      </div>

      {modal === 'articles' && (
        <CatalogueModal
          filialeId={ctx.filialeId}
          depotId={ctx.depotId}
          depot={depot}
          rechercheInitiale={rechercheArticles}
          prixVip={prixVip}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'client' && <ClientSelector onClose={() => setModal(null)} />}
      {modal === 'brouillons' && (
        <BrouillonsModal
          brouillons={brouillons}
          ticketEnCours={lignes.length > 0}
          onReprendre={reprendre}
          onSupprimer={(b) => { repository.supprimer(b.id).catch(() => notifier('erreur', 'Suppression impossible.')); }}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'livraison' && <LivraisonModal initiale={livraison} onClose={() => setModal(null)} onValider={(l) => { setLivraison(l); setModal(null); }} />}
      {(modal === 'paiement' || modal === 'especes') && (
        <PaiementModal
          ctx={ctx}
          depot={depot}
          format={format}
          livraison={livraison}
          peutForcerStock={peutForcerStock}
          direct={modal === 'especes'}
          onClose={() => setModal(null)}
          onTerminee={() => { setModal(null); setLivraison(null); }}
        />
      )}
    </>
  );
}
