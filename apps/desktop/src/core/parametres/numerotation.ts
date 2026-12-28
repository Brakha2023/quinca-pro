/**
 * Les pièces que l'application numérote, et le préfixe de chacune.
 *
 * **Pourquoi ce fichier existe.** Le réglage des préfixes s'appuyait sur
 * `NATURES_DOCUMENTS`, qui décrit les pièces **imprimées** — leur format, leur
 * logo, leur papier. Les deux listes ne se recouvrent pas : un journal
 * s'imprime et ne se numérote pas ; une avance sur salaire se numérote et n'a
 * pas de modèle d'impression à elle. L'écran de numérotation offrait donc huit
 * réglages dont trois ne correspondaient à aucune pièce numérotée (`FAC`,
 * `BL`, `JRN`), et taisait les quinze autres préfixes que le code émet
 * réellement. Pire : rien ne lisait ces réglages — ils étaient écrits en base
 * et relus par le seul écran qui les écrivait, pendant que les dépôts
 * numérotaient avec des littéraux en dur. L'écran annonçait « Les pièces
 * créées ensuite les porteront ». C'était faux.
 *
 * **Ce que la liste engage.** Chaque entrée correspond à **un appel** à
 * `numeroPiece` ou `numeroCourt` dans un dépôt, et `numerotation.test.ts`
 * vérifie la correspondance dans les deux sens : une nature sans appelant est
 * un réglage qui ne sert à rien, un appelant sans nature est un préfixe que le
 * gérant ne peut pas régler. C'est ce test, et non la bonne volonté, qui
 * empêche la liste de redevenir décorative.
 *
 * **Le compteur du numéro court suit le préfixe, pas la nature** (voir
 * `identitePoste.numeroCourt`). Renommer un préfixe ouvre donc une série
 * neuve — `FCT-AN8-000001` quand `VNT-AN8-000075` s'arrête — et c'est le
 * comportement juste : aucune pièce ne portait encore ce préfixe, aucun
 * doublon n'est possible, et revenir à l'ancien reprend sa série où elle en
 * était. Les pièces déjà émises gardent le leur, naturellement.
 */

export interface NaturePiece {
  /** Clé stable du réglage ; elle ne change jamais, le préfixe oui. */
  id: string;
  libelle: string;
  /** Ce que la pièce désigne, pour que le gérant sache ce qu'il renomme. */
  detail: string;
  prefixe_defaut: string;
}

/**
 * Dans l'ordre où un commerçant les rencontre : le comptoir, puis les tiers,
 * puis la caisse, puis le magasin, puis le personnel.
 */
export const NATURES_PIECES: readonly NaturePiece[] = [
  {
    id: 'vente',
    libelle: 'Vente',
    // Seul le numéro court porte ce préfixe. Le long est préfixé par le code
    // de la caisse (voir `preparerVente`) : un ticket se rattache d'abord à
    // la caisse qui l'a émis.
    detail: 'Le numéro court du ticket de caisse, celui qui s’imprime en tête.',
    prefixe_defaut: 'VNT',
  },
  { id: 'livraison', libelle: 'Bon de livraison', detail: 'Ce qui accompagne la marchandise qui sort.', prefixe_defaut: 'LIV' },
  { id: 'proforma', libelle: 'Facture proforma', detail: 'Le devis remis avant la vente.', prefixe_defaut: 'PRO' },
  { id: 'reglement_client', libelle: 'Règlement client', detail: 'Le reçu d’un encaissement porté au compte d’un client.', prefixe_defaut: 'REG' },

  { id: 'bon_commande', libelle: 'Bon de commande', detail: 'La commande passée à un fournisseur.', prefixe_defaut: 'BC' },
  { id: 'facture_achat', libelle: 'Facture d’achat', detail: 'La facture reçue d’un fournisseur.', prefixe_defaut: 'ACH' },
  { id: 'reglement_fournisseur', libelle: 'Règlement fournisseur', detail: 'Le paiement fait à un fournisseur.', prefixe_defaut: 'RGF' },

  /*
   * L'opération libre du guichet, dans ses deux sens. Deux natures et non une :
   * le préfixe dit, sur la pièce, si l'argent est entré ou sorti. Le sens
   * « dépense » porte le même préfixe livré que le module *Dépense*, qui est
   * une autre pièce — engagée, puis approuvée. Héritage du code ; à distinguer
   * si cela gêne, comme pour `TRF`.
   */
  { id: 'operation_recette', libelle: 'Recette de guichet', detail: 'Une recette saisie à la main, hors vente.', prefixe_defaut: 'REC' },
  { id: 'operation_depense', libelle: 'Dépense de guichet', detail: 'Une dépense saisie à la main, hors cycle d’approbation.', prefixe_defaut: 'DEP' },
  { id: 'versement', libelle: 'Versement', detail: 'De l’argent remis au guichet de la caisse.', prefixe_defaut: 'VER' },
  { id: 'retrait', libelle: 'Retrait', detail: 'Des espèces sorties de la caisse au profit d’un bénéficiaire.', prefixe_defaut: 'RET' },
  { id: 'depense', libelle: 'Dépense', detail: 'Une dépense engagée, puis approuvée.', prefixe_defaut: 'DEP' },
  { id: 'transfert_caisse', libelle: 'Transfert entre caisses', detail: 'D’une caisse à l’autre, dans la même filiale.', prefixe_defaut: 'TRC' },
  {
    id: 'transfert_fonds',
    libelle: 'Transfert de fonds entre filiales',
    // Même préfixe par défaut que le transfert entre dépôts : les deux pièces
    // vivent dans des journaux différents, donc rien ne se télescope en base,
    // mais un `TRF-AN8-…` lu seul ne dit pas s'il s'agit d'argent ou de
    // marchandise. C'est l'héritage du code ; le changer d'autorité
    // renumérerait les pièces à venir, ce qui est une décision de la maison.
    detail: 'Des espèces envoyées à une autre filiale. Porte le même préfixe que le transfert entre dépôts : à distinguer si cela gêne.',
    prefixe_defaut: 'TRF',
  },

  { id: 'entree_stock', libelle: 'Entrée en stock', detail: 'Une réception de marchandise au dépôt.', prefixe_defaut: 'ENT' },
  { id: 'sortie_stock', libelle: 'Sortie de stock', detail: 'Un déstockage hors vente.', prefixe_defaut: 'SOR' },
  { id: 'casse', libelle: 'Casse', detail: 'De la marchandise perdue ou abîmée.', prefixe_defaut: 'CAS' },
  { id: 'inventaire', libelle: 'Inventaire', detail: 'Un comptage qui redresse le stock.', prefixe_defaut: 'INV' },
  { id: 'transfert_depot', libelle: 'Transfert entre dépôts', detail: 'D’un dépôt à l’autre, dans la même filiale.', prefixe_defaut: 'TRF' },
  { id: 'transfert_stock_filiale', libelle: 'Transfert de stock entre filiales', detail: 'De la marchandise envoyée à une autre filiale.', prefixe_defaut: 'TSF' },
  { id: 'production', libelle: 'Production', detail: 'Un assemblage ou un conditionnement fait à l’atelier.', prefixe_defaut: 'PRD' },

  { id: 'avance_salaire', libelle: 'Avance sur salaire', detail: 'Une avance versée à un employé, retenue sur sa paie.', prefixe_defaut: 'AVS' },
] as const;

/** Les préfixes livrés, nature par nature. */
export function prefixesPiecesParDefaut(): Record<string, string> {
  return Object.fromEntries(NATURES_PIECES.map((n) => [n.id, n.prefixe_defaut]));
}

const PAR_ID = new Map(NATURES_PIECES.map((n) => [n.id, n]));

/** Le préfixe livré d'une nature ; chaîne vide si cette version l'ignore. */
export const prefixeParDefaut = (nature: string): string => PAR_ID.get(nature)?.prefixe_defaut ?? '';

/** Vrai si la nature fait partie de cette version de l'application. */
export const estNaturePiece = (nature: string): boolean => PAR_ID.has(nature);
