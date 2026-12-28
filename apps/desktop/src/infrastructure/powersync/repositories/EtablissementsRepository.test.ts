import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { etatFermetureFromRows, obstaclesFermeture, resteALaFermeture } from '../../../core/parametres';
import { bancEssai, type BancEssai } from './bancEssai';
import { BILAN_FERMETURE_QUERY, COMPTES_ACTIFS_ETABLISSEMENT_QUERY, parametresBilanFermeture } from './EtablissementsRepository';

/**
 * Le bilan de fermeture décide d'un bouton : tant qu'un compte actif ou un
 * transfert en route reste, on ne ferme pas. Un `WHERE` trop étroit laisserait
 * fermer un établissement qu'un transfert attend ; trop large, il bloquerait
 * pour le compte d'un autre. On l'exécute donc sur le vrai moteur, avec à côté
 * un second établissement qui ne doit jamais compter.
 */
const ICI = 'filiale-ici';
const AILLEURS = 'filiale-ailleurs';

describe('Bilan de fermeture d’un établissement', () => {
  let banc: BancEssai;

  const bilan = () => banc.ligne(BILAN_FERMETURE_QUERY, parametresBilanFermeture(ICI));
  const comptes = () => banc.lignes<{ prenom: string | null; nom: string | null }>(COMPTES_ACTIFS_ETABLISSEMENT_QUERY, [ICI]);

  beforeEach(() => {
    banc = bancEssai();
    banc.semer('filiales', [
      { id: ICI, code: 'ICI', nom: 'Filiale Ici', type: 'FILIALE', est_active: 1 },
      { id: AILLEURS, code: 'AIL', nom: 'Filiale Ailleurs', type: 'FILIALE', est_active: 1 },
    ]);
  });
  afterEach(() => banc.fermer());

  it('un établissement vide : rien ne reste, rien n’empêche', () => {
    const etat = etatFermetureFromRows(bilan(), comptes());
    expect(etat).toEqual({
      comptes_actifs: [], transferts_en_route: 0, articles_en_stock: 0, valeur_stock: 0,
      solde_caisses: 0, creances_clients: 0, dettes_fournisseurs: 0,
    });
    expect(obstaclesFermeture({ id: ICI, nom: 'Filiale Ici' }, etat, [{ id: ICI, est_actif: true }, { id: AILLEURS, est_actif: true }])).toEqual([]);
    expect(resteALaFermeture(etat)).toEqual([]);
  });

  it('compte ce qui est à lui, et rien de ce qui est ailleurs', () => {
    banc.semer('utilisateurs', [
      { id: 'u1', email: 'a@x.ci', nom: 'Ouattara', prenom: 'Fatou', profil: 'CAISSIER', filiale_id: ICI, est_actif: 1 },
      { id: 'u2', email: 'b@x.ci', nom: 'Bakayoko', prenom: null, profil: 'MAGASINIER', filiale_id: ICI, est_actif: 1 },
      { id: 'u3', email: 'c@x.ci', nom: 'Désactivé', prenom: 'Ancien', profil: 'CAISSIER', filiale_id: ICI, est_actif: 0 },
      { id: 'u4', email: 'd@x.ci', nom: 'Ailleurs', prenom: 'Awa', profil: 'CAISSIER', filiale_id: AILLEURS, est_actif: 1 },
      { id: 'u5', email: 'e@x.ci', nom: 'Directeur', prenom: 'Le', profil: 'DIRECTEUR', filiale_id: null, est_actif: 1 },
    ]);
    banc.semer('transferts_stock', [
      // Partie d'ici, attendue ailleurs : elle compte.
      { id: 't1', numero: 'TRS-1', filiale_source_id: ICI, filiale_destination_id: AILLEURS, statut: 'EN_TRANSIT' },
      // Partie d'ailleurs, attendue ici : elle compte aussi.
      { id: 't4', numero: 'TRS-4', filiale_source_id: AILLEURS, filiale_destination_id: ICI, statut: 'EN_TRANSIT' },
      // Reçue, annulée : soldées.
      { id: 't2', numero: 'TRS-2', filiale_source_id: ICI, filiale_destination_id: AILLEURS, statut: 'RECU' },
      { id: 't3', numero: 'TRS-3', filiale_source_id: AILLEURS, filiale_destination_id: ICI, statut: 'ANNULE' },
    ]);
    banc.semer('transferts_filiales', [
      // Des espèces envoyées ici, que personne n'a encore mises en caisse : elles comptent.
      { id: 'f1', numero: 'TRF-1', filiale_source_id: AILLEURS, filiale_destination_id: ICI, montant: 50000, statut: 'EN_TRANSIT' },
      { id: 'f2', numero: 'TRF-2', filiale_source_id: AILLEURS, filiale_destination_id: 'filiale-tierce', montant: 9000, statut: 'EN_TRANSIT' },
      // Déjà mises en caisse à l'arrivée : soldées.
      { id: 'f3', numero: 'TRF-3', filiale_source_id: ICI, filiale_destination_id: AILLEURS, montant: 1000, statut: 'RECU' },
    ]);
    banc.semer('stocks', [
      { id: 's1', article_id: 'a1', depot_id: 'd1', filiale_id: ICI, quantite: 10, cout_moyen: 4500 },
      { id: 's2', article_id: 'a1', depot_id: 'd2', filiale_id: ICI, quantite: 2, cout_moyen: 4500 },
      { id: 's3', article_id: 'a2', depot_id: 'd1', filiale_id: ICI, quantite: 3, cout_moyen: 25000 },
      { id: 's4', article_id: 'a3', depot_id: 'd1', filiale_id: ICI, quantite: 0, cout_moyen: 6000 },
      { id: 's5', article_id: 'a4', depot_id: 'd9', filiale_id: AILLEURS, quantite: 99, cout_moyen: 1000 },
    ]);
    banc.semer('caisses', [
      { id: 'c1', code: 'C01', nom: 'Principale', filiale_id: ICI, solde_actuel: 80000, est_active: 1 },
      { id: 'c2', code: 'C02', nom: 'Fermée', filiale_id: ICI, solde_actuel: 5000, est_active: 0 },
      { id: 'c9', code: 'C01', nom: 'Ailleurs', filiale_id: AILLEURS, solde_actuel: 777, est_active: 1 },
    ]);
    banc.semer('clients', [
      { id: 'k1', code: 'CL1', raison_sociale: 'Doit', filiale_id: ICI, solde_actuel: 40000, est_actif: 1 },
      { id: 'k2', code: 'CL2', raison_sociale: 'Avoir', filiale_id: ICI, solde_actuel: -2000, est_actif: 1 },
      { id: 'k3', code: 'CL3', raison_sociale: 'Ailleurs', filiale_id: AILLEURS, solde_actuel: 1000, est_actif: 1 },
    ]);
    banc.semer('fournisseurs', [
      { id: 'p1', code: 'FO1', raison_sociale: 'Dû', filiale_id: ICI, solde_actuel: 300000, est_actif: 0 },
    ]);

    const etat = etatFermetureFromRows(bilan(), comptes());
    expect(etat).toEqual({
      comptes_actifs: ['Bakayoko', 'Fatou Ouattara'],
      transferts_en_route: 3,
      articles_en_stock: 2,
      valeur_stock: 12 * 4500 + 3 * 25000,
      solde_caisses: 85000,
      creances_clients: 40000,
      dettes_fournisseurs: 300000,
    });
    expect(obstaclesFermeture({ id: ICI, nom: 'Filiale Ici' }, etat, [{ id: ICI, est_actif: true }, { id: AILLEURS, est_actif: true }])).toHaveLength(2);
  });
});
