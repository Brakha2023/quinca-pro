import type { LigneImportArticle } from './article';

/** Cellule brute d'une feuille de calcul, telle que la rend `XLSX.utils.sheet_to_json({ header: 1 })`. */
export type Cellule = string | number | boolean | Date | null | undefined;

export type ColonneImport = 'code' | 'designation' | 'famille' | 'prix_achat' | 'prix_vente' | 'stock_initial' | 'stock_min';

/**
 * Les colonnes d'un catalogue à importer, telles que la fenêtre d'import les
 * présente **avant** qu'on choisisse le fichier. Les entêtes sont écrits comme
 * on les tape dans Excel ; `ENTETES_IMPORT`, qui sert à les reconnaître, en
 * est tiré — l'écran et la lecture ne peuvent donc pas se contredire.
 */
export interface DescriptionColonneImport {
  colonne: ColonneImport;
  libelle: string;
  /** Le premier est celui du modèle à télécharger. */
  entetes: readonly string[];
  obligatoire: boolean;
  /** Ce que vaut la colonne quand le fichier ne l'a pas. */
  siAbsente: string;
}

export const COLONNES_IMPORT_ARTICLES: readonly DescriptionColonneImport[] = [
  { colonne: 'code', libelle: 'Code', entetes: ['CODE', 'CODE ARTICLE', 'RÉFÉRENCE', 'REF'], obligatoire: true, siAbsente: 'le fichier est refusé' },
  { colonne: 'designation', libelle: 'Désignation', entetes: ['DESIGNATION', 'LIBELLÉ', 'ARTICLE', 'NOM'], obligatoire: true, siAbsente: 'le fichier est refusé' },
  { colonne: 'famille', libelle: 'Famille', entetes: ['FAMILLE', 'CATÉGORIE', 'RAYON'], obligatoire: false, siAbsente: 'DIVERS' },
  { colonne: 'prix_achat', libelle: "Prix d'achat", entetes: ['P. ACHAT', 'PRIX ACHAT', "PRIX D'ACHAT", 'PA'], obligatoire: false, siAbsente: '0' },
  { colonne: 'prix_vente', libelle: 'Prix de vente', entetes: ['P. VENTE', 'PRIX VENTE', 'PRIX DE VENTE', 'PV'], obligatoire: false, siAbsente: '0' },
  {
    colonne: 'stock_initial',
    libelle: 'Stock initial',
    entetes: ['STOCK_INITIAL', 'STOCK INIT', "STOCK D'OUVERTURE", 'QUANTITÉ INITIALE', 'STOCK', 'QUANTITÉ', 'QTE'],
    obligatoire: false,
    siAbsente: 'aucun stock n’entre',
  },
  {
    colonne: 'stock_min',
    libelle: 'Stock minimum',
    // « MINIMUN » : la faute se fait, et le fichier ne doit pas être refusé pour elle.
    entetes: ['STOCK_MINIMUM', 'STOCK_MINIMUN', 'STOCK MINI', 'STOCK MIN', 'SEUIL', "SEUIL D'ALERTE", 'STOCK ALERTE'],
    obligatoire: false,
    siAbsente: '0 (pas d’alerte)',
  },
];

/** Deux articles pour l'exemple du modèle, l'un avec du stock, l'autre sans. */
const EXEMPLES_MODELE: ReadonlyArray<Record<ColonneImport, string | number>> = [
  { code: 'CIM-50', designation: 'CIMENT CPJ 45 SAC 50 KG', famille: 'CIMENT', prix_achat: 4500, prix_vente: 5500, stock_initial: 120, stock_min: 20 },
  { code: 'ROB-01', designation: 'ROBINET LAITON 1/2', famille: 'PLOMBERIE', prix_achat: 8500, prix_vente: 12500, stock_initial: 0, stock_min: 5 },
];

/**
 * Le modèle proposé au téléchargement : une colonne par ligne des consignes,
 * sous son premier entête, dans l'ordre de l'écran.
 */
export function modeleImportArticles(): Array<Record<string, string | number>> {
  return EXEMPLES_MODELE.map((exemple) =>
    Object.fromEntries(COLONNES_IMPORT_ARTICLES.map((d) => [d.entetes[0] ?? d.colonne, exemple[d.colonne]])),
  );
}

/**
 * Entêtes reconnus, normalisés (majuscules, sans accent, ponctuation réduite à l'espace).
 * Les exports du logiciel historique sortent « CODE | DESIGNATION | P. ACHAT | P. VENTE | FAMILLE ».
 */
export const ENTETES_IMPORT = Object.fromEntries(
  COLONNES_IMPORT_ARTICLES.map((d) => [d.colonne, d.entetes.map(normaliserEntete)]),
) as Record<ColonneImport, string[]>;

const COLONNES = COLONNES_IMPORT_ARTICLES.map((d) => d.colonne);

/** Lignes de pied de page des états imprimés : elles ne décrivent pas un article. */
const LIGNES_IGNOREES = /^(TOTAL|SOUS TOTAL|NOMBRE|CATALOGUE|ETAT|PAGE)\b/;

export class EntetesIntrouvablesError extends Error {
  constructor() {
    super(
      "Entêtes introuvables : la feuille doit comporter, au-dessus des articles, une ligne d'entêtes avec au moins « CODE » et « DESIGNATION ». Les colonnes reconnues sont listées dans la fenêtre d'import.",
    );
    this.name = 'EntetesIntrouvablesError';
  }
}

/** Texte comparable : majuscules, sans accent, ponctuation et espaces multiples réduits à un espace. */
export function normaliserEntete(cellule: Cellule): string {
  return String(cellule ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

function texteCellule(cellule: Cellule): string {
  if (cellule == null || cellule === '') return '';
  if (cellule instanceof Date) return cellule.toISOString().slice(0, 10);
  return String(cellule).trim();
}

/**
 * Montant d'une cellule. Les nombres passent tels quels ; un texte est nettoyé
 * de sa devise et de ses séparateurs de milliers (« 1 234,50 », « 1.234,50 »,
 * « 1,234.50 » donnent tous 1234.5) : le dernier séparateur n'est décimal que
 * s'il est suivi d'une ou deux décimales.
 */
export function nombreImport(cellule: Cellule): number {
  if (typeof cellule === 'number') return Number.isFinite(cellule) ? cellule : 0;
  const texte = String(cellule ?? '').replace(/[^\d,.-]/g, '');
  if (!texte) return 0;
  const separateur = Math.max(texte.lastIndexOf(','), texte.lastIndexOf('.'));
  const decimales = separateur >= 0 ? texte.length - separateur - 1 : 0;
  const estDecimal = separateur >= 0 && decimales >= 1 && decimales <= 2;
  const entier = (estDecimal ? texte.slice(0, separateur) : texte).replace(/[,.]/g, '');
  const valeur = parseFloat(`${entier || '0'}.${estDecimal ? texte.slice(separateur + 1) : '0'}`);
  return Number.isFinite(valeur) ? valeur : 0;
}

export interface EnteteTrouve {
  /** Index de la ligne d'entêtes dans la grille (les articles commencent juste après). */
  ligne: number;
  /** Position de chaque colonne dans la ligne ; -1 quand le fichier ne l'a pas. */
  colonnes: Record<ColonneImport, number>;
}

/** Une colonne reconnue dans le fichier, pour la montrer avant de valider l'import. */
export interface ColonneLue {
  colonne: ColonneImport;
  /** L'entête tel qu'il est écrit dans le fichier. */
  entete: string;
  /** La lettre de la colonne dans Excel (A, B, …, AA). */
  lettre: string;
}

export interface LectureImportArticles {
  lignes: LigneImportArticle[];
  colonnes: ColonneLue[];
}

/** A pour 0, Z pour 25, AA pour 26 : la lettre qu'Excel affiche au-dessus de la colonne. */
export function lettreColonne(index: number): string {
  let lettre = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) lettre = String.fromCharCode(65 + ((n - 1) % 26)) + lettre;
  return lettre;
}

function colonnesDeLaLigne(ligne: Cellule[]): Partial<Record<ColonneImport, number>> {
  const colonnes: Partial<Record<ColonneImport, number>> = {};
  ligne.forEach((cellule, index) => {
    const entete = normaliserEntete(cellule);
    if (!entete) return;
    for (const colonne of COLONNES) {
      if (colonnes[colonne] === undefined && ENTETES_IMPORT[colonne].includes(entete)) colonnes[colonne] = index;
    }
  });
  return colonnes;
}

/**
 * Repère la ligne d'entêtes et la position de chaque colonne : le nombre de
 * lignes de titre varie d'un export à l'autre, et les colonnes peuvent être
 * dans n'importe quel ordre. Code et désignation sont indispensables.
 */
export function trouverEntete(grille: Cellule[][]): EnteteTrouve | null {
  for (let ligne = 0; ligne < Math.min(grille.length, 25); ligne += 1) {
    const colonnes = colonnesDeLaLigne(grille[ligne] ?? []);
    if (colonnes.code !== undefined && colonnes.designation !== undefined) {
      return {
        ligne,
        colonnes: Object.fromEntries(COLONNES.map((c) => [c, colonnes[c] ?? -1])) as Record<ColonneImport, number>,
      };
    }
  }
  return null;
}

/**
 * Lignes d'import d'une feuille de calcul. Les titres, les entêtes répétés en
 * tête de page et les lignes de totaux sont écartés ; tout le reste est remonté
 * tel quel pour que `preparerImport` tranche et rende compte des rejets.
 */
export function lignesDepuisGrille(grille: Cellule[][]): LigneImportArticle[] {
  return lireGrilleArticles(grille).lignes;
}

/**
 * Les lignes d'import **et** les colonnes reconnues : la fenêtre d'import
 * montre ce qu'elle a compris du fichier avant qu'on valide, pour qu'un
 * « STOCK » pris pour le stock initial ne se découvre pas après coup.
 */
export function lireGrilleArticles(grille: Cellule[][]): LectureImportArticles {
  const entete = trouverEntete(grille);
  if (!entete) throw new EntetesIntrouvablesError();
  const { colonnes } = entete;
  const ligneEntete = grille[entete.ligne] ?? [];
  const colonnesLues = COLONNES.filter((c) => colonnes[c] >= 0).map((c) => ({
    colonne: c,
    entete: texteCellule(ligneEntete[colonnes[c]]),
    lettre: lettreColonne(colonnes[c]),
  }));
  const nombre = (ligne: Cellule[], colonne: ColonneImport) => (colonnes[colonne] < 0 ? 0 : nombreImport(ligne[colonnes[colonne]]));
  const cellule = (ligne: Cellule[], colonne: ColonneImport) =>
    colonnes[colonne] < 0 ? '' : texteCellule(ligne[colonnes[colonne]]);

  const lignes: LigneImportArticle[] = [];
  for (let i = entete.ligne + 1; i < grille.length; i += 1) {
    const ligne = grille[i] ?? [];
    const code = cellule(ligne, 'code');
    const designation = cellule(ligne, 'designation');
    if (!code && !designation) continue;
    // Entêtes répétés à chaque saut de page et lignes de totaux des états imprimés.
    if (ENTETES_IMPORT.code.includes(normaliserEntete(code))) continue;
    if (LIGNES_IGNOREES.test(normaliserEntete(code)) && !designation) continue;
    if (LIGNES_IGNOREES.test(normaliserEntete(designation))) continue;

    lignes.push({
      code,
      designation,
      prix_achat: nombre(ligne, 'prix_achat'),
      prix_vente: nombre(ligne, 'prix_vente'),
      famille_nom: cellule(ligne, 'famille') || 'DIVERS',
      stock_initial: nombre(ligne, 'stock_initial'),
      stock_min: nombre(ligne, 'stock_min'),
    });
  }
  return { lignes, colonnes: colonnesLues };
}
