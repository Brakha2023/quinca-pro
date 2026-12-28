import type { LockContext, Transaction } from '@powersync/web';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bancEssai, type BancEssai } from './bancEssai';
import { BaseRepository, type EcritureCaisse } from './BaseRepository';

/**
 * Le socle des dépôts : la mise à jour partielle et le journal de caisse.
 *
 * `journaliserCaisse` est le point d'écriture **unique** de l'argent : la
 * vente, la dépense, la trésorerie, le règlement client, le règlement
 * fournisseur et la paie y passent tous depuis la factorisation. Un défaut ici
 * n'est donc pas un défaut à un endroit, c'est le même six fois — et il porte
 * sur la table qui dit ce que la caisse détient. C'est la raison pour laquelle
 * ce fichier existe avant tous les autres.
 *
 * Ce qui est vérifié tient en une phrase : **la ligne du journal dit la vérité,
 * et le solde projeté dit la même chose que ce que Postgres calculera.**
 */

/**
 * Héritier minimal : le socle n'expose rien publiquement, et c'est bien ainsi.
 * Cette classe n'ajoute aucun comportement, elle ouvre seulement la porte —
 * tester le socle à travers un vrai dépôt mêlerait ses propres règles aux
 * siennes, et on ne saurait plus lequel des deux a échoué.
 */
class DepotEssai extends BaseRepository {
  ecrire(tx: Transaction, ecriture: EcritureCaisse): Promise<void> {
    return this.journaliserCaisse(tx, ecriture);
  }

  modifier(
    tx: Pick<LockContext, 'execute'>,
    table: string,
    id: string,
    valeurs: Record<string, string | number | null>,
  ): Promise<void> {
    return this.patch(tx, table, id, valeurs);
  }

  transaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.db.writeTransaction(fn);
  }
}

const CAISSE = 'caisse-1';
const FILIALE = 'filiale-1';
const UTILISATEUR = 'utilisateur-1';

/** Une écriture complète, dont chaque test ne change que ce qui l'intéresse. */
function ecriture(modifications: Partial<EcritureCaisse> = {}): EcritureCaisse {
  return {
    caisseId: CAISSE,
    sens: 'RECETTE',
    categorie: 'VENTE',
    montant: 25000,
    description: 'Vente comptoir',
    reference: 'VNT-AN8-000075',
    utilisateurId: UTILISATEUR,
    filialeId: FILIALE,
    ...modifications,
  };
}

interface LigneJournal {
  type: string | null;
  categorie: string | null;
  montant: number | null;
  description: string | null;
  reference: string | null;
  caisse_id: string | null;
  utilisateur_id: string | null;
  filiale_id: string | null;
  date_operation: string | null;
  created_at: string | null;
}

describe('BaseRepository', () => {
  let banc: BancEssai;
  let depot: DepotEssai;

  beforeEach(() => {
    banc = bancEssai();
    banc.semer('caisses', [
      { id: CAISSE, code: 'PRN', nom: 'Caisse principale', filiale_id: FILIALE, solde_actuel: 100000, est_active: 1 },
    ]);
    depot = new DepotEssai(banc.db);
  });

  afterEach(() => banc.fermer());

  describe('journaliserCaisse — la ligne du journal', () => {
    it('porte les onze colonnes, chacune à sa place', async () => {
      await depot.transaction((tx) => depot.ecrire(tx, ecriture()));

      const lignes = banc.lignes<LigneJournal>('SELECT * FROM mouvements_tresorerie');
      expect(lignes).toHaveLength(1);
      const l = lignes[0]!;
      // `sens` s'écrit dans `type` : c'est le seul endroit où les deux noms se
      // rencontrent, et les intervertir ne lèverait aucune erreur.
      expect(l.type).toBe('RECETTE');
      expect(l.categorie).toBe('VENTE');
      expect(l.montant).toBe(25000);
      expect(l.description).toBe('Vente comptoir');
      expect(l.reference).toBe('VNT-AN8-000075');
      expect(l.caisse_id).toBe(CAISSE);
      expect(l.utilisateur_id).toBe(UTILISATEUR);
      expect(l.filiale_id).toBe(FILIALE);
      // Même instant pour les deux dates : l'écriture est datée de sa création.
      expect(l.date_operation).toBe(l.created_at);
      expect(l.date_operation).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('accepte une description et une référence nulles sans les confondre avec du vide', async () => {
      await depot.transaction((tx) => depot.ecrire(tx, ecriture({ description: null, reference: null })));

      const l = banc.ligne<LigneJournal>('SELECT * FROM mouvements_tresorerie')!;
      expect(l.description).toBeNull();
      expect(l.reference).toBeNull();
    });

    it('donne un identifiant distinct à chaque écriture', async () => {
      await depot.transaction(async (tx) => {
        await depot.ecrire(tx, ecriture());
        await depot.ecrire(tx, ecriture());
      });

      const ids = banc.lignes<{ id: string }>('SELECT id FROM mouvements_tresorerie').map((l) => l.id);
      expect(new Set(ids).size).toBe(2);
    });
  });

  describe('journaliserCaisse — la projection du solde', () => {
    const solde = () =>
      banc.ligne<{ solde_actuel: number | null }>('SELECT solde_actuel FROM caisses WHERE id = ?', [CAISSE])
        ?.solde_actuel;

    it('ajoute une recette au solde', async () => {
      await depot.transaction((tx) => depot.ecrire(tx, ecriture({ sens: 'RECETTE', montant: 25000 })));
      expect(solde()).toBe(125000);
    });

    it('retire une dépense du solde', async () => {
      await depot.transaction((tx) => depot.ecrire(tx, ecriture({ sens: 'DEPENSE', montant: 30000 })));
      expect(solde()).toBe(70000);
    });

    it('cumule les écritures successives au lieu de les écraser', async () => {
      await depot.transaction(async (tx) => {
        await depot.ecrire(tx, ecriture({ sens: 'RECETTE', montant: 10000 }));
        await depot.ecrire(tx, ecriture({ sens: 'RECETTE', montant: 5000 }));
        await depot.ecrire(tx, ecriture({ sens: 'DEPENSE', montant: 2000 }));
      });
      expect(solde()).toBe(113000);
    });

    it('laisse une caisse descendre sous zéro', async () => {
      // Le socle n'arbitre pas : un découvert se refuse à la saisie, là où on
      // sait quoi dire à l'utilisateur. Ici, le refuser masquerait l'écriture.
      await depot.transaction((tx) => depot.ecrire(tx, ecriture({ sens: 'DEPENSE', montant: 150000 })));
      expect(solde()).toBe(-50000);
    });

    it('traite un solde nul en base comme un solde à zéro', async () => {
      banc.semer('caisses', [{ id: 'caisse-neuve', nom: 'Caisse neuve', filiale_id: FILIALE, solde_actuel: null }]);
      await depot.transaction((tx) => depot.ecrire(tx, ecriture({ caisseId: 'caisse-neuve', montant: 7000 })));

      const r = banc.ligne<{ solde_actuel: number | null }>('SELECT solde_actuel FROM caisses WHERE id = ?', [
        'caisse-neuve',
      ]);
      // Sans le `?? 0`, l'addition aurait donné `null` et le solde aurait disparu.
      expect(r?.solde_actuel).toBe(7000);
    });

    it('horodate la caisse touchée', async () => {
      banc.semer('caisses', [{ id: 'caisse-datee', nom: 'Datée', filiale_id: FILIALE, solde_actuel: 0, updated_at: '2020-01-01T00:00:00.000Z' }]);
      await depot.transaction((tx) => depot.ecrire(tx, ecriture({ caisseId: 'caisse-datee' })));

      const r = banc.ligne<{ updated_at: string }>('SELECT updated_at FROM caisses WHERE id = ?', ['caisse-datee']);
      expect(r?.updated_at).not.toBe('2020-01-01T00:00:00.000Z');
    });
  });

  describe('journaliserCaisse — quand le solde ne doit pas bouger', () => {
    it('écrit la ligne sans toucher au solde quand `sansProjection` est levé', async () => {
      // Écart connu et documenté : trois appelants sautent la projection hors
      // espèces, là où le serveur, lui, bougera le solde. Le test fige le
      // comportement tel qu'il est, pour que sa correction soit un choix visible.
      await depot.transaction((tx) => depot.ecrire(tx, ecriture({ sansProjection: true, montant: 40000 })));

      expect(banc.compter('mouvements_tresorerie')).toBe(1);
      expect(
        banc.ligne<{ solde_actuel: number }>('SELECT solde_actuel FROM caisses WHERE id = ?', [CAISSE])?.solde_actuel,
      ).toBe(100000);
    });

    it('écrit la ligne sans caisse quand aucune n’est donnée', async () => {
      await depot.transaction((tx) => depot.ecrire(tx, ecriture({ caisseId: null })));

      const l = banc.ligne<LigneJournal>('SELECT * FROM mouvements_tresorerie')!;
      expect(l.caisse_id).toBeNull();
      expect(l.montant).toBe(25000);
    });

    it('traite une caisse vide comme une absence de caisse, sans chercher à la lire', async () => {
      // La chaîne vide vient des appelants qui retombent sur `?? ''`. Sans le
      // test de vérité, `get` lèverait « Result set is empty » et l'écriture
      // entière serait perdue alors qu'elle est légitime.
      await expect(depot.transaction((tx) => depot.ecrire(tx, ecriture({ caisseId: '' })))).resolves.toBeUndefined();
      expect(banc.compter('mouvements_tresorerie')).toBe(1);
    });
  });

  describe('journaliserCaisse — ce qui protège la cohérence', () => {
    it('ne laisse rien derrière elle si la caisse nommée n’existe pas', async () => {
      // La ligne s'insère **avant** que le solde soit lu : hors transaction,
      // une caisse inconnue laisserait un mouvement orphelin dans le journal.
      // C'est l'annulation qui l'empêche — d'où la règle de la maison : toute
      // écriture d'argent passe par `writeTransaction`.
      await expect(
        depot.transaction((tx) => depot.ecrire(tx, ecriture({ caisseId: 'caisse-inconnue' }))),
      ).rejects.toThrow('Result set is empty');

      expect(banc.compter('mouvements_tresorerie')).toBe(0);
    });

    it('annule l’écriture et le solde si la suite de la transaction échoue', async () => {
      await expect(
        depot.transaction(async (tx) => {
          await depot.ecrire(tx, ecriture({ montant: 60000 }));
          throw new Error('la vente n’a pas pu être enregistrée');
        }),
      ).rejects.toThrow('la vente n’a pas pu être enregistrée');

      expect(banc.compter('mouvements_tresorerie')).toBe(0);
      expect(
        banc.ligne<{ solde_actuel: number }>('SELECT solde_actuel FROM caisses WHERE id = ?', [CAISSE])?.solde_actuel,
      ).toBe(100000);
    });
  });

  describe('patch', () => {
    it('ne touche qu’aux colonnes données', async () => {
      await depot.transaction((tx) => depot.modifier(tx, 'caisses', CAISSE, { nom: 'Caisse rebaptisée' }));

      const r = banc.ligne<{ nom: string; code: string; solde_actuel: number }>('SELECT * FROM caisses WHERE id = ?', [
        CAISSE,
      ])!;
      expect(r.nom).toBe('Caisse rebaptisée');
      expect(r.code).toBe('PRN');
      expect(r.solde_actuel).toBe(100000);
    });

    it('horodate systématiquement, sans qu’on le demande', async () => {
      await depot.transaction((tx) => depot.modifier(tx, 'caisses', CAISSE, { nom: 'Autre nom' }));
      expect(banc.ligne<{ updated_at: string | null }>('SELECT updated_at FROM caisses WHERE id = ?', [CAISSE])?.updated_at)
        .toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('écrit une valeur nulle quand on la demande, au lieu de l’ignorer', async () => {
      // Vider un champ est une intention : « plus de responsable sur cette
      // caisse ». Un `patch` qui sauterait les nuls ne pourrait jamais rien effacer.
      banc.semer('caisses', [{ id: 'c2', nom: 'Seconde', filiale_id: FILIALE, responsable: 'Awa', solde_actuel: 0 }]);
      await depot.transaction((tx) => depot.modifier(tx, 'caisses', 'c2', { responsable: null }));

      expect(banc.ligne<{ responsable: string | null }>('SELECT responsable FROM caisses WHERE id = ?', ['c2'])?.responsable).toBeNull();
    });

    it('ne touche pas aux autres lignes de la table', async () => {
      banc.semer('caisses', [{ id: 'c3', nom: 'Troisième', filiale_id: FILIALE, solde_actuel: 50000 }]);
      await depot.transaction((tx) => depot.modifier(tx, 'caisses', CAISSE, { solde_actuel: 1 }));

      expect(banc.ligne<{ solde_actuel: number }>('SELECT solde_actuel FROM caisses WHERE id = ?', ['c3'])?.solde_actuel).toBe(50000);
    });
  });
});
