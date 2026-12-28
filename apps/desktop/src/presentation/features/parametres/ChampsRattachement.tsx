import {
  DIRECTION, LIBELLE_DIRECTION, libelleEtablissement, rolesPourRattachement,
  type Etablissement, type Role,
} from '../../../core/parametres';
import FormField, { inputClass, inputErrorClass } from '../../components/ui/FormField';

interface Props {
  /** Toutes, fermées comprises : seules les ouvertes se proposent. */
  etablissements: Etablissement[];
  roles: Role[];
  rattachement: string;
  roleId: string;
  onRattachement: (rattachement: string) => void;
  onRole: (roleId: string) => void;
  /** Le rôle superadministrateur ne se propose qu'à un superadministrateur. */
  estSuperadmin: boolean;
  /** Le rôle que le compte porte déjà : il reste dans la liste, même désactivé. */
  garderRoleId?: string | null;
  /** Préfixe des `data-testid` : `affectation`, `compte`. */
  prefixe: string;
  erreurs?: { rattachement?: string; role?: string };
}

/**
 * Où travaille le compte, puis quel rôle il porte — dans cet ordre.
 *
 * L'établissement vient d'abord parce qu'il décide des rôles proposés : ceux
 * de toute la maison, et ceux qui lui sont propres. Un rôle de Bouaké ne se
 * propose pas à un compte d'Abidjan (le serveur le refuserait). « Direction
 * générale » n'est pas un établissement : c'est l'absence de rattachement, et
 * elle ne propose que les rôles qui voient toutes les filiales.
 *
 * Changer d'établissement efface un rôle qui n'y aurait plus cours, plutôt
 * que de le laisser partir pour se faire refuser.
 */
export default function ChampsRattachement({
  etablissements, roles, rattachement, roleId, onRattachement, onRole, estSuperadmin, garderRoleId, prefixe, erreurs,
}: Props) {
  const ouverts = etablissements.filter((e) => e.est_actif || e.id === rattachement);
  const choisi = etablissements.find((e) => e.id === rattachement) ?? null;
  const proposes = rolesPourRattachement(roles, rattachement, { estSuperadmin, garderId: garderRoleId });
  const communs = proposes.filter((r) => !r.filiale_id);
  const propres = proposes.filter((r) => r.filiale_id);
  const role = proposes.find((r) => r.id === roleId) ?? null;

  const changerRattachement = (suivant: string) => {
    onRattachement(suivant);
    const encore = rolesPourRattachement(roles, suivant, { estSuperadmin, garderId: garderRoleId });
    if (roleId && !encore.some((r) => r.id === roleId)) onRole('');
  };

  const option = (r: Role) => (
    <option key={r.id} value={r.id}>{r.nom}{r.est_actif ? '' : ' (désactivé)'}</option>
  );

  return (
    <>
      <FormField
        label="Établissement"
        obligatoire
        erreur={erreurs?.rattachement}
        aide={
          rattachement === DIRECTION
            ? 'Il verra toutes les filiales : un compte de direction n’est rattaché à aucune.'
            : 'Son poste ne recevra que les données de cet établissement.'
        }
      >
        <select
          value={rattachement}
          onChange={(e) => changerRattachement(e.target.value)}
          className={`${inputClass} ${erreurs?.rattachement ? inputErrorClass : ''}`}
          data-testid={`${prefixe}-filiale`}
        >
          <option value="">— Choisir —</option>
          <option value={DIRECTION}>{LIBELLE_DIRECTION}</option>
          {ouverts.map((e) => <option key={e.id} value={e.id}>{libelleEtablissement(e)}</option>)}
        </select>
      </FormField>

      <FormField
        label="Rôle"
        obligatoire
        erreur={erreurs?.role}
        aide={role?.description ?? (rattachement && proposes.length === 0 ? 'Aucun rôle actif ne convient à ce rattachement.' : undefined)}
      >
        <select
          value={role ? roleId : ''}
          onChange={(e) => onRole(e.target.value)}
          disabled={!rattachement}
          className={`${inputClass} ${erreurs?.role ? inputErrorClass : ''} disabled:text-neutral-500`}
          data-testid={`${prefixe}-role`}
        >
          <option value="">{rattachement ? '— Choisir un rôle —' : '— Choisissez d’abord l’établissement —'}</option>
          {propres.length === 0 ? communs.map(option) : (
            <>
              <optgroup label="Rôles de toute la maison">{communs.map(option)}</optgroup>
              <optgroup label={`Rôles propres à ${choisi ? libelleEtablissement(choisi) : 'cet établissement'}`}>
                {propres.map(option)}
              </optgroup>
            </>
          )}
        </select>
      </FormField>
    </>
  );
}
