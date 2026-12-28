import type { LockContext } from '@powersync/web';
import { lirePrefixes, prefixeParDefaut } from '../../../core/parametres';

/**
 * Le préfixe à donner à une pièce, tel que la filiale l'a réglé.
 *
 * **Un seul point de lecture pour tout le projet.** Les préfixes
 * s'enregistraient dans *Paramètres → Numérotation* et n'étaient relus que par
 * l'écran qui les écrivait, pendant que les dépôts numérotaient avec des
 * littéraux en dur — `numeroPiece('VNT')`, `numeroPiece('REG')`. L'écran
 * annonçait « Les pièces créées ensuite les porteront » ; elles ne les
 * portaient pas. Le réglage ne devient vrai que si une seule fonction le lit.
 *
 * Elle vit ici plutôt que sur `BaseRepository` parce que tous les appelants ne
 * sont pas des dépôts : `compteFournisseur` est un module de fonctions, appelé
 * avec la transaction de son appelant. `BaseRepository.prefixePiece` s'y
 * ramène.
 *
 * La lecture va à la base **locale** : `parametres_filiale` descend sur chaque
 * poste de la filiale, le préfixe est donc connu hors ligne comme le reste.
 * Elle accepte le contexte d'une transaction ouverte aussi bien que la base
 * elle-même — la moitié des pièces sont numérotées avant d'entrer en
 * transaction, l'autre dedans.
 *
 * Une fiche absente, un JSON illisible, une nature que cette version ignore :
 * on retombe sur le préfixe livré. **Une pièce ne reste jamais sans numéro**
 * parce qu'un réglage manque — un ticket sans numéro, c'est un client qui
 * attend au comptoir.
 */
export async function prefixePieceDe(
  lecteur: Pick<LockContext, 'getOptional'>,
  filialeId: string | null,
  nature: string,
): Promise<string> {
  const defaut = prefixeParDefaut(nature);
  if (!filialeId) return defaut;
  const fiche = await lecteur.getOptional<{ prefixes_numerotation: string | null }>(
    'SELECT prefixes_numerotation FROM parametres_filiale WHERE filiale_id = ?',
    [filialeId],
  );
  return lirePrefixes(fiche?.prefixes_numerotation)[nature] || defaut;
}
