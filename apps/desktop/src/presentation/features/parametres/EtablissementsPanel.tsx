import { useState } from 'react';
import {
  ArchiveBoxIcon, ArrowUturnLeftIcon, BuildingStorefrontIcon, LockClosedIcon, PencilSquareIcon, PlusIcon,
} from '@heroicons/react/24/outline';
import { libelleEtablissement, recapEtablissements, type FicheEtablissement } from '../../../core/parametres';
import { rouvrirEtablissement } from '../../../infrastructure/supabase/etablissements';
import Carte from '../../components/ui/Carte';
import { useConfirmation } from '../../confirmation/useConfirmation';
import { useNotifier } from '../../notifications/useNotifier';
import EtablissementFormModal from './EtablissementFormModal';
import FermetureEtablissementModal from './FermetureEtablissementModal';
import { useEtablissements } from './hooks';

interface Props {
  /** Seul le superadministrateur ouvre, modifie, ferme et rouvre — le serveur le vérifie aussi. */
  estSuperadmin: boolean;
}

type Fenetre =
  | { type: 'creation' }
  | { type: 'modification'; etablissement: FicheEtablissement }
  | { type: 'fermeture'; etablissement: FicheEtablissement };

/**
 * La maison mère et ses filiales.
 *
 * Tout le monde lit la liste ; seul le superadministrateur agit sur elle. Les
 * quatre gestes partent au serveur (migrations 20261227100000 et
 * 20261227200000), puis redescendent ici par la synchronisation :
 *
 *   * ouvrir — avec un dépôt principal et une caisse principale ;
 *   * modifier le nom, le type, les coordonnées — pas le code ;
 *   * fermer — rien n'est effacé, l'établissement passe dans la liste du bas ;
 *   * rouvrir — depuis cette liste du bas.
 *
 * Ce qu'il imprime en tête de ses pièces se règle dans « Entreprise &
 * filiales » ; ses comptes et ses rôles, dans les deux sections qui suivent.
 */
export default function EtablissementsPanel({ estSuperadmin }: Props) {
  const { etablissements, isLoading } = useEtablissements();
  const notifier = useNotifier();
  const confirmer = useConfirmation();
  const [fenetre, setFenetre] = useState<Fenetre | null>(null);
  const [reouverture, setReouverture] = useState<string | null>(null);
  const recap = recapEtablissements(etablissements);
  const ouverts = etablissements.filter((e) => e.est_actif);
  const fermes = etablissements.filter((e) => !e.est_actif);
  const cellule = 'px-3 py-2 text-sm';
  const vide = <span className="text-neutral-300">—</span>;
  const action = 'p-1.5 rounded hover:bg-neutral-200 text-neutral-600';

  const rouvrir = async (e: FicheEtablissement) => {
    const ok = await confirmer({
      titre: `Rouvrir « ${e.nom} »`,
      message: `Il revient dans les listes de choix, et ses données redescendent sur les postes des directeurs.\n\nSes comptes désactivés le restent : réactivez dans « Utilisateurs » ceux qui y reprennent le travail.`,
      libelleConfirmer: 'Rouvrir',
    });
    if (!ok) return;
    setReouverture(e.id);
    try {
      await rouvrirEtablissement(e.id);
      notifier('succes', `« ${e.nom} » est rouvert. Il reviendra dans les établissements ouverts à la prochaine synchronisation.`);
    } catch (error) {
      notifier('erreur', error instanceof Error ? error.message : 'Réouverture impossible.');
    } finally {
      setReouverture(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-neutral-600" data-testid="compteur-etablissements">
          <strong>{recap.nombre}</strong> établissement(s) · {recap.maisons_meres} maison(s) mère(s) · {recap.filiales} filiale(s)
          {recap.fermes > 0 && <> · {recap.fermes} fermé(s)</>}
        </p>
        {estSuperadmin && (
          <button
            type="button"
            onClick={() => setFenetre({ type: 'creation' })}
            className="flex items-center gap-2 px-4 py-2 text-sm bg-accent-500 hover:bg-accent-600 text-white font-medium rounded-lg"
            data-testid="nouvel-etablissement"
          >
            <PlusIcon className="w-4 h-4" /> Nouvel établissement
          </button>
        )}
      </div>

      <p className="text-sm text-neutral-600 bg-neutral-50 border border-neutral-200 rounded-lg px-4 py-3" data-testid="etablissements-consigne">
        {estSuperadmin
          ? 'Un établissement s’ouvre, se modifie, se ferme et se rouvre en ligne. À l’ouverture, le serveur lui donne un dépôt principal et une caisse principale, de quoi vendre dès la première connexion, et une fiche d’identité à compléter dans « Entreprise & filiales ». Chaque changement arrive dans cette liste à la synchronisation suivante.'
          : 'Seul le superadministrateur ouvre, modifie ou ferme un établissement. Ce que chacun imprime en tête de ses pièces se règle dans « Entreprise & filiales ».'}
      </p>

      <Carte titre="Établissements de la maison" icone={BuildingStorefrontIcon} sous="La maison mère en tête, puis les filiales" nu>
        <div className="overflow-x-auto">
          <table className="tableau divide-y divide-neutral-200">
            <thead className="bg-neutral-50">
              <tr className="text-left text-xs font-medium text-neutral-500 uppercase tracking-wider">
                <th className="px-3 py-2">Code</th>
                <th className="px-3 py-2">Établissement</th>
                <th className="px-3 py-2">Ville</th>
                <th className="px-3 py-2">Adresse</th>
                <th className="px-3 py-2">Téléphone</th>
                <th className="px-3 py-2">Responsable</th>
                {estSuperadmin && <th className="px-3 py-2" aria-label="Actions" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 bg-white">
              {ouverts.map((e) => (
                <tr key={e.id} className="hover:bg-neutral-50" data-testid={`ligne-etablissement-${e.code}`}>
                  <td className={`${cellule} font-mono text-neutral-700`}>{e.code}</td>
                  <td className={`${cellule} font-medium text-neutral-900`}>{libelleEtablissement(e)}</td>
                  <td className={`${cellule} text-neutral-600`}>{e.ville ?? vide}</td>
                  <td className={`${cellule} text-neutral-600`}>{e.adresse ?? vide}</td>
                  <td className={`${cellule} text-neutral-600`}>{e.telephone ?? vide}</td>
                  <td className={`${cellule} text-neutral-600`}>{e.responsable ?? vide}</td>
                  {estSuperadmin && (
                    <td className={`${cellule} text-right whitespace-nowrap`}>
                      <span className="inline-flex gap-1">
                        <button type="button" onClick={() => setFenetre({ type: 'modification', etablissement: e })} title="Modifier" className={action} data-testid={`modifier-etablissement-${e.code}`}>
                          <PencilSquareIcon className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={() => setFenetre({ type: 'fermeture', etablissement: e })} title="Fermer l’établissement" className={action} data-testid={`fermer-etablissement-${e.code}`}>
                          <LockClosedIcon className="w-4 h-4" />
                        </button>
                      </span>
                    </td>
                  )}
                </tr>
              ))}
              {!isLoading && ouverts.length === 0 && (
                <tr>
                  <td colSpan={estSuperadmin ? 7 : 6} className="px-3 py-10 text-center text-sm text-neutral-400">
                    Aucun établissement sur ce poste : ils se synchronisent comme le reste, et arriveront.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Carte>

      {fermes.length > 0 && (
        <Carte
          titre="Établissements fermés" icone={ArchiveBoxIcon} nu
          sous="Rien n’en est effacé : leurs données restent sur le serveur, et reviennent s’ils rouvrent"
        >
          <div className="overflow-x-auto">
            <table className="tableau divide-y divide-neutral-200">
              <thead className="bg-neutral-50">
                <tr className="text-left text-xs font-medium text-neutral-500 uppercase tracking-wider">
                  <th className="px-3 py-2">Code</th>
                  <th className="px-3 py-2">Établissement</th>
                  <th className="px-3 py-2">Ville</th>
                  {estSuperadmin && <th className="px-3 py-2" aria-label="Actions" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 bg-white">
                {fermes.map((e) => (
                  <tr key={e.id} className="text-neutral-500" data-testid={`ligne-etablissement-ferme-${e.code}`}>
                    <td className={`${cellule} font-mono`}>{e.code}</td>
                    <td className={cellule}>{libelleEtablissement(e)}</td>
                    <td className={cellule}>{e.ville ?? vide}</td>
                    {estSuperadmin && (
                      <td className={`${cellule} text-right whitespace-nowrap`}>
                        <button
                          type="button" onClick={() => rouvrir(e)} disabled={reouverture !== null}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1 text-sm text-neutral-700 hover:bg-neutral-50 disabled:opacity-40"
                          data-testid={`rouvrir-etablissement-${e.code}`}
                        >
                          <ArrowUturnLeftIcon className="w-4 h-4" /> {reouverture === e.id ? 'Réouverture…' : 'Rouvrir'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Carte>
      )}

      {fenetre?.type === 'creation' && <EtablissementFormModal etablissements={etablissements} onClose={() => setFenetre(null)} />}
      {fenetre?.type === 'modification' && (
        <EtablissementFormModal etablissements={etablissements} etablissement={fenetre.etablissement} onClose={() => setFenetre(null)} />
      )}
      {fenetre?.type === 'fermeture' && (
        <FermetureEtablissementModal etablissement={fenetre.etablissement} etablissements={etablissements} onClose={() => setFenetre(null)} />
      )}
    </div>
  );
}
