import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import {
  Apple,
  ArrowLeft,
  BookOpen,
  ClipboardList,
  Download,
  ExternalLink,
  FileText,
  Film,
  HeartPulse,
  Megaphone,
  Link2,
  Loader2,
  MapPin,
  Package,
  Printer,
  Search,
  Settings2,
  ShoppingBag,
  Sparkles,
  Table2,
  Tag,
  Users,
  X,
} from 'lucide-react';
import { useSession } from '../lib/session';
import { texteErreur } from '../lib/erreurs';
import { lireLesDocuments, urlsDesDocuments, versLeTelechargement } from '../services/documents';
import {
  LIBELLES_GENRE,
  RUBRIQUES,
  SANS_CRITERE,
  comparerDocuments,
  filtrer,
  grouper,
  libelleDeRubrique,
  nomDeTelechargement,
  poidsLisible,
  type Document,
  type GenreDeDocument,
  type Rubrique,
} from '../domain/documents';

/*
  LA BIBLIOTHÈQUE DES THÉRAPEUTES.

  Tout ce qu'une thérapeute doit pouvoir ouvrir sans demander à personne : les
  procédures, la grille tarifaire de SON centre, les guides des appareils, les
  fiches de cas particuliers. Les documents vivaient dans un Drive puis étaient
  recopiés à la main sur un Google Site ; ils sont ici, et le téléphone suffit.

  Trois partis pris d'écran :

    — UN MUR DE DOSSIERS, PAS UNE LISTE. Cent vingt-huit lignes empilées, ça
      ne se lit pas : ça se subit. Dix grandes tuiles, chacune avec son dessin
      et sa couleur, ça se vise du pouce. On reconnaît « Tarifs » à sa pastille
      rose avant même d'avoir lu le mot ;

    — ON NE DESCEND QUE D'UN CRAN. Un dossier s'ouvre sur ses documents, et
      c'est tout : pas de sous-dossier à ouvrir à son tour. Ce qui est rangé
      trop profond n'est jamais relu ;

    — LA RECHERCHE PASSE AU-DESSUS DES MURS. Dès qu'on tape, les dossiers
      s'effacent et les documents de toute la bibliothèque remontent à plat :
      quand on cherche, la rubrique n'intéresse plus, c'est le document qu'on
      veut. On efface, on retrouve le dossier où on en était.
*/

/* Le dessin de chaque rayon. Une thérapeute vise une image avant de lire. */
const DESSIN_DE_RUBRIQUE: Record<Rubrique, typeof FileText> = {
  procedures: ClipboardList,
  tarifs: Tag,
  appareils: Sparkles,
  vente: ShoppingBag,
  nutrition: Apple,
  fiches: HeartPulse,
  a_imprimer: Printer,
  stocks: Package,
  reunions: Users,
  reseaux: Megaphone,
};

/*
  Trois teintes de la charte pour dix rayons : elles alternent pour que deux
  tuiles voisines ne se ressemblent jamais. C'est le dessin qui identifie le
  rayon, la couleur ne fait que le détacher de son voisin.
*/
interface Teinte {
  tuile: string;
  survol: string;
  trait: string;
}
const TEINTES: Record<'marine' | 'rose' | 'violet' | 'ardoise', Teinte> = {
  marine: { tuile: 'bg-marine-100 text-marine-700', survol: 'group-hover:bg-marine-500 group-hover:text-white', trait: 'hover:border-marine-400' },
  rose: { tuile: 'bg-rose-100 text-rose-700', survol: 'group-hover:bg-rose-500 group-hover:text-white', trait: 'hover:border-rose-300' },
  violet: { tuile: 'bg-violet-50 text-violet-600', survol: 'group-hover:bg-violet-500 group-hover:text-white', trait: 'hover:border-violet-200' },
  ardoise: { tuile: 'bg-ardoise-200 text-ardoise-700', survol: 'group-hover:bg-ardoise-600 group-hover:text-white', trait: 'hover:border-ardoise-400' },
};
const TEINTE_DE_RUBRIQUE: Record<Rubrique, keyof typeof TEINTES> = {
  procedures: 'marine',
  tarifs: 'rose',
  appareils: 'violet',
  vente: 'marine',
  nutrition: 'rose',
  fiches: 'violet',
  a_imprimer: 'ardoise',
  stocks: 'marine',
  reunions: 'rose',
  reseaux: 'violet',
};

const ICONE_DU_GENRE: Record<GenreDeDocument, typeof FileText> = {
  pdf: FileText,
  video: Film,
  tableau: Table2,
  lien: Link2,
};

const COULEUR_DU_GENRE: Record<GenreDeDocument, string> = {
  pdf: 'bg-rose-100 text-rose-700',
  video: 'bg-violet-50 text-violet-600',
  tableau: 'bg-marine-100 text-marine-700',
  lien: 'bg-ardoise-200 text-ardoise-700',
};

export default function Bibliotheque() {
  const { centre, role, tousCentres } = useSession();
  const [texte, setTexte] = useState('');
  const [ouverte, setOuverte] = useState<Rubrique | null>(null);
  const [genres, setGenres] = useState<GenreDeDocument[]>([]);

  const documents = useQuery({
    queryKey: ['documents'],
    queryFn: lireLesDocuments,
    staleTime: 5 * 60 * 1000,
  });

  const chemins = useMemo(
    () => (documents.data ?? []).filter((d) => d.chemin !== null).map((d) => d.chemin as string),
    [documents.data],
  );

  /* Les URL signées valent une heure ; on les redemande un peu avant. */
  const urls = useQuery({
    queryKey: ['documents-urls', chemins.length],
    queryFn: () => urlsDesDocuments(chemins),
    enabled: chemins.length > 0,
    staleTime: 50 * 60 * 1000,
  });

  const recherche = texte.trim().length > 0;

  /* Tout ce que cette thérapeute a le droit de voir, filtres mis à part. */
  const visibles = useMemo(
    () => filtrer(documents.data ?? [], SANS_CRITERE),
    [documents.data],
  );

  /* La recherche passe au-dessus du dossier ouvert ; sinon on reste dedans. */
  const retenus = useMemo(
    () =>
      filtrer(documents.data ?? [], {
        ...SANS_CRITERE,
        texte,
        rubriques: !recherche && ouverte ? [ouverte] : [],
        genres,
      }),
    [documents.data, texte, recherche, ouverte, genres],
  );

  /* Un rayon par rubrique qui a au moins un document. */
  const rayons = useMemo(() => {
    const comptes = new Map<Rubrique, number>();
    for (const d of visibles) comptes.set(d.rubrique, (comptes.get(d.rubrique) ?? 0) + 1);
    return RUBRIQUES.map((r) => ({ ...r, nombre: comptes.get(r.code) ?? 0 })).filter(
      (r) => r.nombre > 0,
    );
  }, [visibles]);

  const genresPresents = useMemo(() => {
    /* Pendant une recherche les genres portent sur toute la bibliothèque,
       pas sur le dossier qu'on avait ouvert avant de taper. */
    const dedans =
      ouverte && !recherche ? visibles.filter((d) => d.rubrique === ouverte) : visibles;
    return (['pdf', 'video', 'tableau', 'lien'] as GenreDeDocument[]).filter((g) =>
      dedans.some((d) => d.genre === g),
    );
  }, [visibles, ouverte, recherche]);

  const rayonOuvert = ouverte ? RUBRIQUES.find((r) => r.code === ouverte) : undefined;
  const paquets = useMemo(() => grouper(retenus), [retenus]);

  function ouvrir(code: Rubrique) {
    setOuverte(code);
    setGenres([]);
    window.scrollTo({ top: 0 });
  }

  function revenir() {
    setOuverte(null);
    setGenres([]);
    setTexte('');
    window.scrollTo({ top: 0 });
  }

  function basculerGenre(g: GenreDeDocument) {
    setGenres(genres.includes(g) ? genres.filter((v) => v !== g) : [...genres, g]);
  }

  /* Le mur n'est montré que si on ne cherche rien et qu'aucun rayon n'est ouvert. */
  const surLeMur = !recherche && ouverte === null;

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <header className="mb-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {surLeMur ? (
              <>
                <h1 className="flex items-center gap-2 text-2xl font-semibold text-marine-900">
                  <BookOpen className="h-6 w-6 text-marine-600" />
                  Bibliothèque
                </h1>
                <p className="mt-1 text-sm text-ardoise-600">
                  {tousCentres
                    ? 'Les documents de travail, tous centres confondus.'
                    : centre
                      ? `Vos documents de travail — ${centre.nom}.`
                      : 'Vos documents de travail.'}
                </p>
              </>
            ) : (
              <>
                <button
                  onClick={revenir}
                  className="-ml-1 mb-1.5 flex items-center gap-1 rounded-lg px-1 py-0.5 text-xs font-semibold text-ardoise-600 transition-colors hover:text-marine-700"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Tous les dossiers
                </button>
                <h1 className="truncate text-2xl font-semibold text-marine-900">
                  {recherche ? 'Recherche' : (rayonOuvert?.libelle ?? 'Bibliothèque')}
                </h1>
                <p className="mt-0.5 text-sm text-ardoise-600">
                  {recherche
                    ? `${retenus.length} document${retenus.length > 1 ? 's' : ''} trouvé${retenus.length > 1 ? 's' : ''} dans toute la bibliothèque.`
                    : rayonOuvert?.sous_titre}
                </p>
              </>
            )}
          </div>
          {role === 'direction' && (
            <Link
              to="/bibliotheque/gerer"
              className="flex shrink-0 items-center gap-1.5 rounded-xl border border-ardoise-300 px-3 py-2 text-xs font-semibold text-ardoise-700 transition-colors hover:border-marine-400 hover:text-marine-700"
            >
              <Settings2 className="h-4 w-4" />
              Gérer
            </Link>
          )}
        </div>
      </header>

      {/* ----------------------------------------------------------------- */}
      {/* Chercher                                                           */}
      {/* ----------------------------------------------------------------- */}
      <div className="mb-5 space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ardoise-400" />
          <input
            type="search"
            value={texte}
            onChange={(e) => setTexte(e.target.value)}
            placeholder="Chercher un document : alma, tarifs, mesojet…"
            className="w-full rounded-xl border border-ardoise-300 bg-white py-2.5 pl-9 pr-3 text-sm text-marine-900 placeholder:text-ardoise-400 focus:border-marine-500 focus:outline-none focus:ring-2 focus:ring-marine-100"
          />
        </div>

        {/* Les genres ne servent qu'une fois dans un dossier : sur le mur, ils
            encombreraient l'écran avant même qu'on ait vu un document. */}
        {!surLeMur && genresPresents.length > 1 && (
          <div className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
            {genresPresents.map((g) => (
              <Pastille key={g} active={genres.includes(g)} onClick={() => basculerGenre(g)}>
                {LIBELLES_GENRE[g]}
              </Pastille>
            ))}
            {genres.length > 0 && (
              <button
                onClick={() => setGenres([])}
                className="ml-auto flex shrink-0 items-center gap-1 text-xs font-semibold text-ardoise-600 hover:text-rose-600"
              >
                <X className="h-3.5 w-3.5" />
                Tout voir
              </button>
            )}
          </div>
        )}
      </div>

      {/* ----------------------------------------------------------------- */}
      {/* La bibliothèque                                                    */}
      {/* ----------------------------------------------------------------- */}
      {documents.isLoading && (
        <p className="flex items-center gap-2 py-10 text-sm text-ardoise-600">
          <Loader2 className="h-4 w-4 animate-spin" />
          Ouverture de la bibliothèque…
        </p>
      )}

      {documents.isError && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          La bibliothèque n'a pas pu s'ouvrir : {texteErreur(documents.error)}
        </p>
      )}

      {documents.isSuccess && visibles.length === 0 && (
        <div className="rounded-2xl border border-ardoise-200 bg-ardoise-50 p-6 text-center">
          <BookOpen className="mx-auto h-8 w-8 text-ardoise-400" />
          <p className="mt-3 text-sm font-semibold text-marine-900">
            La bibliothèque est encore vide.
          </p>
          <p className="mt-1 text-sm text-ardoise-600">
            {role === 'direction'
              ? 'Déposez un premier document depuis « Gérer ».'
              : 'La direction y déposera les procédures et les guides.'}
          </p>
        </div>
      )}

      {documents.isSuccess && visibles.length > 0 && !surLeMur && retenus.length === 0 && (
        <div className="rounded-2xl border border-ardoise-200 bg-white p-6 text-center">
          <p className="text-sm font-semibold text-marine-900">Aucun document ne correspond.</p>
          <p className="mt-1 text-sm text-ardoise-600">
            Essayez un seul mot, ou revenez aux dossiers.
          </p>
          <button
            onClick={revenir}
            className="mt-3 rounded-xl bg-marine-600 px-4 py-2 text-xs font-semibold text-white hover:bg-marine-700"
          >
            Tous les dossiers
          </button>
        </div>
      )}

      {/* Le mur : un dossier par rayon. */}
      {surLeMur && rayons.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {rayons.map((r) => (
              <Dossier key={r.code} rayon={r} onClick={() => ouvrir(r.code)} />
            ))}
          </div>
          <p className="mt-5 text-center text-xs text-ardoise-500">
            {visibles.length} documents en tout. Tapez un mot pour chercher dans tous les dossiers.
          </p>
        </>
      )}

      {/* La recherche : tout à plat, le document avant la rubrique. */}
      {recherche && retenus.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {[...retenus].sort(comparerDocuments).map((d) => (
            <Carte
              key={d.id}
              document={d}
              url={d.chemin ? urls.data?.get(d.chemin) : undefined}
              montreLaRubrique
              montreLeCentre={tousCentres}
            />
          ))}
        </div>
      )}

      {/* Un dossier ouvert : ses documents, par appareil quand il y en a un. */}
      {!recherche && ouverte !== null && retenus.length > 0 && (
        <div className="space-y-6">
          {paquets.flatMap((g) =>
            g.paquets.map((p) => (
              <section key={p.sous_rubrique ?? '_'}>
                {p.sous_rubrique && (
                  <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-marine-800">
                    <span className="h-px flex-none bg-marine-200" style={{ width: 14 }} />
                    {p.sous_rubrique}
                    <span className="text-xs font-normal text-ardoise-500">
                      {p.documents.length}
                    </span>
                  </h2>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  {p.documents.map((d) => (
                    <Carte
                      key={d.id}
                      document={d}
                      url={d.chemin ? urls.data?.get(d.chemin) : undefined}
                      montreLeCentre={tousCentres}
                    />
                  ))}
                </div>
              </section>
            )),
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------- */

function Dossier({
  rayon,
  onClick,
}: {
  rayon: { code: Rubrique; libelle: string; sous_titre: string; nombre: number };
  onClick: () => void;
}) {
  const Dessin = DESSIN_DE_RUBRIQUE[rayon.code];
  const teinte = TEINTES[TEINTE_DE_RUBRIQUE[rayon.code]];

  return (
    <button
      onClick={onClick}
      className={`group flex h-full flex-col rounded-2xl border border-ardoise-200 bg-white p-4 text-left transition-colors ${teinte.trait}`}
    >
      <span
        className={`mb-3 flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${teinte.tuile} ${teinte.survol}`}
      >
        <Dessin className="h-5 w-5" />
      </span>
      <p className="text-sm font-semibold leading-snug text-marine-900 sm:text-base">
        {rayon.libelle}
      </p>
      <p className="mt-0.5 text-xs font-semibold text-ardoise-500">
        {rayon.nombre} document{rayon.nombre > 1 ? 's' : ''}
      </p>
      <p className="mt-2 hidden text-xs leading-relaxed text-ardoise-600 line-clamp-2 sm:block">
        {rayon.sous_titre}
      </p>
    </button>
  );
}

function Pastille({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
        active
          ? 'border-marine-600 bg-marine-600 text-white'
          : 'border-ardoise-300 bg-white text-ardoise-700 hover:border-marine-400 hover:text-marine-700'
      }`}
    >
      {children}
    </button>
  );
}

function Carte({
  document: d,
  url,
  montreLaRubrique = false,
  montreLeCentre = false,
}: {
  document: Document;
  url: string | undefined;
  montreLaRubrique?: boolean;
  montreLeCentre?: boolean;
}) {
  const Icone = ICONE_DU_GENRE[d.genre];
  const poids = poidsLisible(d.taille_octets);
  /* Un lien externe s'ouvre tel quel ; un fichier attend son URL signée. */
  const adresse = d.lien ?? url;
  const pret = adresse !== undefined;

  return (
    <article className="flex flex-col rounded-2xl border border-ardoise-200 bg-white p-3 transition-colors hover:border-marine-300 sm:p-4">
      <div className="flex items-start gap-3">
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${COULEUR_DU_GENRE[d.genre]}`}
        >
          <Icone className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-snug text-marine-900">{d.titre}</p>
          {montreLaRubrique && (
            <p className="mt-0.5 text-xs font-semibold text-marine-700">
              {libelleDeRubrique(d.rubrique)}
              {d.sous_rubrique && (
                <span className="font-normal text-ardoise-500"> · {d.sous_rubrique}</span>
              )}
            </p>
          )}
        </div>
        {montreLeCentre && d.centre_id && (
          <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-marine-100 px-1.5 py-0.5 text-2xs font-semibold text-marine-700">
            <MapPin className="h-3 w-3" />
            {d.centre_id}
          </span>
        )}
      </div>

      {d.description && (
        <p className="mt-2 text-xs leading-relaxed text-ardoise-600">{d.description}</p>
      )}

      <div className="mt-auto flex items-end justify-between gap-2 pt-2 sm:pt-3">
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-2xs text-ardoise-500">
          <span className="font-semibold uppercase tracking-wide">{LIBELLES_GENRE[d.genre]}</span>
          {poids && <span>{poids}</span>}
          <span className="hidden sm:inline">
            {format(new Date(d.mis_a_jour_le), 'do MMM yyyy', { locale: fr })}
          </span>
        </p>

        <div className="flex shrink-0 items-center gap-1">
          <a
            href={pret ? adresse : undefined}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={!pret}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
              pret
                ? 'bg-marine-600 text-white hover:bg-marine-700'
                : 'cursor-wait bg-ardoise-200 text-ardoise-500'
            }`}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Ouvrir
          </a>
          {d.chemin !== null && (
            <a
              href={
                pret ? versLeTelechargement(adresse as string, nomDeTelechargement(d)) : undefined
              }
              aria-disabled={!pret}
              title="Enregistrer sur l'appareil"
              className={`flex items-center rounded-xl border p-2 transition-colors ${
                pret
                  ? 'border-ardoise-300 text-ardoise-600 hover:border-marine-400 hover:text-marine-700'
                  : 'cursor-wait border-ardoise-200 text-ardoise-300'
              }`}
            >
              <Download className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </div>
    </article>
  );
}
