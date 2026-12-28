import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bancEssai, type BancEssai } from './bancEssai';
import { EmployesRepository, type ContexteEmploye } from './EmployesRepository';

/**
 * Pointages, avances et paies.
 *
 * Trois choses se jouent ici, et aucune ne se rattrape ensuite :
 *
 *   * **un pointage par employé et par jour** — un doublon fait compter deux
 *     fois la même journée, donc fausse le salaire du mois entier ;
 *   * **une avance déduite une seule fois** — oubliée, elle est payée deux
 *     fois ; comptée deux fois, l'employé est payé en moins ;
 *   * **une paie réglée une seule fois** — c'est le plus gros décaissement du
 *     mois, et rien dans l'application ne viendra signaler un double paiement.
 *
 * `pointerTous` et `payerTout` sont les deux méthodes groupées : elles
 * répètent la méthode unitaire, et c'est leur **comportement en cas d'échec
 * au milieu du lot** qu'il faut connaître, parce qu'il n'est pas le même que
 * celui d'une écriture unique.
 */

const FILIALE = 'filiale-1';
const CAISSE = 'caisse-1';
const CTX: ContexteEmploye = { filialeId: FILIALE, utilisateurId: 'utilisateur-1' };

/** Un mensuel à 130 000 : une journée d'absence vaut 5 000 (130 000 / 26). */
const MENSUEL = 'employe-mensuel';
/** Un journalier à 6 000 la journée : il n'est payé que ce qu'il a travaillé. */
const JOURNALIER = 'employe-journalier';
const PARTI = 'employe-parti';

interface LignePaie {
  id: string;
  employe_id: string | null;
  periode: string | null;
  salaire_base: number | null;
  jours_presents: number | null;
  jours_absents: number | null;
  jours_justifies: number | null;
  retenue_absences: number | null;
  primes: number | null;
  retenues: number | null;
  avances: number | null;
  brut: number | null;
  net_a_payer: number | null;
  statut: string | null;
  caisse_id: string | null;
  mode_paiement: string | null;
  reference: string | null;
  date_paiement: string | null;
}

describe('EmployesRepository', () => {
  let banc: BancEssai;
  let depot: EmployesRepository;

  const solde = () =>
    banc.ligne<{ solde_actuel: number | null }>('SELECT solde_actuel FROM caisses WHERE id = ?', [CAISSE])?.solde_actuel;

  const paie = (employeId: string, periode = '2026-12') =>
    banc.ligne<LignePaie>('SELECT * FROM paies WHERE employe_id = ? AND periode = ?', [employeId, periode]);

  beforeEach(() => {
    banc = bancEssai();
    banc.semer('caisses', [
      { id: CAISSE, code: 'PRN', nom: 'Caisse principale', filiale_id: FILIALE, solde_actuel: 2000000, est_active: 1 },
    ]);
    banc.semer('employes', [
      { id: MENSUEL, matricule: 'EMP-001', nom: 'Koné', prenom: 'Awa', type_contrat: 'CDI', salaire_base: 130000, est_actif: 1, filiale_id: FILIALE },
      { id: JOURNALIER, matricule: 'EMP-002', nom: 'Traoré', prenom: 'Ibrahim', type_contrat: 'JOURNALIER', salaire_base: 6000, est_actif: 1, filiale_id: FILIALE },
      { id: PARTI, matricule: 'EMP-003', nom: 'Diallo', prenom: 'Fatou', type_contrat: 'CDI', salaire_base: 100000, est_actif: 0, filiale_id: FILIALE },
    ]);
    depot = new EmployesRepository(banc.db);
  });

  afterEach(() => banc.fermer());

  describe('pointage', () => {
    it('remplace le pointage du jour au lieu d’en ajouter un second', async () => {
      await depot.pointer(CTX, { employe_id: MENSUEL, date_pointage: '2026-12-10', statut: 'ABSENT', commentaire: '' });
      await depot.pointer(CTX, { employe_id: MENSUEL, date_pointage: '2026-12-10', statut: 'PRESENT', commentaire: 'arrivé en retard' });

      // Deux lignes pour un même jour feraient compter la journée deux fois :
      // le salaire du mois en sortirait faux, sans que rien ne l'annonce.
      expect(banc.compter('pointages', 'employe_id = ? AND date_pointage = ?', [MENSUEL, '2026-12-10'])).toBe(1);
      const p = banc.ligne<{ statut: string; commentaire: string | null }>(
        'SELECT * FROM pointages WHERE employe_id = ?',
        [MENSUEL],
      )!;
      expect(p.statut).toBe('PRESENT');
      expect(p.commentaire).toBe('arrivé en retard');
    });

    it('distingue bien deux jours du même employé', async () => {
      await depot.pointer(CTX, { employe_id: MENSUEL, date_pointage: '2026-12-10', statut: 'PRESENT', commentaire: '' });
      await depot.pointer(CTX, { employe_id: MENSUEL, date_pointage: '2026-12-11', statut: 'ABSENT', commentaire: '' });

      expect(banc.compter('pointages', 'employe_id = ?', [MENSUEL])).toBe(2);
    });

    it('pointe tout le monde d’un geste, et reste rejouable', async () => {
      await depot.pointerTous(CTX, [MENSUEL, JOURNALIER], '2026-12-10', 'PRESENT');
      expect(banc.compter('pointages', 'date_pointage = ?', ['2026-12-10'])).toBe(2);

      // « Tous présents » cliqué deux fois — cela arrive — ne doit pas doubler
      // la journée : `pointerTous` repasse par `pointer`, qui remplace.
      await depot.pointerTous(CTX, [MENSUEL, JOURNALIER], '2026-12-10', 'ABSENT');
      expect(banc.compter('pointages', 'date_pointage = ?', ['2026-12-10'])).toBe(2);
      expect(banc.lignes<{ statut: string }>('SELECT statut FROM pointages').every((p) => p.statut === 'ABSENT')).toBe(true);
    });

    it('ne fait rien sur une liste vide', async () => {
      await expect(depot.pointerTous(CTX, [], '2026-12-10', 'PRESENT')).resolves.toBeUndefined();
      expect(banc.compter('pointages')).toBe(0);
    });

    it('rattache le pointage à la filiale et à celui qui l’a saisi', async () => {
      await depot.pointerTous(CTX, [MENSUEL], '2026-12-10', 'JUSTIFIE');

      const p = banc.ligne<{ filiale_id: string; utilisateur_id: string }>('SELECT * FROM pointages')!;
      expect(p.filiale_id).toBe(FILIALE);
      expect(p.utilisateur_id).toBe('utilisateur-1');
    });
  });

  describe('avance sur salaire', () => {
    const avance = { employe_id: MENSUEL, periode: '2026-12', montant: 30000, caisse_id: CAISSE, notes: '' };

    it('sort l’argent de la caisse et garde la pièce', async () => {
      const numero = await depot.enregistrerAvance(CTX, avance);

      expect(numero).toMatch(/^AVS-/);
      const a = banc.ligne<{ numero: string; montant: number; periode: string; employe_id: string }>(
        'SELECT * FROM avances_salaire',
      )!;
      expect(a.numero).toBe(numero);
      expect(a.montant).toBe(30000);
      expect(a.periode).toBe('2026-12');

      const m = banc.ligne<{ type: string; categorie: string; montant: number; description: string; reference: string }>(
        'SELECT * FROM mouvements_tresorerie',
      )!;
      expect(m.type).toBe('DEPENSE');
      expect(m.categorie).toBe('AVANCE_SALAIRE');
      expect(m.montant).toBe(30000);
      // La description nomme l'employé : le journal de caisse doit se lire seul.
      expect(m.description).toBe('Avance sur salaire Awa Koné (2026-12)');
      expect(m.reference).toBe(numero);
      // Une avance est toujours de l'espèce qui sort : la caisse bouge.
      expect(solde()).toBe(1970000);
    });

    it('retranche aussitôt l’avance d’une paie déjà calculée', async () => {
      banc.semer('paies', [
        { id: 'paie-1', employe_id: MENSUEL, filiale_id: FILIALE, periode: '2026-12', salaire_base: 130000,
          jours_presents: 26, jours_absents: 0, jours_justifies: 0, retenue_absences: 0, primes: 0, retenues: 0,
          avances: 0, brut: 130000, net_a_payer: 130000, statut: 'CALCULEE' },
      ]);

      await depot.enregistrerAvance(CTX, avance);

      // Sans ce recalcul, l'employé toucherait son mois entier **plus**
      // l'avance : la maison paierait 160 000 pour un salaire de 130 000.
      const p = paie(MENSUEL)!;
      expect(p.avances).toBe(30000);
      expect(p.net_a_payer).toBe(100000);
    });

    it('ne touche pas à une paie déjà payée', async () => {
      banc.semer('paies', [
        { id: 'paie-1', employe_id: MENSUEL, filiale_id: FILIALE, periode: '2026-12', salaire_base: 130000,
          jours_presents: 26, jours_absents: 0, jours_justifies: 0, retenue_absences: 0, primes: 0, retenues: 0,
          avances: 0, brut: 130000, net_a_payer: 130000, statut: 'PAYEE' },
      ]);

      await depot.enregistrerAvance(CTX, avance);

      // Le net d'une paie réglée ne se réécrit pas : il dit ce qui a été remis.
      const p = paie(MENSUEL)!;
      expect(p.net_a_payer).toBe(130000);
      expect(p.avances).toBe(0);
    });

    it('n’écrit ni pièce ni mouvement si l’employé est introuvable', async () => {
      await expect(depot.enregistrerAvance(CTX, { ...avance, employe_id: 'inconnu' })).rejects.toThrow('Result set is empty');

      expect(banc.compter('avances_salaire')).toBe(0);
      expect(banc.compter('mouvements_tresorerie')).toBe(0);
      expect(solde()).toBe(2000000);
    });
  });

  describe('génération des paies', () => {
    beforeEach(() => {
      // Décembre : le mensuel a deux absences, le journalier a travaillé 18 jours.
      const pointages = [
        ...Array.from({ length: 22 }, (_, i) => ({ employe: MENSUEL, jour: i + 1, statut: 'PRESENT' })),
        { employe: MENSUEL, jour: 23, statut: 'ABSENT' },
        { employe: MENSUEL, jour: 24, statut: 'ABSENT' },
        { employe: MENSUEL, jour: 25, statut: 'JUSTIFIE' },
        ...Array.from({ length: 18 }, (_, i) => ({ employe: JOURNALIER, jour: i + 1, statut: 'PRESENT' })),
      ];
      banc.semer(
        'pointages',
        pointages.map((p, i) => ({
          id: `pointage-${i}`, employe_id: p.employe, filiale_id: FILIALE,
          date_pointage: `2026-12-${String(p.jour).padStart(2, '0')}`, statut: p.statut,
        })),
      );
    });

    it('compte les jours du mois et calcule chaque contrat selon sa règle', async () => {
      const bilan = await depot.genererPaies(CTX, '2026-12');

      expect(bilan).toEqual({ creees: 2, misesAJour: 0 });

      const mensuel = paie(MENSUEL)!;
      expect(mensuel.jours_presents).toBe(22);
      expect(mensuel.jours_absents).toBe(2);
      expect(mensuel.jours_justifies).toBe(1);
      // Mensuel : 130 000 − 2 × (130 000 / 26) = 130 000 − 10 000.
      expect(mensuel.retenue_absences).toBe(10000);
      expect(mensuel.brut).toBe(120000);
      expect(mensuel.net_a_payer).toBe(120000);
      expect(mensuel.statut).toBe('CALCULEE');

      const journalier = paie(JOURNALIER)!;
      // Journalier : 6 000 × 18 jours travaillés, l'absence ne se retient pas.
      expect(journalier.brut).toBe(108000);
      expect(journalier.retenue_absences).toBe(0);
    });

    it('laisse de côté les employés qui ne sont plus là', async () => {
      await depot.genererPaies(CTX, '2026-12');
      expect(paie(PARTI)).toBeUndefined();
    });

    it('ne compte que les pointages du mois demandé', async () => {
      banc.semer('pointages', [
        { id: 'pointage-novembre', employe_id: MENSUEL, filiale_id: FILIALE, date_pointage: '2026-11-15', statut: 'ABSENT' },
      ]);

      await depot.genererPaies(CTX, '2026-12');
      // Une absence de novembre retenue sur décembre serait une retenue de trop.
      expect(paie(MENSUEL)!.jours_absents).toBe(2);
    });

    it('déduit les avances de la période', async () => {
      banc.semer('avances_salaire', [
        { id: 'a1', numero: 'AVS-1', employe_id: MENSUEL, filiale_id: FILIALE, periode: '2026-12', montant: 20000, caisse_id: CAISSE },
        { id: 'a2', numero: 'AVS-2', employe_id: MENSUEL, filiale_id: FILIALE, periode: '2026-12', montant: 5000, caisse_id: CAISSE },
        { id: 'a3', numero: 'AVS-3', employe_id: MENSUEL, filiale_id: FILIALE, periode: '2026-11', montant: 90000, caisse_id: CAISSE },
      ]);

      await depot.genererPaies(CTX, '2026-12');

      const p = paie(MENSUEL)!;
      // Les deux avances de décembre s'additionnent ; celle de novembre a déjà
      // été retenue sur novembre et ne doit pas l'être une seconde fois.
      expect(p.avances).toBe(25000);
      expect(p.net_a_payer).toBe(95000);
    });

    it('relancée, met à jour les paies calculées en gardant primes et retenues saisies', async () => {
      await depot.genererPaies(CTX, '2026-12');
      const avant = paie(MENSUEL)!;
      await depot.ajusterPaie(avant.id, { primes: 15000, retenues: 3000, notes: 'prime de fin d’année' });

      const bilan = await depot.genererPaies(CTX, '2026-12');

      expect(bilan).toEqual({ creees: 0, misesAJour: 2 });
      const apres = paie(MENSUEL)!;
      // Une relance du calcul ne doit pas effacer ce qu'un humain a saisi.
      expect(apres.primes).toBe(15000);
      expect(apres.retenues).toBe(3000);
      expect(apres.net_a_payer).toBe(132000);
      expect(banc.compter('paies', 'employe_id = ?', [MENSUEL])).toBe(1);
    });

    it('ne retouche jamais une paie déjà payée', async () => {
      await depot.genererPaies(CTX, '2026-12');
      const p = paie(MENSUEL)!;
      await depot.payer(CTX, p.id, { caisse_id: CAISSE, mode_paiement: 'ESPECES', reference: '' });

      const bilan = await depot.genererPaies(CTX, '2026-12');

      // Une paie réglée est un fait, pas un calcul : la relance la saute.
      expect(bilan).toEqual({ creees: 0, misesAJour: 1 });
      expect(paie(MENSUEL)!.net_a_payer).toBe(120000);
    });

    it('refuse d’ajuster une paie déjà payée', async () => {
      await depot.genererPaies(CTX, '2026-12');
      const p = paie(MENSUEL)!;
      await depot.payer(CTX, p.id, { caisse_id: CAISSE, mode_paiement: 'ESPECES', reference: '' });

      await expect(depot.ajusterPaie(p.id, { primes: 50000, retenues: 0, notes: '' })).rejects.toThrow(
        'Cette paie est déjà payée',
      );
      expect(paie(MENSUEL)!.primes).toBe(0);
    });
  });

  describe('paiement des paies', () => {
    const paiement = { caisse_id: CAISSE, mode_paiement: 'ESPECES' as const, reference: '' };

    /** Une paie prête à être réglée, du net voulu. */
    function paiePrete(id: string, employeId: string, net: number, statut = 'CALCULEE', periode = '2026-12') {
      banc.semer('paies', [
        { id, employe_id: employeId, filiale_id: FILIALE, periode, salaire_base: 130000, jours_presents: 26,
          jours_absents: 0, jours_justifies: 0, retenue_absences: 0, primes: 0, retenues: 0, avances: 0,
          brut: net, net_a_payer: net, statut },
      ]);
    }

    it('sort le net de la caisse et marque la paie réglée', async () => {
      paiePrete('paie-1', MENSUEL, 120000);

      await depot.payer(CTX, 'paie-1', { ...paiement, reference: 'ESP-DEC' });

      const p = paie(MENSUEL)!;
      expect(p.statut).toBe('PAYEE');
      expect(p.caisse_id).toBe(CAISSE);
      expect(p.mode_paiement).toBe('ESPECES');
      expect(p.reference).toBe('ESP-DEC');
      expect(p.date_paiement).toMatch(/^\d{4}-\d{2}-\d{2}T/);

      const m = banc.ligne<{ categorie: string; type: string; montant: number; description: string; reference: string }>(
        'SELECT * FROM mouvements_tresorerie',
      )!;
      expect(m.categorie).toBe('SALAIRE');
      expect(m.type).toBe('DEPENSE');
      expect(m.montant).toBe(120000);
      expect(m.description).toBe('Salaire Awa Koné — 2026-12');
      expect(m.reference).toBe('ESP-DEC');
      expect(solde()).toBe(1880000);
    });

    it('nomme la période en référence quand aucune n’est donnée', async () => {
      paiePrete('paie-1', MENSUEL, 120000);
      await depot.payer(CTX, 'paie-1', paiement);

      expect(banc.ligne<{ reference: string }>('SELECT reference FROM mouvements_tresorerie')?.reference).toBe('PAIE-2026-12');
    });

    it('refuse de payer deux fois', async () => {
      paiePrete('paie-1', MENSUEL, 120000);
      await depot.payer(CTX, 'paie-1', paiement);

      await expect(depot.payer(CTX, 'paie-1', paiement)).rejects.toThrow('Cette paie est déjà payée');
      // Le double décaissement est le risque principal du module : la caisse ne
      // doit avoir été touchée qu'une fois.
      expect(banc.compter('mouvements_tresorerie')).toBe(1);
      expect(solde()).toBe(1880000);
    });

    it('marque réglée sans toucher la caisse quand il n’y a rien à verser', async () => {
      // Net à zéro : les avances ont absorbé tout le salaire. Il faut quand
      // même clore la paie, sinon elle revient chaque mois dans « à payer ».
      paiePrete('paie-1', MENSUEL, 0);

      await depot.payer(CTX, 'paie-1', paiement);

      expect(paie(MENSUEL)!.statut).toBe('PAYEE');
      expect(banc.compter('mouvements_tresorerie')).toBe(0);
      expect(solde()).toBe(2000000);
    });

    it('écrit au journal sans projeter le solde hors espèces', async () => {
      // **Écart connu**, figé ici tel quel : le serveur bougera le solde pour
      // cette ligne (elle porte une caisse), pas le poste. Le solde affiché
      // saute donc au retour de la synchronisation. Voir le cartouche de
      // `journaliserCaisse` ; le jour où l'écart se corrige, ce test tombe —
      // c'est le but.
      paiePrete('paie-1', MENSUEL, 120000);

      await depot.payer(CTX, 'paie-1', { caisse_id: CAISSE, mode_paiement: 'VIREMENT', reference: '' });

      expect(banc.compter('mouvements_tresorerie')).toBe(1);
      expect(solde()).toBe(2000000);
    });

    it('paie tout le lot de la période et rend le compte', async () => {
      paiePrete('paie-1', MENSUEL, 120000);
      paiePrete('paie-2', JOURNALIER, 108000);
      paiePrete('paie-3', PARTI, 50000, 'PAYEE');
      paiePrete('paie-4', MENSUEL, 130000, 'CALCULEE', '2026-11');

      const combien = await depot.payerTout(CTX, '2026-12', paiement);

      expect(combien).toBe(2);
      expect(solde()).toBe(2000000 - 228000);
      // Ni la paie déjà réglée, ni celle d'un autre mois.
      expect(paie(MENSUEL, '2026-11')!.statut).toBe('CALCULEE');
      expect(banc.compter('mouvements_tresorerie')).toBe(2);
    });

    it('ne rend rien à payer quand le lot est vide', async () => {
      await expect(depot.payerTout(CTX, '2026-12', paiement)).resolves.toBe(0);
      expect(banc.compter('mouvements_tresorerie')).toBe(0);
    });

    it('laisse réglé ce qui l’était déjà si une paie du lot échoue', async () => {
      // Une transaction **par paie**, et non une pour le lot : c'est délibéré —
      // un lot de trente paies dans une seule transaction tiendrait la base
      // verrouillée. La conséquence doit être connue : un échec au milieu
      // laisse les précédentes payées, et il faut relancer pour la suite.
      paiePrete('paie-1', MENSUEL, 120000);
      paiePrete('paie-2', 'employe-efface', 90000);
      paiePrete('paie-3', JOURNALIER, 108000);

      await expect(depot.payerTout(CTX, '2026-12', paiement)).rejects.toThrow('Result set is empty');

      expect(paie(MENSUEL)!.statut).toBe('PAYEE');
      // Celle qui a échoué n'a rien laissé derrière elle…
      expect(banc.ligne<LignePaie>('SELECT * FROM paies WHERE id = ?', ['paie-2'])!.statut).toBe('CALCULEE');
      // …et celle d'après n'a pas été tentée : une relance s'en chargera.
      expect(paie(JOURNALIER)!.statut).toBe('CALCULEE');
      expect(solde()).toBe(1880000);
    });
  });
});
