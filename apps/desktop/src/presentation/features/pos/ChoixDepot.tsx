import { useEffect, useRef, useState } from 'react';
import { CheckIcon, ChevronDownIcon } from '@heroicons/react/24/outline';
import type { DepotRow } from '@quinca/shared-types';

interface Props {
  depots: DepotRow[];
  depotId: string;
  /** Le ticket a déjà des lignes : elles sortiront du dépôt choisi. */
  ticketEnCours: boolean;
  onChoisir: (depotId: string) => void;
}

/**
 * Le dépôt de vente, à changer d'un clic sans rouvrir les réglages du poste.
 *
 * Au comptoir, on change de dépôt bien plus souvent que de caisse : le client
 * demande ce qui est au magasin d'à côté. La caisse, elle, reste celle du
 * poste — c'est là que l'argent est compté le soir —, et le format
 * d'impression aussi. La fenêtre ne propose donc que les dépôts.
 */
export default function ChoixDepot({ depots, depotId, ticketEnCours, onChoisir }: Props) {
  const [ouvert, setOuvert] = useState(false);
  const zone = useRef<HTMLSpanElement>(null);
  const courant = depots.find((d) => d.id === depotId);

  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: MouseEvent) => { if (!zone.current?.contains(e.target as Node)) setOuvert(false); };
    const echap = (e: KeyboardEvent) => { if (e.key === 'Escape') setOuvert(false); };
    document.addEventListener('mousedown', dehors);
    document.addEventListener('keydown', echap);
    return () => { document.removeEventListener('mousedown', dehors); document.removeEventListener('keydown', echap); };
  }, [ouvert]);

  return (
    <span ref={zone} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOuvert((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={ouvert}
        title="Changer de dépôt de vente"
        className="inline-flex items-center gap-0.5 rounded px-1 -mx-1 font-semibold text-neutral-700 hover:bg-neutral-200"
        data-testid="choix-depot"
      >
        {courant?.nom ?? 'Dépôt'} <ChevronDownIcon className="h-3 w-3" />
      </button>
      {ouvert && (
        <div role="menu" aria-label="Dépôt de vente" className="absolute left-0 top-full z-30 mt-1 w-72 rounded-lg border border-neutral-200 bg-white p-1 shadow-lg">
          <p className="px-3 pt-2 pb-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">Dépôt de vente</p>
          {depots.map((d) => (
            <button
              key={d.id}
              type="button"
              role="menuitemradio"
              aria-checked={d.id === depotId}
              onClick={() => { setOuvert(false); if (d.id !== depotId) onChoisir(d.id); }}
              className={`flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm ${d.id === depotId ? 'bg-primary-50 text-primary-800' : 'text-neutral-800 hover:bg-neutral-100'}`}
            >
              <CheckIcon className={`h-4 w-4 flex-shrink-0 ${d.id === depotId ? 'text-primary-700' : 'invisible'}`} />
              <span className="font-mono text-xs text-neutral-500">{d.code}</span>
              <span className="truncate">{d.nom}</span>
            </button>
          ))}
          {depots.length < 2 && (
            <p className="px-3 py-2 text-xs text-neutral-500">C’est le seul dépôt actif de cette filiale.</p>
          )}
          <p className="border-t border-neutral-100 mt-1 px-3 pt-2 pb-1.5 text-xs text-neutral-500">
            {ticketEnCours ? 'Le ticket en cours sortira du dépôt choisi. ' : ''}La caisse ne change pas.
          </p>
        </div>
      )}
    </span>
  );
}
