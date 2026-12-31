import { avecPartDuCompte, repartirDetteCompte, statutReglement, type EtatFacture, type PaiementFacture } from '../commun/etatFactures';
import { arrondirMontant } from '../commun/prix';
import type { CommandeFournisseur, ReglementFournisseur } from './fournisseur';

/**
 * État de règlement de chaque facture d'un fournisseur (achat ou réception de
 * bon), des plus récentes aux plus anciennes.
 *
 * La facture est la marchandise **reçue** (`total_recu_ttc`) : un bon pas
 * encore livré ne doit rien, et ne figure pas ici, comme au relevé. Elle est
 * payée par les règlements qui la désignent (`montant_paye`), puis par les
 * règlements globaux (acomptes), qui paient les plus anciennes d'abord : le
 * solde du compte fait foi et la dette restante porte sur les plus récentes
 * (`repartirDetteCompte`, la même règle que chez les clients).
 */
export function etatFacturesFournisseur(
  commandes: ReadonlyArray<Pick<CommandeFournisseur, 'id' | 'numero' | 'date_commande' | 'date_reception' | 'total_recu_ttc' | 'montant_paye'>>,
  reglements: ReadonlyArray<Pick<ReglementFournisseur, 'numero' | 'date_reglement' | 'montant' | 'commande_id'> & { annule_le?: string | null }>,
  soldeFournisseur: number,
): EtatFacture[] {
  const factures = commandes
    .filter((c) => c.total_recu_ttc > 0)
    .map((c) => ({ ...c, date: c.date_reception || c.date_commande }));
  const restes = repartirDetteCompte(
    factures.map((f) => ({ id: f.id, date: f.date, aCredit: arrondirMontant(f.total_recu_ttc - f.montant_paye) })),
    soldeFournisseur,
  );

  return factures
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((f): EtatFacture => {
      const designes = reglements
        // Un règlement annulé ne paie plus rien : `montant_paye` le sait déjà.
        .filter((r) => r.commande_id === f.id && r.montant > 0 && !r.annule_le)
        .map((r): PaiementFacture => ({ origine: 'VERSEMENT', piece: r.numero, date: r.date_reglement, montant: r.montant }))
        .sort((a, b) => a.date.localeCompare(b.date));
      const reste = restes.get(f.id) ?? 0;
      return {
        id: f.id,
        numero: f.numero,
        date: f.date,
        montant: f.total_recu_ttc,
        regle: arrondirMontant(f.total_recu_ttc - reste),
        reste_du: reste,
        statut: statutReglement(f.total_recu_ttc, reste),
        paiements: avecPartDuCompte(designes, f.total_recu_ttc, reste),
      };
    });
}
