import { useRef, useState, type ChangeEvent } from 'react';
import { ArrowDownTrayIcon, ArrowUpTrayIcon, CheckIcon } from '@heroicons/react/24/outline';
import * as XLSX from 'xlsx';
import {
  COLONNES_IMPORT_ARTICLES,
  lireGrilleArticles,
  modeleImportArticles,
  preparerImport,
  stockInitialDesLignes,
  type Cellule,
  type LectureImportArticles,
  type LigneImportArticle,
  type ResultatImport,
} from '../../../core/articles';
import { ArticlesRepository } from '../../../infrastructure/powersync/repositories/ArticlesRepository';
import { exporterExcel } from '../../../infrastructure/desktop/exporterExcel';
import { usePermissions } from '../../auth/usePermissions';
import Bouton from '../../components/ui/Bouton';
import Modal from '../../components/ui/Modal';
import { formaterFcfa } from '../../hooks/useFormatage';
import { useRepository } from '../../hooks/useRepository';
import { useNotifier } from '../../notifications/useNotifier';
import { useContexteMouvement } from '../stock/useContexteMouvement';
import { useDepots } from './hooks';

/** Lignes montrées avant de valider : de quoi reconnaître le fichier, pas le relire en entier. */
const APERCU = 5;

const quantite = (q: number) => q.toLocaleString('fr-FR', { maximumFractionDigits: 3 });

function lireFichierExcel(data: ArrayBuffer): LectureImportArticles {
  const workbook = XLSX.read(data, { type: 'array' });
  const sheet = workbook.Sheets[workbook.SheetNames[0] ?? ''];
  if (!sheet) throw new Error('Fichier illisible : aucune feuille de calcul.');
  const grille = XLSX.utils.sheet_to_json<Cellule[]>(sheet, { header: 1, blankrows: false, defval: null, raw: true });
  return lireGrilleArticles(grille);
}

interface FichierLu extends LectureImportArticles {
  nom: string;
  valides: LigneImportArticle[];
  ignores: ResultatImport['ignores'];
}

const bouton = 'flex items-center gap-2 px-4 py-2 font-medium rounded-lg';
const boutonGris = `${bouton} bg-neutral-100 hover:bg-neutral-200 text-neutral-700`;
const boutonPrincipal = `${bouton} bg-primary-600 hover:bg-primary-700 disabled:bg-neutral-300 text-white`;

/**
 * Import d'un catalogue Excel, stock initial compris : ce qu'on fait le jour
 * où la maison passe à QuincaPro.
 *
 * Deux temps. D'abord les **consignes**, lues avant de choisir le fichier —
 * c'est la seule façon qu'elles servent : les colonnes reconnues, leurs autres
 * noms, ce que vaut une colonne absente. Puis la **validation** : le fichier
 * est lu sans rien écrire, la fenêtre montre les colonnes qu'elle y a
 * trouvées, ce qu'elle créera, ce qu'elle écartera et pourquoi, et demande le
 * dépôt où entrera le stock initial. Rien n'est écrit avant « Valider ».
 */
export default function ImportArticlesModal({ filialeId, onClose }: { filialeId: string; onClose: () => void }) {
  const repository = useRepository(ArticlesRepository);
  const notifier = useNotifier();
  const { peut, isLoading: droitsEnLecture } = usePermissions();
  const ctx = useContexteMouvement(filialeId);
  const { depots, isLoading: depotsEnLecture } = useDepots(filialeId, { actifs: true });
  const fichierRef = useRef<HTMLInputElement>(null);
  const [fichier, setFichier] = useState<FichierLu | null>(null);
  const [depotId, setDepotId] = useState('');

  const telechargerModele = async () => {
    try {
      const chemin = await exporterExcel('modele-import-articles', [{ nom: 'Articles', lignes: modeleImportArticles() }]);
      if (chemin) notifier('succes', `Modèle enregistré : ${chemin}`);
    } catch (error) {
      notifier('erreur', error instanceof Error ? error.message : 'Téléchargement impossible.');
    }
  };

  const lire = async (event: ChangeEvent<HTMLInputElement>) => {
    const choisi = event.target.files?.[0];
    if (!choisi) return;
    try {
      const lecture = lireFichierExcel(await choisi.arrayBuffer());
      // Le même tri que l'import, sur le catalogue d'aujourd'hui : l'import le
      // refera dans sa transaction, mais on sait dès maintenant ce qui tombera.
      const { valides, ignores } = preparerImport(lecture.lignes, await repository.codesExistants(filialeId));
      setFichier({ ...lecture, nom: choisi.name, valides, ignores });
    } catch (error) {
      notifier('erreur', error instanceof Error ? error.message : 'Lecture du fichier impossible.');
    } finally {
      if (fichierRef.current) fichierRef.current.value = '';
    }
  };

  const stock = fichier ? stockInitialDesLignes(fichier.valides) : { articles: 0, quantite: 0 };
  /*
   * Tant que le rôle et les dépôts ne sont pas lus, `peut` répond non et la
   * liste est vide : la fenêtre annoncerait « pas le droit » ou « aucun
   * dépôt », et un clic sur Valider importerait sans le stock. On attend.
   */
  const enLecture = droitsEnLecture || depotsEnLecture;
  const peutStock = peut('stock.inventaire');
  const depotRequis = stock.articles > 0 && peutStock;
  const depot = depots.find((d) => d.id === depotId) ?? null;
  const validable = fichier !== null && !enLecture && fichier.valides.length > 0 && (!depotRequis || depot !== null);

  const valider = async () => {
    if (!fichier || !validable) return;
    try {
      const resultat = await repository.importMany(
        filialeId,
        fichier.lignes,
        depotRequis && depot ? { ctx, depotId: depot.id, motif: `Stock initial — import du catalogue « ${fichier.nom} »` } : null,
      );
      const message = [`${resultat.importes} article(s) importé(s).`];
      if (resultat.stockInitial && depot) {
        message.push(`Stock initial de ${resultat.stockInitial.articles} article(s) entré au dépôt ${depot.nom} (bon ${resultat.stockInitial.referenceCourte ?? resultat.stockInitial.reference}).`);
      }
      if (resultat.stockNonSaisi > 0) {
        message.push(`Stock initial de ${resultat.stockNonSaisi} article(s) non saisi : à entrer par Stock → Inventaire.`);
      }
      notifier('succes', message.join(' '));
      const { ignores } = resultat;
      if (ignores.length > 0) {
        const detail = ignores.slice(0, 5).map((i) => `ligne ${i.ligne} (${i.code || '—'}) : ${i.raison}`).join('\n');
        notifier('info', `${ignores.length} ligne(s) ignorée(s) :\n${detail}${ignores.length > 5 ? '\n…' : ''}`);
      }
      onClose();
    } catch (error) {
      notifier('erreur', error instanceof Error ? error.message : "Échec de l'import.");
    }
  };

  const entree = <input ref={fichierRef} type="file" accept=".xlsx,.xls" onChange={lire} className="hidden" data-testid="fichier-articles" />;

  if (!fichier) {
    return (
      <Modal
        titre="Importer un catalogue"
        sousTitre="Articles, prix, stock initial et stock minimum, depuis un classeur Excel"
        largeur="max-w-3xl"
        onClose={onClose}
        pied={
          <>
            <button type="button" onClick={onClose} className={`mr-auto ${boutonGris}`}>Fermer</button>
            <Bouton onClick={telechargerModele} icone={ArrowDownTrayIcon} tailleIcone="w-4 h-4" className={boutonGris} data-testid="telecharger-modele-articles">
              Télécharger le modèle
            </Bouton>
            <Bouton onClick={() => fichierRef.current?.click()} icone={ArrowUpTrayIcon} tailleIcone="w-4 h-4" className={boutonPrincipal} data-testid="choisir-fichier-articles">
              Choisir le fichier
            </Bouton>
          </>
        }
      >
        {entree}
        <div className="space-y-4 text-sm text-neutral-700" data-testid="consignes-import-articles">
          <section>
            <h3 className="font-semibold text-neutral-900">Les colonnes à importer</h3>
            <p className="mt-1">
              Une ligne d’entêtes, puis un article par ligne. Seules <strong>« Code »</strong> et <strong>« Désignation »</strong>{' '}
              sont obligatoires ; les autres colonnes peuvent manquer, et leur ordre n’a pas d’importance. Les lignes de titre
              au-dessus des entêtes et les lignes de total en dessous sont ignorées d’elles-mêmes.
            </p>
            <table className="tableau mt-2 text-xs" data-testid="colonnes-import-articles">
              <thead className="bg-neutral-50 text-neutral-600">
                <tr>
                  <th className="px-2 py-1 text-left">Colonne</th>
                  <th className="px-2 py-1 text-left">Entêtes acceptés</th>
                  <th className="px-2 py-1 text-left">Si elle manque</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {COLONNES_IMPORT_ARTICLES.map((d) => (
                  <tr key={d.colonne} data-testid={`colonne-import-${d.colonne}`}>
                    <td className="px-2 py-1">{d.obligatoire ? <strong>{d.libelle}</strong> : d.libelle}</td>
                    {/*
                      `.tableau` prend la largeur de ses lignes sans les couper : la
                      liste des entêtes, bornée, passe à la ligne, sans quoi « Si
                      elle manque » sortirait de la fenêtre.
                    */}
                    <td className="px-2 py-1 font-mono">
                      <div className="max-w-[26rem] whitespace-normal">{d.entetes.join(', ')}</div>
                    </td>
                    <td className={`px-2 py-1 ${d.obligatoire ? 'text-red-600' : ''}`}>{d.siAbsente}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section>
            <h3 className="font-semibold text-neutral-900">Le stock initial et le stock minimum</h3>
            <ul className="mt-1 list-disc pl-5 space-y-1">
              <li>
                <strong>Stock initial</strong> : la quantité en rayon le jour de l’import, dans l’unité de l’article. Elle
                entre dans le <strong>dépôt que vous choisirez à la validation</strong>, par un seul bon d’inventaire pour
                tout le fichier, valorisée au prix d’achat de la ligne. Il faut la permission « Saisir un inventaire ».
              </li>
              <li><strong>Stock minimum</strong> : le seuil sous lequel l’article passe en alerte de stock.</li>
              <li>Écrivez des nombres, pas des formules. Une quantité négative fait écarter la ligne.</li>
            </ul>
          </section>

          <section>
            <h3 className="font-semibold text-neutral-900">Ce que l’import ne fait pas</h3>
            <ul className="mt-1 list-disc pl-5 space-y-1">
              <li>
                Il <strong>ne modifie jamais</strong> un article déjà au catalogue, ni son stock : une ligne dont le code
                existe est écartée, stock initial compris. Relancer le même fichier n’ajoute rien.
              </li>
              <li>Rien n’est écrit avant que vous ayez validé, et tout passe en une seule fois.</li>
            </ul>
          </section>
        </div>
      </Modal>
    );
  }

  const trouvees = new Map(fichier.colonnes.map((c) => [c.colonne, c]));

  return (
    <Modal
      titre="Valider l'importation"
      sousTitre={`${fichier.nom} — ${fichier.lignes.length} ligne(s) lue(s)`}
      largeur="max-w-3xl"
      onClose={onClose}
      pied={
        <>
          <button type="button" onClick={() => setFichier(null)} className={`mr-auto ${boutonGris}`} data-testid="retour-import-articles">Retour</button>
          <Bouton onClick={() => fichierRef.current?.click()} icone={ArrowUpTrayIcon} tailleIcone="w-4 h-4" className={boutonGris}>
            Changer de fichier
          </Bouton>
          <Bouton onClick={valider} disabled={!validable} icone={CheckIcon} tailleIcone="w-4 h-4" className={boutonPrincipal} data-testid="valider-import-articles">
            Valider l’importation
          </Bouton>
        </>
      }
    >
      {entree}
      <div className="space-y-5 text-sm text-neutral-700">
        <section>
          <h3 className="font-semibold text-neutral-900">Les colonnes trouvées dans le fichier</h3>
          <table className="tableau mt-2 text-xs" data-testid="colonnes-trouvees-articles">
            <tbody className="divide-y divide-neutral-100">
              {COLONNES_IMPORT_ARTICLES.map((d) => {
                const lue = trouvees.get(d.colonne);
                return (
                  <tr key={d.colonne} data-testid={`colonne-trouvee-${d.colonne}`} data-trouvee={lue ? 'oui' : 'non'}>
                    <td className="px-2 py-1 font-medium">{d.libelle}</td>
                    <td className="px-2 py-1">
                      {lue
                        ? <span className="text-green-700">« {lue.entete} », colonne {lue.lettre}</span>
                        : <span className="text-neutral-500">absente — {d.siAbsente}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <section data-testid="bilan-import-articles">
          <h3 className="font-semibold text-neutral-900">
            {fichier.valides.length > 0
              ? `${fichier.valides.length} article(s) à créer`
              : 'Aucun article à créer : toutes les lignes sont écartées'}
          </h3>
          {fichier.valides.length > 0 && (
            <table className="tableau mt-2 text-xs" data-testid="apercu-import-articles">
              <thead className="bg-neutral-50 text-neutral-600">
                <tr>
                  <th className="px-2 py-1 text-left">Code</th>
                  <th className="px-2 py-1 text-left">Désignation</th>
                  <th className="px-2 py-1 text-left">Famille</th>
                  <th className="px-2 py-1 text-right">P. achat</th>
                  <th className="px-2 py-1 text-right">P. vente</th>
                  <th className="px-2 py-1 text-right">Stock initial</th>
                  <th className="px-2 py-1 text-right">Stock min</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {fichier.valides.slice(0, APERCU).map((l) => (
                  <tr key={l.code}>
                    <td className="px-2 py-1 font-mono">{l.code}</td>
                    <td className="px-2 py-1">{l.designation}</td>
                    <td className="px-2 py-1">{l.famille_nom}</td>
                    <td className="px-2 py-1 text-right font-mono">{formaterFcfa(l.prix_achat)}</td>
                    <td className="px-2 py-1 text-right font-mono">{formaterFcfa(l.prix_vente)}</td>
                    <td className="px-2 py-1 text-right font-mono">{(l.stock_initial ?? 0) > 0 ? quantite(l.stock_initial ?? 0) : '—'}</td>
                    <td className="px-2 py-1 text-right font-mono">{(l.stock_min ?? 0) > 0 ? quantite(l.stock_min ?? 0) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {fichier.valides.length > APERCU && <p className="mt-1 text-xs text-neutral-500">… et {fichier.valides.length - APERCU} autre(s).</p>}
        </section>

        {fichier.ignores.length > 0 && (
          <section className="rounded-lg border border-orange-200 bg-orange-50 p-3" data-testid="lignes-ecartees-articles">
            <h3 className="font-semibold text-orange-900">{fichier.ignores.length} ligne(s) écartée(s)</h3>
            <ul className="mt-1 space-y-0.5 text-xs text-orange-900">
              {fichier.ignores.slice(0, 12).map((i) => <li key={i.ligne}>ligne {i.ligne} — {i.code || '—'} : {i.raison}</li>)}
              {fichier.ignores.length > 12 && <li>… et {fichier.ignores.length - 12} autre(s).</li>}
            </ul>
          </section>
        )}

        <section className="rounded-lg border border-neutral-200 p-3" data-testid="depot-import-articles">
          <h3 className="font-semibold text-neutral-900">Dépôt du stock initial</h3>
          {stock.articles === 0 ? (
            <p className="mt-1 text-neutral-600">Le fichier ne porte aucun stock initial : aucun dépôt n’est mouvementé.</p>
          ) : enLecture ? (
            <p className="mt-1 text-neutral-500">Lecture de vos droits et des dépôts…</p>
          ) : !peutStock ? (
            <p className="mt-1 text-orange-800" data-testid="stock-import-sans-droit">
              Le fichier porte le stock initial de {stock.articles} article(s), mais votre rôle ne permet pas de saisir un
              inventaire. Les articles seront créés sans stock ; il s’entrera ensuite par Stock → Inventaire.
            </p>
          ) : depots.length === 0 ? (
            <p className="mt-1 text-red-700" data-testid="stock-import-sans-depot">
              Aucun dépôt actif pour recevoir le stock initial de {stock.articles} article(s). Créez-en un dans l’onglet
              Dépôts, puis revenez valider.
            </p>
          ) : (
            <>
              <p className="mt-1">
                Le stock initial de <strong>{stock.articles} article(s)</strong> ({quantite(stock.quantite)} unité(s) au total)
                entre dans ce dépôt par un bon d’inventaire, valorisé au prix d’achat du fichier.
              </p>
              <select
                value={depotId}
                onChange={(e) => setDepotId(e.target.value)}
                className="mt-2 w-full max-w-sm px-3 py-2 border border-neutral-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                data-testid="select-depot-import"
                aria-label="Dépôt du stock initial"
              >
                <option value="">— Choisir le dépôt —</option>
                {depots.map((d) => <option key={d.id} value={d.id}>{d.nom}</option>)}
              </select>
              {!depot && <p className="mt-1 text-xs text-neutral-500">Choisissez le dépôt pour valider l’importation.</p>}
            </>
          )}
        </section>
      </div>
    </Modal>
  );
}
