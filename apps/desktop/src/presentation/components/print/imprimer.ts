import { peindre } from '../../../core/commun/attente';
import { appliquerFormatImpression } from './formatPage';

/**
 * Lancer l'impression quand la feuille est **complète**.
 *
 * Une feuille montée à l'instant où l'on imprime — la facture choisie après
 * coup, celle que F8 fait sortir, la réédition d'une vente — n'a d'abord ni
 * logo ni adresse : la fiche de l'entreprise se lit en base après le premier
 * rendu (voir `useEntrepriseDocument`), et l'image du logo se décode ensuite,
 * elle aussi en différé. Appeler `window.print()` aussitôt photographiait la
 * feuille avant les deux : la facture sortait avec des initiales à la place
 * du logo.
 *
 * On attend donc, dans l'ordre : que les feuilles aient lu leur en-tête
 * (`data-entete="attente"` disparu), puis que leurs images soient décodées.
 * Le tout borné : passé le délai, on imprime ce qu'on a — un document
 * incomplet vaut mieux qu'un document qui ne sort pas.
 *
 * Une feuille fermée pendant l'attente — Échap juste après le clic — n'est
 * pas imprimée : sans zone d'impression, c'est l'écran entier de
 * l'application qui partirait sur le papier.
 */

/** Ce que la zone d'impression laisse voir d'elle-même. */
export interface ZoneImpression {
  querySelector(selecteur: string): unknown;
  querySelectorAll(selecteur: string): ArrayLike<{ decode?: () => Promise<void> }>;
}

/** Une feuille dont l'en-tête n'est pas encore lu. */
export const ENTETE_EN_ATTENTE = '[data-entete="attente"]';

interface Options {
  /** La zone à imprimer ; `#zone-impression` par défaut. */
  zone?: () => ZoneImpression | null;
  /** L'impression elle-même ; par défaut, le format du papier posé, `window.print()`. */
  imprimer?: () => void;
  /** Attente maximale, en millisecondes. */
  delaiMax?: number;
}

const pause = (ms: number) => new Promise<void>((resoudre) => setTimeout(resoudre, ms));

/**
 * Numéro de la dernière demande. Deux demandes rapprochées — un double clic,
 * ou « Facture » puis « Facture + BL » dans la foulée — n'impriment qu'une
 * fois : la plus récente, celle qui dit ce que le caissier veut.
 */
let derniereDemande = 0;

export async function imprimerQuandPret({
  zone = () => document.getElementById('zone-impression'),
  imprimer = () => { appliquerFormatImpression(); window.print(); },
  delaiMax = 3000,
}: Options = {}): Promise<void> {
  const demande = ++derniereDemande;
  const limite = Date.now() + delaiMax;
  // La feuille demandée à l'instant doit d'abord être rendue.
  await peindre();
  while (zone()?.querySelector(ENTETE_EN_ATTENTE) && Date.now() < limite) await pause(25);

  const images = Array.from(zone()?.querySelectorAll('img') ?? []);
  await Promise.race([
    Promise.all(images.map((image) => (typeof image.decode === 'function' ? image.decode().catch(() => undefined) : undefined))),
    pause(Math.max(limite - Date.now(), 0)),
  ]);
  // Une demande plus récente imprimera à sa place ; une feuille fermée n'imprime rien.
  if (demande === derniereDemande && zone()) imprimer();
}
