import { beforeEach, describe, expect, it, vi } from 'vitest';

function fauxStockage(): Storage {
  const valeurs = new Map<string, string>();
  return {
    getItem: (k: string) => valeurs.get(k) ?? null,
    setItem: (k: string, v: string) => void valeurs.set(k, v),
    removeItem: (k: string) => void valeurs.delete(k),
    clear: () => valeurs.clear(),
    key: () => null,
    get length() {
      return valeurs.size;
    },
  } as Storage;
}

/** Le magasin tel qu'il se charge au démarrage de l'application. */
async function demarrer() {
  vi.resetModules();
  return import('./poste.store');
}

const identite = JSON.stringify({ code: 'K7Q', sequences: { VNT: 74 } });
const anciensReglages = JSON.stringify({ state: { parFiliale: { f1: { caisseId: 'c1', depotId: 'd1' } }, format: 'A4' }, version: 0 });

describe('réglages du poste', () => {
  beforeEach(() => {
    (globalThis as { localStorage?: Storage }).localStorage = fauxStockage();
  });

  it('ne touchent plus l’identité du poste, rangée à côté', async () => {
    localStorage.setItem('quinca-poste', identite);
    const { usePosteStore, CLE_REGLAGES_POSTE } = await demarrer();
    usePosteStore.getState().definir('f1', { caisseId: 'c1', depotId: 'd2' });
    usePosteStore.getState().definirFormat('A4');
    expect(localStorage.getItem('quinca-poste')).toBe(identite);
    expect(JSON.parse(localStorage.getItem(CLE_REGLAGES_POSTE)!).state.parFiliale.f1.depotId).toBe('d2');
  });

  it('reprennent ceux laissés sous l’ancienne clé, et les recopient aussitôt', async () => {
    localStorage.setItem('quinca-poste', anciensReglages);
    const { usePosteStore, CLE_REGLAGES_POSTE } = await demarrer();
    expect(usePosteStore.getState().parFiliale.f1).toEqual({ caisseId: 'c1', depotId: 'd1' });
    expect(usePosteStore.getState().format).toBe('A4');
    // L'identité du poste réécrira l'ancienne clé : les réglages n'en dépendent plus.
    localStorage.setItem('quinca-poste', identite);
    expect(localStorage.getItem(CLE_REGLAGES_POSTE)).toBe(anciensReglages);
  });

  it('ignorent une identité trouvée sous l’ancienne clé', async () => {
    localStorage.setItem('quinca-poste', identite);
    const { usePosteStore } = await demarrer();
    expect(usePosteStore.getState().parFiliale).toEqual({});
    expect(usePosteStore.getState().format).toBe('TICKET');
  });
});
