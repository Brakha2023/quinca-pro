import { useState } from 'react';
import { ArrowUturnLeftIcon, DocumentTextIcon, PencilSquareIcon } from '@heroicons/react/24/outline';
import {
  LIBELLES_MODE_PAIEMENT, LIBELLES_STATUT_VENTE, avoirClient, lignesFactureDepuisVente,
  recapVenteEnregistree, venteModifiable, venteRouvrable,
} from '../../../core/ventes';
import type { ModePaiement, StatutVente } from '@quinca/shared-types';
import { imprimerQuandPret } from '../../components/print/imprimer';
import Bouton from '../../components/ui/Bouton';
import type { VenteVueRow } from '../../../infrastructure/powersync/repositories/VentesRepository';
import Modal from '../../components/ui/Modal';
import { useAuth } from '../../auth/useAuth';
import { useFilialeCourante } from '../../auth/useFilialeCourante';
import { useDepots } from '../articles/hooks';
import { useClient } from '../clients/hooks';
import FactureVente from '../pos/FactureVente';
import AnnulationVenteModal from './AnnulationVenteModal';
import VenteEditionModal from './VenteEditionModal';
import { VentesRepository } from '../../../infrastructure/powersync/repositories/VentesRepository';
import { useRepository } from '../../hooks/useRepository';
import { useConfirmation } from '../../confirmation/useConfirmation';
import { useNotifier } from '../../notifications/useNotifier';
import { formaterFcfa } from '../../hooks/useFormatage';
import { useLignesVente } from './hooks';

export const STATUT_VENTE_STYLE: Record<StatutVente, string> = {
  EN_ATTENTE: 'bg-orange-100 text-orange-700',
  VALIDEE: 'bg-green-100 text-green-700',
  ANNULEE: 'bg-red-100 text-red-700',
};

export function formaterDateHeure(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * Détail d'un ticket : lignes, montants, et les actes de gestion que le ticket
 * autorise — corriger ou annuler tant qu'il est en attente, le remettre en
 * attente s'il a été validé.
 *
 * **Deux droits, pas un.** Corriger et remettre en attente suivent le droit de
 * valider (`ventes.valider`) : ce sont des gestes de caisse, qui déplacent
 * l'encaissement d'un jour à l'autre. Annuler est autre chose — la marchandise
 * rentre au dépôt, la créance du client se solde, et le gérant doit donner son
 * code. Le catalogue en fait donc une permission à part (`ventes.annuler`), et
 * elle ne servait à rien tant que ce bouton suivait `peutValider` : qui pouvait
 * valider pouvait annuler, quoi qu'en dise le rôle.
 */
export default function VenteDetailsModal({ vente, filialeId, peutValider, peutAnnuler, onClose }: { vente: VenteVueRow; filialeId: string; peutValider: boolean; peutAnnuler: boolean; onClose: () => void }) {
  const lignes = useLignesVente(vente.id);
  const { filiale } = useFilialeCourante();
  const { utilisateurId } = useAuth();
  const client = useClient(vente.client_id);
  const { depots } = useDepots(filialeId);
  const repository = useRepository(VentesRepository);
  const confirmer = useConfirmation();
  const notifier = useNotifier();
  const [annulation, setAnnulation] = useState(false);
  const [facture, setFacture] = useState(false);
  const [correction, setCorrection] = useState(false);
  const statut = (vente.statut ?? 'EN_ATTENTE') as StatutVente;
  // Une vente sans date n'est pas une facture : rien à rééditer.
  const dateVente = vente.date_vente ? new Date(vente.date_vente) : null;

  /**
   * Rouvre le ticket validé. Le mot de la journée passée est dit : une
   * correction apportée à un ticket d'hier remonte sur une journée de caisse
   * déjà close, et celui qui rouvre doit le savoir avant, pas après.
   */
  const remettreEnAttente = async () => {
    const dujour = dateVente ? dateVente.toDateString() === new Date().toDateString() : false;
    const encaisse = (vente.montant_percu ?? 0) - (vente.monnaie ?? 0);
    if (!(await confirmer({
      titre: `Remettre le ticket ${vente.numero_court ?? vente.numero} en attente`,
      message: [
        'La validation sera défaite pour ce seul ticket : il pourra de nouveau être corrigé ou annulé.',
        `Son versement ressortira de la caisse (${formaterFcfa(encaisse)}), et la reprise se lira au journal — l’argent revient entre les mains du caissier jusqu’à la prochaine validation.`,
        'Le stock ne bouge pas, et l’opération est inscrite au journal d’audit.',
        dujour ? null : `Ce ticket ne date pas d’aujourd’hui (${formaterDateHeure(vente.date_vente)}) : une correction remonterait sur une journée de caisse déjà close.`,
      ].filter(Boolean).join(' '),
      libelleConfirmer: 'Remettre en attente',
    }))) return;
    try {
      await repository.remettreEnAttente({ utilisateurId }, vente.id);
      notifier('succes', `Ticket ${vente.numero_court ?? vente.numero} remis en attente. Il se corrige et s’annule de nouveau.`);
      onClose();
    } catch (error) {
      notifier('erreur', error instanceof Error ? error.message : 'Remise en attente impossible.');
    }
  };

  /**
   * Réédition de la facture : la feuille se monte à l'instant, on attend
   * qu'elle ait son en-tête et son logo avant la boîte d'impression.
   */
  const imprimerFacture = () => {
    setFacture(true);
    return imprimerQuandPret();
  };

  return (
    <Modal
      titre={`Ticket ${vente.numero}`}
      sousTitre={`${formaterDateHeure(vente.date_vente)} · ${vente.caisse_nom ?? ''} · ${[vente.utilisateur_prenom, vente.utilisateur_nom].filter(Boolean).join(' ')}`}
      largeur="max-w-3xl"
      onClose={onClose}
      pied={
        <>
          {peutAnnuler && venteModifiable(statut) && (
            <button type="button" onClick={() => setAnnulation(true)} className="mr-auto px-4 py-2 text-red-600 hover:bg-red-50 font-medium rounded-lg" data-testid="annuler-vente">Annuler cette vente</button>
          )}
          {peutValider && venteModifiable(statut) && (
            <button type="button" onClick={() => setCorrection(true)} className="flex items-center gap-2 px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-lg" data-testid="corriger-vente">
              <PencilSquareIcon className="w-4 h-4" /> Corriger
            </button>
          )}
          {/*
            Le seul acte offert sur un ticket validé : lui rendre son droit
            d'être corrigé. Il prend la place du bouton « Annuler », à gauche,
            parce qu'il ouvre la même porte.
          */}
          {peutValider && venteRouvrable(statut) && (
            <Bouton onClick={remettreEnAttente} icone={ArrowUturnLeftIcon} tailleIcone="w-4 h-4" className="mr-auto flex items-center gap-2 px-4 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 font-medium rounded-lg" data-testid="remettre-en-attente">
              Remettre en attente
            </Bouton>
          )}
          <Bouton onClick={imprimerFacture} icone={DocumentTextIcon} className="flex items-center gap-2 px-4 py-2 bg-neutral-800 hover:bg-neutral-900 disabled:bg-neutral-300 text-white font-medium rounded-lg" disabled={!dateVente} data-testid="reimprimer-facture-a4">Facture A4</Bouton>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className={`px-2 py-1 rounded-full text-xs font-medium ${STATUT_VENTE_STYLE[statut]}`}>{LIBELLES_STATUT_VENTE[statut]}</span>
          <span>Client : <strong>{vente.client_nom ?? 'Comptoir'}</strong></span>
          <span>Paiement : <strong>{LIBELLES_MODE_PAIEMENT[(vente.mode_paiement ?? 'ESPECES') as ModePaiement]}</strong></span>
          {vente.notes && <span className="text-neutral-500">· {vente.notes}</span>}
        </div>
        <table className="tableau text-sm">
          <thead className="bg-neutral-50 text-xs uppercase text-neutral-600">
            <tr><th className="px-3 py-2 text-left">Article</th><th className="px-3 py-2 text-right">Qté</th><th className="px-3 py-2 text-right">P.U. TTC</th><th className="px-3 py-2 text-right">Remise</th><th className="px-3 py-2 text-right">Total TTC</th></tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {lignes.map((l) => (
              <tr key={l.id}>
                <td className="px-3 py-2"><span className="font-mono text-primary-700 mr-2">{l.code_article}</span>{l.designation}</td>
                <td className="px-3 py-2 text-right font-mono">{l.quantite}</td>
                <td className="px-3 py-2 text-right font-mono">{formaterFcfa(l.prix_unitaire_ttc)}</td>
                <td className="px-3 py-2 text-right font-mono text-neutral-500">{l.remise_percent ? `${l.remise_percent}%` : '—'}</td>
                <td className="px-3 py-2 text-right font-mono font-semibold">{formaterFcfa(l.total_ttc)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
          <div className="bg-neutral-50 rounded-lg p-3"><p className="text-xs text-neutral-500">Total HT</p><p className="font-mono">{formaterFcfa(vente.total_net_ht)}</p></div>
          <div className="bg-neutral-50 rounded-lg p-3"><p className="text-xs text-neutral-500">TVA</p><p className="font-mono">{formaterFcfa(vente.total_tva)}</p></div>
          <div className="bg-neutral-50 rounded-lg p-3"><p className="text-xs text-neutral-500">Total TTC</p><p className="font-mono font-bold text-primary-700">{formaterFcfa(vente.total_ttc)}</p></div>
          <div className="bg-neutral-50 rounded-lg p-3"><p className="text-xs text-neutral-500">Perçu / Rendu / Reste</p><p className="font-mono">{formaterFcfa(vente.montant_percu)} / {formaterFcfa(vente.monnaie)} / <span className={vente.reste_a_payer ? 'text-orange-700' : ''}>{formaterFcfa(vente.reste_a_payer)}</span></p></div>
        </div>
      </div>
      {annulation && (
        <AnnulationVenteModal
          vente={vente}
          filialeId={filialeId}
          onClose={() => setAnnulation(false)}
          onAnnulee={() => { setAnnulation(false); onClose(); }}
        />
      )}
      {correction && (
        <VenteEditionModal vente={vente} filialeId={filialeId} onClose={() => { setCorrection(false); onClose(); }} />
      )}
      {facture && dateVente && (
        <FactureVente
          numero={vente.numero ?? ''}
          numeroCourt={vente.numero_court}
          date={dateVente}
          vendeur={[vente.utilisateur_prenom, vente.utilisateur_nom].filter(Boolean).join(' ')}
          client={client}
          lignes={lignesFactureDepuisVente(lignes, (id) => depots.find((d) => d.id === id)?.nom ?? '')}
          recap={recapVenteEnregistree(vente, avoirClient(client))}
          modePaiement={(vente.mode_paiement ?? 'ESPECES') as ModePaiement}
          filiale={{ nom: filiale?.nom ?? 'QuincaPro', adresse: filiale?.adresse, telephone: filiale?.telephone }}
          mention={statut === 'ANNULEE' ? 'FACTURE ANNULÉE' : undefined}
        />
      )}
    </Modal>
  );
}
