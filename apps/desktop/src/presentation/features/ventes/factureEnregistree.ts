import type { ModePaiement } from '@quinca/shared-types';
import { avoirClient, lignesFactureDepuisVente, recapVenteEnregistree, type LigneVente } from '../../../core/ventes';
import type { Client } from '../../../core/clients';
import type { VenteVueRow } from '../../../infrastructure/powersync/repositories/VentesRepository';
import type { ProprietesFacture } from '../pos/FactureVente';

/**
 * La facture d'une vente déjà enregistrée, telle qu'elle se réédite : depuis
 * le détail d'un ticket (Ventes) comme depuis le compte du client. Les
 * chiffres sont ceux de la vente, jamais recalculés. `null` pour une vente
 * sans date, qui n'est pas une facture.
 */
export function proprietesFactureVente(
  vente: VenteVueRow,
  lignes: LigneVente[],
  client: Client | null,
  nomDepot: (id: string | null) => string,
  filiale: { nom?: string | null; adresse?: string | null; telephone?: string | null } | null,
): ProprietesFacture | null {
  if (!vente.date_vente) return null;
  return {
    numero: vente.numero ?? '',
    numeroCourt: vente.numero_court,
    date: new Date(vente.date_vente),
    vendeur: [vente.utilisateur_prenom, vente.utilisateur_nom].filter(Boolean).join(' '),
    client,
    lignes: lignesFactureDepuisVente(lignes, nomDepot),
    recap: recapVenteEnregistree(vente, avoirClient(client)),
    modePaiement: (vente.mode_paiement ?? 'ESPECES') as ModePaiement,
    filiale: { nom: filiale?.nom ?? 'QuincaPro', adresse: filiale?.adresse, telephone: filiale?.telephone },
    mention: vente.statut === 'ANNULEE' ? 'FACTURE ANNULÉE' : undefined,
  };
}
