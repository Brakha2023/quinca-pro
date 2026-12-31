import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BanknotesIcon, PrinterIcon, ScaleIcon } from '@heroicons/react/24/outline';
import Bouton from '../../components/ui/Bouton';
import Carte from '../../components/ui/Carte';
import Indicateur from '../../components/ui/Indicateur';
import Pagination from '../../components/ui/Pagination';
import { usePagination } from '../../hooks/usePagination';
import { LIBELLES_PERIODE_REGLEMENT_CLIENT, construireReleveClient, disponibiliteCredit, etatFacturesClient } from '../../../core/clients';
import type { EtatFacture } from '../../../core/commun/etatFactures';
import { estCorrigeable } from '../../../core/commun/correctionReglement';
import FacturesCompte from '../../components/compte/FacturesCompte';
import DocumentImprimable from '../../components/print/DocumentImprimable';
import FormField, { inputClass } from '../../components/ui/FormField';
import { formaterDate, formaterFcfa, formaterSolde, tonSolde } from '../../hooks/useFormatage';
import FactureClientImprimable from './FactureClientImprimable';
import ReglementModal from './ReglementModal';
import { BoutonsCorrection } from '../../components/compte/CorrectionReglement';
import { AnnulerVersement, ModifierVersement } from './CorrectionVersement';
import { usePermissions } from '../../auth/usePermissions';
import SelectClient from './SelectClient';
import { useClient, useFacturesClient, useImputationsClient, useReglementsClient } from './hooks';

interface Props {
  filialeId: string;
  filiale: { nom: string; adresse?: string | null; telephone?: string | null };
}

/** Compte client : solde initial, factures (débit), règlements (crédit), disponibilité et solde cumulé ; relevé imprimable. */
export default function CompteClientPanel({ filialeId, filiale }: Props) {
  const { peut } = usePermissions();
  const [params, setParams] = useSearchParams();
  const clientId = params.get('id') ?? '';
  const client = useClient(clientId || null);
  const { factures } = useFacturesClient(clientId || null);
  const { reglements } = useReglementsClient(clientId || null);
  const imputations = useImputationsClient(clientId || null);
  const [dateDebut, setDateDebut] = useState('');
  const [dateFin, setDateFin] = useState('');
  const [modal, setModal] = useState<'reglement' | 'imprimer' | null>(null);
  const [factureAImprimer, setFactureAImprimer] = useState<EtatFacture | null>(null);
  const corriger = peut('clients.corriger_reglement');
  const [correction, setCorrection] = useState<{ type: 'modifier' | 'annuler'; id: string } | null>(null);
  const versementCorrige = correction ? reglements.find((r) => r.id === correction.id) : undefined;

  const releveComplet = useMemo(() => (client ? construireReleveClient(client, factures, reglements, imputations) : []), [client, factures, reglements, imputations]);
  // La période ne filtre que l'affichage : le solde cumulé reste juste (calculé sur tout l'historique).
  const releve = releveComplet.filter((l, i) => i === 0 || ((!dateDebut || l.date.slice(0, 10) >= dateDebut) && (!dateFin || l.date.slice(0, 10) <= dateFin)));
  const totalFacture = releve.reduce((s, l) => s + l.facture, 0);
  const totalReglement = releve.reduce((s, l) => s + l.reglement, 0);
  const perimetre = dateDebut || dateFin
    ? `période du ${dateDebut ? formaterDate(dateDebut) : '…'} au ${dateFin ? formaterDate(dateFin) : '…'}`
    : `arrêté au ${new Date().toLocaleDateString('fr-FR')}`;

  // L'état se calcule sur toutes les factures (le reste dû dépend de tout le
  // compte) ; la période ne choisit que celles qu'on montre.
  const etats = useMemo(() => (client ? etatFacturesClient(factures, reglements, imputations, client.solde_actuel) : []), [client, factures, reglements, imputations]);
  const etatsPeriode = etats.filter((e) => (!dateDebut || e.date.slice(0, 10) >= dateDebut) && (!dateFin || e.date.slice(0, 10) <= dateFin));

  // La page courante à l'écran, le relevé entier sur le papier : la fonction
  // prend donc ses lignes au lieu de les chercher elle-même.
  const pages = usePagination(releve.length, [clientId, dateDebut, dateFin]);
  /*
   * Un versement annulé garde sa ligne, barrée, à sa date ; son annulation en
   * ajoute une, à la date de l'annulation, qui le reprend. Les gestes
   * (modifier, annuler) ne se montrent qu'à l'écran, sur un versement qui se
   * corrige encore.
   */
  const actionsLigne = (l: (typeof releve)[number]) => {
    const r = !l.etat && l.reglementId ? reglements.find((x) => x.id === l.reglementId) : undefined;
    if (!corriger || !r || !estCorrigeable(r)) return null;
    return <BoutonsCorrection nom="versement" numero={r.numero} onModifier={() => setCorrection({ type: 'modifier', id: r.id })} onAnnuler={() => setCorrection({ type: 'annuler', id: r.id })} />;
  };
  const lignesTable = (lignes: typeof releve, imprimer: boolean) => lignes.map((l, i) => (
    // Le solde d'ouverture se reconnaît à ce qu'il est, non à son rang : en
    // page deux, le premier rang est une opération comme une autre.
    <tr key={i} className={!imprimer && l === releve[0] ? 'bg-neutral-50 font-medium' : !imprimer && l.etat ? 'bg-red-50/40 text-neutral-500' : ''} data-etat={l.etat}>
      <td className={imprimer ? '' : 'px-3 py-2 text-sm text-neutral-600 whitespace-nowrap'}>{formaterDate(l.date)}</td>
      <td className={imprimer ? '' : 'px-3 py-2 text-sm font-mono'}>{l.piece}</td>
      <td className={imprimer ? '' : 'px-3 py-2 text-sm'}>{l.designation}</td>
      <td className={imprimer ? 'num' : 'px-3 py-2 text-sm text-right font-mono text-red-600'}>{l.facture ? formaterFcfa(l.facture) : ''}</td>
      <td className={imprimer ? 'num' : `px-3 py-2 text-sm text-right font-mono ${l.etat ? '' : 'text-green-700'} ${l.etat === 'ANNULE' ? 'line-through' : ''}`}>{l.reglement ? formaterFcfa(l.reglement) : ''}</td>
      <td className={imprimer ? 'num' : 'px-3 py-2 text-sm text-right font-mono text-blue-700'}>{l.disponibilite ? formaterFcfa(l.disponibilite) : ''}</td>
      <td className={imprimer ? 'num' : `px-3 py-2 text-sm text-right font-mono font-semibold whitespace-nowrap ${l.solde ? tonSolde(l.solde) : ''}`}>{formaterSolde(l.solde, 'client')}</td>
      {!imprimer && corriger && <td className="px-2 py-1 text-center whitespace-nowrap">{actionsLigne(l)}</td>}
    </tr>
  ));

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-6 gap-4 items-end">
        <div className="col-span-2"><SelectClient filialeId={filialeId} value={clientId} onChange={(id) => setParams(id ? { id } : {})} /></div>
        <FormField label="Du"><input type="date" value={dateDebut} onChange={(e) => setDateDebut(e.target.value)} className={inputClass} /></FormField>
        <FormField label="Au"><input type="date" value={dateFin} onChange={(e) => setDateFin(e.target.value)} className={inputClass} /></FormField>
        {client && (
          <div className="col-span-2 flex gap-2 justify-end">
            <Bouton onClick={() => setModal('imprimer')} icone={PrinterIcon} tailleIcone="w-5 h-5" className="flex items-center gap-2 px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-lg">Imprimer</Bouton>
            {/* Encaisser est un geste, pas une lecture : voir le relevé d'un
                client n'autorise pas à solder sa créance. */}
            {peut('clients.reglement') && (
              <button type="button" onClick={() => setModal('reglement')} className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white font-medium rounded-lg" data-testid="ouvrir-reglement-client"><BanknotesIcon className="w-5 h-5" /> Règlement</button>
            )}
          </div>
        )}
      </div>

      {client ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-4" data-testid="compte-client-indicateurs">
            {/* Six tuiles sur une rangée : la teinte, mais pas la pastille — une
                icône de 40 px prendrait le quart de la largeur et renverrait
                « Règlement (crédit) » à la ligne trois fois. */}
            <Indicateur
              label={`Solde initial${client.date_effet_solde ? ` au ${formaterDate(client.date_effet_solde)}` : ''}`}
              valeur={formaterSolde(client.solde_initial, 'client')} couleur="nuit"
            />
            <Indicateur label="Facture (débit)" valeur={formaterFcfa(client.cumul_factures)} ton="text-red-600" couleur="rouge" />
            <Indicateur label="Règlement (crédit)" valeur={formaterFcfa(client.cumul_reglements)} ton="text-green-700" couleur="vert" />
            <Indicateur
              label="Solde en cours" valeur={formaterSolde(client.solde_actuel, 'client')}
              ton={tonSolde(client.solde_actuel)}
              couleur="ambre"
              sous={client.solde_actuel > 0 ? 'Le client doit' : client.solde_actuel < 0 ? 'Avance disponible' : 'Compte soldé'}
            />
            <Indicateur
              label="Disponibilité (crédit)" valeur={formaterFcfa(disponibiliteCredit(client))}
              ton="text-blue-700" couleur="bleu" sous={`Plafond ${formaterFcfa(client.plafond_credit)}`}
            />
            <Indicateur
              label="Conditions"
              valeur={client.periode_reglement ? LIBELLES_PERIODE_REGLEMENT_CLIENT[client.periode_reglement] : '—'}
              couleur="violet" sous={`Remise ${client.remise_percent} %`}
            />
          </div>
          {/* Les deux bornes partent vides : le relevé est alors arrêté au jour
              dit, comme l'annonce déjà le document imprimé plus bas. Sans ce
              repli, le bandeau affichait « du au ». */}
          <Carte titre="Relevé du compte" icone={ScaleIcon} sousEntier nu
            sous={`${client.raison_sociale} · ${perimetre}`}
          >
            <div className="overflow-x-auto">
            <table className="tableau">
              <thead className="bg-neutral-50 border-b border-neutral-200 text-xs uppercase text-neutral-600">
                <tr><th className="px-3 py-2 text-left">Date</th><th className="px-3 py-2 text-left">N° pièce</th><th className="px-3 py-2 text-left">Désignation</th><th className="px-3 py-2 text-right">Facture</th><th className="px-3 py-2 text-right">Règlement</th><th className="px-3 py-2 text-right">Disponibilité</th><th className="px-3 py-2 text-right">Solde</th>{corriger && <th className="w-16" />}</tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">{lignesTable(pages.trancher(releve), false)}</tbody>
              <tfoot className="bg-yellow-50 border-t border-neutral-200 text-sm font-semibold">
                <tr><td colSpan={3} className="px-3 py-2 text-right">Total</td><td className="px-3 py-2 text-right font-mono text-red-600">{formaterFcfa(totalFacture)}</td><td className="px-3 py-2 text-right font-mono text-green-700">{formaterFcfa(totalReglement)}</td><td className="px-3 py-2 text-right font-mono text-blue-700">{formaterFcfa(Math.max(-client.solde_actuel, 0))}</td><td className="px-3 py-2 text-right font-mono whitespace-nowrap">{formaterSolde(client.solde_actuel, 'client')}</td>{corriger && <td />}</tr>
              </tfoot>
            </table>
            </div>
          </Carte>

          <Pagination etat={pages} nom="ligne" data-testid="pagination-compte-client" />

          <FacturesCompte
            etats={etatsPeriode} tiers="client" filiale={filiale} perimetre={perimetre}
            titulaire={{ raison_sociale: client.raison_sociale, code: client.numero_compte ?? client.code, adresse: client.adresse, contact: client.mobile ?? client.telephone }}
            onImprimerFacture={setFactureAImprimer}
          />
        </>
      ) : (
        <div className="bg-white rounded-xl border border-neutral-200 shadow-sm text-center py-16 text-neutral-400">Choisissez un client pour consulter ses opérations.</div>
      )}

      {factureAImprimer && client && <FactureClientImprimable etat={etats.find((e) => e.id === factureAImprimer.id) ?? factureAImprimer} client={client} onClose={() => setFactureAImprimer(null)} />}
      {modal === 'reglement' && client && <ReglementModal filialeId={filialeId} client={client} onClose={() => setModal(null)} />}
      {correction?.type === 'modifier' && versementCorrige && <ModifierVersement filialeId={filialeId} versement={versementCorrige} onClose={() => setCorrection(null)} />}
      {correction?.type === 'annuler' && versementCorrige && client && (
        <AnnulerVersement filialeId={filialeId} versement={versementCorrige} clientNom={client.raison_sociale} caisseNom={versementCorrige.caisse_nom} onClose={() => setCorrection(null)} />
      )}
      {modal === 'imprimer' && client && (
        <DocumentImprimable titre={`Relevé de compte — ${client.raison_sociale}`} filiale={filiale} onClose={() => setModal(null)}>
          <div className="document-cartouches">
            <div className="document-bloc"><strong>{client.raison_sociale}</strong><br />Code : {client.numero_compte ?? client.code}<br />{client.adresse ?? ''}<br />{client.mobile ?? client.telephone ?? ''}</div>
            <div className="document-bloc">{dateDebut || dateFin ? `Période du ${dateDebut || '…'} au ${dateFin || '…'}` : `Arrêté au ${new Date().toLocaleDateString('fr-FR')}`}<br />Solde d'ouverture : {formaterSolde(client.solde_initial, 'client')}<br />Solde : <strong>{formaterSolde(client.solde_actuel, 'client')}</strong></div>
          </div>
          <table className="document-liste">
            <thead><tr><th>Date</th><th>N° pièce</th><th>Désignation</th><th>Facture</th><th>Règlement</th><th>Disponibilité</th><th>Solde</th></tr></thead>
            <tbody>
              {lignesTable(releve, true)}
              <tr><th colSpan={3}>Total</th><th className="num">{formaterFcfa(totalFacture)}</th><th className="num">{formaterFcfa(totalReglement)}</th><th className="num">{formaterFcfa(Math.max(-client.solde_actuel, 0))}</th><th className="num">{formaterSolde(client.solde_actuel, 'client')}</th></tr>
            </tbody>
            <tfoot><tr><td colSpan={7} className="document-liste-pied">Relevé de compte · {client.raison_sociale} · {filiale.nom} · solde {formaterSolde(client.solde_actuel, 'client')} · édité le {new Date().toLocaleDateString('fr-FR')}</td></tr></tfoot>
          </table>
        </DocumentImprimable>
      )}
    </div>
  );
}
