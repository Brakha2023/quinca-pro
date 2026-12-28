import {
  codePosteValide, formaterNumeroCourt, genererCodePoste, genererNumeroPiece,
} from '../../core/commun/numerotation';

/**
 * Identité de la machine, et non de la filiale ni de l'utilisateur : deux
 * caisses côte à côte doivent avoir deux codes, même sous le même compte.
 * D'où le stockage local plutôt que la base synchronisée.
 */
const CLE = 'quinca-poste';
/** Ancienne clé, quand le poste ne portait que son code. Relue une fois, puis reprise. */
const CLE_HERITEE = 'quinca-code-poste';

/**
 * Ce que la machine retient d'elle-même.
 *
 * Le code et les compteurs tiennent dans **une seule entrée**, et c'est
 * délibéré : s'ils étaient rangés séparément, un effacement partiel laisserait
 * le poste repartir à 1 sous le même code et rééditer des numéros courts déjà
 * donnés. Ensemble, ils se perdent ensemble — et un poste sans code en tire un
 * neuf, donc un espace de numéros neuf.
 */
interface IdentitePoste {
  code: string;
  /** Rang atteint par préfixe (`VNT`, `ENT`…) sur cette machine. */
  sequences: Record<string, number>;
}

/** Identité retenue pour la session quand le stockage local est indisponible (fenêtre privée, WebView verrouillée). */
let secours: IdentitePoste | null = null;

function stockage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function lire(magasin: Storage | null): IdentitePoste | null {
  const brut = magasin?.getItem(CLE) ?? null;
  if (brut !== null) {
    /*
     * L'entrée existe mais ne dit plus rien de lisible — JSON tronqué, code
     * altéré, ou les réglages de caisse qui l'ont longtemps écrasée (ils
     * partageaient la clé, voir `poste.store`). Le poste a pu numéroter sous un
     * code qu'on ne connaît plus : on n'en reprend aucun, pas même l'ancienne
     * clé, et un code neuf ouvre un espace de numéros neuf.
     */
    try {
      const valeur = JSON.parse(brut) as Partial<IdentitePoste> | null;
      const code = codePosteValide(valeur?.code);
      if (!code) return null;
      const sequences = valeur?.sequences;
      return {
        code,
        // Un compteur illisible ne doit pas emporter le code avec lui : on
        // repart des compteurs vides, le code — qui porte l'unicité — reste.
        sequences: sequences && typeof sequences === 'object' ? { ...sequences } : {},
      };
    } catch {
      return null;
    }
  }
  /*
   * Poste d'avant les numéros courts : il garde son code, et commence à
   * compter. Une seule fois — l'ancienne clé s'efface dès l'identité écrite,
   * sinon un effacement de l'entrée la ferait relire, compteurs à zéro, et
   * rééditer des numéros courts déjà donnés.
   */
  const herite = codePosteValide(magasin?.getItem(CLE_HERITEE));
  if (!herite) return null;
  const reprise: IdentitePoste = { code: herite, sequences: {} };
  if (ecrire(magasin, reprise)) {
    try {
      magasin?.removeItem(CLE_HERITEE);
    } catch {
      // Effacement refusé : l'entrée écrite passe de toute façon devant.
    }
  }
  return reprise;
}

/** Écrit l'identité ; faux quand le stockage la refuse. */
function ecrire(magasin: Storage | null, identite: IdentitePoste): boolean {
  if (!magasin) return false;
  try {
    magasin.setItem(CLE, JSON.stringify(identite));
    return true;
  } catch {
    // Stockage en lecture seule : l'identité vaut pour cette session seulement.
    return false;
  }
}

/** Identité de ce poste, tirée au premier appel puis mémorisée. */
function identite(): { valeur: IdentitePoste; magasin: Storage | null } {
  const magasin = stockage();
  const connue = lire(magasin);
  if (connue) {
    secours = connue;
    return { valeur: connue, magasin };
  }
  const neuve = secours ?? { code: genererCodePoste(), sequences: {} };
  secours = neuve;
  ecrire(magasin, neuve);
  return { valeur: neuve, magasin };
}

/**
 * Code de ce poste, stable d'un démarrage à l'autre : il préfixe toutes les
 * pièces créées ici, de sorte que deux postes hors ligne ne tirent jamais
 * dans le même espace de numéros.
 */
export function codePoste(): string {
  return identite().valeur.code;
}

/** Numéro d'une pièce créée sur ce poste (voir {@link genererNumeroPiece}). */
export function numeroPiece(prefixe: string, date?: Date): string {
  return genererNumeroPiece({ prefixe, poste: codePoste(), date });
}

/**
 * Numéro **court** de la prochaine pièce de cette nature sur ce poste :
 * `VNT-AN8-000075`. Le compteur avance d'un cran et est aussitôt mémorisé —
 * un numéro rendu est un numéro consommé, même si l'écriture qui le portait
 * échoue ensuite. Un trou dans la série vaut mieux qu'un doublon.
 */
export function numeroCourt(prefixe: string): string {
  const { valeur, magasin } = identite();
  const sequence = (valeur.sequences[prefixe] ?? 0) + 1;
  valeur.sequences[prefixe] = sequence;
  ecrire(magasin, valeur);
  return formaterNumeroCourt({ prefixe, poste: valeur.code, sequence });
}
