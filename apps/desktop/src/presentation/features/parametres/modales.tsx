import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  LIBELLE_TOUTE_LA_MAISON, PORTEES, filialeDuRattachement, libelleEtablissement, normaliserCodeRole,
  rattachementDuCompte, roleFormSchema,
  type Etablissement, type Role, type RoleForm, type RoleFormInput, type UtilisateurAdministre,
} from '../../../core/parametres';
import Bouton from '../../components/ui/Bouton';
import { changerMotDePasse } from '../../../infrastructure/auth/motDePasse';
import { RolesRepository } from '../../../infrastructure/powersync/repositories/RolesRepository';
import Modal from '../../components/ui/Modal';
import FormField, { inputClass, inputErrorClass } from '../../components/ui/FormField';
import { useRepository } from '../../hooks/useRepository';
import { useNotifier } from '../../notifications/useNotifier';
import ChampsRattachement from './ChampsRattachement';

const pied = (onClose: () => void, form: string, libelle: string, disabled: boolean) => (
  <>
    <button type="button" onClick={onClose} className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-lg">Annuler</button>
    <button type="submit" form={form} disabled={disabled} className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:bg-neutral-300 text-white font-medium rounded-lg">{libelle}</button>
  </>
);

/**
 * Créer ou renommer un rôle. Le code technique n'est pas saisi : il se déduit
 * du nom — et de l'établissement, pour un rôle qui lui est propre —, et
 * s'affiche pour qu'on sache ce qui partira au serveur.
 */
export function RoleFormModal({
  role, etablissements, onClose,
}: {
  role?: Role;
  etablissements: Etablissement[];
  onClose: () => void;
}) {
  const repository = useRepository(RolesRepository);
  const notifier = useNotifier();
  const { register, handleSubmit, watch, setValue, formState: { errors, isSubmitting } } = useForm<RoleFormInput, unknown, RoleForm>({
    resolver: zodResolver(roleFormSchema),
    defaultValues: role
      ? { nom: role.nom, description: role.description ?? '', profil: role.profil, filiale_id: role.filiale_id ?? '' }
      : { nom: '', description: '', profil: 'CAISSIER', filiale_id: '' },
  });
  const nom = watch('nom') ?? '';
  const profil = watch('profil');
  const filialeId = watch('filiale_id') ?? '';
  const direction = profil === 'DIRECTEUR';
  const etablissement = etablissements.find((e) => e.id === filialeId) ?? null;
  const code = role?.est_systeme ? role.code : normaliserCodeRole(nom, direction ? null : etablissement?.code);
  // Un rôle qui voit toutes les filiales n'appartient à aucune : le champ se
  // vide sous les yeux plutôt qu'au moment d'enregistrer.
  useEffect(() => {
    if (direction) setValue('filiale_id', '');
  }, [direction, setValue]);
  const proposes = etablissements.filter((e) => e.est_actif || e.id === role?.filiale_id);

  const onSubmit = async (form: RoleForm) => {
    try {
      if (role) await repository.modifier(role.id, form, role.est_systeme);
      else await repository.creer(form);
      notifier('succes', `Rôle « ${form.nom} » ${role ? 'modifié' : 'créé'}.`);
      onClose();
    } catch (error) {
      notifier('erreur', error instanceof Error ? error.message : 'Enregistrement impossible.');
    }
  };

  return (
    <Modal
      titre={role ? `Modifier ${role.nom}` : 'Nouveau rôle'}
      sousTitre={role?.est_systeme ? 'Rôle livré avec l’application : le nom et la description se changent, le code et la portée non.' : undefined}
      largeur="max-w-lg"
      onClose={onClose}
      pied={pied(onClose, 'role-form', role ? 'Enregistrer' : 'Créer', isSubmitting)}
    >
      <form id="role-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <FormField
          label="Nom du rôle"
          obligatoire
          erreur={errors.nom?.message}
          aide={code ? `Code technique : ${code}` : 'Ex. « Chef de rayon », « Contrôleur de gestion »'}
        >
          <input {...register('nom')} className={`${inputClass} ${errors.nom ? inputErrorClass : ''}`} data-testid="role-nom" autoFocus />
        </FormField>

        <FormField label="Description" erreur={errors.description?.message} aide="Ce que ce rôle fait dans la maison.">
          <input {...register('description')} className={inputClass} data-testid="role-description" />
        </FormField>

        <FormField
          label="Portée des données"
          obligatoire
          erreur={errors.profil?.message}
          aide={
            role?.est_systeme
              ? 'Figée pour un rôle livré avec l’application.'
              : 'Ce que les postes de ce rôle reçoivent. Un rôle « toutes les filiales » n’est rattaché à aucune : c’est la vue consolidée.'
          }
        >
          <select {...register('profil')} disabled={role?.est_systeme} className={`${inputClass} disabled:text-neutral-500`} data-testid="role-portee">
            {PORTEES.map((p) => (
              <option key={p.profil} value={p.profil}>{p.libelle} — {p.detail}</option>
            ))}
          </select>
        </FormField>

        <FormField
          label="Établissement"
          aide={
            role?.est_systeme
              ? 'Un rôle livré avec l’application sert dans toute la maison.'
              : direction
                ? 'Un rôle qui voit toutes les filiales n’appartient à aucune.'
                : 'Un rôle propre à un établissement n’est proposé qu’à ses comptes.'
          }
        >
          <select
            {...register('filiale_id')}
            disabled={role?.est_systeme || direction}
            className={`${inputClass} disabled:text-neutral-500`}
            data-testid="role-etablissement"
          >
            <option value="">{LIBELLE_TOUTE_LA_MAISON}</option>
            {proposes.map((e) => <option key={e.id} value={e.id}>{libelleEtablissement(e)}</option>)}
          </select>
        </FormField>
      </form>
    </Modal>
  );
}

/** Rattacher un compte à un établissement, et lui donner un rôle qui y a cours. */
export function AffectationModal({
  utilisateur, roles, etablissements, estSuperadmin, onClose,
}: {
  utilisateur: UtilisateurAdministre;
  roles: Role[];
  etablissements: Etablissement[];
  estSuperadmin: boolean;
  onClose: () => void;
}) {
  const repository = useRepository(RolesRepository);
  const notifier = useNotifier();
  const [rattachement, setRattachement] = useState(() => rattachementDuCompte(utilisateur));
  const [roleId, setRoleId] = useState(utilisateur.role_id ?? '');
  const [enCours, setEnCours] = useState(false);

  const role = roles.find((r) => r.id === roleId) ?? null;

  const enregistrer = async () => {
    if (!rattachement) { notifier('erreur', 'Choisissez un établissement.'); return; }
    if (!role) { notifier('erreur', 'Choisissez un rôle.'); return; }
    setEnCours(true);
    try {
      await repository.affecterRole(utilisateur.id, role.id, filialeDuRattachement(rattachement));
      notifier('succes', `${utilisateur.email} est désormais « ${role.nom} ».`);
      onClose();
    } catch (error) {
      notifier('erreur', error instanceof Error ? error.message : 'Affectation impossible.');
    } finally {
      setEnCours(false);
    }
  };

  return (
    <Modal
      titre={`Rôle de ${utilisateur.email}`}
      sousTitre="L’établissement décide de ce que son poste reçoit, le rôle de ce qu’il peut y faire."
      largeur="max-w-lg"
      onClose={onClose}
      pied={
        <>
          <button type="button" onClick={onClose} className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-lg">Annuler</button>
          <Bouton type="button" onClick={enregistrer} enCours={enCours} className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:bg-neutral-300 text-white font-medium rounded-lg" disabled={enCours} data-testid="affectation-enregistrer">Enregistrer</Bouton>
        </>
      }
    >
      <div className="space-y-4">
        <ChampsRattachement
          etablissements={etablissements}
          roles={roles}
          rattachement={rattachement}
          roleId={roleId}
          onRattachement={setRattachement}
          onRole={setRoleId}
          estSuperadmin={estSuperadmin}
          garderRoleId={utilisateur.role_id}
          prefixe="affectation"
        />
      </div>
    </Modal>
  );
}

/**
 * Changement de mot de passe. Exigé à la première connexion du compte livré,
 * et disponible à tout moment pour soi-même.
 *
 * `obligatoire` retire la sortie : le compte superadministrateur arrive avec un
 * mot de passe écrit dans le README, il ne doit pas rester en place.
 */
export function MotDePasseModal({
  utilisateurId, obligatoire = false, onClose,
}: {
  utilisateurId: string;
  obligatoire?: boolean;
  onClose: () => void;
}) {
  const notifier = useNotifier();
  const [nouveau, setNouveau] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  const enregistrer = async () => {
    setErreur(null);
    if (nouveau !== confirmation) { setErreur('Les deux saisies ne sont pas identiques.'); return; }
    setEnCours(true);
    try {
      await changerMotDePasse(utilisateurId, nouveau);
      notifier('succes', 'Mot de passe changé.');
      onClose();
    } catch (error) {
      setErreur(error instanceof Error ? error.message : 'Changement impossible.');
    } finally {
      setEnCours(false);
    }
  };

  return (
    <Modal
      titre="Changer le mot de passe"
      sousTitre={obligatoire ? 'Ce compte utilise encore le mot de passe livré avec l’application : il faut en choisir un autre pour continuer.' : undefined}
      largeur="max-w-md"
      onClose={obligatoire ? () => undefined : onClose}
      pied={
        <>
          {!obligatoire && (
            <button type="button" onClick={onClose} className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-lg">Annuler</button>
          )}
          <Bouton type="button" onClick={enregistrer} enCours={enCours} className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:bg-neutral-300 text-white font-medium rounded-lg" disabled={enCours || !nouveau} data-testid="mot-de-passe-enregistrer">Enregistrer</Bouton>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label="Nouveau mot de passe" obligatoire aide="Au moins 8 caractères, mêlant lettres et chiffres.">
          <input type="password" value={nouveau} onChange={(e) => setNouveau(e.target.value)} className={inputClass} data-testid="mot-de-passe-nouveau" autoFocus autoComplete="new-password" />
        </FormField>
        <FormField label="Confirmer" obligatoire erreur={erreur ?? undefined}>
          <input type="password" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} className={`${inputClass} ${erreur ? inputErrorClass : ''}`} data-testid="mot-de-passe-confirmation" autoComplete="new-password" />
        </FormField>
        <p className="text-xs text-neutral-500">
          Le serveur enregistre le nouveau mot de passe : il faut le réseau. L’empreinte de déverrouillage hors ligne du poste est renouvelée en même temps.
        </p>
      </div>
    </Modal>
  );
}
