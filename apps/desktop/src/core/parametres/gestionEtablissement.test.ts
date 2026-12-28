import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formaterFcfa } from '../commun/prix';
import type { Etablissement, FicheEtablissement } from './etablissements';
import { motifNomPris } from './creationEtablissement';
import {
  ETAT_FERMETURE_VIDE, codeConfirme, demandeModificationEtablissement, etatFermetureFromRows,
  messageRefusFermetureEtablissement, messageRefusModificationEtablissement, messageRefusReouvertureEtablissement,
  modificationEtablissementSchema, obstaclesFermeture, resteALaFermeture, valeursModification,
} from './gestionEtablissement';

const MM: Etablissement = { id: 'mm', code: 'MM', nom: 'Siège Adjamé', type: 'MAISON_MERE', est_actif: true };
const ABJ: Etablissement = { id: 'abj', code: 'ABJ', nom: 'Filiale Abidjan', type: 'FILIALE', est_actif: true };
const OLD: Etablissement = { id: 'old', code: 'OLD', nom: 'Ancien dépôt de Treichville', type: 'FILIALE', est_actif: false };
const TOUS = [MM, ABJ, OLD];

const FICHE_ABJ: FicheEtablissement = { ...ABJ, ville: 'Abidjan', adresse: null, telephone: '27 20 00 00 00', responsable: null };

describe('modificationEtablissementSchema', () => {
  it('les règles de la création ; le code se montre tel quel, il ne change pas', () => {
    const r = modificationEtablissementSchema.safeParse({ type: 'FILIALE', nom: '  Filiale Abidjan Plateau ', code: 'ABJ' });
    expect(r.success).toBe(true);
    expect(r.data).toEqual({ type: 'FILIALE', nom: 'Filiale Abidjan Plateau', code: 'ABJ', ville: '', adresse: '', telephone: '', responsable: '' });
  });

  it('un code d’avant la règle ne bloque pas la modification', () => {
    // Un établissement créé à la main dans le SQL Editor a pu recevoir un code
    // que l'écran n'accepterait plus : on modifie le reste sans buter dessus.
    expect(modificationEtablissementSchema.safeParse({ type: 'FILIALE', nom: 'Filiale Treichville', code: 'TREICH-2' }).success).toBe(true);
  });

  it('exige un nom, et un type connu', () => {
    expect(modificationEtablissementSchema.safeParse({ type: 'FILIALE', nom: 'A', code: 'ABJ' }).error?.issues[0]?.message).toBe('Nom obligatoire');
    expect(modificationEtablissementSchema.safeParse({ type: 'SUCCURSALE', nom: 'Autre', code: 'ABJ' }).success).toBe(false);
  });
});

describe('valeursModification', () => {
  it('reprend la fiche ; un champ vide s’ouvre vide', () => {
    expect(valeursModification(FICHE_ABJ)).toEqual({
      type: 'FILIALE', nom: 'Filiale Abidjan', code: 'ABJ', ville: 'Abidjan', adresse: '', telephone: '27 20 00 00 00', responsable: '',
    });
  });
});

describe('motifNomPris', () => {
  it('un nom porté par un autre, fermé compris, aux majuscules et aux espaces près', () => {
    expect(motifNomPris(' siège ADJAMÉ ', TOUS, 'abj')).toBe("Un établissement s'appelle déjà « Siège Adjamé ».");
    expect(motifNomPris('ancien dépôt de treichville', TOUS, 'abj')).toBe("Un établissement s'appelle déjà « Ancien dépôt de Treichville ».");
  });

  it('le sien ne se heurte pas à lui-même', () => {
    expect(motifNomPris('FILIALE ABIDJAN', TOUS, 'abj')).toBeNull();
    expect(motifNomPris('Filiale Abidjan Plateau', TOUS, 'abj')).toBeNull();
  });
});

describe('demandeModificationEtablissement', () => {
  it('nomme les arguments comme la fonction SQL ; un champ vide part vide, le code ne part pas', () => {
    const form = modificationEtablissementSchema.parse({ type: 'MAISON_MERE', nom: 'Siège', code: 'MM', ville: ' Abidjan ', telephone: ' ' });
    expect(demandeModificationEtablissement('abj', form)).toEqual({
      p_id: 'abj', p_type: 'MAISON_MERE', p_nom: 'Siège', p_ville: 'Abidjan',
      p_adresse: null, p_telephone: null, p_responsable: null,
    });
  });
});

describe('etatFermetureFromRows', () => {
  it('lit le bilan et nomme les comptes comme le serveur', () => {
    const etat = etatFermetureFromRows(
      { transferts_en_route: 2, articles_en_stock: 14, valeur_stock: 1250000.4, solde_caisses: 85000, creances_clients: 0, dettes_fournisseurs: null },
      [{ prenom: 'Fatou', nom: 'Ouattara' }, { prenom: null, nom: 'Bakayoko' }, { prenom: ' ', nom: 'Koné ' }],
    );
    expect(etat).toEqual({
      comptes_actifs: ['Fatou Ouattara', 'Bakayoko', 'Koné'], transferts_en_route: 2, articles_en_stock: 14,
      valeur_stock: 1250000.4, solde_caisses: 85000, creances_clients: 0, dettes_fournisseurs: 0,
    });
  });

  it('rien de lu : rien à dire', () => {
    expect(etatFermetureFromRows(null, [])).toEqual(ETAT_FERMETURE_VIDE);
  });
});

describe('obstaclesFermeture', () => {
  it('un établissement vide se ferme', () => {
    expect(obstaclesFermeture(ABJ, ETAT_FERMETURE_VIDE, TOUS)).toEqual([]);
  });

  it('des comptes actifs, nommés', () => {
    expect(obstaclesFermeture(ABJ, { ...ETAT_FERMETURE_VIDE, comptes_actifs: ['Fatou Ouattara', 'Issa Bakayoko'] }, TOUS)).toEqual([
      "2 compte(s) actif(s) travaillent encore à « Filiale Abidjan » (Fatou Ouattara, Issa Bakayoko) : rattachez-les à un autre établissement ou désactivez-les d'abord.",
    ]);
  });

  it('des transferts en route', () => {
    expect(obstaclesFermeture(ABJ, { ...ETAT_FERMETURE_VIDE, transferts_en_route: 1 }, TOUS)).toEqual([
      "1 transfert(s) sont en route depuis ou vers « Filiale Abidjan » : réceptionnez-les ou annulez-les d'abord.",
    ]);
  });

  it('le dernier établissement ouvert, quand les autres sont fermés', () => {
    expect(obstaclesFermeture(ABJ, ETAT_FERMETURE_VIDE, [ABJ, OLD])).toEqual([
      '« Filiale Abidjan » est le dernier établissement ouvert : il ne se ferme pas.',
    ]);
  });

  it('tous ensemble, dans l’ordre où le serveur les vérifie', () => {
    const obstacles = obstaclesFermeture(ABJ, { ...ETAT_FERMETURE_VIDE, comptes_actifs: ['Bakayoko'], transferts_en_route: 3 }, [ABJ]);
    expect(obstacles.map((o) => o.slice(0, 20))).toEqual(['« Filiale Abidjan » ', '1 compte(s) actif(s)', '3 transfert(s) sont ']);
  });
});

describe('resteALaFermeture', () => {
  it('dit ce qui quittera les postes, et seulement ce qui existe', () => {
    expect(resteALaFermeture({ ...ETAT_FERMETURE_VIDE, articles_en_stock: 14, valeur_stock: 1250000.4, solde_caisses: 85000, dettes_fournisseurs: 300000 })).toEqual([
      `14 article(s) en stock, pour ${formaterFcfa(1250000)} au coût moyen`,
      `${formaterFcfa(85000)} en caisse`,
      `${formaterFcfa(300000)} dus aux fournisseurs`,
    ]);
  });

  it('une caisse à découvert se dit aussi', () => {
    expect(resteALaFermeture({ ...ETAT_FERMETURE_VIDE, solde_caisses: -5000, creances_clients: 40000 })).toEqual(
      [`${formaterFcfa(-5000)} en caisse`, `${formaterFcfa(40000)} de créances clients`],
    );
  });

  it('rien ne reste : rien', () => {
    expect(resteALaFermeture(ETAT_FERMETURE_VIDE)).toEqual([]);
  });
});

describe('codeConfirme', () => {
  it('le code tapé, aux majuscules et aux espaces près', () => {
    expect(codeConfirme(' abj ', 'ABJ')).toBe(true);
    expect(codeConfirme('AB', 'ABJ')).toBe(false);
    expect(codeConfirme('', 'ABJ')).toBe(false);
  });
});

describe('les refus du serveur', () => {
  it('passent tels quels quand ils sont en français', () => {
    const refus = { code: 'P0001', message: "1 transfert(s) sont en route depuis ou vers « Filiale Abidjan » : réceptionnez-les ou annulez-les d'abord." };
    expect(messageRefusFermetureEtablissement(refus)).toBe(refus.message);
  });

  it('une fonction absente dit quelle migration appliquer', () => {
    const absente = { code: 'PGRST202', message: 'Could not find the function' };
    expect(messageRefusModificationEtablissement(absente))
      .toBe('La modification d’établissement n’est pas encore installée sur le serveur : appliquez la migration 20261227200000 (Supabase → SQL Editor).');
    expect(messageRefusFermetureEtablissement(absente)).toContain('La fermeture d’établissement n’est pas encore installée');
    expect(messageRefusReouvertureEtablissement(absente)).toContain('La réouverture d’établissement n’est pas encore installée');
  });

  it('un refus imprévu nomme le geste refusé', () => {
    expect(messageRefusFermetureEtablissement({ code: '23503', message: 'violates foreign key' }))
      .toBe('La fermeture d’établissement a été refusée par le serveur : violates foreign key');
  });

  it('un refus de droits le dit en clair', () => {
    const interdit = { code: '42501', message: 'permission denied' };
    expect(messageRefusModificationEtablissement(interdit)).toBe('Le serveur refuse : seul le superadministrateur modifie les établissements.');
    expect(messageRefusFermetureEtablissement(interdit)).toBe('Le serveur refuse : seul le superadministrateur ferme les établissements.');
    expect(messageRefusReouvertureEtablissement(interdit)).toBe('Le serveur refuse : seul le superadministrateur rouvre les établissements.');
  });
});

/*
 * Le poste dit les obstacles avant l'envoi, dans les mots du serveur : une
 * même règle ne se lit pas en deux phrases selon l'endroit qui la rappelle.
 */
describe('les refus du poste sont ceux du serveur (migration 20261227200000)', () => {
  const migration = readFileSync(
    new URL('../../../../../supabase/migrations/20261227200000_modifier_fermer_etablissement.sql', import.meta.url),
    'utf-8',
  );
  const enSql = (phrase: string) => phrase.replaceAll("'", "''");
  const autre: Etablissement = { ...ABJ, id: 'autre', est_actif: true };

  it('le nom', () => {
    expect(migration).toContain(enSql(motifNomPris('%', [{ id: 'x', nom: '%' }], 'y')!));
  });

  it('les obstacles à la fermeture', () => {
    const pourcent: Etablissement = { ...ABJ, nom: '%' };
    const [comptes, transferts] = obstaclesFermeture(pourcent, { ...ETAT_FERMETURE_VIDE, comptes_actifs: ['%'], transferts_en_route: 1 }, [pourcent, autre]);
    expect(migration).toContain(enSql(comptes!.replace('1 compte', '% compte')));
    expect(migration).toContain(enSql(transferts!.replace('1 transfert', '% transfert')));
    expect(migration).toContain(enSql(obstaclesFermeture(pourcent, ETAT_FERMETURE_VIDE, [pourcent])[0]!));
  });

  it('les droits', () => {
    for (const verbe of ['modifie', 'ferme', 'rouvre']) {
      expect(migration).toContain(`Seul le superadministrateur ${verbe} les établissements.`);
    }
  });
});
