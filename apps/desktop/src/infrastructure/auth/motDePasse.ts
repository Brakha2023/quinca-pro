import { verifierForce } from '../../core/parametres/comptes';
import { calculerEmpreinte } from './empreinteLocale';
import { db } from '../powersync/database';
import { estErreurReseau, supabase } from '../supabase/client';

/**
 * Changement de mot de passe par l'utilisateur lui-même.
 *
 * Trois choses, dans cet ordre, et l'ordre compte :
 *   1. Supabase — c'est lui l'autorité ; s'il refuse, rien ne doit bouger.
 *   2. L'empreinte hors ligne, recalculée : sans elle, le poste continuerait
 *      d'accepter l'ancien mot de passe quand le réseau manque.
 *   3. Le drapeau `doit_changer_mot_de_passe`, qu'on baisse.
 *
 * Il faut le réseau : un mot de passe ne se change pas sur un poste isolé,
 * puisque le serveur doit l'enregistrer. Le message le dit.
 *
 * Les règles du mot de passe vivent dans le cœur (`core/parametres/comptes`) :
 * la création d'un compte les applique aussi, et le serveur les vérifie dans
 * les mêmes mots.
 */

export async function changerMotDePasse(utilisateurId: string, nouveau: string): Promise<void> {
  const faiblesse = verifierForce(nouveau);
  if (faiblesse) throw new Error(faiblesse);

  const { error } = await supabase.auth.updateUser({ password: nouveau });
  if (error) {
    if (estErreurReseau(error)) {
      throw new Error('Serveur injoignable : un mot de passe ne se change qu’en ligne. Réessayez dès que le réseau revient.');
    }
    throw new Error(error.message);
  }

  const empreinte = await calculerEmpreinte(nouveau);
  await db.execute('UPDATE utilisateurs SET empreinte_hors_ligne = ?, doit_changer_mot_de_passe = 0, updated_at = ? WHERE id = ?', [
    empreinte,
    new Date().toISOString(),
    utilisateurId,
  ]);
}
