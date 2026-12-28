import { useState } from 'react';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import {
  codeConfirme, obstaclesFermeture, resteALaFermeture, type Etablissement, type FicheEtablissement,
} from '../../../core/parametres';
import { fermerEtablissement } from '../../../infrastructure/supabase/etablissements';
import Modal from '../../components/ui/Modal';
import FormField, { inputClass } from '../../components/ui/FormField';
import { useNotifier } from '../../notifications/useNotifier';
import { useEtatFermeture } from './hooks';

/**
 * Fermer un établissement — réservé au superadministrateur.
 *
 * Rien n'est effacé, mais beaucoup disparaît des écrans : l'établissement sort
 * des listes de choix et du périmètre des directeurs, et ses ventes, son stock
 * et ses caisses quittent les postes. La fenêtre le dit, puis montre :
 *
 *   * ce qui l'empêche — un compte actif qui y travaille, un transfert en
 *     route — et le bouton reste éteint tant qu'il en reste ;
 *   * ce qui y reste — du stock, de l'argent, des créances —, qu'on voudra
 *     peut-être transférer ou verser avant ; ce n'est pas un refus.
 *
 * Elle se confirme en tapant le code de l'établissement. Le serveur
 * (`fermer_etablissement`) revérifie les obstacles, sur tout.
 */
export default function FermetureEtablissementModal({
  etablissement, etablissements, onClose,
}: {
  etablissement: FicheEtablissement;
  etablissements: Etablissement[];
  onClose: () => void;
}) {
  const notifier = useNotifier();
  const { etat, isLoading } = useEtatFermeture(etablissement.id);
  const [saisie, setSaisie] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const obstacles = obstaclesFermeture(etablissement, etat, etablissements);
  const reste = resteALaFermeture(etat);
  const pret = !isLoading && obstacles.length === 0 && codeConfirme(saisie, etablissement.code) && !envoi;

  const fermer = async () => {
    setEnvoi(true);
    try {
      await fermerEtablissement(etablissement.id);
      notifier(
        'succes',
        `« ${etablissement.nom} » est fermé. À la prochaine synchronisation, il passe dans les établissements fermés et ses données quittent les postes ; il se rouvre depuis cette liste.`,
      );
      onClose();
    } catch (error) {
      notifier('erreur', error instanceof Error ? error.message : 'Fermeture impossible.');
      setEnvoi(false);
    }
  };

  return (
    <Modal
      titre={`Fermer « ${etablissement.nom} »`}
      sousTitre="La fermeture part au serveur : il faut le réseau."
      largeur="max-w-lg"
      onClose={onClose}
      pied={
        <>
          <button type="button" onClick={onClose} className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-lg">Annuler</button>
          <button
            type="button" onClick={fermer} disabled={!pret}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:bg-neutral-300 text-white font-medium rounded-lg"
            data-testid="fermeture-confirmer"
          >
            {envoi ? 'Fermeture…' : 'Fermer l’établissement'}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-neutral-700" data-testid="fermeture-consequences">
          Fermé, il sort des listes de choix et du périmètre des directeurs : ses ventes, son stock et ses caisses
          quittent les postes. Rien n’est effacé : tout reste sur le serveur, et revient si vous le rouvrez.
        </p>

        {isLoading ? (
          <p className="text-neutral-400">Lecture de ce qui reste dans l’établissement…</p>
        ) : obstacles.length > 0 ? (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-900" data-testid="fermeture-obstacles">
            <p className="flex items-center gap-2 font-medium">
              <ExclamationTriangleIcon className="h-5 w-5 shrink-0 text-red-600" /> Il ne se ferme pas encore
            </p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {obstacles.map((o) => <li key={o}>{o}</li>)}
            </ul>
          </div>
        ) : (
          <>
            {reste.length > 0 ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900" data-testid="fermeture-reste">
                <p className="font-medium">Il y reste :</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {reste.map((r) => <li key={r}>{r}</li>)}
                </ul>
                <p className="mt-2">
                  Fermé, cela ne se verra plus sur aucun poste. Transférez le stock et versez la caisse avant, si c’est ce
                  que vous voulez.
                </p>
              </div>
            ) : (
              <p className="rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-neutral-600" data-testid="fermeture-reste">
                Rien n’y reste : ni stock, ni argent en caisse, ni créance, ni dette.
              </p>
            )}
            <FormField label={`Tapez le code « ${etablissement.code} » pour confirmer`}>
              <input
                value={saisie} onChange={(e) => setSaisie(e.target.value)} autoFocus spellCheck={false} autoComplete="off"
                className={`${inputClass} font-mono uppercase`} data-testid="fermeture-code"
              />
            </FormField>
          </>
        )}
      </div>
    </Modal>
  );
}
