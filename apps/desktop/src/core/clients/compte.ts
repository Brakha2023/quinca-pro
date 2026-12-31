import { arrondirMontant } from '../commun/prix';
import { JOURS_PERIODE_REGLEMENT, type Client } from './client';
import { imputeParFacture, imputeParVersement, type ImputationClient } from './imputation';
import { LIBELLES_TYPE_REGLEMENT, type ReglementClient } from './reglement';

/** Facture (vente) telle que vue par le compte client. */
export interface FactureClient {
  id: string;
  numero: string;
  date_vente: string;
  total_ttc: number;
  reste_a_payer: number;
  statut: string;
}

/** Ligne du relevé de compte client : facture = débit (le client doit), règlement = crédit. */
export interface LigneReleveClient {
  date: string;
  piece: string;
  designation: string;
  facture: number;
  reglement: number;
  /** Avoir (acompte) disponible après l'opération : partie négative du solde. */
  disponibilite: number;
  solde: number;
  /** Le versement dont la ligne est issue : c'est sur lui que portent « Modifier » et « Annuler ». */
  reglementId?: string;
  /**
   * `ANNULE` : la ligne d'un versement depuis annulé, à sa date d'origine ;
   * `ANNULATION` : la ligne qui le contre-passe, à la date de l'annulation.
   */
  etat?: 'ANNULE' | 'ANNULATION';
}

/**
 * Numéros des factures réglées par chaque versement, dans l'ordre des
 * factures. Une facture absente du poste (sortie de la fenêtre) est omise.
 */
export function facturesRegleesParVersement(
  imputations: readonly Pick<ImputationClient, 'reglement_id' | 'vente_id'>[],
  factures: ReadonlyArray<Pick<FactureClient, 'id' | 'numero' | 'date_vente'>>,
): Map<string, string[]> {
  const parId = new Map(factures.map((f) => [f.id, f]));
  const numeros = new Map<string, Array<Pick<FactureClient, 'numero' | 'date_vente'>>>();
  for (const i of imputations) {
    const f = parId.get(i.vente_id);
    if (f) numeros.set(i.reglement_id, [...(numeros.get(i.reglement_id) ?? []), f]);
  }
  return new Map([...numeros].map(([r, fs]) => [r, fs.sort((a, b) => a.date_vente.localeCompare(b.date_vente)).map((f) => f.numero)]));
}

/** Désignation d'un versement : bon payé au comptoir, factures réglées, ou avance. */
export function designationVersement(
  r: Pick<ReglementClient, 'vente_id'>,
  factures: readonly string[] | undefined,
): string {
  if (r.vente_id) return 'Bon payé';
  if (factures && factures.length > 0) return `${factures.length > 1 ? 'Factures réglées' : 'Facture réglée'} : ${factures.join(', ')}`;
  return 'Avance payée';
}

/**
 * Relevé chronologique : solde d'ouverture, puis chaque facture (non annulée)
 * et chaque règlement, avec solde cumulé. Le solde final est la créance du
 * compte (négatif = avoir). Un versement imputé nomme les factures qu'il règle.
 *
 * Un versement **annulé** reste au relevé, à sa date, et une seconde ligne le
 * contre-passe à la date de l'annulation, avec le motif : le solde de
 * l'époque se relit tel qu'il était, et le solde final ne le compte plus —
 * c'est ce que dit le serveur, qui l'a retiré du cumul.
 */
export function construireReleveClient(
  client: Pick<Client, 'solde_initial' | 'date_effet_solde'>,
  factures: Array<Pick<FactureClient, 'numero' | 'date_vente' | 'total_ttc' | 'statut'> & { id?: string }>,
  reglements: Array<Pick<ReglementClient, 'numero' | 'date_reglement' | 'montant' | 'type_reglement' | 'vente_id'> & {
    id?: string; annule_le?: string | null; motif_annulation?: string | null;
  }>,
  imputations: readonly Pick<ImputationClient, 'reglement_id' | 'vente_id'>[] = [],
): LigneReleveClient[] {
  const reglees = facturesRegleesParVersement(imputations, factures.filter((f): f is typeof f & { id: string } => Boolean(f.id)));
  const evenements: Array<Omit<LigneReleveClient, 'disponibilite' | 'solde'>> = [
    ...factures.filter((f) => f.statut !== 'ANNULEE').map((f) => ({ date: f.date_vente, piece: f.numero, designation: 'Facture', facture: f.total_ttc, reglement: 0 })),
    ...reglements.flatMap((r) => {
      const mode = LIBELLES_TYPE_REGLEMENT[r.type_reglement];
      if (!r.annule_le) {
        return [{ date: r.date_reglement, piece: r.numero, designation: `${designationVersement(r, r.id ? reglees.get(r.id) : undefined)} (${mode})`, facture: 0, reglement: r.montant, reglementId: r.id }];
      }
      return [
        { date: r.date_reglement, piece: r.numero, designation: `Versement (${mode}) — annulé`, facture: 0, reglement: r.montant, reglementId: r.id, etat: 'ANNULE' as const },
        { date: r.annule_le, piece: r.numero, designation: `Annulation du versement${r.motif_annulation ? ` : ${r.motif_annulation}` : ''}`, facture: 0, reglement: -r.montant, reglementId: r.id, etat: 'ANNULATION' as const },
      ];
    }),
  ].sort((a, b) => a.date.localeCompare(b.date));
  let solde = client.solde_initial;
  const releve: LigneReleveClient[] = [{ date: client.date_effet_solde ?? '', piece: '', designation: 'Solde initial', facture: 0, reglement: 0, disponibilite: Math.max(-solde, 0), solde }];
  for (const e of evenements) {
    solde = arrondirMontant(solde + e.facture - e.reglement);
    releve.push({ ...e, disponibilite: Math.max(-solde, 0), solde });
  }
  return releve;
}

export interface VersementLettre {
  reglement_id: string;
  /**
   * Bon payé = règlement d'une vente au comptoir ; factures réglées =
   * versement imputé sur une ou plusieurs factures ; avance payée = acompte libre.
   */
  nature: 'BON_PAYE' | 'FACTURES_REGLEES' | 'AVANCE_PAYEE';
  apport: number;
  utilise: number;
  disponibilite: number;
}

/**
 * Lettrage des versements d'un client : un « bon payé » est entièrement
 * utilisé par sa vente ; un versement imputé est utilisé d'emblée à hauteur de
 * ses imputations ; le reste d'un versement (toute l'« avance payée ») est
 * consommé, dans l'ordre chronologique (FIFO), par la part à crédit des ventes
 * postérieures qui n'a pas été réglée directement ni par imputation. Ce qui
 * reste est la disponibilité du versement.
 */
export function lettrerVersements(
  tousReglements: Array<Pick<ReglementClient, 'id' | 'date_reglement' | 'montant' | 'vente_id'> & { annule_le?: string | null }>,
  factures: Array<Pick<FactureClient, 'id' | 'date_vente' | 'total_ttc' | 'statut'>>,
  imputations: readonly ImputationClient[] = [],
): VersementLettre[] {
  // Un versement annulé n'apporte plus rien : il n'est pas lettré.
  const reglements = tousReglements.filter((r) => !r.annule_le);
  // Une imputation sur une facture annulée ne paie plus rien : l'argent
  // redevient une avance, comme le solde du compte le dit déjà. Une facture
  // absente du poste (sortie de la fenêtre) garde, elle, ce qui lui a été imputé.
  const annulees = new Set(factures.filter((f) => f.statut === 'ANNULEE').map((f) => f.id));
  const valables = imputations.filter((i) => !annulees.has(i.vente_id));
  const regleDirectement = imputeParFacture(valables);
  for (const r of reglements) if (r.vente_id) regleDirectement.set(r.vente_id, (regleDirectement.get(r.vente_id) ?? 0) + r.montant);
  const imputeVersement = imputeParVersement(valables);

  type Evt = { date: string; type: 'AVANCE'; r: (typeof reglements)[number] } | { date: string; type: 'FACTURE'; aCouvrir: number };
  const evenements: Evt[] = [
    ...reglements.filter((r) => !r.vente_id).map((r) => ({ date: r.date_reglement, type: 'AVANCE' as const, r })),
    ...factures.filter((f) => f.statut !== 'ANNULEE').map((f) => ({ date: f.date_vente, type: 'FACTURE' as const, aCouvrir: Math.max(f.total_ttc - (regleDirectement.get(f.id) ?? 0), 0) })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  const avances: VersementLettre[] = [];
  for (const e of evenements) {
    if (e.type === 'AVANCE') {
      const impute = Math.min(imputeVersement.get(e.r.id) ?? 0, e.r.montant);
      avances.push({ reglement_id: e.r.id, nature: impute > 0 ? 'FACTURES_REGLEES' : 'AVANCE_PAYEE', apport: e.r.montant, utilise: impute, disponibilite: arrondirMontant(e.r.montant - impute) });
      continue;
    }
    let reste = e.aCouvrir;
    for (const a of avances) {
      if (reste <= 0) break;
      const pris = Math.min(a.disponibilite, reste);
      a.utilise = arrondirMontant(a.utilise + pris);
      a.disponibilite = arrondirMontant(a.disponibilite - pris);
      reste -= pris;
    }
  }
  const bons: VersementLettre[] = reglements.filter((r) => r.vente_id).map((r) => ({ reglement_id: r.id, nature: 'BON_PAYE', apport: r.montant, utilise: r.montant, disponibilite: 0 }));
  return [...avances, ...bons];
}

export const LIBELLES_NATURE_VERSEMENT: Record<VersementLettre['nature'], string> = { BON_PAYE: 'Bon payé', FACTURES_REGLEES: 'Factures réglées', AVANCE_PAYEE: 'Avance payée' };

/** Date limite de paiement d'une facture selon la période de règlement du client. */
export function echeanceFacture(dateVente: string, periode: Client['periode_reglement']): Date {
  const d = new Date(dateVente);
  d.setDate(d.getDate() + (periode ? JOURS_PERIODE_REGLEMENT[periode] : 0));
  return d;
}

export interface ContexteRelanceClient {
  filiale: { nom: string; telephone?: string | null };
  client: Pick<Client, 'raison_sociale' | 'civilite' | 'contact' | 'solde_actuel' | 'periode_reglement'>;
  /** `reste_du` : ce qu'il reste vraiment à payer (voir `restesDusFactures`), pas la part à crédit du jour de la vente. */
  facturesImpayees: Array<Pick<FactureClient, 'numero' | 'date_vente'> & { reste_du: number }>;
  signataire: string;
  aujourdhui?: Date;
}

/** Objet et corps d'un e-mail de relance client : factures impayées (avec retard) et solde dû. */
export function composerRelanceClient(ctx: ContexteRelanceClient, formaterMontant: (n: number) => string, formaterDate: (iso: string | null) => string): { objet: string; corps: string } {
  const auj = ctx.aujourdhui ?? new Date();
  const civ = [ctx.client.civilite, ctx.client.contact ?? ctx.client.raison_sociale].filter(Boolean).join(' ');
  const lignes: string[] = [`Bonjour ${civ},`, ''];
  if (ctx.facturesImpayees.length > 0) {
    lignes.push('Sauf erreur de notre part, les factures suivantes restent impayées :');
    for (const f of ctx.facturesImpayees) {
      const retard = Math.floor((auj.getTime() - echeanceFacture(f.date_vente, ctx.client.periode_reglement).getTime()) / 86_400_000);
      lignes.push(`  - ${f.numero} du ${formaterDate(f.date_vente)} — reste dû ${formaterMontant(f.reste_du)}${retard > 0 ? ` (échue depuis ${retard} jour${retard > 1 ? 's' : ''})` : ''}`);
    }
    lignes.push('');
  }
  lignes.push(`Le solde de votre compte s'élève à ${formaterMontant(Math.max(ctx.client.solde_actuel, 0))}. Nous vous remercions de bien vouloir le régulariser dans les meilleurs délais.`);
  lignes.push('', 'Restant à votre disposition,', ctx.signataire, ctx.filiale.nom + (ctx.filiale.telephone ? ` · ${ctx.filiale.telephone}` : ''));
  return { objet: `Relance — solde de votre compte chez ${ctx.filiale.nom} : ${formaterMontant(Math.max(ctx.client.solde_actuel, 0))}`, corps: lignes.join('\n') };
}
