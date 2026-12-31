import { useState } from 'react';
import { DocumentTextIcon, PrinterIcon } from '@heroicons/react/24/outline';
import {
  LIBELLES_STATUT_REGLEMENT, filtrerEtats, libellePaiement, totauxEtats,
  type EtatFacture, type FiltreEtat, type StatutReglementFacture,
} from '../../../core/commun/etatFactures';
import { usePagination } from '../../hooks/usePagination';
import { formaterDate, formaterFcfa } from '../../hooks/useFormatage';
import DocumentImprimable from '../print/DocumentImprimable';
import Bouton from '../ui/Bouton';
import Carte from '../ui/Carte';
import Pagination from '../ui/Pagination';

const STYLE_STATUT: Record<StatutReglementFacture, string> = {
  REGLEE: 'bg-green-100 text-green-700',
  PARTIELLE: 'bg-amber-100 text-amber-800',
  NON_REGLEE: 'bg-red-100 text-red-700',
  ANNULEE: 'bg-neutral-100 text-neutral-500',
};

const LIBELLES_FILTRE: Record<FiltreEtat, string> = { TOUTES: 'Toutes', A_REGLER: 'À régler', REGLEES: 'Réglées' };

/** Le titulaire du compte, tel qu'il s'imprime dans le cartouche. */
export interface TitulaireCompte {
  raison_sociale: string;
  code: string;
  adresse?: string | null;
  contact?: string | null;
}

interface Props {
  etats: EtatFacture[];
  tiers: 'client' | 'fournisseur';
  titulaire: TitulaireCompte;
  filiale: { nom: string; adresse?: string | null; telephone?: string | null };
  /** La période affichée, dite dans le bandeau et sur le papier. */
  perimetre: string;
  onImprimerFacture: (etat: EtatFacture) => void;
}

/** « Versement REG-5 du 01/03/2026 · 30 000 F » : un paiement sur une ligne. */
const lignePaiement = (p: EtatFacture['paiements'][number], tiers: Props['tiers']) =>
  `${libellePaiement(p, tiers)}${p.date ? ` du ${formaterDate(p.date)}` : ''} · ${formaterFcfa(p.montant)}`;

/**
 * Les factures du compte, chacune avec son état de règlement d'aujourd'hui :
 * réglée, en partie ou pas du tout, et par quels paiements — au comptoir, par
 * un versement qui la désigne, ou par les avances du compte. La liste
 * s'imprime telle qu'elle est filtrée ; chaque facture se réédite avec sa
 * situation.
 */
export default function FacturesCompte({ etats, tiers, titulaire, filiale, perimetre, onImprimerFacture }: Props) {
  const [filtre, setFiltre] = useState<FiltreEtat>('TOUTES');
  const [imprimer, setImprimer] = useState(false);
  const liste = filtrerEtats(etats, filtre);
  const totaux = totauxEtats(liste);
  const pages = usePagination(liste.length, [filtre, titulaire.code, perimetre]);
  const titre = `État des factures — ${titulaire.raison_sociale}`;

  return (
    <>
      <Carte
        titre="Factures et règlements" icone={DocumentTextIcon} nu sousEntier
        sous={`${LIBELLES_FILTRE[filtre]} · ${perimetre}`}
        action={(
          <div className="flex items-center gap-2">
            <select value={filtre} onChange={(e) => setFiltre(e.target.value as FiltreEtat)} className="rounded-md border-0 bg-white/10 px-2 py-1 text-sm text-white [&>option]:text-neutral-900" aria-label="Factures à afficher" data-testid="filtre-factures-compte">
              {(Object.keys(LIBELLES_FILTRE) as FiltreEtat[]).map((f) => <option key={f} value={f}>{LIBELLES_FILTRE[f]}</option>)}
            </select>
            <Bouton onClick={() => setImprimer(true)} icone={PrinterIcon} disabled={liste.length === 0} className="flex items-center gap-1.5 rounded-md bg-white/10 px-2.5 py-1 text-sm font-medium text-white hover:bg-white/20 disabled:opacity-40" data-testid="imprimer-factures-compte">Imprimer la liste</Bouton>
          </div>
        )}
      >
        <div className="overflow-x-auto">
          <table className="tableau" data-testid="factures-compte">
            <thead className="bg-neutral-50 border-b border-neutral-200 text-xs uppercase text-neutral-600">
              <tr>
                <th className="px-3 py-2 text-left">Date</th><th className="px-3 py-2 text-left">N° facture</th>
                <th className="px-3 py-2 text-right">Montant</th><th className="px-3 py-2 text-right">Réglé</th><th className="px-3 py-2 text-right">Reste dû</th>
                <th className="px-3 py-2 text-left">État</th><th className="px-3 py-2 text-left">Réglée par</th><th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {liste.length === 0 && (
                <tr><td colSpan={8} className="px-3 py-8 text-center text-sm text-neutral-400">Aucune facture {filtre === 'TOUTES' ? 'sur la période' : LIBELLES_FILTRE[filtre].toLowerCase()}.</td></tr>
              )}
              {pages.trancher(liste).map((e) => (
                <tr key={e.id} data-testid="facture-compte" data-numero={e.numero} data-statut={e.statut} className={e.statut === 'ANNULEE' ? 'text-neutral-400' : ''}>
                  <td className="px-3 py-2 text-sm whitespace-nowrap">{formaterDate(e.date)}</td>
                  <td className="px-3 py-2 text-sm font-mono">{e.numero}</td>
                  <td className="px-3 py-2 text-sm text-right font-mono">{formaterFcfa(e.montant)}</td>
                  <td className="px-3 py-2 text-sm text-right font-mono text-green-700">{e.regle ? formaterFcfa(e.regle) : ''}</td>
                  <td className={`px-3 py-2 text-sm text-right font-mono ${e.reste_du ? 'text-red-600 font-semibold' : ''}`}>{e.reste_du ? formaterFcfa(e.reste_du) : ''}</td>
                  <td className="px-3 py-2 text-sm"><span className={`whitespace-nowrap px-2 py-0.5 rounded-full text-xs font-medium ${STYLE_STATUT[e.statut]}`}>{LIBELLES_STATUT_REGLEMENT[e.statut]}</span></td>
                  {/* Le tableau ne passe pas à la ligne (`.tableau`) ; cette colonne-ci
                      le doit, sans quoi un long numéro de versement pousse le
                      bouton d'impression hors de l'écran. */}
                  <td className="px-3 py-2 text-xs text-neutral-600"><div className="w-56 whitespace-normal">{e.paiements.map((p, i) => <div key={i}>{lignePaiement(p, tiers)}</div>)}</div></td>
                  <td className="px-3 py-2 text-right">
                    <button type="button" onClick={() => onImprimerFacture(e)} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100" title="Imprimer la facture avec sa situation de règlement" data-testid="imprimer-facture-compte">
                      <PrinterIcon className="w-4 h-4" /> Facture
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-yellow-50 border-t border-neutral-200 text-sm font-semibold">
              <tr>
                <td colSpan={2} className="px-3 py-2 text-right">Total{filtre === 'TOUTES' ? ' (hors annulées)' : ''}</td>
                <td className="px-3 py-2 text-right font-mono">{formaterFcfa(totaux.montant)}</td>
                <td className="px-3 py-2 text-right font-mono text-green-700">{formaterFcfa(totaux.regle)}</td>
                <td className="px-3 py-2 text-right font-mono text-red-600" data-testid="total-reste-factures">{formaterFcfa(totaux.reste_du)}</td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          </table>
        </div>
      </Carte>
      <Pagination etat={pages} nom="facture" data-testid={`pagination-factures-${tiers}`} />

      {imprimer && (
        <DocumentImprimable titre={titre} filiale={filiale} onClose={() => setImprimer(false)}>
          <div className="document-cartouches">
            <div className="document-bloc"><strong>{titulaire.raison_sociale}</strong><br />Code : {titulaire.code}<br />{titulaire.adresse ?? ''}<br />{titulaire.contact ?? ''}</div>
            <div className="document-bloc">Factures : <strong>{LIBELLES_FILTRE[filtre].toLowerCase()}</strong><br />{perimetre}<br />Situation au {new Date().toLocaleDateString('fr-FR')}<br />Reste dû : <strong>{formaterFcfa(totaux.reste_du)}</strong></div>
          </div>
          <table className="document-liste" data-testid="document-factures-compte">
            <thead><tr><th>Date</th><th>N° facture</th><th>Montant</th><th>Réglé</th><th>Reste dû</th><th>État</th><th>Réglée par</th></tr></thead>
            <tbody>
              {liste.map((e) => (
                <tr key={e.id}>
                  <td>{formaterDate(e.date)}</td>
                  <td className="document-code">{e.numero}</td>
                  <td className="num">{formaterFcfa(e.montant)}</td>
                  <td className="num">{e.regle ? formaterFcfa(e.regle) : ''}</td>
                  <td className="num">{e.reste_du ? formaterFcfa(e.reste_du) : ''}</td>
                  <td>{LIBELLES_STATUT_REGLEMENT[e.statut]}</td>
                  <td>{e.paiements.map((p, i) => <div key={i}>{lignePaiement(p, tiers)}</div>)}</td>
                </tr>
              ))}
              <tr><th colSpan={2}>Total{filtre === 'TOUTES' ? ' (hors annulées)' : ''}</th><th className="num">{formaterFcfa(totaux.montant)}</th><th className="num">{formaterFcfa(totaux.regle)}</th><th className="num">{formaterFcfa(totaux.reste_du)}</th><th colSpan={2} /></tr>
            </tbody>
            <tfoot><tr><td colSpan={7} className="document-liste-pied">État des factures · {titulaire.raison_sociale} · {filiale.nom} · reste dû {formaterFcfa(totaux.reste_du)} · édité le {new Date().toLocaleDateString('fr-FR')}</td></tr></tfoot>
          </table>
        </DocumentImprimable>
      )}
    </>
  );
}
