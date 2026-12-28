import { useEffect, useMemo } from 'react';
import { usePowerSync, useQuery, useStatus } from '@powersync/react';
import type { ArticleRow, CaisseRow, DepotRow, VenteBrouillonRow } from '@quinca/shared-types';
import { articleFromRow, type Article } from '../../../core/articles';
import { brouillonFromRow, type Brouillon } from '../../../core/ventes';
import { BROUILLONS_QUERY, BrouillonsRepository } from '../../../infrastructure/powersync/repositories/BrouillonsRepository';
import { catalogueQuery } from '../../../infrastructure/powersync/repositories/ArticlesRepository';
import { CAISSES_ACTIVES_QUERY } from '../../../infrastructure/powersync/repositories/ClientsRepository';
import { DEPOTS_ACTIFS_QUERY } from '../../../infrastructure/powersync/repositories/DepotsRepository';
import { useRepository } from '../../hooks/useRepository';
import { usePosteStore } from '../../stores/poste.store';

export interface ArticleCatalogue extends Article {
  stock_disponible: number;
}

type LigneCatalogue = ArticleRow & { stock_disponible: number };

const versArticle = (r: LigneCatalogue): ArticleCatalogue => ({ ...articleFromRow(r), stock_disponible: r.stock_disponible ?? 0 });

/** Les articles vendables du dépôt, suivis en direct : la liste de la fenêtre des articles. */
export function useCatalogue(filialeId: string | null, depotId: string | null, filtres: { recherche?: string; familleId?: string | null }) {
  const { sql, params } = useMemo(
    () => catalogueQuery(filialeId, depotId, filtres),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dépend des champs du filtre
    [filialeId, depotId, filtres.recherche, filtres.familleId],
  );
  const { data, isLoading } = useQuery<LigneCatalogue>(sql, params);
  const articles = useMemo<ArticleCatalogue[]>(() => data.map(versArticle), [data]);
  return { articles, isLoading };
}

/**
 * Recherches lues directement en base, au moment de la touche Entrée.
 *
 * Indépendantes de l'état de rendu — la liste affichée repasse par
 * l'ancienne recherche à chaque frappe, le temps que la requête suivie
 * réponde —, donc fiables pour une douchette, qui tape le code et Entrée
 * d'un seul trait. Rien n'est suivi : l'écran de vente n'a pas à garder
 * deux cents articles en éveil pour un champ de saisie.
 */
export function useRechercheArticle(filialeId: string | null, depotId: string | null) {
  const db = usePowerSync();
  return useMemo(() => {
    const lire = async (recherche: string, familleId: string | null) => {
      const q = catalogueQuery(filialeId, depotId, { recherche, familleId });
      return (await db.getAll<LigneCatalogue>(q.sql, q.params)).map(versArticle);
    };
    return {
      /** Le code exact, ou le seul article trouvé : ce qu'un code désigne sans ambiguïté. */
      rechercherUnique: async (recherche: string): Promise<ArticleCatalogue | null> => {
        const trouves = await lire(recherche, null);
        const exact = trouves.find((a) => a.code.toUpperCase() === recherche.trim().toUpperCase());
        return exact ?? (trouves.length === 1 ? trouves[0] : null);
      },
      /** Le premier article de la liste, telle que la fenêtre l'affiche : le code exact en tête. */
      premierResultat: async (recherche: string, familleId: string | null): Promise<ArticleCatalogue | null> =>
        (await lire(recherche, familleId))[0] ?? null,
    };
  }, [db, filialeId, depotId]);
}

/**
 * Ventes mises de côté dans la filiale, toutes caisses confondues : un ticket
 * commencé sur un poste se reprend depuis un autre.
 *
 * La liste réunit la table partagée et la copie de sûreté du poste (voir
 * `BrouillonsRepository`), d'où la filiale passée deux fois. Les copies dont
 * la ligne partagée est revenue du serveur s'effacent au fil des
 * synchronisations : c'est ici qu'on le fait, puisque c'est ici qu'on regarde
 * la liste — un poste qui n'ouvre pas la caisse n'a rien à réconcilier.
 */
export function useBrouillons(filialeId: string | null) {
  const { data, isLoading } = useQuery<VenteBrouillonRow & { partage: number; utilisateur_nom: string | null; utilisateur_prenom: string | null }>(
    BROUILLONS_QUERY,
    [filialeId ?? '', filialeId ?? ''],
  );
  const brouillons = useMemo<Brouillon[]>(() => data.map(brouillonFromRow), [data]);

  const repository = useRepository(BrouillonsRepository);
  const { lastSyncedAt } = useStatus();
  useEffect(() => {
    // Un échec ne se signale pas : la copie sera reprise à la synchronisation
    // suivante, et une base locale muette se voit déjà partout ailleurs.
    if (lastSyncedAt) void repository.oublierCopiesConfirmees(lastSyncedAt).catch(() => {});
  }, [repository, lastSyncedAt]);

  return { brouillons, isLoading };
}

/** Réglages du poste pour la filiale courante, résolus avec les lignes caisse/dépôt. */
export function usePoste(filialeId: string | null) {
  const { parFiliale, definir, format, definirFormat } = usePosteStore();
  const { data: caisses } = useQuery<CaisseRow>(CAISSES_ACTIVES_QUERY, [filialeId ?? '']);
  const { data: depots } = useQuery<DepotRow>(DEPOTS_ACTIFS_QUERY, [filialeId ?? '']);
  const reglages = filialeId ? parFiliale[filialeId] : undefined;
  const caisse = caisses.find((c) => c.id === reglages?.caisseId) ?? null;
  const depot = depots.find((d) => d.id === reglages?.depotId) ?? null;
  return {
    caisses,
    depots,
    caisse,
    depot,
    estConfigure: Boolean(caisse && depot),
    format,
    definir: (caisseId: string, depotId: string) => filialeId && definir(filialeId, { caisseId, depotId }),
    definirFormat,
  };
}
