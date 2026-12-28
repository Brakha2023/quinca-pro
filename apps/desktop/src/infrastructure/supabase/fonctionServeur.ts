import { estErreurReseau, supabase } from './client';

/**
 * Appelle une fonction SQL du serveur, en ligne ou pas du tout.
 *
 * Ce n'est pas le chemin ordinaire du poste : d'habitude on écrit dans la base
 * locale, et la file d'envoi s'en charge quand le réseau revient. Les gestes
 * qui passent par ici — créer un compte de connexion, ouvrir, modifier, fermer
 * ou rouvrir un établissement — ne peuvent pas attendre ainsi : le poste n'a
 * que la clé publique, et seul le serveur voit tout ce qu'ils doivent
 * vérifier. Sans réseau, rien ne part et rien n'attend : on
 * le dit, avec la phrase de l'appelant.
 *
 * Rend ce que la fonction renvoie ; un refus devient une `Error` dont le
 * message se lit tel quel à l'écran (`refus` le traduit).
 */
export async function appelerFonctionServeur(
  fonction: string,
  args: object,
  messages: {
    horsLigne: string;
    refus: (erreur: { code?: string | null; message?: string | null }) => string;
  },
): Promise<unknown> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error(messages.horsLigne);

  let reponse: Awaited<ReturnType<typeof supabase.rpc>>;
  try {
    reponse = await supabase.rpc(fonction, args);
  } catch (erreur) {
    if (estErreurReseau(erreur)) throw new Error(messages.horsLigne, { cause: erreur });
    throw erreur;
  }

  const { data, error } = reponse;
  if (error) {
    if (estErreurReseau(error.message)) throw new Error(messages.horsLigne);
    throw new Error(messages.refus(error));
  }
  return data;
}
