import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { FormatImpression } from '../../core/ventes';

export interface ReglagesPoste {
  caisseId: string;
  depotId: string;
}

interface PosteState {
  /** Réglages par filiale (un directeur peut changer de filiale). */
  parFiliale: Record<string, ReglagesPoste>;
  /** Sortie papier par défaut de ce poste : l'imprimante est une propriété de la machine, pas de la filiale. */
  format: FormatImpression;
  definir: (filialeId: string, reglages: ReglagesPoste) => void;
  definirFormat: (format: FormatImpression) => void;
}

/** Clé des réglages du poste. */
export const CLE_REGLAGES_POSTE = 'quinca-reglages-poste';

/**
 * Clé où ces réglages étaient rangés jusqu'ici — celle de l'identité du poste
 * (`identitePoste`), son code et ses compteurs de numéros courts. Les deux
 * s'écrasaient : chaque vente effaçait la caisse et le dépôt du poste, et
 * chaque réglage effaçait le code et ses compteurs. Les réglages ont désormais
 * leur clé ; celle-ci n'est plus que relue, une fois, pour ne pas faire
 * reconfigurer un poste dont les réglages y sont encore.
 */
const CLE_PARTAGEE = 'quinca-poste';

const local = (): Storage | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** Des réglages laissés sous l'ancienne clé, au format du magasin (`{ state, version }`). */
function reglagesLaisses(magasin: Storage): string | null {
  const brut = magasin.getItem(CLE_PARTAGEE);
  if (!brut) return null;
  try {
    const valeur: unknown = JSON.parse(brut);
    return typeof valeur === 'object' && valeur !== null && 'state' in valeur ? brut : null;
  } catch {
    return null;
  }
}

const stockage: StateStorage = {
  getItem: (nom) => {
    const magasin = local();
    if (!magasin) return null;
    const propres = magasin.getItem(nom);
    if (propres !== null) return propres;
    // Reprise : recopiés aussitôt sous leur clé, avant que l'identité du poste
    // ne réécrive l'ancienne. L'ancienne n'est pas effacée : elle est à elle.
    const laisses = reglagesLaisses(magasin);
    if (laisses) magasin.setItem(nom, laisses);
    return laisses;
  },
  setItem: (nom, valeur) => local()?.setItem(nom, valeur),
  removeItem: (nom) => local()?.removeItem(nom),
};

/** Caisse et dépôt de vente de ce poste, persistés localement. */
export const usePosteStore = create<PosteState>()(
  persist(
    (set) => ({
      parFiliale: {},
      format: 'TICKET',
      definir: (filialeId, reglages) => set((s) => ({ parFiliale: { ...s.parFiliale, [filialeId]: reglages } })),
      definirFormat: (format) => set({ format }),
    }),
    { name: CLE_REGLAGES_POSTE, storage: createJSONStorage(() => stockage) },
  ),
);
