import { describe, expect, it } from 'vitest';
import { ENTETE_EN_ATTENTE, imprimerQuandPret, type ZoneImpression } from './imprimer';

/** Une zone d'impression de test : une feuille dont l'en-tête arrive plus tard, et ses images. */
function zoneDeTest() {
  const etat = { enteteEnAttente: true, images: [] as Array<{ decode: () => Promise<void> }> };
  const zone: ZoneImpression = {
    querySelector: (selecteur) => (selecteur === ENTETE_EN_ATTENTE && etat.enteteEnAttente ? {} : null),
    querySelectorAll: () => etat.images,
  };
  return { etat, zone: () => zone };
}

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('imprimerQuandPret', () => {
  it('attend que la feuille ait lu son en-tête avant d’imprimer', async () => {
    const { etat, zone } = zoneDeTest();
    const moments: string[] = [];
    const impression = imprimerQuandPret({ zone, imprimer: () => moments.push(etat.enteteEnAttente ? 'trop tôt' : 'complète') });
    await attendre(60);
    expect(moments).toEqual([]);
    etat.enteteEnAttente = false;
    await impression;
    expect(moments).toEqual(['complète']);
  });

  it('attend que le logo soit décodé', async () => {
    const { etat, zone } = zoneDeTest();
    etat.enteteEnAttente = false;
    let decode = false;
    etat.images = [{ decode: () => attendre(40).then(() => { decode = true; }) }];
    let imprimeApresDecodage: boolean | null = null;
    await imprimerQuandPret({ zone, imprimer: () => { imprimeApresDecodage = decode; } });
    expect(imprimeApresDecodage).toBe(true);
  });

  it('imprime quand même passé le délai : un document incomplet vaut mieux que rien', async () => {
    const { etat, zone } = zoneDeTest();
    etat.images = [{ decode: () => new Promise(() => {}) }];
    let imprime = 0;
    await imprimerQuandPret({ zone, imprimer: () => { imprime += 1; }, delaiMax: 80 });
    expect(imprime).toBe(1);
  });

  it('une image illisible ne bloque pas l’impression', async () => {
    const { etat, zone } = zoneDeTest();
    etat.enteteEnAttente = false;
    etat.images = [{ decode: () => Promise.reject(new Error('image corrompue')) }];
    let imprime = 0;
    await imprimerQuandPret({ zone, imprimer: () => { imprime += 1; } });
    expect(imprime).toBe(1);
  });

  it('une feuille fermée avant d’être prête ne part pas : l’écran de l’application sortirait à sa place', async () => {
    const { etat, zone } = zoneDeTest();
    let ouverte = true;
    let imprime = 0;
    const impression = imprimerQuandPret({ zone: () => (ouverte ? zone() : null), imprimer: () => { imprime += 1; } });
    ouverte = false;
    etat.enteteEnAttente = false;
    await impression;
    expect(imprime).toBe(0);
  });

  it('deux demandes rapprochées ne font qu’une impression, celle de la plus récente', async () => {
    const { etat, zone } = zoneDeTest();
    const imprimees: string[] = [];
    const premiere = imprimerQuandPret({ zone, imprimer: () => imprimees.push('première') });
    const seconde = imprimerQuandPret({ zone, imprimer: () => imprimees.push('seconde') });
    etat.enteteEnAttente = false;
    await Promise.all([premiere, seconde]);
    expect(imprimees).toEqual(['seconde']);
    await imprimerQuandPret({ zone, imprimer: () => imprimees.push('suivante') });
    expect(imprimees).toEqual(['seconde', 'suivante']);
  });

  it('la demande qui suit une feuille fermée imprime la sienne', async () => {
    const { etat, zone } = zoneDeTest();
    etat.enteteEnAttente = false;
    let ouverte = false;
    let imprime = 0;
    const fermee = imprimerQuandPret({ zone: () => (ouverte ? zone() : null), imprimer: () => { imprime += 1; } });
    ouverte = true;
    const suivante = imprimerQuandPret({ zone, imprimer: () => { imprime += 1; } });
    await Promise.all([fermee, suivante]);
    expect(imprime).toBe(1);
  });
});
