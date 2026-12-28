import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NATURES_DOCUMENTS, lirePrefixes, normaliserPrefixe, prefixesParDefaut } from './entreprise';
import { NATURES_PIECES, estNaturePiece, prefixeParDefaut, prefixesPiecesParDefaut } from './numerotation';

/**
 * Le catalogue des pièces numérotées, et surtout sa **correspondance avec le
 * code**.
 *
 * Ce réglage a été décoratif pendant toute la vie du projet : l'écran
 * enregistrait des préfixes que personne ne relisait, et annonçait « Les pièces
 * créées ensuite les porteront ». Il offrait huit réglages dont trois ne
 * correspondaient à aucune pièce numérotée, et en taisait quinze. Les tests
 * ci-dessous existent pour que cela ne puisse pas recommencer : ils lisent les
 * dépôts et exigent la correspondance **dans les deux sens**.
 */

/** Les sources de l'application, tests exclus. */
function sources(): string[] {
  const racine = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '');
  const fichiers: string[] = [];
  const parcourir = (dossier: string) => {
    for (const entree of readdirSync(dossier, { withFileTypes: true })) {
      const chemin = `${dossier}/${entree.name}`;
      if (entree.isDirectory()) parcourir(chemin);
      else if (/\.tsx?$/.test(entree.name) && !entree.name.includes('.test.')) fichiers.push(chemin);
    }
  };
  parcourir(racine);
  return fichiers;
}

/** Les natures que le code demande vraiment, via `prefixePiece`/`prefixePieceDe`. */
function naturesDemandees(): Set<string> {
  const demandees = new Set<string>();
  for (const fichier of sources()) {
    const texte = readFileSync(fichier, 'utf8');
    for (const appel of texte.matchAll(/prefixePiece(?:De)?\([^)]*\)/g)) {
      for (const nature of appel[0].matchAll(/'([a-z_]+)'/g)) demandees.add(nature[1]!);
    }
  }
  return demandees;
}

describe('catalogue des pièces numérotées', () => {
  it('lit bien les sources — sans quoi les tests suivants ne prouveraient rien', () => {
    expect(sources().length).toBeGreaterThan(200);
    expect(naturesDemandees().size).toBeGreaterThan(15);
  });

  it('ne décrit aucune nature que le code ne numérote pas', () => {
    // Une nature sans appelant est un réglage que le gérant peut changer sans
    // qu'aucune pièce n'en tienne compte. C'était le cas de `FAC`, `BL` et
    // `JRN` : trois champs qui ne commandaient rien.
    const demandees = naturesDemandees();
    const decoratives = NATURES_PIECES.filter((n) => !demandees.has(n.id)).map((n) => n.id);
    expect(decoratives, `natures qu'aucun dépôt ne demande : ${decoratives.join(', ')}`).toEqual([]);
  });

  it('ne laisse aucune pièce numérotée hors du catalogue', () => {
    // L'inverse : un préfixe que le code émet sans que le gérant puisse le
    // régler. Quinze étaient dans ce cas — dont `ACH`, `RGF`, `AVS`, `TSF`.
    const inconnues = [...naturesDemandees()].filter((n) => !estNaturePiece(n));
    expect(inconnues, `natures hors catalogue : ${inconnues.join(', ')}`).toEqual([]);
  });

  it('donne des préfixes qui se dictent au téléphone', () => {
    for (const nature of NATURES_PIECES) {
      // Majuscules, sans accent ni ponctuation, cinq caractères au plus : un
      // préfixe se lit à voix haute et se recopie sur un cahier.
      expect(normaliserPrefixe(nature.prefixe_defaut), nature.id).toBe(nature.prefixe_defaut);
      expect(nature.prefixe_defaut.length, nature.id).toBeGreaterThanOrEqual(2);
    }
  });

  it('nomme et explique chaque nature', () => {
    for (const nature of NATURES_PIECES) {
      expect(nature.libelle.length, nature.id).toBeGreaterThan(2);
      // Le détail s'affiche sous le champ : c'est lui qui dit au gérant ce
      // qu'il renomme. Un réglage sans explication se règle au hasard.
      expect(nature.detail.length, nature.id).toBeGreaterThan(10);
    }
  });

  it('n’a pas deux fois la même clé', () => {
    expect(new Set(NATURES_PIECES.map((n) => n.id)).size).toBe(NATURES_PIECES.length);
  });

  it('garde trace des deux préfixes partagés, qui sont un héritage et non un choix', () => {
    // `TRF` désigne un transfert de fonds **et** un transfert entre dépôts ;
    // `DEP` une dépense de guichet **et** une dépense du module Dépense. Les
    // pièces vivent dans des journaux différents, donc rien ne se télescope en
    // base — mais un numéro lu seul ne dit pas de quoi il parle. Ce test
    // n'exige pas de corriger : il empêche de croire que c'est fortuit, et
    // tombera le jour où quelqu'un tranche, ce qui est le bon moment pour
    // reprendre ce commentaire.
    const parPrefixe = new Map<string, string[]>();
    for (const n of NATURES_PIECES) {
      parPrefixe.set(n.prefixe_defaut, [...(parPrefixe.get(n.prefixe_defaut) ?? []), n.id]);
    }
    const partages = [...parPrefixe.entries()].filter(([, ids]) => ids.length > 1);
    expect(Object.fromEntries(partages)).toEqual({
      TRF: ['transfert_fonds', 'transfert_depot'],
      DEP: ['operation_depense', 'depense'],
    });
  });
});

describe('les deux listes ne se confondent plus', () => {
  it('sépare les pièces imprimées des pièces numérotées', () => {
    // `NATURES_DOCUMENTS` décrit ce qui s'imprime — format, logo, papier ;
    // `NATURES_PIECES` ce qui se numérote. Un journal s'imprime sans se
    // numéroter, une avance sur salaire se numérote sans modèle à elle.
    const imprimees = new Set(NATURES_DOCUMENTS.map((n) => n.id));
    const numerotees = new Set(NATURES_PIECES.map((n) => n.id));
    expect(imprimees.has('journal')).toBe(true);
    expect(numerotees.has('journal')).toBe(false);
    expect(numerotees.has('avance_salaire')).toBe(true);
    expect(imprimees.has('avance_salaire')).toBe(false);
  });

  it('ne laisse plus NATURES_DOCUMENTS porter un préfixe', () => {
    // Le champ existait et personne ne s'en servait pour numéroter : c'est de
    // là que venait la confusion.
    for (const nature of NATURES_DOCUMENTS) {
      expect(nature, nature.id).not.toHaveProperty('prefixe_defaut');
    }
  });
});

describe('prefixesParDefaut et lirePrefixes', () => {
  it('rend un préfixe pour chaque nature numérotée', () => {
    expect(prefixesParDefaut()).toEqual(prefixesPiecesParDefaut());
    expect(Object.keys(prefixesParDefaut())).toHaveLength(NATURES_PIECES.length);
  });

  it('relit ce qui a été enregistré', () => {
    const relus = lirePrefixes(JSON.stringify({ vente: 'TKT', reglement_client: 'RCU' }));
    expect(relus.vente).toBe('TKT');
    expect(relus.reglement_client).toBe('RCU');
    // Les natures absentes du JSON gardent leur préfixe livré.
    expect(relus.livraison).toBe(prefixeParDefaut('livraison'));
  });

  it('retombe sur le livré plutôt que de rendre une pièce sans préfixe', () => {
    // Un réglage illisible ne doit jamais empêcher de numéroter : une pièce
    // sans numéro, c'est un client qui attend au comptoir.
    for (const json of [null, undefined, '', 'pas du json', '{"vente":""}', '{"vente":"!!!"}', '[]']) {
      expect(lirePrefixes(json).vente, JSON.stringify(json)).toBe('VNT');
    }
  });

  it('ignore une nature inconnue de cette version', () => {
    // Un poste resté en arrière lit un JSON plus récent que lui : il garde ses
    // propres natures et laisse tomber le reste, sans échouer.
    const relus = lirePrefixes(JSON.stringify({ nature_future: 'FUT', vente: 'TKT' }));
    expect(relus).not.toHaveProperty('nature_future');
    expect(relus.vente).toBe('TKT');
  });
});

describe('prefixeParDefaut', () => {
  it('rend le préfixe livré d’une nature connue', () => {
    expect(prefixeParDefaut('vente')).toBe('VNT');
    expect(prefixeParDefaut('avance_salaire')).toBe('AVS');
  });

  it('rend une chaîne vide pour une nature inconnue, sans lever', () => {
    // L'appelant retombe alors sur ce que la filiale a réglé ; lever ici
    // ferait perdre la pièce pour un réglage.
    expect(prefixeParDefaut('nature_qui_nexiste_pas')).toBe('');
  });
});
