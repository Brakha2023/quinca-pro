import { useState } from 'react';
import { ClipboardDocumentListIcon, PrinterIcon } from '@heroicons/react/24/outline';
import Bouton from '../../components/ui/Bouton';
import Carte from '../../components/ui/Carte';
import Indicateur from '../../components/ui/Indicateur';
import Pagination from '../../components/ui/Pagination';
import { usePagination } from '../../hooks/usePagination';
import { LIBELLES_TYPE_REGLEMENT } from '../../../core/clients';
import type { TypeReglement } from '@quinca/shared-types';
import DocumentImprimable from '../../components/print/DocumentImprimable';
import FormField, { inputClass } from '../../components/ui/FormField';
import { formaterDate, formaterFcfa } from '../../hooks/useFormatage';
import { formaterDateHeure } from '../ventes/VenteDetailsModal';
import { useFournisseurs, useReglementsFournisseurs, type ReglementFournisseurVueRow } from './hooks';
import { reglementFournisseurFromRow } from '../../../core/fournisseurs';
import { estCorrigeable } from '../../../core/commun/correctionReglement';
import { usePermissions } from '../../auth/usePermissions';
import { BoutonsCorrection, MarqueCorrection } from '../../components/compte/CorrectionReglement';
import { AnnulerReglementFournisseur, ModifierReglementFournisseur } from './CorrectionReglementFournisseur';

interface Props {
  filialeId: string;
  filiale: { nom: string; adresse?: string | null; telephone?: string | null };
}

/**
 * Historique des règlements fournisseurs de la filiale, filtrable et
 * imprimable. Un règlement annulé reste dans la liste, marqué, et sort des
 * totaux.
 */
export default function ReglementsPanel({ filialeId, filiale }: Props) {
  const { peut } = usePermissions();
  const corriger = peut('fournisseurs.corriger_reglement');
  const [correction, setCorrection] = useState<{ type: 'modifier' | 'annuler'; r: ReglementFournisseurVueRow } | null>(null);
  const [fournisseurId, setFournisseurId] = useState('');
  const [dateDebut, setDateDebut] = useState('');
  const [dateFin, setDateFin] = useState('');
  const [imprimer, setImprimer] = useState(false);
  const { fournisseurs } = useFournisseurs(filialeId, { inclureInactifs: true });
  const { reglements, isLoading } = useReglementsFournisseurs(filialeId, { fournisseurId: fournisseurId || null, dateDebut: dateDebut || null, dateFin: dateFin || null });
  // Seule la page courante est rendue ; l'impression et l'export, eux,
  // reçoivent toujours `reglements` en entier.
  const pages = usePagination(reglements.length, [fournisseurId, dateDebut, dateFin]);
  const affiches = pages.trancher(reglements);
  const valides = reglements.filter((r) => !r.annule_le);
  const annules = reglements.length - valides.length;
  const total = valides.reduce((s, r) => s + (r.montant ?? 0), 0);
  const parType = valides.reduce<Record<string, number>>((acc, r) => { const t = r.type_reglement ?? 'ESPECES'; acc[t] = (acc[t] ?? 0) + (r.montant ?? 0); return acc; }, {});
  // Les trois filtres partent vides : le périmètre ne dit que ce qui est posé.
  const perimetre = [
    fournisseurId ? fournisseurs.find((f) => f.id === fournisseurId)?.raison_sociale ?? 'Fournisseur' : 'Tous les fournisseurs',
    dateDebut ? `du ${formaterDate(dateDebut)}` : null,
    dateFin ? `au ${formaterDate(dateFin)}` : null,
  ].filter(Boolean).join(' · ');

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 items-end">
        <FormField label="Fournisseur" className="md:col-span-2">
          <select value={fournisseurId} onChange={(e) => setFournisseurId(e.target.value)} className={inputClass}><option value="">Tous</option>{fournisseurs.map((f) => <option key={f.id} value={f.id}>{f.raison_sociale}</option>)}</select>
        </FormField>
        <FormField label="Du"><input type="date" value={dateDebut} onChange={(e) => setDateDebut(e.target.value)} className={inputClass} /></FormField>
        <FormField label="Au"><input type="date" value={dateFin} onChange={(e) => setDateFin(e.target.value)} className={inputClass} /></FormField>
        <Bouton onClick={() => setImprimer(true)} icone={PrinterIcon} tailleIcone="w-5 h-5" className="flex items-center justify-center gap-2 px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-lg">Imprimer</Bouton>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {/* Le total prend le vert des règlements ; sa ventilation par mode est
            d'une seule et même nature, donc d'une seule et même teinte — en
            donner une à chacun ferait croire que le chèque et l'espèce ne
            parlent pas de la même chose. */}
        <Indicateur
          label="Total réglé" valeur={formaterFcfa(total)} ton="text-green-700"
          couleur="vert" sous={`${valides.length} règlement(s)${annules > 0 ? ` · ${annules} annulé(s), hors total` : ''}`}
        />
        {(Object.keys(LIBELLES_TYPE_REGLEMENT) as TypeReglement[]).map((t) => (
          <Indicateur key={t} label={LIBELLES_TYPE_REGLEMENT[t]} valeur={formaterFcfa(parType[t] ?? 0)} couleur="bleu" />
        ))}
      </div>
      <Carte titre="Historique des règlements" icone={ClipboardDocumentListIcon} sous={perimetre} sousEntier nu>
        <div className="overflow-x-auto">
        <table className="tableau">
          <thead className="bg-neutral-50 border-b border-neutral-200 text-xs uppercase text-neutral-600">
            <tr><th className="px-3 py-2 text-left">Date</th><th className="px-3 py-2 text-left">N° pièce</th><th className="px-3 py-2 text-left">Fournisseur</th><th className="px-3 py-2 text-left">Mode</th><th className="px-3 py-2 text-left">Référence</th><th className="px-3 py-2 text-left">Commande</th><th className="px-3 py-2 text-left">Caisse</th><th className="px-3 py-2 text-left">Par</th><th className="px-3 py-2 text-right">Montant</th>{corriger && <th className="w-16" />}</tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {affiches.map((r) => (
              <tr key={r.id} className={r.annule_le ? 'bg-red-50/40 text-neutral-500' : 'hover:bg-neutral-50'} data-testid={`reglement-${r.numero}`}>
                <td className="px-3 py-2 text-sm text-neutral-600 whitespace-nowrap">{formaterDateHeure(r.date_reglement)}</td>
                <td className="px-3 py-2 text-sm font-mono whitespace-nowrap">{r.numero}<MarqueCorrection {...r} /></td>
                <td className="px-3 py-2 text-sm font-medium">{r.fournisseur_nom}</td>
                <td className="px-3 py-2 text-sm">{LIBELLES_TYPE_REGLEMENT[(r.type_reglement ?? 'ESPECES') as TypeReglement]}</td>
                <td className="px-3 py-2 text-sm text-neutral-600">{r.reference ?? '—'}</td>
                <td className="px-3 py-2 text-sm font-mono text-neutral-600">{r.commande_numero ?? '—'}</td>
                <td className="px-3 py-2 text-sm text-neutral-600">{r.caisse_nom ?? '—'}</td>
                <td className="px-3 py-2 text-sm text-neutral-600">{[r.utilisateur_prenom, r.utilisateur_nom].filter(Boolean).join(' ') || '—'}</td>
                <td className={`px-3 py-2 text-sm text-right font-mono font-semibold ${r.annule_le ? 'line-through' : 'text-green-700'}`} title={r.annule_le && r.motif_annulation ? `Annulé : ${r.motif_annulation}` : undefined}>{formaterFcfa(r.montant)}</td>
                {corriger && (
                  <td className="px-2 py-1 text-center whitespace-nowrap">
                    {estCorrigeable(r) && <BoutonsCorrection nom="règlement" numero={r.numero ?? ''} onModifier={() => setCorrection({ type: 'modifier', r })} onAnnuler={() => setCorrection({ type: 'annuler', r })} />}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {isLoading && <div className="text-center py-12 text-neutral-400">Chargement…</div>}
        {!isLoading && reglements.length === 0 && <div className="text-center py-12 text-neutral-400">Aucun règlement sur la période.</div>}
      </Carte>

      <Pagination etat={pages} nom="règlement" data-testid="pagination-reglements" />
      {correction?.type === 'modifier' && <ModifierReglementFournisseur filialeId={filialeId} reglement={reglementFournisseurFromRow(correction.r)} onClose={() => setCorrection(null)} />}
      {correction?.type === 'annuler' && (
        <AnnulerReglementFournisseur
          filialeId={filialeId} reglement={reglementFournisseurFromRow(correction.r)} fournisseurNom={correction.r.fournisseur_nom}
          caisseNom={correction.r.caisse_nom} commandeNumero={correction.r.commande_numero} onClose={() => setCorrection(null)}
        />
      )}
      {imprimer && (
        <DocumentImprimable titre="Historique des règlements fournisseurs" filiale={filiale} onClose={() => setImprimer(false)}>
          <p>{fournisseurId ? fournisseurs.find((f) => f.id === fournisseurId)?.raison_sociale : 'Tous fournisseurs'}{dateDebut || dateFin ? ` · du ${dateDebut || '…'} au ${dateFin || '…'}` : ''} · édité le {new Date().toLocaleDateString('fr-FR')}</p>
          <table className="document-liste">
            <thead><tr><th>Date</th><th>N° pièce</th><th>Fournisseur</th><th>Mode</th><th>Référence</th><th>Montant</th></tr></thead>
            <tbody>{reglements.map((r) => <tr key={r.id}><td>{formaterDateHeure(r.date_reglement)}</td><td>{r.numero}{r.annule_le ? ' (annulé)' : ''}</td><td>{r.fournisseur_nom}</td><td>{LIBELLES_TYPE_REGLEMENT[(r.type_reglement ?? 'ESPECES') as TypeReglement]}</td><td>{r.annule_le ? `Annulé : ${r.motif_annulation ?? ''}` : r.reference ?? ''}</td><td className="num">{r.annule_le ? <s>{formaterFcfa(r.montant)}</s> : formaterFcfa(r.montant)}</td></tr>)}
              <tr><th colSpan={5}>Total</th><th className="num">{formaterFcfa(total)}</th></tr>
            </tbody>
            <tfoot><tr><td colSpan={6} className="document-liste-pied">Historique des règlements fournisseurs · {filiale.nom} · {fournisseurId ? fournisseurs.find((f) => f.id === fournisseurId)?.raison_sociale : 'tous fournisseurs'}{dateDebut || dateFin ? ` · du ${dateDebut || '…'} au ${dateFin || '…'}` : ''} · total {formaterFcfa(total)} · édité le {new Date().toLocaleDateString('fr-FR')}</td></tr></tfoot>
          </table>
        </DocumentImprimable>
      )}
    </div>
  );
}
