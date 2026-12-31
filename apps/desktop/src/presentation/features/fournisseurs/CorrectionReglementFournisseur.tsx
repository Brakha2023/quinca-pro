import type { ReglementFournisseurCorrigeable } from '../../../core/fournisseurs';
import { FournisseursRepository } from '../../../infrastructure/powersync/repositories/FournisseursRepository';
import AnnulerReglementModal from '../../components/compte/AnnulerReglementModal';
import { useCurrentUtilisateur } from '../../auth/useCurrentUtilisateur';
import { useRepository } from '../../hooks/useRepository';
import { formaterFcfa } from '../../hooks/useFormatage';
import { useNotifier } from '../../notifications/useNotifier';
import ReglementFournisseurModal from './ReglementFournisseurModal';
import { useFournisseur } from './hooks';

/** Modifier un règlement : le fournisseur chargé, puis l'écran de paiement en mode modification. */
export function ModifierReglementFournisseur({ filialeId, reglement, onClose }: { filialeId: string; reglement: ReglementFournisseurCorrigeable; onClose: () => void }) {
  const fournisseur = useFournisseur(reglement.fournisseur_id);
  if (!fournisseur) return null;
  return <ReglementFournisseurModal filialeId={filialeId} fournisseur={fournisseur} reglement={reglement} onClose={onClose} />;
}

/** Annuler un règlement fournisseur : motif, effets annoncés, puis l'annulation. */
export function AnnulerReglementFournisseur({ filialeId, reglement, fournisseurNom, caisseNom, commandeNumero, onClose }: {
  filialeId: string;
  reglement: ReglementFournisseurCorrigeable;
  fournisseurNom: string | null;
  caisseNom?: string | null;
  commandeNumero?: string | null;
  onClose: () => void;
}) {
  const repository = useRepository(FournisseursRepository);
  const notifier = useNotifier();
  const { utilisateur } = useCurrentUtilisateur();
  const effets = [
    `La dette envers ${fournisseurNom ?? 'ce fournisseur'} remonte de ${formaterFcfa(reglement.montant)}.`,
    ...(reglement.commande_id ? [commandeNumero ? `Le bon ${commandeNumero} redevient dû d'autant.` : 'Le bon qu’il payait redevient dû d’autant.'] : []),
    `${formaterFcfa(reglement.montant)} reviennent dans la caisse${caisseNom ? ` ${caisseNom}` : ''}, par une ligne d'annulation datée d'aujourd'hui.`,
  ];
  const confirmer = async (motif: string) => {
    try {
      await repository.annulerReglement({ filialeId, utilisateurId: utilisateur?.id ?? null }, reglement.id, motif);
      notifier('succes', `Règlement ${reglement.numero} annulé.`);
      onClose();
    } catch (error) {
      notifier('erreur', error instanceof Error ? error.message : 'Annulation impossible.');
    }
  };
  return (
    <AnnulerReglementModal
      titre={`Annuler le règlement ${reglement.numero}`}
      sousTitre={`${formaterFcfa(reglement.montant)} · ${fournisseurNom ?? ''}`}
      effets={effets} onConfirmer={confirmer} onClose={onClose}
    />
  );
}
