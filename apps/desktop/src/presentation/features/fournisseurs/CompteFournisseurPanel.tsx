import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BanknotesIcon, PrinterIcon, ScaleIcon } from '@heroicons/react/24/outline';
import Bouton from '../../components/ui/Bouton';
import Carte from '../../components/ui/Carte';
import Indicateur from '../../components/ui/Indicateur';
import Pagination from '../../components/ui/Pagination';
import { usePagination } from '../../hooks/usePagination';
import { LIBELLES_PERIODE_REGLEMENT, construireReleve, etatFacturesFournisseur } from '../../../core/fournisseurs';
import type { EtatFacture } from '../../../core/commun/etatFactures';
import { estCorrigeable } from '../../../core/commun/correctionReglement';
import { BoutonsCorrection } from '../../components/compte/CorrectionReglement';
import { AnnulerReglementFournisseur, ModifierReglementFournisseur } from './CorrectionReglementFournisseur';
import FacturesCompte from '../../components/compte/FacturesCompte';
import DocumentImprimable from '../../components/print/DocumentImprimable';
import { formaterDate, formaterFcfa, formaterSolde, tonSolde } from '../../hooks/useFormatage';
import { FactureAchatImprimable } from './FactureAchatDocument';
import ReglementFournisseurModal from './ReglementFournisseurModal';
import { usePermissions } from '../../auth/usePermissions';
import SelectFournisseur from './SelectFournisseur';
import { useAchatsFournisseur, useFournisseur, useReglementsFournisseur } from './hooks';

interface Props {
  filialeId: string;
  filiale: { nom: string; adresse?: string | null; telephone?: string | null };
}

/** Compte fournisseur : solde initial, débits (factures), crédits (règlements), solde cumulé et actuel ; relevé imprimable. */
export default function CompteFournisseurPanel({ filialeId, filiale }: Props) {
  const { peut } = usePermissions();
  const [params, setParams] = useSearchParams();
  const fournisseurId = params.get('id') ?? '';
  const fournisseur = useFournisseur(fournisseurId || null);
  const commandes = useAchatsFournisseur(fournisseurId || null);
  const reglements = useReglementsFournisseur(fournisseurId || null);
  const [modal, setModal] = useState<'reglement' | 'imprimer' | null>(null);
  const [factureAImprimer, setFactureAImprimer] = useState<EtatFacture | null>(null);
  const corriger = peut('fournisseurs.corriger_reglement');
  const [correction, setCorrection] = useState<{ type: 'modifier' | 'annuler'; id: string } | null>(null);
  const reglementCorrige = correction ? reglements.find((r) => r.id === correction.id) : undefined;
  /*
   * Un règlement annulé garde sa ligne, barrée, à sa date ; son annulation en
   * ajoute une, à la date de l'annulation, qui le reprend. Les gestes ne se
   * montrent qu'à l'écran, sur un règlement qui se corrige encore.
   */
  const actionsLigne = (l: { etat?: string; reglementId?: string }) => {
    const r = !l.etat && l.reglementId ? reglements.find((x) => x.id === l.reglementId) : undefined;
    if (!r || !estCorrigeable(r)) return null;
    return <BoutonsCorrection nom="règlement" numero={r.numero} onModifier={() => setCorrection({ type: 'modifier', id: r.id })} onAnnuler={() => setCorrection({ type: 'annuler', id: r.id })} />;
  };
  const etats = useMemo(() => (fournisseur ? etatFacturesFournisseur(commandes, reglements, fournisseur.solde_actuel) : []), [fournisseur, commandes, reglements]);
  const releve = fournisseur ? construireReleve(fournisseur, commandes, reglements) : [];
  const totalDebit = releve.reduce((s, l) => s + l.debit, 0);
  const totalCredit = releve.reduce((s, l) => s + l.credit, 0);

  // Seule la page courante est rendue à l'écran ; le relevé imprimé, lui,
  // reprend `releve` en entier.
  const pages = usePagination(releve.length, [fournisseurId]);

  const tableau = (
    <table className="tableau" data-testid="releve-compte">
      <thead className="bg-neutral-50 border-b border-neutral-200 text-xs uppercase text-neutral-600">
        <tr><th className="px-3 py-2 text-left">Date</th><th className="px-3 py-2 text-left">Pièce</th><th className="px-3 py-2 text-left">Libellé</th><th className="px-3 py-2 text-right">Débit</th><th className="px-3 py-2 text-right">Crédit</th><th className="px-3 py-2 text-right">Solde</th>{corriger && <th className="w-16" />}</tr>
      </thead>
      <tbody className="divide-y divide-neutral-100">
        {pages.trancher(releve).map((l, i) => (
          /* Le solde d'ouverture se reconnaît à ce qu'il est, non à son rang. */
          <tr key={i} className={l === releve[0] ? 'bg-neutral-50 font-medium' : l.etat ? 'bg-red-50/40 text-neutral-500' : ''} data-etat={l.etat}>
            <td className="px-3 py-2 text-sm text-neutral-600 whitespace-nowrap">{formaterDate(l.date)}</td>
            <td className="px-3 py-2 text-sm font-mono">{l.piece}</td>
            <td className="px-3 py-2 text-sm">{l.libelle}</td>
            <td className="px-3 py-2 text-sm text-right font-mono text-red-600">{l.debit ? formaterFcfa(l.debit) : ''}</td>
            <td className={`px-3 py-2 text-sm text-right font-mono ${l.etat ? '' : 'text-green-700'} ${l.etat === 'ANNULE' ? 'line-through' : ''}`}>{l.credit ? formaterFcfa(l.credit) : ''}</td>
            <td className={`px-3 py-2 text-sm text-right font-mono font-semibold whitespace-nowrap ${l.solde ? tonSolde(l.solde) : ''}`}>{formaterSolde(l.solde, 'fournisseur')}</td>
            {corriger && <td className="px-2 py-1 text-center whitespace-nowrap">{actionsLigne(l)}</td>}
          </tr>
        ))}
      </tbody>
      {fournisseur && (
        <tfoot className="bg-neutral-50 border-t border-neutral-200 text-sm font-semibold">
          <tr><td colSpan={3} className="px-3 py-2 text-right">Totaux</td><td className="px-3 py-2 text-right font-mono text-red-600">{formaterFcfa(totalDebit)}</td><td className="px-3 py-2 text-right font-mono text-green-700">{formaterFcfa(totalCredit)}</td><td className="px-3 py-2 text-right font-mono whitespace-nowrap">{formaterSolde(fournisseur.solde_actuel, 'fournisseur')}</td>{corriger && <td />}</tr>
        </tfoot>
      )}
    </table>
  );

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
        <SelectFournisseur filialeId={filialeId} value={fournisseurId} onChange={(id) => setParams(id ? { id } : {})} />
        {fournisseur && (
          <div className="md:col-span-2 flex flex-wrap gap-2 justify-end">
            <Bouton onClick={() => setModal('imprimer')} icone={PrinterIcon} tailleIcone="w-5 h-5" className="flex items-center gap-2 px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-lg">Imprimer le relevé</Bouton>
            {/* Payer un fournisseur sort de l'argent de la caisse : consulter
                son compte ne suffit pas. */}
            {peut('fournisseurs.reglement') && (
              <button type="button" onClick={() => setModal('reglement')} className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white font-medium rounded-lg" data-testid="ouvrir-reglement-fournisseur"><BanknotesIcon className="w-5 h-5" /> Règlement</button>
            )}
          </div>
        )}
      </div>

      {fournisseur ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4" data-testid="compte-indicateurs">
            {/* Cinq tuiles : la teinte sans la pastille, faute de largeur. */}
            <Indicateur
              label={`Solde initial${fournisseur.date_effet_solde ? ` au ${formaterDate(fournisseur.date_effet_solde)}` : ''}`}
              valeur={formaterSolde(fournisseur.solde_initial, 'fournisseur')} couleur="nuit"
            />
            <Indicateur label="Débit (factures)" valeur={formaterFcfa(fournisseur.cumul_factures)} ton="text-red-600" couleur="violet" />
            <Indicateur label="Crédit (règlements)" valeur={formaterFcfa(fournisseur.cumul_reglements)} ton="text-green-700" couleur="vert" />
            <Indicateur
              label="Solde actuel" valeur={formaterSolde(fournisseur.solde_actuel, 'fournisseur')}
              ton={tonSolde(fournisseur.solde_actuel)}
              couleur="ambre"
              sous={fournisseur.solde_actuel > 0 ? 'Nous devons' : fournisseur.solde_actuel < 0 ? 'Avoir en notre faveur' : 'Compte soldé'}
            />
            <Indicateur
              label="Conditions"
              valeur={fournisseur.periode_reglement ? LIBELLES_PERIODE_REGLEMENT[fournisseur.periode_reglement] : '—'}
              couleur="bleu"
              sous={`Plafond ${formaterFcfa(fournisseur.plafond_credit)}${fournisseur.delai_echeance_jours ? ` · échéance ${fournisseur.delai_echeance_jours} j` : ''}`}
            />
          </div>
          <Carte titre="Relevé du compte" icone={ScaleIcon} sous={fournisseur.raison_sociale} nu>
            <div className="overflow-x-auto">{tableau}</div>
          </Carte>
          <Pagination etat={pages} nom="ligne" data-testid="pagination-compte-fournisseur" />

          <FacturesCompte
            etats={etats} tiers="fournisseur" filiale={filiale} perimetre={`arrêté au ${new Date().toLocaleDateString('fr-FR')}`}
            titulaire={{ raison_sociale: fournisseur.raison_sociale, code: fournisseur.numero_compte ?? fournisseur.code, adresse: fournisseur.adresse, contact: fournisseur.telephone ?? fournisseur.mobile }}
            onImprimerFacture={setFactureAImprimer}
          />
        </>
      ) : (
        <div className="bg-white rounded-xl border border-neutral-200 shadow-sm text-center py-16 text-neutral-400">Choisissez un fournisseur pour consulter son compte.</div>
      )}

      {factureAImprimer && (
        <FactureAchatImprimable commandeId={factureAImprimer.id} filiale={filiale} etat={etats.find((e) => e.id === factureAImprimer.id) ?? factureAImprimer} onClose={() => setFactureAImprimer(null)} />
      )}
      {modal === 'reglement' && fournisseur && <ReglementFournisseurModal filialeId={filialeId} fournisseur={fournisseur} onClose={() => setModal(null)} />}
      {correction?.type === 'modifier' && reglementCorrige && <ModifierReglementFournisseur filialeId={filialeId} reglement={reglementCorrige} onClose={() => setCorrection(null)} />}
      {correction?.type === 'annuler' && reglementCorrige && fournisseur && (
        <AnnulerReglementFournisseur
          filialeId={filialeId} reglement={reglementCorrige} fournisseurNom={fournisseur.raison_sociale} caisseNom={reglementCorrige.caisse_nom}
          commandeNumero={commandes.find((c) => c.id === reglementCorrige.commande_id)?.numero} onClose={() => setCorrection(null)}
        />
      )}
      {modal === 'imprimer' && fournisseur && (
        <DocumentImprimable titre={`Relevé de compte — ${fournisseur.raison_sociale}`} filiale={filiale} onClose={() => setModal(null)}>
          <div className="document-cartouches">
            <div className="document-bloc"><strong>{fournisseur.raison_sociale}</strong><br />N° compte : {fournisseur.numero_compte ?? fournisseur.code}<br />{fournisseur.adresse ?? ''}<br />{fournisseur.telephone ?? fournisseur.mobile ?? ''}</div>
            <div className="document-bloc">Arrêté au {new Date().toLocaleDateString('fr-FR')}<br />Solde actuel : <strong>{formaterSolde(fournisseur.solde_actuel, 'fournisseur')}</strong></div>
          </div>
          <table className="document-liste">
            <thead><tr><th>Date</th><th>Pièce</th><th>Libellé</th><th>Débit</th><th>Crédit</th><th>Solde</th></tr></thead>
            <tbody>{releve.map((l, i) => <tr key={i}><td>{formaterDate(l.date)}</td><td>{l.piece}</td><td>{l.libelle}</td><td className="num">{l.debit ? formaterFcfa(l.debit) : ''}</td><td className="num">{l.credit ? formaterFcfa(l.credit) : ''}</td><td className="num">{formaterSolde(l.solde, 'fournisseur')}</td></tr>)}
              <tr><th colSpan={3}>Totaux</th><th className="num">{formaterFcfa(totalDebit)}</th><th className="num">{formaterFcfa(totalCredit)}</th><th className="num">{formaterSolde(fournisseur.solde_actuel, 'fournisseur')}</th></tr>
            </tbody>
            <tfoot><tr><td colSpan={6} className="document-liste-pied">Relevé de compte · {fournisseur.raison_sociale} · {filiale.nom} · solde {formaterSolde(fournisseur.solde_actuel, 'fournisseur')} · édité le {new Date().toLocaleDateString('fr-FR')}</td></tr></tfoot>
          </table>
        </DocumentImprimable>
      )}
    </div>
  );
}
