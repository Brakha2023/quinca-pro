import {
  demandeCreationEtablissement, demandeModificationEtablissement, messageRefusCreationEtablissement,
  messageRefusFermetureEtablissement, messageRefusModificationEtablissement, messageRefusReouvertureEtablissement,
  type EtablissementForm, type ModificationEtablissementForm,
} from '../../core/parametres';
import { appelerFonctionServeur } from './fonctionServeur';

/**
 * Ouvre un établissement sur le serveur, avec son dépôt principal et sa caisse
 * principale (`creer_etablissement`, migration 20261227100000).
 *
 * En ligne, comme la création d'un compte, et pour la même raison de fond :
 * le serveur vérifie le code parmi **tous** les établissements, fermés
 * compris, et fait le tout d'un seul geste. Une écriture locale envoyée plus
 * tard pourrait échouer après coup, et laisser un établissement sans caisse.
 *
 * L'établissement redescend ensuite par la synchronisation : l'annuaire des
 * filiales va à chacun, son dépôt et sa caisse aux directeurs.
 */

const HORS_LIGNE = 'Serveur injoignable : un établissement se crée en ligne. Réessayez dès que le réseau revient.';

export async function creerEtablissement(form: EtablissementForm): Promise<string> {
  const id = await appelerFonctionServeur('creer_etablissement', demandeCreationEtablissement(form), {
    horsLigne: HORS_LIGNE,
    refus: messageRefusCreationEtablissement,
  });
  if (typeof id !== 'string') throw new Error('Le serveur n’a pas rendu l’identifiant de l’établissement créé.');
  return id;
}

/**
 * Modifier, fermer, rouvrir (migration 20261227200000) : en ligne aussi. Le
 * serveur vérifie un nom parmi les établissements fermés, et les obstacles à
 * la fermeture sur tout — comptes, transferts — quand le poste n'en voit que
 * ce qu'il a reçu. Le changement redescend ensuite par la synchronisation.
 */
export async function modifierEtablissement(id: string, form: ModificationEtablissementForm): Promise<void> {
  await appelerFonctionServeur('modifier_etablissement', demandeModificationEtablissement(id, form), {
    horsLigne: 'Serveur injoignable : un établissement se modifie en ligne. Réessayez dès que le réseau revient.',
    refus: messageRefusModificationEtablissement,
  });
}

export async function fermerEtablissement(id: string): Promise<void> {
  await appelerFonctionServeur('fermer_etablissement', { p_id: id }, {
    horsLigne: 'Serveur injoignable : un établissement se ferme en ligne. Réessayez dès que le réseau revient.',
    refus: messageRefusFermetureEtablissement,
  });
}

export async function rouvrirEtablissement(id: string): Promise<void> {
  await appelerFonctionServeur('rouvrir_etablissement', { p_id: id }, {
    horsLigne: 'Serveur injoignable : un établissement se rouvre en ligne. Réessayez dès que le réseau revient.',
    refus: messageRefusReouvertureEtablissement,
  });
}
