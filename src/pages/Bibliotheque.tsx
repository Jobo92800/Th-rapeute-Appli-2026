import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import {
  BookOpen,
  Download,
  ExternalLink,
  FileText,
  Film,
  Link2,
  Loader2,
  MapPin,
  Search,
  Settings2,
  Table2,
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

  Deux partis pris d'écran :

    — PAS DE DOSSIERS. On ne clique pas pour descendre, on voit tout d'un
      coup et on filtre. Un dossier cache son contenu, et ce qui est caché
      n'est pas lu ;

    — LA RECHERCHE CHANGE LA FORME. Tant qu'on ne cherche rien, la page est
      une bibliothèque rangée par rayons. Dès qu'on tape, elle devient une
      liste de résultats à plat : quand on cherche, la rubrique n'intéresse
      plus, c'est le document qu'on veut.
*/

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
  const [rubriques, setRubriques] = useState<Rubrique[]>([]);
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

  const criteres = { ...SANS_CRITERE, texte, rubriques, genres };
  const retenus = useMemo(
    () => filtrer(documents.data ?? [], criteres),
    [documents.data, texte, rubriques, genres],
  );
  const groupes = useMemo(() => grouper(retenus), [retenus]);
  const recherche = texte.trim().length > 0;
  const filtre = recherche || rubriques.length > 0 || genres.length > 0;

  const rubriquesPresentes = useMemo(() => {
    const vues = new Set((documents.data ?? []).filter((d) => !d.archive).map((d) => d.rubrique));
    return RUBRIQUES.filter((r) => vues.has(r.code));
  }, [documents.data]);

  function basculer<T>(valeur: T, liste: T[], pose: (l: T[]) => void) {
    pose(liste.includes(valeur) ? liste.filter((v) => v !== valeur) : [...liste, valeur]);
  }

  function toutEffacer() {
    setTexte('');
    setRubriques([]);
    setGenres([]);
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <header className="mb-6">
        <div className="flex items-start justify-between gap-3">
          <div>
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

        {rubriquesPresentes.length > 1 && (
          <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
            {rubriquesPresentes.map((r) => (
              <Pastille
                key={r.code}
                active={rubriques.includes(r.code)}
                onClick={() => basculer(r.code, rubriques, setRubriques)}
              >
                {r.libelle}
              </Pastille>
            ))}
          </div>
        )}

        <div className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          {(['pdf', 'video', 'tableau', 'lien'] as GenreDeDocument[])
            .filter((g) => (documents.data ?? []).some((d) => !d.archive && d.genre === g))
            .map((g) => (
              <Pastille
                key={g}
                active={genres.includes(g)}
                onClick={() => basculer(g, genres, setGenres)}
              >
                {LIBELLES_GENRE[g]}
              </Pastille>
            ))}
          {filtre && (
            <button
              onClick={toutEffacer}
              className="ml-auto flex items-center gap-1 text-xs font-semibold text-ardoise-600 hover:text-rose-600"
            >
              <X className="h-3.5 w-3.5" />
              Tout effacer
            </button>
          )}
        </div>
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

      {documents.isSuccess && (documents.data ?? []).length === 0 && (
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

      {documents.isSuccess && (documents.data ?? []).length > 0 && retenus.length === 0 && (
        <div className="rounded-2xl border border-ardoise-200 bg-white p-6 text-center">
          <p className="text-sm font-semibold text-marine-900">Aucun document ne correspond.</p>
          <p className="mt-1 text-sm text-ardoise-600">
            Essayez un seul mot, ou effacez les filtres.
          </p>
          <button
            onClick={toutEffacer}
            className="mt-3 rounded-xl bg-marine-600 px-4 py-2 text-xs font-semibold text-white hover:bg-marine-700"
          >
            Tout effacer
          </button>
        </div>
      )}

      {/* Quand on cherche : une liste à plat, le document avant la rubrique. */}
      {recherche && retenus.length > 0 && (
        <section>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ardoise-500">
            {retenus.length} document{retenus.length > 1 ? 's' : ''} trouvé
            {retenus.length > 1 ? 's' : ''}
          </p>
          <ul className="space-y-2">
            {[...retenus].sort(comparerDocuments).map((d) => (
              <Ligne
                key={d.id}
                document={d}
                url={d.chemin ? urls.data?.get(d.chemin) : undefined}
                montreLaRubrique
                montreLeCentre={tousCentres}
              />
            ))}
          </ul>
        </section>
      )}

      {/* Au repos : des rayons. */}
      {!recherche && retenus.length > 0 && (
        <div className="space-y-8">
          {groupes.map((g) => (
            <section key={g.rubrique}>
              <h2 className="text-lg font-semibold text-marine-900">
                {g.libelle}
                <span className="ml-2 text-xs font-normal text-ardoise-500">
                  {g.nombre} document{g.nombre > 1 ? 's' : ''}
                </span>
              </h2>
              <p className="mb-3 text-xs text-ardoise-600">{g.sous_titre}</p>

              <div className="space-y-4">
                {g.paquets.map((p) => (
                  <div key={p.sous_rubrique ?? '_'}>
                    {p.sous_rubrique && (
                      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-marine-700">
                        {p.sous_rubrique}
                      </h3>
                    )}
                    <ul className="space-y-2">
                      {p.documents.map((d) => (
                        <Ligne
                          key={d.id}
                          document={d}
                          url={d.chemin ? urls.data?.get(d.chemin) : undefined}
                          montreLeCentre={tousCentres}
                        />
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------- */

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

function Ligne({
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
    <li className="flex items-start gap-3 rounded-2xl border border-ardoise-200 bg-white p-3 transition-colors hover:border-marine-300">
      <span
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${COULEUR_DU_GENRE[d.genre]}`}
      >
        <Icone className="h-4.5 w-4.5" />
      </span>

      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-snug text-marine-900">{d.titre}</p>
        {d.description && (
          <p className="mt-0.5 text-xs leading-relaxed text-ardoise-600">{d.description}</p>
        )}
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-ardoise-500">
          {montreLaRubrique && (
            <span className="font-semibold text-marine-700">{libelleDeRubrique(d.rubrique)}</span>
          )}
          {montreLaRubrique && d.sous_rubrique && <span>· {d.sous_rubrique}</span>}
          {montreLeCentre && d.centre_id && (
            <span className="flex items-center gap-0.5 rounded-full bg-marine-100 px-1.5 py-0.5 font-semibold text-marine-700">
              <MapPin className="h-3 w-3" />
              {d.centre_id}
            </span>
          )}
          {poids && <span>{poids}</span>}
          <span className="hidden sm:inline">
            mis à jour le {format(new Date(d.mis_a_jour_le), 'do MMMM yyyy', { locale: fr })}
          </span>
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <a
          href={pret ? adresse : undefined}
          target="_blank"
          rel="noopener noreferrer"
          aria-disabled={!pret}
          className={`flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
            pret
              ? 'bg-marine-600 text-white hover:bg-marine-700'
              : 'cursor-wait bg-ardoise-200 text-ardoise-500'
          }`}
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Ouvrir</span>
        </a>
        {d.chemin !== null && (
          <a
            href={pret ? versLeTelechargement(adresse as string, nomDeTelechargement(d)) : undefined}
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
    </li>
  );
}
