/**
 * Le format de la feuille, choisi **au moment d'imprimer**.
 *
 * Une impression ne sort jamais qu'une sorte de feuille à la fois : un ticket
 * de caisse sur le rouleau, une pièce A4 debout, une pièce A4 couchée, ou
 * l'écran de l'application tel qu'on le voit. Chacune veut sa règle `@page` :
 *   — le ticket tient sur 72 mm de rouleau et n'a pas de marge à perdre
 *     (4 mm, et le papier que l'imprimante connaît) ;
 *   — une pièce A4 garde 10 mm, parce que beaucoup d'imprimantes ne savent
 *     rien poser à moins de 5 mm du bord. Et 210 − 20 = 190 mm, la largeur
 *     même que l'aperçu donne à la feuille (`.document`) ; 297 − 20 = 277 mm,
 *     celle de la feuille couchée : ce qui s'affiche et ce qui sort ont la
 *     même largeur, colonne pour colonne ;
 *   — l'écran imprimé tel quel se couche, réduit (voir `index.css`).
 *
 * **Pourquoi pas des pages nommées** (`page: a4-portrait` dans la feuille de
 * style) : c'était la façon de faire jusqu'ici, et Chromium — donc WebView2,
 * qui imprime l'application sous Windows — casse alors les pieds de tableau.
 * Dès qu'un élément de la page porte un nom de page, quel qu'il soit, le
 * `tfoot` n'est plus répété au bas de chaque feuille : il est rejeté après le
 * tableau, et une liste de trois lignes sortait sur deux feuilles, la seconde
 * ne portant que les entêtes et le pied. Aucune règle CSS ne le contourne
 * (essayé : nom posé sur `html`, sur le tableau et ses cellules, nom sans
 * règle, `break-before: avoid`). Sans nom de page, le pied se répète bien et
 * la liste courte tient sur sa feuille.
 *
 * Il n'y a donc plus qu'**une** règle `@page`, sans nom, posée ici dans une
 * balise `<style>` à part et réécrite juste avant chaque impression d'après
 * ce que porte la zone d'impression — que l'impression parte d'un bouton
 * (`imprimerQuandPret`) ou de Ctrl+P (`beforeprint`). La feuille de style
 * n'en contient aucune : deux règles sans nom se départageraient par leur
 * ordre dans la page, que Vite ne garantit pas.
 */

export type FormatImpression = 'ticket' | 'a4-portrait' | 'a4-paysage' | 'ecran';

export const REGLES_PAGE: Record<FormatImpression, string> = {
  ticket: '@page { margin: 4mm; }',
  'a4-portrait': '@page { size: A4 portrait; margin: 10mm; }',
  'a4-paysage': '@page { size: A4 landscape; margin: 10mm; }',
  ecran: '@page { size: A4 landscape; margin: 10mm; }',
};

/** Ce que la décision lit de la zone d'impression. */
export interface ZoneFormat {
  classList: { contains(classe: string): boolean };
  querySelector(selecteur: string): unknown;
}

/**
 * Le format qu'appelle la zone d'impression. Sans zone, c'est l'écran qui
 * s'imprime. Une seule feuille couchée suffit à coucher l'impression : une
 * liasse ne mélange pas les deux, et une liste trop large en portrait perd sa
 * dernière colonne, quand une feuille debout imprimée couchée reste lisible.
 */
export function formatImpression(zone: ZoneFormat | null): FormatImpression {
  if (!zone) return 'ecran';
  if (zone.classList.contains('ticket')) return 'ticket';
  if (zone.querySelector('.document-paysage')) return 'a4-paysage';
  return 'a4-portrait';
}

const ID_STYLE = 'format-impression';

/** Pose la règle `@page` qui convient à ce qui va s'imprimer. */
export function appliquerFormatImpression(doc: Document = document): FormatImpression {
  const format = formatImpression(doc.getElementById('zone-impression'));
  let style = doc.getElementById(ID_STYLE);
  if (!style) {
    style = doc.createElement('style');
    style.id = ID_STYLE;
    doc.head.appendChild(style);
  }
  if (style.textContent !== REGLES_PAGE[format]) style.textContent = REGLES_PAGE[format];
  style.dataset.format = format;
  return format;
}

/**
 * À appeler une fois, au démarrage : Ctrl+P n'appelle pas `imprimerQuandPret`,
 * mais le navigateur annonce toute impression par `beforeprint`, avant de
 * mettre la page en feuilles.
 */
export function installerFormatImpression(fenetre: Window = window): () => void {
  const avantImpression = () => { appliquerFormatImpression(fenetre.document); };
  avantImpression();
  fenetre.addEventListener('beforeprint', avantImpression);
  return () => fenetre.removeEventListener('beforeprint', avantImpression);
}
