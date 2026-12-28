import { demandeCreationCompte, messageRefusCreation, type CompteForm } from '../../core/parametres';
import { appelerFonctionServeur } from './fonctionServeur';

/**
 * Crée un compte de connexion et sa fiche, sur le serveur.
 *
 * Ce n'est pas une écriture locale-d'abord, et c'est voulu : un compte de
 * connexion vit dans Supabase Auth, que le poste ne peut pas écrire — sa clé
 * est publique. La fonction `creer_compte` (migration 20261227000000) le fait
 * à sa place, et seulement pour un superadministrateur. Sans réseau, rien ne
 * part et rien n'attend dans la file d'envoi : on le dit, on réessaiera.
 *
 * La fiche (`utilisateurs`) redescend ensuite par la synchronisation, comme
 * n'importe quelle ligne écrite ailleurs.
 */

const HORS_LIGNE = 'Serveur injoignable : un compte se crée en ligne. Réessayez dès que le réseau revient.';

export async function creerCompte(form: CompteForm): Promise<string> {
  const id = await appelerFonctionServeur('creer_compte', demandeCreationCompte(form), {
    horsLigne: HORS_LIGNE,
    refus: messageRefusCreation,
  });
  if (typeof id !== 'string') throw new Error('Le serveur n’a pas rendu l’identifiant du compte créé.');
  return id;
}
