import { describe, expect, it } from 'vitest';
import {
  COLONNES_IMPORT_ARTICLES,
  ENTETES_IMPORT,
  EntetesIntrouvablesError,
  lettreColonne,
  lignesDepuisGrille,
  lireGrilleArticles,
  modeleImportArticles,
  nombreImport,
  normaliserEntete,
  trouverEntete,
  type Cellule,
} from './importArticles';

/** Extrait réel d'un export ETAT_LISTEARTICLE : un titre, les entêtes, puis les articles. */
const EXPORT_HISTORIQUE: Cellule[][] = [
  ['CATALOGUE ARTICLE [ Revente (Produits finis) ]', null, null, null, null],
  ['CODE', 'DESIGNATION', 'P. ACHAT', 'P. VENTE', 'FAMILLE'],
  ['01408202625001', '250001 METRE CARREAU 25/40', 2166, 2500, 'CARREAU'],
  ['ABAT3', 'ABATANT WC INDUSTRAP', 1080, 1100, 'PLOMBERIE'],
  ['AMP1', 'AMPOULE 0.60', 500, 600, 'ELECTRICITE'],
];

describe('normaliserEntete', () => {
  it('réduit la ponctuation et les accents', () => {
    expect(normaliserEntete('P. ACHAT')).toBe('P ACHAT');
    expect(normaliserEntete('  Désignation ')).toBe('DESIGNATION');
    expect(normaliserEntete(null)).toBe('');
  });
});

describe('nombreImport', () => {
  it('laisse passer les nombres', () => {
    expect(nombreImport(2166)).toBe(2166);
    expect(nombreImport(0)).toBe(0);
  });

  it('nettoie les séparateurs de milliers et la devise', () => {
    expect(nombreImport('44 960 F')).toBe(44960);
    expect(nombreImport('1.234.567')).toBe(1234567);
    expect(nombreImport('13 750')).toBe(13750);
  });

  it('reconnaît la décimale, virgule ou point', () => {
    expect(nombreImport('2 166,50')).toBe(2166.5);
    expect(nombreImport('1,234.50')).toBe(1234.5);
    expect(nombreImport('1,5')).toBe(1.5);
  });

  it('rend 0 sur une cellule vide ou illisible', () => {
    expect(nombreImport(null)).toBe(0);
    expect(nombreImport('néant')).toBe(0);
  });
});

describe('trouverEntete', () => {
  it('trouve la ligne d’entêtes sous le titre, quel que soit le nombre de lignes de tête', () => {
    expect(trouverEntete(EXPORT_HISTORIQUE)).toEqual({
      ligne: 1,
      colonnes: { code: 0, designation: 1, prix_achat: 2, prix_vente: 3, famille: 4, stock_initial: -1, stock_min: -1 },
    });
  });

  it('suit les colonnes dans leur ordre réel', () => {
    const entete = trouverEntete([['Désignation', 'Famille', 'Code', 'Prix de vente', "Prix d'achat"]]);
    expect(entete?.colonnes).toEqual({ designation: 0, famille: 1, code: 2, prix_vente: 3, prix_achat: 4, stock_initial: -1, stock_min: -1 });
  });

  it('rend null sans code ni désignation', () => {
    expect(trouverEntete([['Quantité', 'Dépôt']])).toBeNull();
  });
});

describe('lignesDepuisGrille', () => {
  it('ne perd aucun article de l’export historique', () => {
    const lignes = lignesDepuisGrille(EXPORT_HISTORIQUE);
    expect(lignes).toHaveLength(3);
    expect(lignes[0]).toEqual({
      code: '01408202625001',
      designation: '250001 METRE CARREAU 25/40',
      prix_achat: 2166,
      prix_vente: 2500,
      famille_nom: 'CARREAU',
      stock_initial: 0,
      stock_min: 0,
    });
    expect(lignes.map((l) => l.code)).toEqual(['01408202625001', 'ABAT3', 'AMP1']);
  });

  it('écarte titres, entêtes répétés en tête de page et totaux', () => {
    const lignes = lignesDepuisGrille([
      ...EXPORT_HISTORIQUE,
      ['CODE', 'DESIGNATION', 'P. ACHAT', 'P. VENTE', 'FAMILLE'],
      ['AGR10', 'AGRIFFE 10/12', 2500, 3000, 'DIVERS'],
      [null, 'TOTAL GENERAL', 6246, 7200, null],
      ['NOMBRE D’ARTICLES', null, null, null, null],
    ]);
    expect(lignes.map((l) => l.code)).toEqual(['01408202625001', 'ABAT3', 'AMP1', 'AGR10']);
  });

  it('classe en DIVERS un article sans famille et tolère les colonnes absentes', () => {
    const lignes = lignesDepuisGrille([
      ['Code', 'Libellé'],
      ['X1', 'ARTICLE SANS PRIX'],
    ]);
    expect(lignes).toEqual([{ code: 'X1', designation: 'ARTICLE SANS PRIX', prix_achat: 0, prix_vente: 0, famille_nom: 'DIVERS', stock_initial: 0, stock_min: 0 }]);
  });

  it('refuse une feuille sans entêtes plutôt que d’importer n’importe quoi', () => {
    expect(() => lignesDepuisGrille([['ABAT3', 'ABATANT WC', 1080, 1100, 'PLOMBERIE']])).toThrow(EntetesIntrouvablesError);
  });
});

describe('stock initial et stock minimum', () => {
  it('lit les deux colonnes sous les noms demandés, faute de frappe comprise', () => {
    const lignes = lignesDepuisGrille([
      ['CODE', 'DESIGNATION', 'stock_initial', 'stock_minimun'],
      ['CIM-50', 'CIMENT 50 KG', 120, '20'],
      ['VIS-5', 'VIS 5 MM', '1 250,5', null],
    ]);
    expect(lignes.map((l) => [l.code, l.stock_initial, l.stock_min])).toEqual([['CIM-50', 120, 20], ['VIS-5', 1250.5, 0]]);
  });

  it('reconnaît leurs autres noms', () => {
    const colonnes = (entetes: string[]) => trouverEntete([['Code', 'Désignation', ...entetes]])?.colonnes;
    expect(colonnes(['Stock initial', 'Stock minimum'])).toMatchObject({ stock_initial: 2, stock_min: 3 });
    expect(colonnes(["Stock d'ouverture", 'Stock mini'])).toMatchObject({ stock_initial: 2, stock_min: 3 });
    expect(colonnes(['Quantité', "Seuil d'alerte"])).toMatchObject({ stock_initial: 2, stock_min: 3 });
    expect(colonnes(['STOCK', 'STOCK MIN'])).toMatchObject({ stock_initial: 2, stock_min: 3 });
  });

  it('accepte toujours les noms d’avant : l’export historique se lit comme hier', () => {
    expect(ENTETES_IMPORT.code).toEqual(['CODE', 'CODE ARTICLE', 'REFERENCE', 'REF']);
    expect(ENTETES_IMPORT.designation).toEqual(['DESIGNATION', 'LIBELLE', 'ARTICLE', 'NOM']);
    expect(ENTETES_IMPORT.prix_achat).toEqual(['P ACHAT', 'PRIX ACHAT', 'PRIX D ACHAT', 'PA']);
    expect(ENTETES_IMPORT.prix_vente).toEqual(['P VENTE', 'PRIX VENTE', 'PRIX DE VENTE', 'PV']);
    expect(ENTETES_IMPORT.famille).toEqual(['FAMILLE', 'CATEGORIE', 'RAYON']);
  });

  it('chaque colonne de l’écran a ses entêtes, et aucun entête ne sert deux colonnes', () => {
    const tous = COLONNES_IMPORT_ARTICLES.flatMap((d) => ENTETES_IMPORT[d.colonne]);
    expect(new Set(tous).size).toBe(tous.length);
    expect(COLONNES_IMPORT_ARTICLES.filter((d) => d.obligatoire).map((d) => d.colonne)).toEqual(['code', 'designation']);
  });
});

describe('lireGrilleArticles — ce que la fenêtre montre avant de valider', () => {
  it('rend les colonnes trouvées, avec leur entête d’origine et leur lettre Excel', () => {
    const { colonnes, lignes } = lireGrilleArticles([
      ['CATALOGUE'],
      ['Désignation', 'Code', 'P. ACHAT', 'STOCK_INITIAL'],
      ['CIMENT', 'CIM-50', 4500, 10],
    ]);
    expect(colonnes).toEqual([
      { colonne: 'code', entete: 'Code', lettre: 'B' },
      { colonne: 'designation', entete: 'Désignation', lettre: 'A' },
      { colonne: 'prix_achat', entete: 'P. ACHAT', lettre: 'C' },
      { colonne: 'stock_initial', entete: 'STOCK_INITIAL', lettre: 'D' },
    ]);
    expect(lignes).toHaveLength(1);
  });

  it('nomme les colonnes comme Excel', () => {
    expect([0, 1, 25, 26, 27, 51, 52, 701, 702].map(lettreColonne)).toEqual(['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA']);
  });
});

describe('modeleImportArticles', () => {
  it('se relit lui-même : chaque colonne des consignes est reconnue, stock compris', () => {
    const modele = modeleImportArticles();
    const entetes = Object.keys(modele[0] ?? {});
    expect(entetes).toEqual(['CODE', 'DESIGNATION', 'FAMILLE', 'P. ACHAT', 'P. VENTE', 'STOCK_INITIAL', 'STOCK_MINIMUM']);
    const { colonnes, lignes } = lireGrilleArticles([entetes, ...modele.map((l) => entetes.map((e) => l[e] ?? null))]);
    expect(colonnes.map((c) => c.colonne)).toEqual(COLONNES_IMPORT_ARTICLES.map((d) => d.colonne));
    expect(lignes.map((l) => [l.code, l.stock_initial, l.stock_min])).toEqual([['CIM-50', 120, 20], ['ROB-01', 0, 5]]);
  });
});
