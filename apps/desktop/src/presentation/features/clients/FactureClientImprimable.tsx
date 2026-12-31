import { MENTIONS_ETAT, type EtatFacture } from '../../../core/commun/etatFactures';
import type { Client } from '../../../core/clients';
import { useFilialeCourante } from '../../auth/useFilialeCourante';
import ApercuImpression from '../../components/print/ApercuImpression';
import SituationReglement from '../../components/print/SituationReglement';
import { useDepots } from '../articles/hooks';
import { CorpsFacture } from '../pos/FactureVente';
import { proprietesFactureVente } from '../ventes/factureEnregistree';
import { useLignesVente, useVente } from '../ventes/hooks';

/**
 * Une facture du client rééditée depuis son compte : la facture de la vente,
 * à l'identique, coiffée de son état d'aujourd'hui (« FACTURE RÉGLÉE »…) et
 * suivie de la situation du règlement — les versements qui l'ont payée depuis
 * et ce qui reste dû. En aperçu : on voit ce qui partira avant d'imprimer.
 */
export default function FactureClientImprimable({ etat, client, onClose }: { etat: EtatFacture; client: Client; onClose: () => void }) {
  const vente = useVente(etat.id);
  const lignes = useLignesVente(etat.id);
  const { filialeId, filiale } = useFilialeCourante();
  const { depots } = useDepots(filialeId);
  const proprietes = vente ? proprietesFactureVente(vente, lignes, client, (id) => depots.find((d) => d.id === id)?.nom ?? '', filiale) : null;
  if (!proprietes) return null;

  return (
    <ApercuImpression titre={`Facture ${proprietes.numeroCourt || proprietes.numero} — ${client.raison_sociale}`} onClose={onClose}>
      <CorpsFacture {...proprietes} mention={MENTIONS_ETAT[etat.statut]} situation={<SituationReglement etat={etat} tiers="client" />} />
    </ApercuImpression>
  );
}
