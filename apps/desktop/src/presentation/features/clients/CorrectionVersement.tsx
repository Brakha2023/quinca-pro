import type { VersementCorrigeable } from '../../../core/clients';
import { ClientsRepository } from '../../../infrastructure/powersync/repositories/ClientsRepository';
import AnnulerReglementModal from '../../components/compte/AnnulerReglementModal';
import { useCurrentUtilisateur } from '../../auth/useCurrentUtilisateur';
import { useRepository } from '../../hooks/useRepository';
import { formaterFcfa } from '../../hooks/useFormatage';
import { useNotifier } from '../../notifications/useNotifier';
import ReglementModal from './ReglementModal';
import { useClient, useFacturesRegleesVersement } from './hooks';

/** Modifier un versement : le client chargé, puis l'écran d'encaissement en mode modification. */
export function ModifierVersement({ filialeId, versement, onClose }: { filialeId: string; versement: VersementCorrigeable; onClose: () => void }) {
  const client = useClient(versement.client_id);
  if (!client) return null;
  return <ReglementModal filialeId={filialeId} client={client} versement={versement} onClose={onClose} />;
}

/** Annuler un versement : motif, effets annoncés, puis l'annulation. */
export function AnnulerVersement({ filialeId, versement, clientNom, caisseNom, onClose }: {
  filialeId: string;
  versement: VersementCorrigeable;
  clientNom: string | null;
  caisseNom?: string | null;
  onClose: () => void;
}) {
  const repository = useRepository(ClientsRepository);
  const notifier = useNotifier();
  const { utilisateur } = useCurrentUtilisateur();
  const reglees = useFacturesRegleesVersement(versement.id);
  const numeros = reglees.map((f) => f.numero).filter(Boolean);
  const effets = [
    `La créance de ${clientNom ?? 'ce client'} remonte de ${formaterFcfa(versement.montant)}.`,
    ...(numeros.length > 0 ? [`${numeros.length > 1 ? 'Les factures' : 'La facture'} ${numeros.join(', ')} ${numeros.length > 1 ? 'redeviennent dues' : 'redevient due'}.`] : []),
    `${formaterFcfa(versement.montant)} ressortent de la caisse${caisseNom ? ` ${caisseNom}` : ''}, par une ligne d'annulation datée d'aujourd'hui.`,
  ];
  const confirmer = async (motif: string) => {
    try {
      await repository.annulerReglement({ filialeId, utilisateurId: utilisateur?.id ?? null }, versement.id, motif);
      notifier('succes', `Versement ${versement.numero} annulé.`);
      onClose();
    } catch (error) {
      notifier('erreur', error instanceof Error ? error.message : 'Annulation impossible.');
    }
  };
  return (
    <AnnulerReglementModal
      titre={`Annuler le versement ${versement.numero}`}
      sousTitre={`${formaterFcfa(versement.montant)} · ${clientNom ?? ''}`}
      effets={effets} onConfirmer={confirmer} onClose={onClose}
    />
  );
}
