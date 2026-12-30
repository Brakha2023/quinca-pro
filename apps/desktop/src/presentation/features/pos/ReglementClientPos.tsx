import { useState } from 'react';
import { usePowerSync } from '@powersync/react';
import type { ClientRow } from '@quinca/shared-types';
import { clientFromRow } from '../../../core/clients';
import Modal from '../../components/ui/Modal';
import ReglementModal from '../clients/ReglementModal';
import SelectClient from '../clients/SelectClient';
import { useClient } from '../clients/hooks';
import { usePOSStore } from '../../stores/pos.store';

interface Props {
  filialeId: string;
  /** La caisse du poste : proposée d'office pour encaisser le versement. */
  caisseId: string;
  onClose: () => void;
}

/**
 * Un client vient payer au comptoir sans rien acheter : la caisse encaisse son
 * versement sans quitter le point de vente, ni perdre le ticket en cours.
 *
 * On choisit d'abord le client — celui du ticket est proposé —, puis s'ouvre
 * la fenêtre de règlement du module Clients, la même, factures à régler
 * comprises. Le ticket garde une copie du client : elle est relue à la
 * fermeture, sans quoi son solde et son crédit disponible resteraient ceux
 * d'avant le versement jusqu'à la prochaine sélection.
 */
export default function ReglementClientPos({ filialeId, caisseId, onClose }: Props) {
  const db = usePowerSync();
  const clientDuTicket = usePOSStore((s) => s.client);
  const actualiserClient = usePOSStore((s) => s.actualiserClient);
  const [clientId, setClientId] = useState(clientDuTicket?.id ?? '');
  const [etape, setEtape] = useState<'choix' | 'reglement'>('choix');
  const client = useClient(etape === 'reglement' ? clientId : null);

  const fermer = async () => {
    if (clientDuTicket && clientDuTicket.id === clientId) {
      const row = await db.getOptional<ClientRow>('SELECT * FROM clients WHERE id = ?', [clientId]).catch(() => null);
      if (row) actualiserClient(clientFromRow(row));
    }
    onClose();
  };

  if (etape === 'reglement' && client) {
    return <ReglementModal filialeId={filialeId} client={client} caisseId={caisseId} onClose={() => { void fermer(); }} />;
  }

  return (
    <Modal
      titre="Règlement client"
      sousTitre="Le versement d'un client en compte, encaissé sur la caisse du poste."
      largeur="max-w-lg"
      onClose={onClose}
      pied={
        <>
          <button type="button" onClick={onClose} className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-lg">Annuler</button>
          <button
            type="button"
            onClick={() => setEtape('reglement')}
            disabled={!clientId}
            className="px-4 py-2 bg-green-600 hover:bg-green-700 disabled:bg-neutral-300 text-white font-medium rounded-lg"
            data-testid="continuer-reglement-pos"
          >
            Continuer
          </button>
        </>
      }
    >
      <SelectClient filialeId={filialeId} value={clientId} onChange={setClientId} />
    </Modal>
  );
}
