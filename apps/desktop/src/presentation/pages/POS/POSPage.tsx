import { usePOSStore } from '../../stores/pos.store';
import { useState } from 'react';
import { Cog6ToothIcon } from '@heroicons/react/24/outline';
import { useCurrentUtilisateur } from '../../auth/useCurrentUtilisateur';
import { usePermissions } from '../../auth/usePermissions';
import { useFilialeCourante } from '../../auth/useFilialeCourante';
import ChoixDepot from '../../features/pos/ChoixDepot';
import PosteModal from '../../features/pos/PosteModal';
import TicketPanel from '../../features/pos/TicketPanel';
import { usePoste } from '../../features/pos/hooks';
import { useDeriveHorloge } from '../../features/sync/useDeriveHorloge';

/**
 * Point de vente : le ticket occupe l'écran, les articles s'ouvrent dans leur
 * fenêtre (F2) ou entrent par leur code. Nécessite une caisse et un dépôt
 * configurés sur le poste.
 */
export default function POSPage() {
  const { filialeId, estVueConsolidee } = useFilialeCourante();
  const { utilisateur } = useCurrentUtilisateur();
  const { peut } = usePermissions();
  const proforma = usePOSStore((s) => s.proforma);
  const ticketEnCours = usePOSStore((s) => s.lignes.length > 0);
  const poste = usePoste(filialeId);
  const { avertissement } = useDeriveHorloge();
  const [reglages, setReglages] = useState(false);

  if (!filialeId) {
    return (
      <div className="bg-white rounded-xl border border-neutral-200 shadow-sm text-center py-16 text-neutral-400">
        {estVueConsolidee ? <p className="text-lg">Sélectionnez une filiale pour vendre.</p> : <p>Profil utilisateur en cours de synchronisation…</p>}
      </div>
    );
  }

  /*
   * Horloge franchement fausse : on n'ouvre pas la caisse. Un ticket porte une
   * heure, un numéro daté et une journée de caisse ; aucun des trois ne se
   * redresse après coup, et le client repart avec le papier.
   */
  if (avertissement?.niveau === 'BLOCAGE') {
    return (
      <div className="bg-white rounded-xl border border-red-200 shadow-sm text-center py-16 px-6" data-testid="caisse-fermee">
        <p className="text-lg font-semibold text-red-800">Caisse fermée : {avertissement.titre.toLowerCase()}</p>
        <p className="text-sm text-neutral-600 mt-2 max-w-xl mx-auto">{avertissement.message}</p>
        <p className="text-sm text-neutral-500 mt-4">Les autres écrans restent utilisables, mais eux aussi horodateront faux : réglez l'heure avant de continuer.</p>
      </div>
    );
  }

  if (!poste.estConfigure || reglages) {
    return (
      <>
        <div className="bg-white rounded-xl border border-neutral-200 shadow-sm text-center py-16 text-neutral-400">Configuration du poste…</div>
        <PosteModal
          caisses={poste.caisses}
          depots={poste.depots}
          caisseId={poste.caisse?.id}
          depotId={poste.depot?.id}
          format={poste.format}
          onValider={(c, d, f) => { poste.definir(c, d); poste.definirFormat(f); setReglages(false); }}
          onClose={poste.estConfigure ? () => setReglages(false) : undefined}
        />
      </>
    );
  }

  const ctx = {
    filialeId,
    utilisateurId: utilisateur?.id ?? null,
    caisseId: poste.caisse!.id,
    caisseCode: poste.caisse!.code ?? 'CAISSE',
    depotId: poste.depot!.id,
  };
  const peutForcerStock = peut('ventes.forcer_stock');

  return (
    <div className="h-full flex flex-col gap-3 min-h-0">
      <div className="flex items-center justify-between text-xs text-neutral-500 print:hidden">
        <span>Caisse <strong className="text-neutral-700">{poste.caisse!.nom}</strong> · Dépôt{' '}
          <ChoixDepot depots={poste.depots} depotId={ctx.depotId} ticketEnCours={ticketEnCours} onChoisir={(depotId) => poste.definir(ctx.caisseId, depotId)} />
          {proforma && <span className="ml-3 px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 font-medium" data-testid="bandeau-proforma">Facturation de la proforma {proforma.numero}</span>}
        </span>
        <button onClick={() => setReglages(true)} className="flex items-center gap-1 hover:text-neutral-800"><Cog6ToothIcon className="w-4 h-4" /> Réglages du poste</button>
      </div>
      <div className="flex-1 min-h-0">
        <TicketPanel ctx={ctx} peutForcerStock={peutForcerStock} depot={poste.depot!.nom ?? ''} format={poste.format} />
      </div>
    </div>
  );
}
