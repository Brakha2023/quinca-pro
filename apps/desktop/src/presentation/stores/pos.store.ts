import { create } from 'zustand';
import type { Client } from '../../core/clients';
import { ajouterAuPanier, remiseCommerciale, type LignePanier } from '../../core/ventes';
import type { Article } from '../../core/articles';

interface POSState {
  lignes: LignePanier[];
  /** Client du ticket en cours ; null = client comptoir. */
  client: Client | null;
  /** Remise accordée sur la vente entière, **en francs**. */
  remise: number;
  /**
   * La remise suit encore le taux commercial du client.
   *
   * Un client en compte a un taux négocié ; au comptoir on ne manipule que des
   * francs. Le montant se recalcule donc à chaque article ajouté — tant que le
   * caissier n'a pas écrit le sien. Dès qu'il tape une somme, elle tient : ce
   * qu'un homme a décidé devant le client ne se fait pas écraser par un calcul.
   */
  remiseAuto: boolean;
  /** Proforma en cours de facturation (n° affiché, passe FACTUREE à l'encaissement). */
  proforma: { id: string; numero: string } | null;

  setClient: (client: Client | null) => void;
  /**
   * Relit la fiche du client du ticket (son solde a bougé : un versement), sans
   * toucher à la remise. Sans effet si le ticket est à un autre client.
   */
  actualiserClient: (client: Client) => void;
  setRemise: (montant: number) => void;

  ajouterArticle: (article: Article, quantite?: number, prixVip?: boolean) => void;
  modifierQuantite: (articleId: string, quantite: number) => void;
  /** Le prix TTC de la ligne, tapé au comptoir. Il est jugé au ticket (voir `core/ventes/prixTicket`). */
  modifierPrix: (articleId: string, prix: number) => void;
  supprimerLigne: (articleId: string) => void;
  viderPanier: () => void;
  /** Remplace le ticket par les lignes d'une proforma (client et remise compris). */
  chargerProforma: (proforma: { id: string; numero: string }, lignes: LignePanier[], client: Client | null, remise: number) => void;
  /** Reprend une vente mise de côté : le ticket en cours est remplacé. */
  reprendreBrouillon: (panier: { lignes: LignePanier[]; client: Client | null; remise: number; remiseAuto: boolean }) => void;
}

/** État du ticket en cours (UI uniquement ; la persistance se fait à la validation). */
export const usePOSStore = create<POSState>((set, get) => ({
  lignes: [],
  client: null,
  remise: 0,
  remiseAuto: true,
  proforma: null,

  // Choisir un client en compte applique d'office sa remise commerciale,
  // convertie en francs sur le ticket du moment, et modifiable ensuite.
  setClient: (client) => set({
    client,
    remiseAuto: true,
    remise: client ? remiseCommerciale(get().lignes, client.remise_percent) : 0,
  }),

  actualiserClient: (client) => set((s) => (s.client?.id === client.id ? { client } : {})),

  setRemise: (montant) => set({ remise: Math.max(Math.round(montant), 0), remiseAuto: false }),

  ajouterArticle: (article, quantite = 1, prixVip = false) =>
    set((s) => {
      const lignes = ajouterAuPanier(s.lignes, {
        article_id: article.id,
        code: article.code,
        designation: article.designation,
        unite: article.unite,
        prix_unitaire_ttc: prixVip && article.prix_vip != null ? article.prix_vip : article.prix_vente,
        tva_percent: article.tva,
        quantite,
        remise_percent: 0,
      });
      return { lignes, remise: s.remiseAuto && s.client ? remiseCommerciale(lignes, s.client.remise_percent) : s.remise };
    }),

  /*
   * Zéro ne retire pas la ligne : le caissier efface la quantité pour en
   * retaper une autre, ou descend d'un cran de trop au « − ». Retirer
   * l'article à ce moment-là lui ferait le rechercher et le rajouter. Seule la
   * corbeille retire une ligne ; restée à zéro, elle bloque l'encaissement
   * jusqu'à ce qu'on la corrige (voir `aUneLigneSansQuantite`).
   */
  modifierQuantite: (articleId, quantite) =>
    set((s) => {
      const q = Number.isFinite(quantite) ? Math.max(quantite, 0) : 0;
      const lignes = s.lignes.map((l) => (l.article_id === articleId ? { ...l, quantite: q } : l));
      return { lignes, remise: s.remiseAuto && s.client ? remiseCommerciale(lignes, s.client.remise_percent) : s.remise };
    }),

  /*
   * Le prix tapé est gardé tel quel, même trop bas : la ligne se signale et
   * bloque l'encaissement, au lieu d'être corrigée dans le dos du caissier.
   * La remise commerciale suit, puisqu'elle se calcule sur le ticket.
   */
  modifierPrix: (articleId, prix) =>
    set((s) => {
      const p = Number.isFinite(prix) ? Math.max(prix, 0) : 0;
      const lignes = s.lignes.map((l) => (l.article_id === articleId ? { ...l, prix_unitaire_ttc: p } : l));
      return { lignes, remise: s.remiseAuto && s.client ? remiseCommerciale(lignes, s.client.remise_percent) : s.remise };
    }),

  supprimerLigne: (articleId) =>
    set((s) => {
      const lignes = s.lignes.filter((l) => l.article_id !== articleId);
      return { lignes, remise: s.remiseAuto && s.client ? remiseCommerciale(lignes, s.client.remise_percent) : s.remise };
    }),

  viderPanier: () => set({ lignes: [], client: null, remise: 0, remiseAuto: true, proforma: null }),

  chargerProforma: (proforma, lignes, client, remise) => set({ proforma, lignes, client, remise, remiseAuto: false }),

  reprendreBrouillon: ({ lignes, client, remise, remiseAuto }) =>
    set({ lignes, client, remise, remiseAuto, proforma: null }),
}));
