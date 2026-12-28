import { Link, Outlet, useLocation } from 'react-router-dom';
import { accesDuChemin, descriptionPermission, libellePermission } from '../../core/parametres';
import { usePermissions } from './usePermissions';

/**
 * Garde d'autorisation : la page refuse ce que le menu se contentait de cacher.
 *
 * `RequireAuth` vérifie **qui est là** ; celle-ci vérifie **ce qu'il a le droit
 * de voir**. La distinction n'était pas faite : le menu masquait les entrées
 * qu'un rôle n'ouvre pas, et c'était tout. Une URL tapée à la main — ou le
 * raccourci d'un écran vers un autre, qui ne passe pas par le menu — ouvrait
 * la page quand même. Un caissier arrivait sur les rémunérations de tout le
 * personnel en écrivant `#/employes`.
 *
 * **Elle se place à l'intérieur de `MainLayout`**, pas autour : le menu,
 * l'en-tête et le bandeau de synchronisation restent affichés, et le refus
 * prend la place de la page. Un écran vide ou une redirection laisseraient
 * croire que le clic a échoué ; là, l'utilisateur lit ce qui lui manque et
 * repart où il veut.
 *
 * **Elle ne refuse jamais pendant le chargement.** Les permissions viennent de
 * la base locale, par une requête qui prend quelques dizaines de
 * millisecondes : refuser avant de savoir ferait clignoter un refus sur
 * chaque navigation. Et si le rôle n'est pas descendu sur le poste,
 * `usePermissions` retombe déjà sur les droits du profil — mieux vaut un poste
 * qui travaille que l'écran vide d'un samedi matin.
 *
 * **Ce n'est pas elle qui protège les données.** Le poste détient déjà dans
 * son SQLite local tout ce que les règles de synchronisation lui ont envoyé :
 * qui sait ouvrir les outils de développement de la WebView lit la base. La
 * barrière est la RLS du serveur, qui décide ce qui descend. Cette garde ferme
 * la porte, pas le coffre — et c'est déjà ce qu'on attend d'elle.
 */
export default function RequirePermission() {
  const { pathname } = useLocation();
  const { peut, isLoading } = usePermissions();

  const acces = accesDuChemin(pathname);
  // Aucune permission exigée : le tableau de bord, et tout écran que la table
  // n'aurait pas nommé (voir `acces.ts` — un oubli laisse passer plutôt que
  // d'enfermer dehors, et `acces.test.ts` garantit qu'il n'y en a pas).
  if (!acces) return <Outlet />;
  const { permission } = acces;

  if (isLoading) {
    return (
      <div className="rounded-xl border border-neutral-200 bg-white py-16 text-center text-neutral-400 shadow-sm">
        Lecture de votre rôle…
      </div>
    );
  }

  if (!peut(permission)) {
    const detail = descriptionPermission(permission)?.detail;
    return (
      <div className="rounded-xl border border-neutral-200 bg-white py-16 text-center shadow-sm">
        <p className="text-lg text-neutral-700">{acces.refus ?? 'Cet écran ne vous est pas ouvert.'}</p>
        <p className="mt-2 text-sm text-neutral-500">
          Il demande la permission «&nbsp;{libellePermission(permission)}&nbsp;». Demandez-la au gérant de votre
          filiale ou au superadministrateur.
        </p>
        {detail && <p className="mx-auto mt-2 max-w-md text-xs text-neutral-400">{detail}</p>}
        <Link
          to="/"
          className="mt-6 inline-block rounded-lg bg-neutral-100 px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-200"
        >
          Revenir au tableau de bord
        </Link>
      </div>
    );
  }

  return <Outlet />;
}
