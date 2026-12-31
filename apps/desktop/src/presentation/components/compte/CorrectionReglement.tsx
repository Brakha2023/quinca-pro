import { NoSymbolIcon, PencilSquareIcon } from '@heroicons/react/24/outline';
import { formaterDateHeure } from '../../features/ventes/VenteDetailsModal';

/**
 * Les deux gestes d'une ligne de règlement — modifier, annuler —, client ou
 * fournisseur. `nom` les dit au survol : « versement » d'un client,
 * « règlement » d'un fournisseur.
 */
export function BoutonsCorrection({ numero, nom, onModifier, onAnnuler }: { numero: string; nom: string; onModifier: () => void; onAnnuler: () => void }) {
  return (
    <span className="inline-flex gap-0.5">
      <button type="button" onClick={onModifier} className="p-1.5 rounded hover:bg-neutral-100 text-neutral-700" title={`Modifier le ${nom}`} aria-label={`Modifier le ${nom} ${numero}`} data-testid={`modifier-reglement-${numero}`}>
        <PencilSquareIcon className="w-4 h-4" />
      </button>
      <button type="button" onClick={onAnnuler} className="p-1.5 rounded hover:bg-red-50 text-red-600" title={`Annuler le ${nom}`} aria-label={`Annuler le ${nom} ${numero}`} data-testid={`annuler-reglement-${numero}`}>
        <NoSymbolIcon className="w-4 h-4" />
      </button>
    </span>
  );
}

/** Marque d'un règlement annulé ou modifié, à côté de son numéro. */
export function MarqueCorrection({ annule_le, motif_annulation, modifie_le, annulePar }: {
  annule_le?: string | null; motif_annulation?: string | null; modifie_le?: string | null; annulePar?: string | null;
}) {
  if (annule_le) {
    return (
      <span className="ml-2 inline-block rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-semibold uppercase text-red-700" title={`Annulé le ${formaterDateHeure(annule_le)}${annulePar ? ` par ${annulePar}` : ''}${motif_annulation ? ` : ${motif_annulation}` : ''}`} data-testid="badge-annule">
        Annulé
      </span>
    );
  }
  if (modifie_le) {
    return <span className="ml-2 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800" title={`Modifié le ${formaterDateHeure(modifie_le)} — l'ancienne saisie se relit au journal d'audit`} data-testid="badge-modifie">modifié</span>;
  }
  return null;
}
