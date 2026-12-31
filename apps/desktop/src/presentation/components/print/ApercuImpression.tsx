import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { PrinterIcon, XMarkIcon } from '@heroicons/react/24/outline';
import Bouton from '../ui/Bouton';
import { imprimerQuandPret } from './imprimer';

/**
 * Aperçu plein écran d'une feuille, rendu dans la zone d'impression : à
 * l'impression, seule cette zone sort (voir `@media print`), sans la barre
 * d'outils. La feuille est l'enfant : un document (`CorpsDocument`) ou une
 * facture (`CorpsFacture`). Échap ferme.
 */
export default function ApercuImpression({ titre, onClose, children }: { titre: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div id="zone-impression" className="apercu-impression" role="dialog" aria-label={`Aperçu — ${titre}`}>
      <div className="apercu-barre">
        <span>{titre}</span>
        <div>
          <Bouton onClick={() => imprimerQuandPret()} icone={PrinterIcon} className="apercu-bouton apercu-bouton-primaire">Imprimer</Bouton>
          <button type="button" onClick={onClose} className="apercu-bouton" aria-label="Fermer l'aperçu"><XMarkIcon className="w-4 h-4" /> Fermer</button>
        </div>
      </div>
      {children}
    </div>,
    document.body,
  );
}
