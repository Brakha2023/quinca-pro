import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useQuery } from '@powersync/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { TYPES_REGLEMENT } from '@quinca/shared-types';
import {
  LIBELLES_TYPE_REGLEMENT, facturesOuvertesSansVersement, motifImputationsInvalides, reglementFormSchema, repartirVersement,
  type Client, type ImputationDemandee, type ReglementForm, type ReglementFormInput, type VersementCorrigeable,
} from '../../../core/clients';
import { arrondirMontant } from '../../../core/commun/prix';
import ChampMontant from '../../components/ui/ChampMontant';
import { ClientsRepository, IMPUTATIONS_VERSEMENT_QUERY } from '../../../infrastructure/powersync/repositories/ClientsRepository';
import Modal from '../../components/ui/Modal';
import FormField, { inputClass, inputErrorClass } from '../../components/ui/FormField';
import { useCurrentUtilisateur } from '../../auth/useCurrentUtilisateur';
import { useRepository } from '../../hooks/useRepository';
import { formaterDate, formaterFcfa, formaterSolde } from '../../hooks/useFormatage';
import { useNotifier } from '../../notifications/useNotifier';
import { useCaisses, useFacturesCompte } from './hooks';

interface Props {
  filialeId: string;
  client: Client;
  /** Caisse proposée d'office : celle du poste, quand le règlement part du point de vente. */
  caisseId?: string;
  /**
   * Le versement à modifier : l'écran s'ouvre sur ses valeurs et ses factures,
   * et l'enregistrement le corrige sous le même numéro au lieu d'en créer un.
   */
  versement?: VersementCorrigeable;
  onClose: () => void;
}

/**
 * Encaissement d'un règlement client (créance ou acompte) sur une caisse.
 *
 * Le versement peut désigner une ou plusieurs factures à régler : cochées, elles
 * reçoivent le montant de la plus ancienne à la plus récente, chacune jusqu'à
 * son reste dû, et chaque montant se corrige à la main. La répartition se
 * refait quand le montant du versement ou le choix des factures change. Ce qui
 * n'est imputé à aucune facture reste une avance.
 *
 * En modification, le compte se lit **sans ce versement** : son montant rendu
 * à la créance, ses imputations retirées (`facturesOuvertesSansVersement`) —
 * sinon la facture qu'il réglait paraîtrait déjà payée, par lui-même. Ses
 * factures arrivent cochées, avec leurs montants.
 */
export default function ReglementModal({ filialeId, client, caisseId = '', versement, onClose }: Props) {
  const repository = useRepository(ClientsRepository);
  const notifier = useNotifier();
  const { utilisateur } = useCurrentUtilisateur();
  const caisses = useCaisses(filialeId);
  const { factures, imputations: imputationsCompte } = useFacturesCompte(client);
  const ouvertes = useMemo(
    () => versement
      ? facturesOuvertesSansVersement(factures, imputationsCompte, client.solde_actuel, versement)
      : factures.filter((f) => f.reste_du > 0).sort((a, b) => a.date_vente.localeCompare(b.date_vente)),
    [factures, imputationsCompte, client.solde_actuel, versement],
  );
  const [cochees, setCochees] = useState<ReadonlySet<string>>(new Set());
  /** Montants corrigés à la main ; effacés dès que la répartition se refait. */
  const [corriges, setCorriges] = useState<ReadonlyMap<string, number>>(new Map());
  const { register, handleSubmit, watch, setValue, getValues, formState: { errors, isSubmitting } } = useForm<ReglementFormInput, unknown, ReglementForm>({
    resolver: zodResolver(reglementFormSchema),
    defaultValues: versement
      ? { montant: versement.montant, type_reglement: versement.type_reglement, caisse_id: '', reference: versement.reference ?? '', date_reglement: versement.date_reglement.slice(0, 10) }
      : { montant: Math.max(client.solde_actuel, 0) || 0, type_reglement: 'ESPECES', caisse_id: '', reference: '', date_reglement: new Date().toISOString().slice(0, 10) },
  });
  const montant = Number(watch('montant')) || 0;
  /*
   * Les factures que le versement modifié réglait arrivent cochées, avec leurs
   * montants — une fois, quand ses imputations sont lues : elles n'écrasent
   * pas ensuite ce que l'utilisateur a changé.
   */
  const { data: siennes, isLoading: siennesEnCours } = useQuery<{ vente_id: string; montant: number }>(IMPUTATIONS_VERSEMENT_QUERY, [versement?.id ?? '']);
  const [prerempli, setPrerempli] = useState(!versement);
  useEffect(() => {
    if (prerempli || siennesEnCours) return;
    setCochees(new Set(siennes.map((i) => i.vente_id)));
    setCorriges(new Map(siennes.map((i) => [i.vente_id, i.montant])));
    setPrerempli(true);
  }, [prerempli, siennesEnCours, siennes]);
  /** Le solde du compte tel qu'il serait sans ce versement. */
  const soldeSans = arrondirMontant(client.solde_actuel + (versement?.montant ?? 0));
  /*
   * La caisse proposée ne peut se poser qu'une fois la liste des caisses
   * arrivée : avant, la liste n'a pas son option, et le choix retombe sur
   * « — Choisir — ». Elle n'est donc pas une valeur par défaut du formulaire,
   * qui la croirait choisie quand l'écran ne la montre pas. On ne remplace
   * jamais un choix déjà fait à la main. Un versement qu'on modifie propose
   * de même la sienne.
   */
  const caisseProposee = versement?.caisse_id ?? caisseId;
  const caisseProposeeConnue = Boolean(caisseProposee) && caisses.some((c) => c.id === caisseProposee);
  useEffect(() => {
    if (caisseProposeeConnue && !getValues('caisse_id')) setValue('caisse_id', caisseProposee);
  }, [caisseProposeeConnue, caisseProposee, getValues, setValue]);
  const cls = (champ: keyof ReglementFormInput) => `${inputClass} ${errors[champ] ? inputErrorClass : ''}`;

  const choisies = useMemo(() => ouvertes.filter((f) => cochees.has(f.id)), [ouvertes, cochees]);
  const proposition = useMemo(() => repartirVersement(montant, choisies), [montant, choisies]);
  const imputations: ImputationDemandee[] = choisies.map((f) => ({ vente_id: f.id, montant: corriges.get(f.id) ?? proposition.get(f.id) ?? 0 }));
  const totalImpute = arrondirMontant(imputations.reduce((s, i) => s + i.montant, 0));
  const motifImputation = motifImputationsInvalides(montant, imputations, ouvertes);
  const numerosRegles = choisies.filter((f) => (imputations.find((i) => i.vente_id === f.id)?.montant ?? 0) > 0).map((f) => f.numero);

  const basculer = (id: string, cochee: boolean) => {
    setCochees((s) => { const n = new Set(s); if (cochee) n.add(id); else n.delete(id); return n; });
    setCorriges(new Map());
  };
  const corriger = (id: string, valeur: number) => setCorriges((m) => new Map(m).set(id, valeur));
  /** Le versement prend exactement le reste dû des factures cochées. */
  const reglerExactement = () => {
    setValue('montant', arrondirMontant(choisies.reduce((s, f) => s + f.reste_du, 0)), { shouldValidate: true });
    setCorriges(new Map());
  };

  const onSubmit = async (form: ReglementForm) => {
    if (motifImputation) { notifier('erreur', motifImputation); return; }
    try {
      const ctx = { filialeId, utilisateurId: utilisateur?.id ?? null };
      const detail = numerosRegles.length > 0 ? ` ${numerosRegles.length > 1 ? 'Factures réglées' : 'Facture réglée'} : ${numerosRegles.join(', ')}.` : '';
      if (versement) {
        const numero = await repository.modifierReglement(ctx, versement.id, form, imputations);
        notifier('succes', `Versement ${numero} modifié : ${formaterFcfa(form.montant)}.${detail}`);
      } else {
        const numero = await repository.enregistrerReglement(ctx, client.id, form, null, imputations);
        notifier('succes', `Règlement ${numero} de ${formaterFcfa(form.montant)} enregistré.${detail}`);
      }
      onClose();
    } catch (error) {
      notifier('erreur', error instanceof Error ? error.message : 'Enregistrement impossible.');
    }
  };

  return (
    <Modal
      titre={versement ? `Modifier le versement ${versement.numero} — ${client.raison_sociale}` : `Règlement — ${client.raison_sociale}`}
      sousTitre={versement
        ? `Versement d'origine : ${formaterFcfa(versement.montant)} · solde du compte sans lui : ${formaterSolde(soldeSans, 'client')}`
        : `Solde du compte : ${formaterSolde(client.solde_actuel, 'client')}`}
      largeur={ouvertes.length > 0 ? 'max-w-2xl' : 'max-w-lg'}
      onClose={onClose}
      pied={
        <>
          <button type="button" onClick={onClose} className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-lg">Annuler</button>
          <button type="submit" form="reglement-form" disabled={isSubmitting || Boolean(motifImputation) || !prerempli} className="px-4 py-2 bg-green-600 hover:bg-green-700 disabled:bg-neutral-300 text-white font-medium rounded-lg" data-testid="valider-reglement">{versement ? 'Enregistrer la modification' : 'Encaisser'}</button>
        </>
      }
    >
      <form id="reglement-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <FormField label="Montant" obligatoire erreur={errors.montant?.message}>
            <input type="number" step="1" min="0" {...register('montant', { onChange: () => setCorriges(new Map()) })} className={`${cls('montant')} text-right font-mono text-lg`} autoFocus />
          </FormField>
          <FormField label="Date" erreur={errors.date_reglement?.message}>
            <input type="date" {...register('date_reglement')} className={cls('date_reglement')} />
          </FormField>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <FormField label="Mode" obligatoire erreur={errors.type_reglement?.message}>
            <select {...register('type_reglement')} className={cls('type_reglement')}>
              {TYPES_REGLEMENT.map((t) => <option key={t} value={t}>{LIBELLES_TYPE_REGLEMENT[t]}</option>)}
            </select>
          </FormField>
          <FormField label="Caisse" obligatoire erreur={errors.caisse_id?.message}>
            <select {...register('caisse_id')} className={cls('caisse_id')}>
              <option value="">— Choisir —</option>
              {caisses.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
            </select>
          </FormField>
        </div>
        <FormField label="Référence (n° chèque, transaction…)" erreur={errors.reference?.message}>
          <input {...register('reference')} className={cls('reference')} />
        </FormField>
        {ouvertes.length > 0 && (
          <section data-testid="factures-a-regler">
            <div className="flex items-baseline justify-between mb-1">
              <h4 className="text-sm font-semibold text-neutral-800">Factures réglées par ce versement <span className="font-normal text-neutral-500">(facultatif)</span></h4>
              {choisies.length > 0 && (
                <button type="button" onClick={reglerExactement} className="text-xs text-primary-700 hover:underline">Verser exactement le reste des factures cochées</button>
              )}
            </div>
            <div className="max-h-56 overflow-y-auto border border-neutral-200 rounded-lg">
              <table className="tableau text-sm">
                <thead className="bg-neutral-50 text-xs uppercase text-neutral-600 sticky top-0">
                  <tr><th className="w-8" /><th className="px-3 py-2 text-left">N° facture</th><th className="px-3 py-2 text-left">Date</th><th className="px-3 py-2 text-right">Reste dû</th><th className="px-3 py-2 text-right w-40">Imputé</th></tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {ouvertes.map((f) => {
                    const cochee = cochees.has(f.id);
                    const impute = imputations.find((i) => i.vente_id === f.id)?.montant ?? 0;
                    return (
                      <tr key={f.id} className={cochee ? 'bg-green-50' : ''}>
                        <td className="px-2 py-1.5 text-center">
                          <input type="checkbox" className="rounded" checked={cochee} onChange={(e) => basculer(f.id, e.target.checked)} aria-label={`Régler la facture ${f.numero}`} data-testid={`imputer-${f.numero}`} />
                        </td>
                        <td className="px-3 py-1.5 font-mono">{f.numero}</td>
                        <td className="px-3 py-1.5 text-neutral-600">{formaterDate(f.date_vente)}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-red-600">{formaterFcfa(f.reste_du)}</td>
                        <td className="px-3 py-1.5">
                          <ChampMontant
                            valeur={impute} onChange={(v) => corriger(f.id, v)} disabled={!cochee} zeroVide
                            className={`${inputClass} py-1 text-right font-mono disabled:bg-neutral-50`}
                            aria-label={`Montant imputé sur ${f.numero}`} data-testid={`montant-imputation-${f.numero}`}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {choisies.length > 0 && (
              <p className="mt-2 text-sm text-neutral-600" data-testid="resume-imputation">
                Imputé sur les factures : <span className="font-mono font-semibold">{formaterFcfa(totalImpute)}</span>
                {' · '}Reste en avance : <span className="font-mono font-semibold">{formaterFcfa(Math.max(arrondirMontant(montant - totalImpute), 0))}</span>
              </p>
            )}
            {motifImputation && <p className="mt-1 text-sm text-red-600" role="alert" data-testid="erreur-imputation">{motifImputation}</p>}
          </section>
        )}
        <p className="text-sm text-neutral-600">
          Solde après règlement : <span className={`font-mono font-semibold ${soldeSans - montant < 0 ? 'text-blue-700' : 'text-neutral-900'}`} data-testid="solde-apres-reglement">{formaterSolde(soldeSans - montant, 'client')}</span>
          {soldeSans - montant < 0 && <span className="text-xs text-blue-700 ml-2">(acompte utilisable sur les prochaines ventes)</span>}
        </p>
        {versement && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Le versement garde son numéro {versement.numero}. Si le montant, le mode ou la caisse changent, la caisse est rectifiée par
            une ligne de correction datée d'aujourd'hui ; l'ancienne saisie reste lisible au journal d'audit.
          </p>
        )}
      </form>
    </Modal>
  );
}
