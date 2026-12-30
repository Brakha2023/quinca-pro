import { MODES_PAIEMENT, type ModePaiementPropose } from '@quinca/shared-types';
import { motifCreditFerme, type Client } from '../../../core/clients';
import { LIBELLES_MODE_PAIEMENT } from '../../../core/ventes';

/**
 * Les boutons de mode de règlement, à l'encaissement comme à la correction
 * d'une vente.
 *
 * « Crédit » ne disparaît plus quand il est fermé (pas de client, plafond à
 * 0) : il reste à sa place, grisé, et la phrase dessous dit pourquoi et où le
 * rouvrir (`motifCreditFerme`). Le bouton caché laissait croire à une panne.
 * Il est `disabled` pour de bon — un clic ne le choisit pas.
 */
export function ModesPaiement({ mode, client, onChoisir, className }: {
  mode: ModePaiementPropose;
  client: Pick<Client, 'raison_sociale' | 'plafond_credit'> | null;
  onChoisir: (m: ModePaiementPropose) => void;
  /** La grille des boutons (colonnes, écarts). */
  className: string;
}) {
  const motif = motifCreditFerme(client);
  return (
    <div>
      <div className={className}>
        {MODES_PAIEMENT.map((m) => {
          const ferme = m === 'CREDIT' && motif !== null;
          return (
            <button
              key={m}
              type="button"
              disabled={ferme}
              title={ferme ? motif : undefined}
              onClick={() => onChoisir(m)}
              className={`py-3 px-4 rounded-lg font-medium text-sm border-2 transition-colors ${
                ferme
                  ? 'border-neutral-200 bg-neutral-50 text-neutral-400 cursor-not-allowed'
                  : mode === m ? 'border-primary-500 bg-primary-50 text-primary-700' : 'border-neutral-200 hover:border-primary-300 text-neutral-700'
              }`}
            >
              {LIBELLES_MODE_PAIEMENT[m]}
            </button>
          );
        })}
      </div>
      {motif && <p data-testid="credit-ferme" className="mt-2 text-xs text-neutral-500">{motif}</p>}
    </div>
  );
}
