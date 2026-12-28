import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MOTIF_CODE_ETABLISSEMENT, demandeCreationEtablissement, etablissementFormSchema, maisonMereExistante,
  messageRefusCreationEtablissement, motifDoublonEtablissement, proposerCodeEtablissement,
} from './creationEtablissement';
import type { Etablissement } from './etablissements';

const MM: Etablissement = { id: 'mm', code: 'MM', nom: 'Siège Adjamé', type: 'MAISON_MERE', est_actif: true };
const ABJ: Etablissement = { id: 'abj', code: 'ABJ', nom: 'Filiale Abidjan', type: 'FILIALE', est_actif: true };
const EXISTANTS = [MM, ABJ];

const valide = {
  type: 'FILIALE' as const, nom: 'Filiale Yamoussoukro', code: 'YAM',
  ville: 'Yamoussoukro', adresse: '', telephone: '', responsable: '',
};

describe('proposerCodeEtablissement', () => {
  it('trois lettres du mot qui nomme le lieu, en capitales et sans accent', () => {
    expect(proposerCodeEtablissement('Filiale Yamoussoukro', [])).toBe('YAM');
    expect(proposerCodeEtablissement('Siège Adjamé', [])).toBe('ADJ');
    expect(proposerCodeEtablissement('Filiale de Bouaké', [])).toBe('BOU');
    expect(proposerCodeEtablissement('  filiale   San-Pedro ', [])).toBe('SAN');
  });

  it('un nom sans mot parlant se réduit à ses initiales', () => {
    expect(proposerCodeEtablissement('Maison mère', [])).toBe('MM');
    expect(proposerCodeEtablissement('Filiale 2', [])).toBe('F2');
  });

  it('un code déjà pris reçoit un chiffre, quelle que soit sa casse', () => {
    expect(proposerCodeEtablissement('Filiale Abidjan Plateau', ['abi'])).toBe('ABI2');
    expect(proposerCodeEtablissement('Filiale Abidjan Plateau', ['ABI', 'ABI2'])).toBe('ABI3');
  });

  it('rien à proposer : rien', () => {
    expect(proposerCodeEtablissement('', [])).toBe('');
    expect(proposerCodeEtablissement(' — ', [])).toBe('');
    const tous = ['YAM', ...Array.from({ length: 8 }, (_, i) => `YAM${i + 2}`)];
    expect(proposerCodeEtablissement('Yamoussoukro', tous)).toBe('');
  });

  it('ce qu’il propose passe toujours la règle du code', () => {
    for (const nom of ['Filiale Yamoussoukro', 'Maison mère', 'Filiale 2', 'Agence Daloa-Centre', 'Dépôt de Korhogo']) {
      const code = proposerCodeEtablissement(nom, []);
      expect(etablissementFormSchema.safeParse({ ...valide, code }).success, `${nom} → ${code}`).toBe(true);
    }
  });
});

describe('etablissementFormSchema', () => {
  it('accepte une filiale complète, et met le code en capitales', () => {
    const r = etablissementFormSchema.safeParse({ ...valide, code: ' yam ' });
    expect(r.success).toBe(true);
    expect(r.data?.code).toBe('YAM');
  });

  it('les coordonnées sont facultatives', () => {
    const r = etablissementFormSchema.safeParse({ type: 'MAISON_MERE', nom: 'Siège', code: 'SG' });
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({ ville: '', adresse: '', telephone: '', responsable: '' });
  });

  it('refuse un code trop court, trop long, accentué ou espacé', () => {
    for (const code of ['Y', 'YAMOUSS', 'YAMÉ', 'YA M', 'YA-M']) {
      const r = etablissementFormSchema.safeParse({ ...valide, code });
      expect(r.success, code).toBe(false);
      expect(r.error?.issues[0]?.message).toBe(MOTIF_CODE_ETABLISSEMENT);
    }
  });

  it('exige un nom, et un type connu', () => {
    expect(etablissementFormSchema.safeParse({ ...valide, nom: ' Y ' }).error?.issues[0]?.message).toBe('Nom obligatoire');
    expect(etablissementFormSchema.safeParse({ ...valide, type: 'SUCCURSALE' }).success).toBe(false);
  });
});

describe('motifDoublonEtablissement', () => {
  it('un code déjà pris, quelle que soit la casse', () => {
    expect(motifDoublonEtablissement({ code: 'abj', nom: 'Autre' }, EXISTANTS))
      .toEqual({ champ: 'code', message: 'Le code « ABJ » est déjà pris par « Filiale Abidjan ».' });
  });

  it('un nom déjà porté, aux majuscules et aux espaces près', () => {
    expect(motifDoublonEtablissement({ code: 'SIE', nom: '  siège ADJAMÉ ' }, EXISTANTS))
      .toEqual({ champ: 'nom', message: "Un établissement s'appelle déjà « Siège Adjamé »." });
  });

  it('le code se signale avant le nom', () => {
    expect(motifDoublonEtablissement({ code: 'MM', nom: 'Filiale Abidjan' }, EXISTANTS)?.champ).toBe('code');
  });

  it('rien de pris : rien à dire', () => {
    expect(motifDoublonEtablissement({ code: 'YAM', nom: 'Filiale Yamoussoukro' }, EXISTANTS)).toBeNull();
  });
});

describe('maisonMereExistante', () => {
  it('nomme la maison mère qui existe déjà', () => {
    expect(maisonMereExistante(EXISTANTS)).toBe('Siège Adjamé');
    expect(maisonMereExistante([ABJ])).toBeNull();
  });
});

describe('demandeCreationEtablissement', () => {
  it('nomme les arguments comme la fonction SQL ; un champ vide part vide', () => {
    expect(demandeCreationEtablissement(etablissementFormSchema.parse({ ...valide, telephone: ' 27 30 64 00 00 ' }))).toEqual({
      p_type: 'FILIALE', p_code: 'YAM', p_nom: 'Filiale Yamoussoukro', p_ville: 'Yamoussoukro',
      p_adresse: null, p_telephone: '27 30 64 00 00', p_responsable: null,
    });
  });
});

describe('messageRefusCreationEtablissement', () => {
  it('le refus du serveur est déjà en français : il passe tel quel', () => {
    expect(messageRefusCreationEtablissement({ code: 'P0001', message: 'Le code « YAM » est déjà pris par « Filiale Yamoussoukro ».' }))
      .toBe('Le code « YAM » est déjà pris par « Filiale Yamoussoukro ».');
  });

  it('une fonction absente dit quelle migration appliquer', () => {
    expect(messageRefusCreationEtablissement({ code: 'PGRST202', message: 'Could not find the function' }))
      .toBe('La création d’établissement n’est pas encore installée sur le serveur : appliquez la migration 20261227100000 (Supabase → SQL Editor).');
  });

  it('un refus de droits le dit en clair', () => {
    expect(messageRefusCreationEtablissement({ code: '42501', message: 'permission denied' }))
      .toBe('Le serveur refuse : seul le superadministrateur crée des établissements.');
  });
});

/*
 * Le poste dit les refus avant l'envoi, dans les mots du serveur : une même
 * règle ne se lit pas en deux phrases selon l'endroit qui la rappelle.
 */
describe('les refus du poste sont ceux du serveur (migration 20261227100000)', () => {
  const migration = readFileSync(
    new URL('../../../../../supabase/migrations/20261227100000_creer_etablissement.sql', import.meta.url),
    'utf-8',
  );
  const enSql = (phrase: string) => phrase.replaceAll("'", "''");

  it('le code', () => {
    expect(migration).toContain(enSql(MOTIF_CODE_ETABLISSEMENT));
    expect(migration).toContain(enSql(motifDoublonEtablissement({ code: '%', nom: '' }, [{ code: '%', nom: '%' }])!.message));
  });

  it('le nom', () => {
    expect(migration).toContain(enSql(motifDoublonEtablissement({ code: 'X', nom: '%' }, [{ code: 'Y', nom: '%' }])!.message));
  });
});
