import type { ReactNode } from 'react';
import ApercuImpression from './ApercuImpression';
import CorpsDocument from './CorpsDocument';

interface Props {
  titre: string;
  filiale: { nom: string; adresse?: string | null; telephone?: string | null };
  /** Nature de la pièce : voir `CorpsDocument`. */
  nature?: string;
  /** Feuille couchée : pour les listes larges (voir `CorpsDocument`). */
  paysage?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Aperçu d'un document A4 (bon de commande, balance, relevé…) : la feuille
 * est `CorpsDocument`, qui lui donne l'identité de la maison ; l'aperçu et
 * l'impression sont ceux d'`ApercuImpression`.
 */
export default function DocumentImprimable({ titre, filiale, nature, paysage, onClose, children }: Props) {
  return (
    <ApercuImpression titre={titre} onClose={onClose}>
      <CorpsDocument titre={titre} filiale={filiale} nature={nature} paysage={paysage}>{children}</CorpsDocument>
    </ApercuImpression>
  );
}
