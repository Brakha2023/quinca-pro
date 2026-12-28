import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  lirePrefixes, lireReglagesDocuments, prefixesParDefaut, reglagesDocumentsParDefaut,
  type EntrepriseForm,
} from '../../../core/parametres';
import { verifierEmpreinte } from '../../auth/empreinteLocale';
import { bancEssai, type BancEssai } from './bancEssai';
import { EntrepriseRepository } from './EntrepriseRepository';

/**
 * La fiche d'une filiale : son identité, sa fiscalité, ses papiers.
 *
 * Rien ici ne touche à l'argent, et pourtant tout s'imprime : ce que cette
 * table contient figure sur chaque facture, chaque reçu, chaque bon. Un champ
 * perdu ne se voit donc pas à l'écran — il se voit sur la pièce remise au
 * client, et une fois imprimée elle est partie.
 *
 * Deux propriétés valent qu'on les vérifie plutôt qu'on les suppose :
 *
 *   * **l'aller-retour JSON** — les réglages d'impression et les préfixes
 *     partent en JSON dans une colonne de texte et sont relus par le domaine.
 *     Si l'écriture et la lecture ne s'accordaient pas, le réglage
 *     retomberait silencieusement sur son défaut, et personne ne saurait
 *     pourquoi son choix « ne tient pas » ;
 *   * **le code d'annulation ne s'écrit jamais en clair** — seule son empreinte
 *     descend sur les postes.
 */

const FILIALE = 'filiale-1';
const FICHE = 'parametres-1';

function formulaire(modifications: Partial<EntrepriseForm> = {}): EntrepriseForm {
  return {
    nom_commercial: 'Quincaillerie Cissé et Frères',
    raison_sociale: 'QCF SASU',
    forme_juridique: 'SASU',
    rccm: 'CI-ABJ-03-2023-B-12345',
    numero_cc: '2301234 F',
    compte_contribuable: '0123456K',
    telephone_principal: '27 32 79 50 90',
    telephone_secondaire: '',
    email: 'contact@qcf.ci',
    adresse: 'Sis à Adjamé Liberté',
    ville: 'Abidjan',
    pays: "Côte d'Ivoire",
    localisation: '',
    assujetti_tva: true,
    taux_tva: 18,
    prix_saisis: 'TTC',
    devise: 'xof',
    mentions_legales: 'Merci pour votre confiance.',
    ...modifications,
  };
}

describe('EntrepriseRepository', () => {
  let banc: BancEssai;
  let depot: EntrepriseRepository;

  const fiche = <T = Record<string, unknown>>() =>
    banc.ligne<T>('SELECT * FROM parametres_filiale WHERE id = ?', [FICHE])!;

  beforeEach(() => {
    banc = bancEssai();
    banc.semer('filiales', [{ id: FILIALE, code: 'ABJ', nom: 'Abidjan', est_active: 1 }]);
    // La ligne est créée côté serveur (`trg_filiales_creer_parametres`) : le
    // poste ne fait que la mettre à jour, il n'en fabrique jamais une seconde.
    banc.semer('parametres_filiale', [{ id: FICHE, filiale_id: FILIALE, nom_commercial: 'À renseigner' }]);
    depot = new EntrepriseRepository(banc.db);
  });

  afterEach(() => banc.fermer());

  describe('identité et fiscalité', () => {
    it('enregistre la fiche et met la devise en majuscules', async () => {
      await depot.enregistrer(FICHE, formulaire());

      const f = fiche<{ nom_commercial: string; devise: string; taux_tva: number; assujetti_tva: number; prix_saisis: string }>();
      expect(f.nom_commercial).toBe('Quincaillerie Cissé et Frères');
      // La devise s'imprime telle quelle sur les montants : « xof » ferait tache.
      expect(f.devise).toBe('XOF');
      expect(f.taux_tva).toBe(18);
      expect(f.assujetti_tva).toBe(1);
      expect(f.prix_saisis).toBe('TTC');
    });

    it('élague les espaces autour des champs qui s’impriment', async () => {
      await depot.enregistrer(FICHE, formulaire({ nom_commercial: '  Quincaillerie Cissé  ', ville: ' Abidjan ' }));

      const f = fiche<{ nom_commercial: string; ville: string }>();
      expect(f.nom_commercial).toBe('Quincaillerie Cissé');
      expect(f.ville).toBe('Abidjan');
    });

    it('écrit un vide facultatif comme une absence, pas comme une chaîne vide', async () => {
      await depot.enregistrer(FICHE, formulaire({ telephone_secondaire: '   ', localisation: '', raison_sociale: '' }));

      const f = fiche<{ telephone_secondaire: string | null; localisation: string | null; raison_sociale: string | null }>();
      // Les écrans et les documents testent la présence (`valeur || '—'`) :
      // une chaîne vide passerait pour une valeur et s'imprimerait en blanc.
      expect(f.telephone_secondaire).toBeNull();
      expect(f.localisation).toBeNull();
      expect(f.raison_sociale).toBeNull();
    });

    it('ne touche ni aux logos ni aux réglages en enregistrant le formulaire', async () => {
      banc.semer('parametres_filiale', [
        { id: 'fiche-2', filiale_id: 'filiale-2', nom_commercial: 'Autre', logo_couleur: 'data:image/png;base64,AAA', formats_documents: '{"facture":{"format":"A4"}}' },
      ]);
      const depot2 = new EntrepriseRepository(banc.db);

      await depot2.enregistrer('fiche-2', formulaire());

      // Une image pèse : elle ne repart pas dans la file d'envoi à chaque
      // enregistrement du formulaire. C'est pourquoi ce sont deux écritures.
      const f = banc.ligne<{ logo_couleur: string; formats_documents: string }>('SELECT * FROM parametres_filiale WHERE id = ?', ['fiche-2'])!;
      expect(f.logo_couleur).toBe('data:image/png;base64,AAA');
      expect(f.formats_documents).toBe('{"facture":{"format":"A4"}}');
    });

    it('ne touche pas à la fiche d’une autre filiale', async () => {
      banc.semer('parametres_filiale', [{ id: 'fiche-2', filiale_id: 'filiale-2', nom_commercial: 'Bouaké' }]);

      await depot.enregistrer(FICHE, formulaire());

      expect(
        banc.ligne<{ nom_commercial: string }>('SELECT nom_commercial FROM parametres_filiale WHERE id = ?', ['fiche-2'])
          ?.nom_commercial,
      ).toBe('Bouaké');
    });
  });

  describe('logos', () => {
    const IMAGE = 'data:image/png;base64,iVBORw0KGgo=';

    it('enregistre le logo demandé, et lui seul', async () => {
      await depot.enregistrerLogo(FICHE, 'logo_couleur', IMAGE);

      const f = fiche<{ logo_couleur: string | null; logo_noir_blanc: string | null; logo_entete: string | null; logo_filigrane: string | null }>();
      expect(f.logo_couleur).toBe(IMAGE);
      // Quatre logos servent à quatre usages (écran, thermique, en-tête,
      // filigrane) : en écrire un ne doit pas effacer les trois autres.
      expect(f.logo_noir_blanc).toBeNull();
      expect(f.logo_entete).toBeNull();
      expect(f.logo_filigrane).toBeNull();
    });

    it('retire un logo quand on passe `null`', async () => {
      await depot.enregistrerLogo(FICHE, 'logo_filigrane', IMAGE);
      await depot.enregistrerLogo(FICHE, 'logo_filigrane', null);

      expect(fiche<{ logo_filigrane: string | null }>().logo_filigrane).toBeNull();
    });

    it('remplace les quatre logos un par un sans les mélanger', async () => {
      await depot.enregistrerLogo(FICHE, 'logo_couleur', `${IMAGE}1`);
      await depot.enregistrerLogo(FICHE, 'logo_noir_blanc', `${IMAGE}2`);
      await depot.enregistrerLogo(FICHE, 'logo_entete', `${IMAGE}3`);
      await depot.enregistrerLogo(FICHE, 'logo_filigrane', `${IMAGE}4`);

      const f = fiche<{ logo_couleur: string; logo_noir_blanc: string; logo_entete: string; logo_filigrane: string }>();
      expect([f.logo_couleur, f.logo_noir_blanc, f.logo_entete, f.logo_filigrane]).toEqual([
        `${IMAGE}1`, `${IMAGE}2`, `${IMAGE}3`, `${IMAGE}4`,
      ]);
    });
  });

  describe('réglages d’impression', () => {
    it('fait l’aller-retour avec le lecteur du domaine', async () => {
      const reglages = reglagesDocumentsParDefaut();
      reglages.facture = { ...reglages.facture!, noir_blanc: true, logo_filigrane: false };

      await depot.enregistrerDocuments(FICHE, reglages);

      // Le JSON écrit doit être exactement celui que le domaine sait relire :
      // sinon le réglage retombe sur son défaut sans rien dire, et le gérant
      // voit son choix « ne pas tenir » sans comprendre pourquoi.
      const relus = lireReglagesDocuments(fiche<{ formats_documents: string }>().formats_documents);
      expect(relus.facture?.noir_blanc).toBe(true);
      expect(relus.facture?.logo_filigrane).toBe(false);
      expect(relus.facture?.format).toBe(reglages.facture.format);
    });

    it('enregistre les réglages d’un bloc, sans laisser de nature derrière', async () => {
      await depot.enregistrerDocuments(FICHE, reglagesDocumentsParDefaut());

      const relus = lireReglagesDocuments(fiche<{ formats_documents: string }>().formats_documents);
      expect(Object.keys(relus)).toHaveLength(Object.keys(reglagesDocumentsParDefaut()).length);
    });
  });

  describe('préfixes de numérotation', () => {
    it('normalise ce qui est saisi avant de l’écrire', async () => {
      await depot.enregistrerPrefixes(FICHE, { bon_commande: ' co-md ', vente: 'reçu', livraison: 'BONLIVRAISON' });

      const ecrits = JSON.parse(fiche<{ prefixes_numerotation: string }>().prefixes_numerotation) as Record<string, string>;
      // Accents, espaces, ponctuation retirés, majuscules, cinq caractères au
      // plus : un préfixe se lit sur une pièce et se tape dans une recherche.
      expect(ecrits.bon_commande).toBe('COMD');
      expect(ecrits.vente).toBe('RECU');
      expect(ecrits.livraison).toBe('BONLI');
    });

    it('fait l’aller-retour avec le lecteur du domaine', async () => {
      const prefixes = { ...prefixesParDefaut(), vente: 'TKT' };

      await depot.enregistrerPrefixes(FICHE, prefixes);

      const relus = lirePrefixes(fiche<{ prefixes_numerotation: string }>().prefixes_numerotation);
      expect(relus.vente).toBe('TKT');
    });

    it('laisse le lecteur retomber sur le défaut pour un préfixe vidé', async () => {
      await depot.enregistrerPrefixes(FICHE, { ...prefixesParDefaut(), vente: '!!!' });

      // Rien ne subsiste de « !!! » après normalisation : plutôt qu'une pièce
      // sans préfixe, le domaine rend celui qui est livré.
      const relus = lirePrefixes(fiche<{ prefixes_numerotation: string }>().prefixes_numerotation);
      expect(relus.vente).toBe(prefixesParDefaut().vente);
    });
  });

  describe('code d’annulation', () => {
    it('n’écrit que l’empreinte, jamais le code dicté', async () => {
      await depot.enregistrerCodeAnnulation(FICHE, 'AB12CD');

      const empreinte = fiche<{ code_annulation: string }>().code_annulation;
      // Le code descend sur tous les postes de la filiale pour qu'une
      // annulation reste possible un jour de coupure : en clair, il serait
      // lisible dans la base locale de chaque poste.
      expect(empreinte).not.toContain('AB12CD');
      expect(empreinte).toMatch(/^pbkdf2\$\d+\$/);
      expect(await verifierEmpreinte(empreinte, 'AB12CD')).toBe(true);
    });

    it('refuse un code trop court sans rien écrire', async () => {
      await expect(depot.enregistrerCodeAnnulation(FICHE, 'AB1')).rejects.toThrow(/6 caractères/);
      expect(fiche<{ code_annulation: string | null }>().code_annulation).toBeNull();
    });

    it('refuse un code tout en même caractère', async () => {
      await expect(depot.enregistrerCodeAnnulation(FICHE, 'AAAAAA')).rejects.toThrow(/se devine/);
      expect(fiche<{ code_annulation: string | null }>().code_annulation).toBeNull();
    });

    it('retire le code quand on passe `null`, sans calculer d’empreinte', async () => {
      banc.semer('parametres_filiale', [
        { id: 'fiche-3', filiale_id: 'filiale-3', nom_commercial: 'Troisième', code_annulation: 'pbkdf2$1$a$b' },
      ]);

      await depot.enregistrerCodeAnnulation('fiche-3', null);

      // Plus de code : plus aucune vente ne s'annule sur cette filiale, ce qui
      // est une décision du gérant et doit donc être possible.
      expect(
        banc.ligne<{ code_annulation: string | null }>('SELECT code_annulation FROM parametres_filiale WHERE id = ?', ['fiche-3'])
          ?.code_annulation,
      ).toBeNull();
    });
  });
});
