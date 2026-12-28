/**
 * Ce que le poste sait d'un établissement qu'on s'apprête à fermer.
 *
 * Rien n'est écrit ici : modifier, fermer et rouvrir un établissement sont des
 * gestes en ligne (`infrastructure/supabase/etablissements.ts`). Ces lectures
 * servent la fenêtre de fermeture, qui dit avant l'envoi ce qui l'empêche et
 * ce qui quittera les postes avec lui (`core/parametres/gestionEtablissement`).
 *
 * Un directeur reçoit tout le référentiel de chaque établissement ouvert :
 * stock, caisses, tiers, comptes. Les transferts en route aussi, quel que soit
 * leur âge — la fenêtre d'historique garde ce qui n'est pas soldé. Le serveur
 * revérifie de toute façon les obstacles, sur tout.
 */

/**
 * Le bilan, en une ligne. Chaque sous-requête prend l'identifiant : voir
 * `parametresBilanFermeture`. Les sommes suivent celles du tableau de bord
 * (`INDICATEURS_QUERY`), à ceci près qu'une caisse, un client ou un
 * fournisseur désactivé compte encore : l'argent n'a pas disparu pour autant.
 */
export const BILAN_FERMETURE_QUERY = `
  SELECT
    (SELECT COUNT(*) FROM transferts_stock
      WHERE statut = 'EN_TRANSIT' AND (filiale_source_id = ? OR filiale_destination_id = ?))
    + (SELECT COUNT(*) FROM transferts_filiales
      WHERE statut = 'EN_TRANSIT' AND (filiale_source_id = ? OR filiale_destination_id = ?)) AS transferts_en_route,
    (SELECT COUNT(DISTINCT article_id) FROM stocks WHERE filiale_id = ? AND quantite > 0) AS articles_en_stock,
    (SELECT COALESCE(SUM(quantite * cout_moyen), 0) FROM stocks WHERE filiale_id = ? AND quantite > 0) AS valeur_stock,
    (SELECT COALESCE(SUM(solde_actuel), 0) FROM caisses WHERE filiale_id = ?) AS solde_caisses,
    (SELECT COALESCE(SUM(CASE WHEN solde_actuel > 0 THEN solde_actuel ELSE 0 END), 0) FROM clients WHERE filiale_id = ?) AS creances_clients,
    (SELECT COALESCE(SUM(CASE WHEN solde_actuel > 0 THEN solde_actuel ELSE 0 END), 0) FROM fournisseurs WHERE filiale_id = ?) AS dettes_fournisseurs`;

export function parametresBilanFermeture(filialeId: string): string[] {
  return Array.from({ length: 9 }, () => filialeId);
}

/** Les comptes actifs qui y sont rattachés : ils empêchent la fermeture. */
export const COMPTES_ACTIFS_ETABLISSEMENT_QUERY = `
  SELECT prenom, nom FROM utilisateurs
  WHERE filiale_id = ? AND est_actif != 0
  ORDER BY nom, prenom`;
