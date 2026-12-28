import { useState } from 'react';
import { formaterQuantite, lireQuantite } from '../../../core/ventes';

interface Props {
  valeur: number;
  onChange: (quantite: number) => void;
  className?: string;
  'aria-label'?: string;
  'data-testid'?: string;
}

/**
 * Quantité d'une ligne du ticket.
 *
 * Le champ garde ce que le caissier tape tant qu'il a la main : effacer « 1 »
 * pour écrire « 3 » laisse un champ vide, pas un « 0 » qu'il faudrait encore
 * effacer, et « 1, » attend sa décimale. Le ticket suit à chaque frappe
 * lisible ; un champ vide vaut zéro, et la ligne reste — seule la corbeille la
 * retire. C'est un `text`, comme `ChampMontant` : un `number` natif réécrit la
 * frappe à sa façon et sort ses petites flèches, déjà doublées ici par − et +.
 */
export default function ChampQuantite({ valeur, onChange, className = '', ...reste }: Props) {
  /** La frappe en cours ; `null` hors saisie, où le champ montre la quantité du ticket. */
  const [frappe, setFrappe] = useState<string | null>(null);

  return (
    <input
      {...reste}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={frappe ?? formaterQuantite(valeur)}
      className={className}
      onFocus={(e) => { setFrappe(formaterQuantite(valeur)); e.target.select(); }}
      onChange={(e) => {
        setFrappe(e.target.value);
        const quantite = lireQuantite(e.target.value);
        if (quantite !== null) onChange(quantite);
      }}
      onBlur={() => setFrappe(null)}
    />
  );
}
