import { LIBELLES_STATUT_REGLEMENT, libellePaiement, type EtatFacture } from '../../../core/commun/etatFactures';
import { formaterDate, formaterFcfa } from '../../hooks/useFormatage';

/**
 * Situation du règlement d'une facture, imprimée sous elle quand on la
 * réédite depuis le compte du tiers : les paiements reçus depuis la pièce,
 * le total réglé et le reste dû au jour de l'édition.
 */
export default function SituationReglement({ etat, tiers }: { etat: EtatFacture; tiers: 'client' | 'fournisseur' }) {
  return (
    <div className="document-situation" data-testid="situation-reglement">
      <p className="document-situation-titre">
        Situation du règlement au {new Date().toLocaleDateString('fr-FR')} : <strong data-testid="situation-statut">{LIBELLES_STATUT_REGLEMENT[etat.statut]}</strong>
      </p>
      <table>
        <thead><tr><th>Règlement</th><th>Date</th><th className="num">Montant</th></tr></thead>
        <tbody>
          {etat.paiements.length === 0
            ? <tr><td colSpan={3}>Aucun règlement reçu.</td></tr>
            : etat.paiements.map((p, i) => (
              <tr key={i} data-testid="situation-paiement"><td>{libellePaiement(p, tiers)}</td><td>{formaterDate(p.date)}</td><td className="num">{formaterFcfa(p.montant)}</td></tr>
            ))}
          {/* Les totaux se lisent une fois, à la fin : ils restent dans le
              corps, pas dans un `tfoot`, que l'impression répéterait au bas
              de chaque feuille si le cadre venait à être coupé. */}
          <tr className="document-situation-total"><th colSpan={2}>Total réglé</th><td className="num" data-testid="situation-regle">{formaterFcfa(etat.regle)}</td></tr>
          <tr className="document-situation-total"><th colSpan={2}>Reste dû</th><td className="num" data-testid="situation-reste">{formaterFcfa(etat.reste_du)}</td></tr>
        </tbody>
      </table>
    </div>
  );
}
