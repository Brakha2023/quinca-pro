import { avecPartDuCompte, statutReglement, type EtatFacture, type PaiementFacture } from '../commun/etatFactures';
import { arrondirMontant } from '../commun/prix';
import type { FactureClient } from './compte';
import { restesDusFactures, type ImputationClient } from './imputation';
import type { ReglementClient } from './reglement';

/**
 * État de règlement de chaque facture d'un client, des plus récentes aux plus
 * anciennes :
 *   - ce qui a été payé **au comptoir**, le jour de la vente (le « bon payé ») ;
 *   - les **versements** qui désignent la facture (imputations) ;
 *   - la part payée par le **compte** : avances et versements libres, qui
 *     paient les plus anciennes d'abord (voir `restesDusFactures`).
 * Le reste dû est celui de `restesDusFactures` : le même que montrent la
 * fenêtre de versement et la relance.
 */
export function etatFacturesClient(
  factures: ReadonlyArray<Pick<FactureClient, 'id' | 'numero' | 'date_vente' | 'total_ttc' | 'reste_a_payer' | 'statut'>>,
  tousReglements: ReadonlyArray<Pick<ReglementClient, 'id' | 'numero' | 'date_reglement' | 'montant' | 'vente_id'> & { annule_le?: string | null }>,
  toutesImputations: readonly ImputationClient[],
  soldeClient: number,
): EtatFacture[] {
  // Un versement annulé ne paie plus rien. Ses imputations sont effacées avec
  // lui ; on les écarte quand même, au cas où elles arriveraient après lui.
  const reglements = tousReglements.filter((r) => !r.annule_le);
  const annules = new Set(tousReglements.filter((r) => r.annule_le).map((r) => r.id));
  const imputations = toutesImputations.filter((i) => !annules.has(i.reglement_id));
  const restes = restesDusFactures(factures, imputations, soldeClient);
  const reglementParId = new Map(reglements.map((r) => [r.id, r]));

  return [...factures]
    .sort((a, b) => b.date_vente.localeCompare(a.date_vente))
    .map((f): EtatFacture => {
      if (f.statut === 'ANNULEE') {
        return { id: f.id, numero: f.numero, date: f.date_vente, montant: f.total_ttc, regle: 0, reste_du: 0, statut: 'ANNULEE', paiements: [] };
      }
      const auComptoir = Math.max(arrondirMontant(f.total_ttc - f.reste_a_payer), 0);
      const bons = reglements.filter((r) => r.vente_id === f.id);
      const immediats: PaiementFacture[] = auComptoir <= 0 ? []
        // Le bon payé porte le numéro et la date du règlement ; une vente
        // d'avant les bons (ou corrigée depuis) n'en a pas : la part payée au
        // comptoir se lit alors sur la vente elle-même.
        : bons.length > 0
          ? bons.map((r): PaiementFacture => ({ origine: 'IMMEDIAT', piece: r.numero, date: r.date_reglement, montant: r.montant }))
          : [{ origine: 'IMMEDIAT', piece: '', date: f.date_vente, montant: auComptoir }];
      const versements: PaiementFacture[] = imputations
        .filter((i) => i.vente_id === f.id && i.montant > 0)
        .map((i): PaiementFacture => {
          const r = reglementParId.get(i.reglement_id);
          return { origine: 'VERSEMENT', piece: r?.numero ?? '', date: r?.date_reglement ?? '', montant: i.montant };
        })
        .sort((a, b) => a.date.localeCompare(b.date));
      const reste = restes.get(f.id) ?? 0;
      return {
        id: f.id,
        numero: f.numero,
        date: f.date_vente,
        montant: f.total_ttc,
        regle: arrondirMontant(f.total_ttc - reste),
        reste_du: reste,
        statut: statutReglement(f.total_ttc, reste),
        paiements: avecPartDuCompte([...immediats, ...versements], f.total_ttc, reste),
      };
    });
}
