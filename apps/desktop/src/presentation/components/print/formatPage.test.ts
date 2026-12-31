import { describe, expect, it } from 'vitest';
import { appliquerFormatImpression, formatImpression, installerFormatImpression, REGLES_PAGE, type ZoneFormat } from './formatPage';

/** Une zone d'impression de test : ses classes, et les sélecteurs qu'elle contient. */
function zone(classes: string[], contient: string[] = []): ZoneFormat {
  return {
    classList: { contains: (c) => classes.includes(c) },
    querySelector: (s) => (contient.includes(s) ? {} : null),
  };
}

/** Le strict nécessaire d'un document : une zone d'impression ou pas, et un `head`. */
function documentDeTest(zoneImpression: ZoneFormat | null) {
  const elements = new Map<string, { id: string; textContent: string; dataset: Record<string, string> }>();
  const head: unknown[] = [];
  const doc = {
    zone: zoneImpression,
    getElementById: (id: string) => (id === 'zone-impression' ? doc.zone : elements.get(id) ?? null),
    createElement: () => ({ id: '', textContent: '', dataset: {} }),
    head: { appendChild: (e: { id: string; textContent: string; dataset: Record<string, string> }) => { head.push(e); elements.set(e.id, e); } },
  };
  return { doc, head, style: () => elements.get('format-impression') };
}

describe('formatImpression', () => {
  it('sans zone d’impression, c’est l’écran qui s’imprime', () => {
    expect(formatImpression(null)).toBe('ecran');
  });

  it('le ticket garde le papier de la thermique et ses 4 mm', () => {
    expect(formatImpression(zone(['ticket']))).toBe('ticket');
    expect(REGLES_PAGE.ticket).not.toContain('size');
  });

  it('une pièce A4 sort debout, à 10 mm', () => {
    expect(formatImpression(zone(['apercu-impression']))).toBe('a4-portrait');
    expect(formatImpression(zone(['liasse']))).toBe('a4-portrait');
    expect(REGLES_PAGE['a4-portrait']).toBe('@page { size: A4 portrait; margin: 10mm; }');
  });

  it('une feuille couchée couche l’impression', () => {
    expect(formatImpression(zone(['apercu-impression'], ['.document-paysage']))).toBe('a4-paysage');
  });

  it('aucune règle ne nomme sa page : un nom de page casse les pieds de tableau', () => {
    for (const regle of Object.values(REGLES_PAGE)) expect(regle).toMatch(/^@page \{/);
  });
});

describe('appliquerFormatImpression', () => {
  it('pose une seule balise et la réécrit selon ce qui s’imprime', () => {
    const { doc, head, style } = documentDeTest(zone(['apercu-impression'], ['.document-paysage']));
    expect(appliquerFormatImpression(doc as unknown as Document)).toBe('a4-paysage');
    expect(style()?.textContent).toBe(REGLES_PAGE['a4-paysage']);

    doc.zone = null;
    expect(appliquerFormatImpression(doc as unknown as Document)).toBe('ecran');
    expect(style()?.textContent).toBe(REGLES_PAGE.ecran);
    expect(head).toHaveLength(1);
  });
});

describe('installerFormatImpression', () => {
  it('suit Ctrl+P : le format est reposé à chaque `beforeprint`', () => {
    const { doc, style } = documentDeTest(null);
    const ecouteurs = new Map<string, () => void>();
    const fenetre = {
      document: doc,
      addEventListener: (type: string, f: () => void) => ecouteurs.set(type, f),
      removeEventListener: (type: string) => ecouteurs.delete(type),
    };
    const desinstaller = installerFormatImpression(fenetre as unknown as Window);
    expect(style()?.dataset.format).toBe('ecran');

    doc.zone = zone(['ticket']);
    ecouteurs.get('beforeprint')?.();
    expect(style()?.dataset.format).toBe('ticket');

    desinstaller();
    expect(ecouteurs.has('beforeprint')).toBe(false);
  });
});
