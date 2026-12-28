import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  compteFormSchema, demandeCreationCompte, messageRefusCreation, proposerMotDePasse, verifierForce,
} from './comptes';
import { DIRECTION } from './etablissements';

const valide = {
  prenom: 'Awa', nom: 'Koné', email: 'awa@cisse-freres.ci', mot_de_passe: 'Provisoire42',
  rattachement: 'abj', role_id: 'cai',
};

describe('verifierForce', () => {
  it('les règles que le serveur vérifie aussi (creer_compte)', () => {
    expect(verifierForce('court1')).toBe('Le mot de passe doit faire au moins 8 caractères.');
    expect(verifierForce('seulementdeslettres')).toBe('Le mot de passe doit mêler des lettres et des chiffres.');
    expect(verifierForce('12345678')).toBe('Le mot de passe doit mêler des lettres et des chiffres.');
    expect(verifierForce('Provisoire42')).toBeNull();
  });

  it('le serveur refuse dans les mêmes mots (migration 20261227000000)', () => {
    const migration = readFileSync(
      new URL('../../../../../supabase/migrations/20261227000000_comptes_roles_etablissement.sql', import.meta.url),
      'utf-8',
    );
    expect(migration).toContain(verifierForce('court1'));
    expect(migration).toContain(verifierForce('seulementdeslettres'));
  });
});

describe('compteFormSchema', () => {
  it('accepte un compte complet, e-mail mis en minuscules', () => {
    const r = compteFormSchema.safeParse({ ...valide, email: '  Awa@Cisse-Freres.CI ' });
    expect(r.success && r.data.email).toBe('awa@cisse-freres.ci');
  });

  it('le prénom est facultatif, le nom non', () => {
    expect(compteFormSchema.safeParse({ ...valide, prenom: '' }).success).toBe(true);
    expect(compteFormSchema.safeParse({ ...valide, nom: ' ' }).success).toBe(false);
  });

  it('refuse une adresse qui n’en est pas une', () => {
    expect(compteFormSchema.safeParse({ ...valide, email: 'awa' }).success).toBe(false);
  });

  it('dit pourquoi un mot de passe est refusé', () => {
    const r = compteFormSchema.safeParse({ ...valide, mot_de_passe: 'court1' });
    expect(r.success).toBe(false);
    expect(r.error?.issues.find((i) => i.path[0] === 'mot_de_passe')?.message).toBe('Le mot de passe doit faire au moins 8 caractères.');
  });

  it('exige un établissement et un rôle', () => {
    expect(compteFormSchema.safeParse({ ...valide, rattachement: '' }).success).toBe(false);
    expect(compteFormSchema.safeParse({ ...valide, role_id: '' }).success).toBe(false);
  });
});

describe('demandeCreationCompte', () => {
  it('traduit le formulaire en arguments de `creer_compte`', () => {
    expect(demandeCreationCompte(compteFormSchema.parse(valide))).toEqual({
      p_email: 'awa@cisse-freres.ci', p_mot_de_passe: 'Provisoire42', p_nom: 'Koné', p_prenom: 'Awa',
      p_role_id: 'cai', p_filiale_id: 'abj',
    });
  });

  it('la direction ne nomme aucun établissement, un prénom vide part vide', () => {
    expect(demandeCreationCompte(compteFormSchema.parse({ ...valide, rattachement: DIRECTION, prenom: '' })))
      .toMatchObject({ p_filiale_id: null, p_prenom: null });
  });
});

describe('proposerMotDePasse', () => {
  it('propose un mot de passe que les règles acceptent', () => {
    for (let i = 0; i < 200; i += 1) expect(verifierForce(proposerMotDePasse())).toBeNull();
  });

  it('sans caractère qui se confond à la lecture', () => {
    for (let i = 0; i < 200; i += 1) expect(proposerMotDePasse()).not.toMatch(/[0O1lI]/);
  });

  it('recommence plutôt que de rendre un mot de passe sans chiffre', () => {
    // Une source qui ne tire d'abord que la première lettre de l'alphabet,
    // puis alterne la première lettre et le dernier chiffre.
    let appel = 0;
    const source = (n: number) => {
      appel += 1;
      return new Uint8Array(n).map((_, i) => (appel === 1 || i % 2 === 0 ? 0 : 54));
    };
    expect(proposerMotDePasse(source)).toBe('a9a9a9a9a9');
    expect(appel).toBe(2);
  });
});

describe('messageRefusCreation', () => {
  it('le refus du serveur est déjà en français : il passe tel quel', () => {
    expect(messageRefusCreation({ code: 'P0001', message: 'Un compte existe déjà pour awa@cisse-freres.ci.' }))
      .toBe('Un compte existe déjà pour awa@cisse-freres.ci.');
  });

  it('une fonction absente dit quelle migration appliquer', () => {
    expect(messageRefusCreation({ code: 'PGRST202', message: 'Could not find the function' })).toContain('20261227000000');
    expect(messageRefusCreation({ code: '42883', message: 'function does not exist' })).toContain('20261227000000');
  });

  it('un refus de droits le dit en clair', () => {
    expect(messageRefusCreation({ code: '42501', message: 'permission denied for function creer_compte' }))
      .toBe('Le serveur refuse : seul le superadministrateur crée des comptes.');
  });

  it('le reste garde le message d’origine', () => {
    expect(messageRefusCreation({ message: 'boom' })).toBe('La création de compte a été refusée par le serveur : boom');
  });
});
