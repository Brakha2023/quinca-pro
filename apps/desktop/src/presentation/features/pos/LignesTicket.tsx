import { MinusIcon, PlusIcon, ShoppingCartIcon, Squares2X2Icon, TrashIcon } from '@heroicons/react/24/outline';
import {
  calculerLigne, disponibleAuDepot, formaterQuantite, peutAjouter, prixDuCatalogue,
  type LignePanier, type ManqueStock, type PrixArticles, type PrixTropBas, type StocksDisponibles,
} from '../../../core/ventes';
import ChampMontant from '../../components/ui/ChampMontant';
import { formaterFcfa } from '../../hooks/useFormatage';
import ChampQuantite from './ChampQuantite';

interface Props {
  lignes: LignePanier[];
  /** Disponible au dépôt de vente ; `null` tant qu'il n'est pas lu. */
  stocks: StocksDisponibles | null;
  /** Les lignes que le dépôt ne couvre pas. */
  manques: readonly ManqueStock[];
  /** Prix du catalogue de chaque article ; `null` tant qu'ils ne sont pas lus. */
  prix: PrixArticles | null;
  /** Les lignes dont le prix modifié ne dépasse pas le prix d'achat. */
  tropBas: readonly PrixTropBas[];
  onQuantite: (articleId: string, quantite: number) => void;
  onPrix: (articleId: string, prix: number) => void;
  onRetirer: (articleId: string) => void;
  /** Ouvre la fenêtre des articles (F2). */
  onChoisirArticles: () => void;
}

/**
 * Les lignes du ticket, en tableau : ce que le client emporte, au centre de
 * l'écran. Les articles eux-mêmes ne s'affichent plus ici — ils se cherchent
 * dans leur fenêtre (F2) ou s'entrent par leur code.
 *
 * Une quantité à zéro ne retire pas la ligne : elle se signale, et seule la
 * corbeille retire l'article.
 *
 * Chaque ligne dit ce qu'il reste au dépôt. Celle qui en demande plus se
 * signale de même, en rouge, et son « + » se ferme quand le stock est atteint.
 * La quantité tapée n'est pas rabotée en silence : le caissier qui écrit 15
 * quand il en reste 10 doit le voir, et choisir.
 *
 * Le prix se tape aussi. Modifié, il rappelle en dessous le prix de vente du
 * catalogue ;
 * s'il ne dépasse pas le prix d'achat, la ligne passe en rouge et dit le
 * prix à dépasser.
 */
export default function LignesTicket({ lignes, stocks, manques, prix, tropBas, onQuantite, onPrix, onRetirer, onChoisirArticles }: Props) {
  const enManque = new Map(manques.map((m) => [m.article_id, m]));
  const prixTropBas = new Map(tropBas.map((t) => [t.article_id, t]));

  if (lignes.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center px-6 text-neutral-400" data-testid="ticket-lignes">
        <ShoppingCartIcon className="w-12 h-12 mb-3" aria-hidden />
        <p className="text-base font-medium text-neutral-500">Panier vide</p>
        <p className="text-sm mt-1">Douchettez ou tapez un code ci-dessus, ou choisissez dans la liste des articles.</p>
        <button
          type="button"
          onClick={onChoisirArticles}
          className="mt-5 flex items-center gap-2 px-4 py-2 rounded-lg border border-primary-300 text-primary-700 hover:bg-primary-50 text-sm font-medium"
        >
          <Squares2X2Icon className="w-4 h-4" /> Choisir des articles (F2)
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto min-h-0" data-testid="ticket-lignes">
      <table className="w-full text-sm">
        <thead className="sticky top-0 z-10 bg-neutral-50 text-xs uppercase tracking-wide text-neutral-500">
          <tr>
            <th className="px-4 py-2 text-left font-medium">Article</th>
            <th className="px-3 py-2 text-right font-medium">Prix unit.</th>
            <th className="px-3 py-2 text-center font-medium">Quantité</th>
            <th className="px-3 py-2 text-right font-medium">Total</th>
            <th className="w-12 py-2"><span className="sr-only">Retirer</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {lignes.map((ligne) => {
            const l = calculerLigne(ligne);
            const aZero = !(ligne.quantite > 0);
            const manque = enManque.get(ligne.article_id);
            const sousAchat = prixTropBas.get(ligne.article_id);
            const enRouge = aZero || manque !== undefined || sousAchat !== undefined;
            const catalogue = prix?.get(ligne.article_id);
            const prixModifie = catalogue !== undefined && !prixDuCatalogue(ligne.prix_unitaire_ttc, catalogue);
            const disponible = stocks ? disponibleAuDepot(stocks, ligne.article_id) : null;
            const plafond = disponible !== null && !peutAjouter([ligne], ligne.article_id, disponible);
            return (
              <tr
                key={ligne.article_id}
                className={enRouge ? 'bg-red-50' : 'hover:bg-neutral-50'}
                data-testid={aZero ? 'ligne-a-zero' : manque ? 'ligne-stock-insuffisant' : sousAchat ? 'ligne-prix-trop-bas' : undefined}
              >
                <td className={`px-4 py-2.5 ${enRouge ? 'border-l-4 border-red-400' : 'border-l-4 border-transparent'}`}>
                  <p className="font-medium text-neutral-900">{ligne.designation}</p>
                  <p className="text-xs font-mono text-neutral-500">
                    {ligne.code} · {ligne.unite}
                    {disponible !== null && <span className={manque ? 'text-red-700 font-semibold' : undefined}> · {formaterQuantite(disponible)} en stock</span>}
                  </p>
                  {aZero && <p className="mt-1 text-xs text-red-700">Tapez une quantité, ou retirez l’article avec la corbeille.</p>}
                  {manque && (
                    <p className="mt-1 text-xs text-red-700">
                      {manque.disponible > 0
                        ? `Stock insuffisant : il n’en reste que ${formaterQuantite(manque.disponible)}. Baissez la quantité, ou retirez l’article.`
                        : 'En rupture dans ce dépôt : retirez l’article avec la corbeille.'}
                    </p>
                  )}
                  {sousAchat && (
                    <p className="mt-1 text-xs text-red-700">
                      Prix trop bas : il doit dépasser le prix d’achat ({formaterFcfa(sousAchat.achat)}).
                    </p>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right whitespace-nowrap">
                  <ChampMontant
                    valeur={ligne.prix_unitaire_ttc}
                    onChange={(p) => onPrix(ligne.article_id, p)}
                    onFocus={(e) => e.target.select()}
                    aria-label={`Prix de ${ligne.designation}`}
                    title="Prix modifiable : il doit dépasser le prix d’achat"
                    className={`w-28 text-right font-mono text-sm border rounded px-2 py-1.5 ${sousAchat ? 'border-red-400 text-red-700' : 'border-neutral-200 text-neutral-700'}`}
                  />
                  {prixModifie && (
                    <p className="mt-0.5 text-xs text-neutral-400" data-testid="prix-catalogue">Catalogue : {formaterFcfa(catalogue.vente)}</p>
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex items-center justify-center gap-1">
                    <button type="button" onClick={() => onQuantite(ligne.article_id, ligne.quantite - 1)} disabled={aZero} className="w-8 h-8 rounded bg-white border border-neutral-200 flex items-center justify-center hover:bg-neutral-100 disabled:opacity-40" aria-label="Diminuer la quantité"><MinusIcon className="w-3.5 h-3.5" /></button>
                    <ChampQuantite
                      valeur={ligne.quantite}
                      onChange={(q) => onQuantite(ligne.article_id, q)}
                      aria-label={`Quantité de ${ligne.designation}`}
                      className={`w-16 text-center text-sm font-bold border rounded py-1.5 ${enRouge ? 'border-red-400 text-red-700' : 'border-neutral-200'}`}
                    />
                    <button
                      type="button"
                      onClick={() => onQuantite(ligne.article_id, ligne.quantite + 1)}
                      disabled={plafond}
                      title={plafond ? 'Tout le stock du dépôt est déjà au ticket' : undefined}
                      className="w-8 h-8 rounded bg-white border border-neutral-200 flex items-center justify-center hover:bg-neutral-100 disabled:opacity-40"
                      aria-label="Augmenter la quantité"
                    >
                      <PlusIcon className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
                <td className="px-3 py-2.5 text-right whitespace-nowrap">
                  <p className="font-bold font-mono text-primary-700">{formaterFcfa(l.total_ttc)}</p>
                  {ligne.remise_percent > 0 && (
                    <p className="text-xs text-orange-600" title="Remise venue de la proforma">−{ligne.remise_percent} %</p>
                  )}
                </td>
                <td className="py-2.5 pr-3 text-center">
                  <button type="button" onClick={() => onRetirer(ligne.article_id)} className="text-red-500 hover:bg-red-100 p-1.5 rounded" title="Retirer" aria-label={`Retirer ${ligne.designation}`}>
                    <TrashIcon className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
