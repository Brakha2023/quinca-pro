/**
 * Le refus d'une fonction du serveur, dit à l'écran.
 *
 * Certains gestes ne sont pas des écritures locales-d'abord : un compte de
 * connexion, un établissement naissent, changent ou ferment sur le serveur,
 * par une fonction SQL réservée au superadministrateur. Ces fonctions refusent en français
 * (`raise exception`, code P0001) : leur message passe tel quel. Les autres
 * codes viennent de PostgREST ou de Postgres et ne disent rien à un gérant ;
 * on les traduit.
 */

export interface FonctionServeur {
  /** Ce que la fonction fait, en sujet de phrase : « La création de compte ». */
  geste: string;
  /** La migration qui l'installe, à nommer quand elle manque. */
  migration: string;
  /** À qui elle est réservée, pour un refus de droits : « seul le superadministrateur crée des comptes. » */
  reservee: string;
}

export function messageRefusServeur(
  erreur: { code?: string | null; message?: string | null },
  fonction: FonctionServeur,
): string {
  const message = erreur.message ?? '';
  switch (erreur.code) {
    case 'P0001':
      return message;
    // PGRST202 : PostgREST ne connaît pas la fonction ; 42883 : Postgres non plus.
    case 'PGRST202':
    case '42883':
      return `${fonction.geste} n’est pas encore installée sur le serveur : appliquez la migration ${fonction.migration} (Supabase → SQL Editor).`;
    case '42501':
      return `Le serveur refuse : ${fonction.reservee}`;
    default:
      return `${fonction.geste} a été refusée par le serveur : ${message}`;
  }
}
