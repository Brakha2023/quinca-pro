import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { SparklesIcon } from '@heroicons/react/24/outline';
import {
  compteFormSchema, proposerMotDePasse,
  type CompteForm, type CompteFormInput, type Etablissement, type Role,
} from '../../../core/parametres';
import { creerCompte } from '../../../infrastructure/supabase/comptes';
import Modal from '../../components/ui/Modal';
import FormField, { inputClass, inputErrorClass } from '../../components/ui/FormField';
import { useNotifier } from '../../notifications/useNotifier';
import ChampsRattachement from './ChampsRattachement';

/**
 * Créer un compte de connexion — réservé au superadministrateur.
 *
 * Le compte naît sur le serveur (`creer_compte`), pas sur le poste : il faut
 * le réseau, et rien n'attend dans la file d'envoi. La fiche redescend ensuite
 * par la synchronisation, comme une ligne écrite ailleurs — celle d'un compte de
 * direction aussi : le flux envoie ces comptes au superadministrateur
 * (`direction_si_superadmin`, supabase/sync-streams.yaml).
 *
 * Le mot de passe est provisoire et s'affiche en clair : le superadministrateur
 * doit le transmettre, de vive voix ou sur papier. Le titulaire en choisira un
 * à lui dès sa première connexion — l'application l'y oblige.
 */
export default function CompteFormModal({
  roles, etablissements, onClose,
}: {
  roles: Role[];
  etablissements: Etablissement[];
  onClose: () => void;
}) {
  const notifier = useNotifier();
  const {
    register, handleSubmit, control, setValue, formState: { errors, isSubmitting, isSubmitted },
  } = useForm<CompteFormInput, unknown, CompteForm>({
    resolver: zodResolver(compteFormSchema),
    defaultValues: { prenom: '', nom: '', email: '', mot_de_passe: '', rattachement: '', role_id: '' },
  });
  const rattachement = useWatch({ control, name: 'rattachement' }) ?? '';
  const roleId = useWatch({ control, name: 'role_id' }) ?? '';
  const revalider = { shouldValidate: isSubmitted };

  const onSubmit = async (form: CompteForm) => {
    try {
      await creerCompte(form);
      notifier(
        'succes',
        `Compte ${form.email} créé. Il apparaîtra dans la liste à la prochaine synchronisation ; à sa première connexion, il choisira son propre mot de passe.`,
      );
      onClose();
    } catch (error) {
      notifier('erreur', error instanceof Error ? error.message : 'Création impossible.');
    }
  };

  return (
    <Modal
      titre="Nouveau compte"
      sousTitre="Le compte de connexion est créé sur le serveur : il faut le réseau."
      largeur="max-w-lg"
      onClose={onClose}
      pied={
        <>
          <button type="button" onClick={onClose} className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-lg">Annuler</button>
          <button type="submit" form="compte-form" disabled={isSubmitting} className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:bg-neutral-300 text-white font-medium rounded-lg" data-testid="compte-creer">
            {isSubmitting ? 'Création…' : 'Créer le compte'}
          </button>
        </>
      }
    >
      <form id="compte-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4" autoComplete="off">
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Prénom" erreur={errors.prenom?.message}>
            <input {...register('prenom')} className={inputClass} data-testid="compte-prenom" autoFocus />
          </FormField>
          <FormField label="Nom" obligatoire erreur={errors.nom?.message}>
            <input {...register('nom')} className={`${inputClass} ${errors.nom ? inputErrorClass : ''}`} data-testid="compte-nom" />
          </FormField>
        </div>

        <FormField label="Adresse e-mail" obligatoire erreur={errors.email?.message} aide="C’est son identifiant de connexion.">
          <input type="email" {...register('email')} className={`${inputClass} ${errors.email ? inputErrorClass : ''}`} data-testid="compte-email" />
        </FormField>

        <FormField
          label="Mot de passe provisoire"
          obligatoire
          erreur={errors.mot_de_passe?.message}
          aide="Au moins 8 caractères, lettres et chiffres. Transmettez-le de vive voix : il devra le changer à sa première connexion."
        >
          <span className="flex gap-2">
            <input
              type="text"
              {...register('mot_de_passe')}
              className={`${inputClass} font-mono ${errors.mot_de_passe ? inputErrorClass : ''}`}
              data-testid="compte-mot-de-passe"
              autoComplete="new-password"
              spellCheck={false}
            />
            <button
              type="button"
              onClick={() => setValue('mot_de_passe', proposerMotDePasse(), revalider)}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-neutral-200 px-3 text-sm text-neutral-700 hover:bg-neutral-100"
              data-testid="compte-proposer"
            >
              <SparklesIcon className="h-4 w-4" /> Proposer
            </button>
          </span>
        </FormField>

        <ChampsRattachement
          etablissements={etablissements}
          roles={roles}
          rattachement={rattachement}
          roleId={roleId}
          onRattachement={(v) => setValue('rattachement', v, revalider)}
          onRole={(v) => setValue('role_id', v, revalider)}
          estSuperadmin
          prefixe="compte"
          erreurs={{ rattachement: errors.rattachement?.message, role: errors.role_id?.message }}
        />
      </form>
    </Modal>
  );
}
