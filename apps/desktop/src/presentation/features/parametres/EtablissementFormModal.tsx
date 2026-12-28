import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  TYPES_ETABLISSEMENT, etablissementFormSchema, maisonMereExistante, modificationEtablissementSchema,
  motifDoublonEtablissement, motifNomPris, proposerCodeEtablissement, valeursModification,
  type Etablissement, type EtablissementForm, type EtablissementFormInput, type FicheEtablissement,
} from '../../../core/parametres';
import { creerEtablissement, modifierEtablissement } from '../../../infrastructure/supabase/etablissements';
import Modal from '../../components/ui/Modal';
import FormField, { inputClass, inputErrorClass } from '../../components/ui/FormField';
import { useNotifier } from '../../notifications/useNotifier';

const VIDE: EtablissementFormInput = { type: 'FILIALE', nom: '', code: '', ville: '', adresse: '', telephone: '', responsable: '' };

/**
 * Ouvrir une filiale ou une maison mère, ou modifier celle qui existe —
 * réservé au superadministrateur.
 *
 * Les deux gestes partent au serveur (`creer_etablissement`,
 * `modifier_etablissement`), pas dans la file d'envoi : il faut le réseau, et
 * le changement redescend ensuite par la synchronisation. À la création, le
 * serveur ouvre du même geste un dépôt principal et une caisse principale.
 *
 * Le code se propose d'après le nom tant qu'on ne l'a pas tapé soi-même ; à
 * la modification, il est figé — il entre dans celui des rôles propres à
 * l'établissement. Un code ou un nom déjà pris sur ce poste, fermés compris,
 * est dit avant l'envoi ; le serveur le vérifie de nouveau.
 */
export default function EtablissementFormModal({
  etablissements, etablissement, onClose,
}: {
  /** Tous les établissements reçus, fermés compris : un code ou un nom ne resservent pas. */
  etablissements: Etablissement[];
  /** Celui qu'on modifie ; absent, on en ouvre un. */
  etablissement?: FicheEtablissement;
  onClose: () => void;
}) {
  const notifier = useNotifier();
  const modification = etablissement !== undefined;
  const [codeTape, setCodeTape] = useState(false);
  const codesPris = useMemo(() => etablissements.map((e) => e.code), [etablissements]);
  // La maison mère qui existe déjà, ouverte, et qui n'est pas celle qu'on modifie.
  const siege = maisonMereExistante(etablissements.filter((e) => e.est_actif && e.id !== etablissement?.id));

  const {
    register, handleSubmit, control, setValue, setError, formState: { errors, isSubmitting, isSubmitted, isDirty },
  } = useForm<EtablissementFormInput, unknown, EtablissementForm>({
    resolver: zodResolver(modification ? modificationEtablissementSchema : etablissementFormSchema),
    defaultValues: etablissement ? valeursModification(etablissement) : VIDE,
  });
  const type = useWatch({ control, name: 'type' });

  const champNom = register('nom', {
    onChange: (e: { target: { value: string } }) => {
      if (!modification && !codeTape) setValue('code', proposerCodeEtablissement(e.target.value, codesPris), { shouldValidate: isSubmitted });
    },
  });
  // Vider le code rend la main à la proposition.
  const champCode = register('code', {
    onChange: (e: { target: { value: string } }) => setCodeTape(e.target.value.trim() !== ''),
  });

  const creer = async (form: EtablissementForm) => {
    const doublon = motifDoublonEtablissement(form, etablissements);
    if (doublon) {
      setError(doublon.champ, { message: doublon.message }, { shouldFocus: true });
      return;
    }
    await creerEtablissement(form);
    notifier(
      'succes',
      `Établissement « ${form.nom} » créé, avec son dépôt principal et sa caisse principale. Il arrivera dans la liste à la prochaine synchronisation : vous pourrez alors lui créer des comptes, et compléter son identité dans « Entreprise & filiales ».`,
    );
    onClose();
  };

  const modifier = async (cible: FicheEtablissement, form: EtablissementForm) => {
    const nomPris = motifNomPris(form.nom, etablissements, cible.id);
    if (nomPris) {
      setError('nom', { message: nomPris }, { shouldFocus: true });
      return;
    }
    await modifierEtablissement(cible.id, form);
    notifier('succes', `Établissement « ${form.nom} » modifié. Le changement arrivera dans la liste à la prochaine synchronisation.`);
    onClose();
  };

  const onSubmit = async (form: EtablissementForm) => {
    try {
      await (etablissement ? modifier(etablissement, form) : creer(form));
    } catch (error) {
      notifier('erreur', error instanceof Error ? error.message : modification ? 'Modification impossible.' : 'Création impossible.');
    }
  };

  const cls = (erreur: unknown) => `${inputClass} ${erreur ? inputErrorClass : ''}`;

  return (
    <Modal
      titre={etablissement ? `Modifier « ${etablissement.nom} »` : 'Nouvel établissement'}
      sousTitre={modification ? 'La modification part au serveur : il faut le réseau.' : 'L’établissement est créé sur le serveur : il faut le réseau.'}
      largeur="max-w-lg"
      onClose={onClose}
      pied={
        <>
          <button type="button" onClick={onClose} className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-lg">Annuler</button>
          {modification ? (
            <button
              type="submit" form="etablissement-form" disabled={isSubmitting || !isDirty}
              title={isDirty ? undefined : 'Rien n’a changé'}
              className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:bg-neutral-300 text-white font-medium rounded-lg"
              data-testid="etablissement-enregistrer"
            >
              {isSubmitting ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          ) : (
            <button
              type="submit" form="etablissement-form" disabled={isSubmitting}
              className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:bg-neutral-300 text-white font-medium rounded-lg"
              data-testid="etablissement-creer"
            >
              {isSubmitting ? 'Création…' : 'Créer l’établissement'}
            </button>
          )}
        </>
      }
    >
      <form id="etablissement-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4" autoComplete="off">
        <fieldset>
          <legend className="mb-1 block text-sm font-medium text-neutral-700">Type</legend>
          <div className="grid grid-cols-2 gap-3">
            {TYPES_ETABLISSEMENT.map((t) => (
              <label
                key={t.id}
                className={`flex cursor-pointer flex-col rounded-lg border px-3 py-2 transition-colors ${
                  type === t.id ? 'border-primary-500 bg-primary-50' : 'border-neutral-200 hover:bg-neutral-50'
                }`}
              >
                <span className="flex items-center gap-2 text-sm font-medium text-neutral-900">
                  <input type="radio" value={t.id} {...register('type')} data-testid={`etablissement-type-${t.id}`} />
                  {t.libelle}
                </span>
                <span className="mt-1 text-xs text-neutral-500">{t.detail}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {type === 'MAISON_MERE' && siege && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="etablissement-siege-existe">
            « {siege} » est déjà la maison mère. Une seconde est permise — elle vendra et stockera comme les autres —
            mais c’est rarement ce qu’on veut : une filiale suffit d’ordinaire.
          </p>
        )}

        <FormField label="Nom" obligatoire erreur={errors.nom?.message}>
          <input {...champNom} maxLength={80} className={cls(errors.nom)} placeholder="Filiale Yamoussoukro" data-testid="etablissement-nom" autoFocus />
        </FormField>

        <div className="grid grid-cols-2 gap-3">
          {modification ? (
            <FormField label="Code" aide="Il ne change pas : il entre dans le code de ses rôles.">
              <input {...champCode} readOnly tabIndex={-1} className={`${inputClass} font-mono uppercase bg-neutral-50 text-neutral-500`} data-testid="etablissement-code" />
            </FormField>
          ) : (
            <FormField label="Code" obligatoire erreur={errors.code?.message} aide="Proposé d’après le nom : 2 à 6 lettres ou chiffres.">
              <input {...champCode} maxLength={6} className={`${cls(errors.code)} font-mono uppercase`} data-testid="etablissement-code" spellCheck={false} />
            </FormField>
          )}
          <FormField label="Ville" erreur={errors.ville?.message}>
            <input {...register('ville')} maxLength={60} className={cls(errors.ville)} data-testid="etablissement-ville" />
          </FormField>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <FormField label="Téléphone" erreur={errors.telephone?.message}>
            <input {...register('telephone')} maxLength={40} className={cls(errors.telephone)} data-testid="etablissement-telephone" />
          </FormField>
          <FormField label="Responsable" erreur={errors.responsable?.message}>
            <input {...register('responsable')} maxLength={80} className={cls(errors.responsable)} data-testid="etablissement-responsable" />
          </FormField>
        </div>
        <FormField label="Adresse" erreur={errors.adresse?.message}>
          <input {...register('adresse')} maxLength={120} className={cls(errors.adresse)} data-testid="etablissement-adresse" />
        </FormField>

        <p className="rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs text-neutral-600" data-testid="etablissement-note">
          {modification
            ? 'Ce qui s’imprime en tête de ses pièces suit le nom et les coordonnées, sauf ce qui a été réglé à part dans « Entreprise & filiales ». La raison sociale, elle, ne change pas.'
            : 'Le serveur lui ouvre un dépôt principal (DEP-01) et une caisse principale (C01), et une fiche d’identité qui reprend ces coordonnées. Les articles viendront de l’import du catalogue ou de la saisie.'}
        </p>
      </form>
    </Modal>
  );
}
