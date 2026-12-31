import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { TYPES_REGLEMENT } from '@quinca/shared-types';
import { LIBELLES_TYPE_REGLEMENT } from '../../../core/clients';
import {
  reglementFournisseurSchema, type Fournisseur, type ReglementFournisseurCorrigeable, type ReglementFournisseurForm, type ReglementFournisseurFormInput,
} from '../../../core/fournisseurs';
import { arrondirMontant } from '../../../core/commun/prix';
import { FournisseursRepository } from '../../../infrastructure/powersync/repositories/FournisseursRepository';
import Modal from '../../components/ui/Modal';
import FormField, { inputClass, inputErrorClass } from '../../components/ui/FormField';
import { useCurrentUtilisateur } from '../../auth/useCurrentUtilisateur';
import { useRepository } from '../../hooks/useRepository';
import { formaterFcfa, formaterDate, formaterSolde } from '../../hooks/useFormatage';
import { useNotifier } from '../../notifications/useNotifier';
import { useCaisses } from '../clients/hooks';
import { useAchatsFournisseur } from './hooks';

interface Props {
  filialeId: string;
  fournisseur: Fournisseur;
  /**
   * Le règlement à modifier : l'écran s'ouvre sur ses valeurs, et
   * l'enregistrement le corrige sous le même numéro au lieu d'en créer un.
   */
  reglement?: ReglementFournisseurCorrigeable;
  onClose: () => void;
}

/**
 * Paiement d'un fournisseur depuis une caisse (dépense de trésorerie).
 *
 * En modification, le compte se lit **sans ce règlement** : son montant rendu
 * à la dette, à la caisse d'où il est sorti et au bon qu'il payait — ce bon
 * reste proposé même s'il paraît soldé, puisque c'est ce règlement qui le
 * solde.
 */
export default function ReglementFournisseurModal({ filialeId, fournisseur, reglement, onClose }: Props) {
  const repository = useRepository(FournisseursRepository);
  const notifier = useNotifier();
  const { utilisateur } = useCurrentUtilisateur();
  const caisses = useCaisses(filialeId);
  const rendu = (commandeId: string) => (reglement && reglement.commande_id === commandeId ? reglement.montant : 0);
  const achats = useAchatsFournisseur(fournisseur.id)
    .map((a) => ({ ...a, reste_a_payer: arrondirMontant(a.reste_a_payer + rendu(a.id)) }))
    .filter((a) => a.reste_a_payer > 0);
  const { register, handleSubmit, watch, setValue, getValues, formState: { errors, isSubmitting } } = useForm<ReglementFournisseurFormInput, unknown, ReglementFournisseurForm>({
    resolver: zodResolver(reglementFournisseurSchema),
    defaultValues: reglement
      ? { montant: reglement.montant, type_reglement: reglement.type_reglement, caisse_id: '', reference: reglement.reference ?? '', commande_id: '' }
      : { montant: Math.max(fournisseur.solde_actuel, 0) || 0, type_reglement: 'ESPECES', caisse_id: '', reference: '', commande_id: '' },
  });
  /*
   * La caisse et le bon du règlement modifié ne se posent qu'une fois leur
   * liste arrivée : avant, l'option manque, et la liste montrerait
   * « — Choisir — » pour une valeur que le formulaire croirait choisie. Un
   * choix déjà fait à la main n'est jamais remplacé.
   */
  const caisseConnue = Boolean(reglement?.caisse_id) && caisses.some((c) => c.id === reglement?.caisse_id);
  const bonConnu = Boolean(reglement?.commande_id) && achats.some((a) => a.id === reglement?.commande_id);
  useEffect(() => {
    if (caisseConnue && reglement?.caisse_id && !getValues('caisse_id')) setValue('caisse_id', reglement.caisse_id);
  }, [caisseConnue, reglement?.caisse_id, getValues, setValue]);
  useEffect(() => {
    if (bonConnu && reglement?.commande_id && !getValues('commande_id')) setValue('commande_id', reglement.commande_id);
  }, [bonConnu, reglement?.commande_id, getValues, setValue]);
  const montant = Number(watch('montant')) || 0;
  const caisseId = watch('caisse_id');
  const caisse = caisses.find((c) => c.id === caisseId);
  /** Ce que la caisse choisie aurait sans ce règlement. */
  const soldeCaisse = (caisse?.solde_actuel ?? 0) + (reglement && reglement.caisse_id === caisseId ? reglement.montant : 0);
  /** La dette telle qu'elle serait sans ce règlement. */
  const soldeSans = arrondirMontant(fournisseur.solde_actuel + (reglement?.montant ?? 0));
  const cls = (c: keyof ReglementFournisseurFormInput) => `${inputClass} ${errors[c] ? inputErrorClass : ''}`;

  const onSubmit = async (form: ReglementFournisseurForm) => {
    try {
      const ctx = { filialeId, utilisateurId: utilisateur?.id ?? null };
      if (reglement) {
        const numero = await repository.modifierReglement(ctx, reglement.id, form);
        notifier('succes', `Règlement ${numero} modifié : ${formaterFcfa(form.montant)}.`);
      } else {
        const numero = await repository.enregistrerReglement(ctx, fournisseur.id, form);
        notifier('succes', `Règlement ${numero} de ${formaterFcfa(form.montant)} enregistré.`);
      }
      onClose();
    } catch (error) {
      notifier('erreur', error instanceof Error ? error.message : 'Enregistrement impossible.');
    }
  };

  return (
    <Modal
      titre={reglement ? `Modifier le règlement ${reglement.numero} — ${fournisseur.raison_sociale}` : `Payer — ${fournisseur.raison_sociale}`}
      sousTitre={reglement
        ? `Règlement d'origine : ${formaterFcfa(reglement.montant)} · solde du compte sans lui : ${formaterSolde(soldeSans, 'fournisseur')}`
        : `Solde du compte : ${formaterSolde(fournisseur.solde_actuel, 'fournisseur')}`}
      largeur="max-w-lg" onClose={onClose} pied={
      <>
        <button type="button" onClick={onClose} className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-lg">Annuler</button>
        <button type="submit" form="rgf-form" disabled={isSubmitting} className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:bg-neutral-300 text-white font-medium rounded-lg" data-testid="valider-reglement-fournisseur">{reglement ? 'Enregistrer la modification' : 'Payer'}</button>
      </>
    }>
      <form id="rgf-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <FormField label="Montant" obligatoire erreur={errors.montant?.message}><input type="number" step="1" min="0" {...register('montant')} className={`${cls('montant')} text-right font-mono text-lg`} autoFocus /></FormField>
          <FormField label="Mode" obligatoire erreur={errors.type_reglement?.message}>
            <select {...register('type_reglement')} className={cls('type_reglement')}>{TYPES_REGLEMENT.map((t) => <option key={t} value={t}>{LIBELLES_TYPE_REGLEMENT[t]}</option>)}</select>
          </FormField>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <FormField label="Caisse" obligatoire erreur={errors.caisse_id?.message}>
            <select {...register('caisse_id')} className={cls('caisse_id')}><option value="">— Choisir —</option>{caisses.map((c) => <option key={c.id} value={c.id}>{c.nom} ({formaterFcfa(c.solde_actuel)})</option>)}</select>
          </FormField>
          <FormField label="Achat concerné (optionnel)">
            <select {...register('commande_id')} className={inputClass}><option value="">— Acompte / global —</option>{achats.map((a) => <option key={a.id} value={a.id}>{a.numero} · reste {formaterFcfa(a.reste_a_payer)} · {formaterDate(a.date_commande)}</option>)}</select>
          </FormField>
        </div>
        <FormField label="Référence (n° chèque, virement…)"><input {...register('reference')} className={inputClass} /></FormField>
        {caisse && soldeCaisse < montant && <p className="text-sm text-orange-700">Attention : le solde de la caisse ({formaterFcfa(soldeCaisse)}) est inférieur au montant.</p>}
        <p className="text-sm text-neutral-600">Solde après paiement : <span className={`font-mono font-semibold ${soldeSans - montant < 0 ? 'text-blue-700' : ''}`} data-testid="solde-apres-paiement">{formaterSolde(soldeSans - montant, 'fournisseur')}</span></p>
        {reglement && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Le règlement garde son numéro {reglement.numero} et sa date. Si le montant, le mode ou la caisse changent, la caisse est
            rectifiée par une ligne de correction datée d'aujourd'hui ; l'ancienne saisie reste lisible au journal d'audit.
          </p>
        )}
      </form>
    </Modal>
  );
}
