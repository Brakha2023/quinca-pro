import { useState } from 'react';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import Bouton from '../ui/Bouton';
import Modal from '../ui/Modal';
import { inputClass } from '../ui/FormField';
import { annulationReglementSchema } from '../../../core/commun/correctionReglement';

interface Props {
  /** « Annuler le versement REG-… » */
  titre: string;
  sousTitre: string;
  /** Ce que l'annulation va faire, dit avant qu'on la confirme. */
  effets: readonly string[];
  /** Fait l'annulation ; une erreur levée reste affichée par l'appelant. */
  onConfirmer: (motif: string) => Promise<void>;
  onClose: () => void;
}

/**
 * Annuler un règlement, client ou fournisseur : le motif d'abord, et ce que
 * l'annulation va changer, avant de confirmer. La pièce n'est pas effacée :
 * elle reste au compte, marquée annulée, avec ce motif.
 */
export default function AnnulerReglementModal({ titre, sousTitre, effets, onConfirmer, onClose }: Props) {
  const [motif, setMotif] = useState('');
  const [enCours, setEnCours] = useState(false);
  const lu = annulationReglementSchema.safeParse({ motif });

  const confirmer = async () => {
    if (!lu.success) return;
    setEnCours(true);
    try {
      await onConfirmer(lu.data.motif);
    } finally {
      setEnCours(false);
    }
  };

  return (
    <Modal
      titre={titre}
      sousTitre={sousTitre}
      largeur="max-w-md"
      onClose={onClose}
      pied={
        <>
          <button type="button" onClick={onClose} className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-lg">Retour</button>
          <Bouton
            type="button" onClick={confirmer} enCours={enCours} disabled={!lu.success || enCours} data-testid="confirmer-annulation-reglement"
            className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:bg-neutral-300 text-white font-medium rounded-lg"
          >
            Confirmer l'annulation
          </Bouton>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          <ExclamationTriangleIcon className="mt-0.5 h-5 w-5 flex-shrink-0" />
          <div>
            <ul className="list-disc pl-4 space-y-0.5" data-testid="effets-annulation">{effets.map((e) => <li key={e}>{e}</li>)}</ul>
            <p className="mt-1">La pièce reste au compte, marquée annulée avec ce motif. Cette opération ne se défait pas.</p>
          </div>
        </div>
        <label className="block text-xs font-medium text-neutral-700">
          Motif de l'annulation
          <input
            value={motif} onChange={(e) => setMotif(e.target.value)} className={`${inputClass} mt-1`} autoFocus maxLength={200}
            placeholder="Saisi deux fois, chèque rejeté, mauvais client…" data-testid="motif-annulation-reglement"
          />
        </label>
        {motif.length > 0 && !lu.success && <p className="text-xs text-red-600">{lu.error.issues[0]?.message}</p>}
      </div>
    </Modal>
  );
}
