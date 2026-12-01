import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  FileUp,
  Pencil,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useSession } from '../lib/session';
import { texteErreur } from '../lib/erreurs';
import {
  ajouterUnDocument,
  ajouterUnLien,
  lireLesDocuments,
  modifierUnDocument,
  remplacerLeFichier,
  supprimerUnDocument,
  type NouveauDocument,
} from '../services/documents';
import {
  LIBELLES_GENRE,
  RUBRIQUES,
  comparerDocuments,
  poidsLisible,
  type Document,
  type GenreDeDocument,
  type Rubrique,
} from '../domain/documents';

/*
  GÉRER LA BIBLIOTHÈQUE — réservé à la direction.

  Un document a trois choses qui comptent : un titre que la thérapeute
  comprend, une rubrique où il se range, et un centre quand il ne vaut que
  pour un centre. Le reste est du confort.

  Remplacer un fichier ne crée pas un deuxième document : la fiche garde son
  titre, sa place et son rang, seul le fichier change. C'est ce qui évite la
  bibliothèque à deux versions de la même procédure.
*/

const GENRES_DEPOSABLES: GenreDeDocument[] = ['pdf', 'video'];

export default function GererLaBibliotheque() {
  const { role, centresAccessibles } = useSession();
  const qc = useQueryClient();
  const [ouvert, setOuvert] = useState(false);
  const [montreLesArchives, setMontreLesArchives] = useState(false);

  const documents = useQuery({ queryKey: ['documents'], queryFn: lireLesDocuments });

  const rafraichir = () => {
    qc.invalidateQueries({ queryKey: ['documents'] });
    qc.invalidateQueries({ queryKey: ['documents-urls'] });
  };

  const archiver = useMutation({
    mutationFn: ({ id, archive }: { id: string; archive: boolean }) =>
      modifierUnDocument(id, { archive }),
    onSuccess: (_r, v) => {
      rafraichir();
      toast.success(v.archive ? 'Retiré de la bibliothèque.' : 'Remis dans la bibliothèque.');
    },
    onError: (e) => toast.error(texteErreur(e)),
  });

  const supprimer = useMutation({
    mutationFn: supprimerUnDocument,
    onSuccess: () => {
      rafraichir();
      toast.success('Document supprimé.');
    },
    onError: (e) => toast.error(texteErreur(e)),
  });

  const visibles = useMemo(() => {
    const tout = documents.data ?? [];
    return [...tout]
      .filter((d) => montreLesArchives || !d.archive)
      .sort((a, b) => {
        if (a.rubrique !== b.rubrique) {
          const ra = RUBRIQUES.findIndex((r) => r.code === a.rubrique);
          const rb = RUBRIQUES.findIndex((r) => r.code === b.rubrique);
          return ra - rb;
        }
        return comparerDocuments(a, b);
      });
  }, [documents.data, montreLesArchives]);

  const nbArchives = (documents.data ?? []).filter((d) => d.archive).length;

  if (role !== 'direction') {
    return (
      <div className="mx-auto max-w-2xl px-4 py-10">
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          Cette page est réservée à la direction.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <header className="mb-6">
        <Link
          to="/bibliotheque"
          className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-ardoise-600 hover:text-marine-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Retour à la bibliothèque
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-marine-900">Gérer la bibliothèque</h1>
            <p className="mt-1 text-sm text-ardoise-600">
              {(documents.data ?? []).length} document
              {(documents.data ?? []).length > 1 ? 's' : ''} en place.
            </p>
          </div>
          <button
            onClick={() => setOuvert((o) => !o)}
            className="flex items-center gap-1.5 rounded-xl bg-marine-600 px-4 py-2 text-sm font-semibold text-white hover:bg-marine-700"
          >
            <Plus className="h-4 w-4" />
            Ajouter un document
          </button>
        </div>
      </header>

      {ouvert && (
        <Formulaire
          centres={centresAccessibles}
          onFini={() => {
            setOuvert(false);
            rafraichir();
          }}
          onAnnuler={() => setOuvert(false)}
        />
      )}

      {nbArchives > 0 && (
        <button
          onClick={() => setMontreLesArchives((v) => !v)}
          className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-ardoise-600 hover:text-marine-700"
        >
          {montreLesArchives ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          {montreLesArchives
            ? 'Masquer les documents retirés'
            : nbArchives === 1
              ? 'Montrer le document retiré'
              : `Montrer les ${nbArchives} documents retirés`}
        </button>
      )}

      {documents.isLoading && (
        <p className="flex items-center gap-2 py-6 text-sm text-ardoise-600">
          <Loader2 className="h-4 w-4 animate-spin" /> Chargement…
        </p>
      )}

      <ul className="space-y-2">
        {visibles.map((d) => (
          <LigneDeGestion
            key={d.id}
            document={d}
            centres={centresAccessibles}
            onChange={rafraichir}
            onArchiver={(archive) => archiver.mutate({ id: d.id, archive })}
            onSupprimer={() => supprimer.mutate(d)}
          />
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Ajouter                                                                    */
/* ------------------------------------------------------------------------- */

function Formulaire({
  centres,
  onFini,
  onAnnuler,
}: {
  centres: { id: string; nom: string }[];
  onFini: () => void;
  onAnnuler: () => void;
}) {
  const [titre, setTitre] = useState('');
  const [description, setDescription] = useState('');
  const [rubrique, setRubrique] = useState<Rubrique>('procedures');
  const [sousRubrique, setSousRubrique] = useState('');
  const [centreId, setCentreId] = useState('');
  const [rang, setRang] = useState(0);
  const [mode, setMode] = useState<'fichier' | 'lien'>('fichier');
  const [lien, setLien] = useState('');
  const [fichier, setFichier] = useState<File | null>(null);

  const fiche = (): NouveauDocument => ({
    titre: titre.trim(),
    description: description.trim() || null,
    rubrique,
    sous_rubrique: sousRubrique.trim() || null,
    centre_id: centreId || null,
    genre: mode === 'lien' ? 'lien' : fichier?.type.startsWith('video') ? 'video' : 'pdf',
    rang,
  });

  const envoyer = useMutation({
    mutationFn: async () => {
      if (mode === 'lien') return ajouterUnLien(fiche(), lien.trim());
      if (!fichier) throw new Error('Choisissez un fichier.');
      return ajouterUnDocument(fiche(), fichier);
    },
    onSuccess: () => {
      toast.success('Document ajouté.');
      onFini();
    },
    onError: (e) => toast.error(texteErreur(e)),
  });

  const pretAEnvoyer =
    titre.trim().length > 1 && (mode === 'lien' ? /^https?:\/\//.test(lien.trim()) : fichier !== null);

  return (
    <section className="mb-6 rounded-2xl border border-marine-300 bg-marine-50 p-5">
      <div className="mb-4 flex gap-2">
        {(['fichier', 'lien'] as const).map((m) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
              mode === m
                ? 'bg-marine-600 text-white'
                : 'border border-ardoise-300 bg-white text-ardoise-700'
            }`}
          >
            {m === 'fichier' ? <FileUp className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
            {m === 'fichier' ? 'Un PDF ou une vidéo' : 'Un lien'}
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Champ label="Titre, tel que la thérapeute le lira">
          <input
            value={titre}
            onChange={(e) => setTitre(e.target.value)}
            placeholder="Procédure d'encaissement"
            className={styleChamp}
          />
        </Champ>

        <Champ label="Rubrique">
          <select
            value={rubrique}
            onChange={(e) => setRubrique(e.target.value as Rubrique)}
            className={styleChamp}
          >
            {RUBRIQUES.map((r) => (
              <option key={r.code} value={r.code}>
                {r.libelle}
              </option>
            ))}
          </select>
        </Champ>

        <Champ label="Description (optionnelle, une phrase)">
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ce qu'on fait quand un chèque est rejeté."
            className={styleChamp}
          />
        </Champ>

        <Champ label="Appareil ou sous-titre (optionnel)">
          <input
            value={sousRubrique}
            onChange={(e) => setSousRubrique(e.target.value)}
            placeholder="Mésojet"
            className={styleChamp}
          />
        </Champ>

        <Champ label="Centre concerné">
          <select
            value={centreId}
            onChange={(e) => setCentreId(e.target.value)}
            className={styleChamp}
          >
            <option value="">Tous les centres</option>
            {centres.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nom}
              </option>
            ))}
          </select>
        </Champ>

        <Champ label="Rang dans la rubrique (0 = en premier)">
          <input
            type="number"
            value={rang}
            onChange={(e) => setRang(Number(e.target.value))}
            className={styleChamp}
          />
        </Champ>

        {mode === 'fichier' ? (
          <Champ label="Le fichier (80 Mo au plus)">
            <input
              type="file"
              accept=".pdf,video/mp4"
              onChange={(e) => setFichier(e.target.files?.[0] ?? null)}
              className="w-full text-xs text-ardoise-700"
            />
            {fichier && (
              <p className="mt-1 text-2xs text-ardoise-600">
                {fichier.name} — {poidsLisible(fichier.size)}
              </p>
            )}
          </Champ>
        ) : (
          <Champ label="L'adresse du lien">
            <input
              value={lien}
              onChange={(e) => setLien(e.target.value)}
              placeholder="https://docs.google.com/…"
              className={styleChamp}
            />
          </Champ>
        )}
      </div>

      <div className="mt-4 flex items-center gap-2">
        <button
          disabled={!pretAEnvoyer || envoyer.isPending}
          onClick={() => envoyer.mutate()}
          className="flex items-center gap-1.5 rounded-xl bg-marine-600 px-4 py-2 text-sm font-semibold text-white hover:bg-marine-700 disabled:opacity-50"
        >
          {envoyer.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Dépôt en cours…
            </>
          ) : (
            'Ajouter'
          )}
        </button>
        <button
          onClick={onAnnuler}
          className="rounded-xl border border-ardoise-300 bg-white px-4 py-2 text-sm font-semibold text-ardoise-700"
        >
          Annuler
        </button>
      </div>
    </section>
  );
}

const styleChamp =
  'w-full rounded-xl border border-ardoise-300 bg-white px-3 py-2 text-sm text-marine-900 focus:border-marine-500 focus:outline-none';

function Champ({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-2xs font-semibold uppercase tracking-wide text-ardoise-600">
        {label}
      </span>
      {children}
    </label>
  );
}

/* ------------------------------------------------------------------------- */
/* Une ligne                                                                  */
/* ------------------------------------------------------------------------- */

function LigneDeGestion({
  document: d,
  centres,
  onChange,
  onArchiver,
  onSupprimer,
}: {
  document: Document;
  centres: { id: string; nom: string }[];
  onChange: () => void;
  onArchiver: (archive: boolean) => void;
  onSupprimer: () => void;
}) {
  const champFichier = useRef<HTMLInputElement>(null);
  const [aSupprimer, setASupprimer] = useState(false);
  const [enEdition, setEnEdition] = useState(false);
  const [titre, setTitre] = useState(d.titre);
  const [description, setDescription] = useState(d.description ?? '');
  const [sousRubrique, setSousRubrique] = useState(d.sous_rubrique ?? '');
  const [rang, setRang] = useState(d.rang);

  const enregistrer = useMutation({
    mutationFn: () =>
      modifierUnDocument(d.id, {
        titre: titre.trim(),
        description: description.trim() || null,
        sous_rubrique: sousRubrique.trim() || null,
        rang,
      }),
    onSuccess: () => {
      setEnEdition(false);
      toast.success('Fiche corrigée.');
      onChange();
    },
    onError: (e) => toast.error(texteErreur(e)),
  });

  const remplacer = useMutation({
    mutationFn: (f: File) => remplacerLeFichier(d, f),
    onSuccess: () => {
      toast.success('Fichier remplacé — la fiche et son rang sont inchangés.');
      onChange();
    },
    onError: (e) => toast.error(texteErreur(e)),
  });

  const deplacer = useMutation({
    mutationFn: (champs: { rubrique?: Rubrique; centre_id?: string | null }) =>
      modifierUnDocument(d.id, champs),
    onSuccess: onChange,
    onError: (e) => toast.error(texteErreur(e)),
  });

  return (
    <li
      className={`rounded-2xl border p-3 ${
        d.archive ? 'border-ardoise-200 bg-ardoise-50 opacity-70' : 'border-ardoise-200 bg-white'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-marine-900">
            {d.titre}
            {d.archive && (
              <span className="ml-2 rounded-full bg-ardoise-300 px-2 py-0.5 text-2xs font-semibold text-ardoise-800">
                retiré
              </span>
            )}
          </p>
          <p className="mt-0.5 text-2xs text-ardoise-500">
            {LIBELLES_GENRE[d.genre]}
            {d.sous_rubrique && ` · ${d.sous_rubrique}`}
            {poidsLisible(d.taille_octets) && ` · ${poidsLisible(d.taille_octets)}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={d.rubrique}
            onChange={(e) => deplacer.mutate({ rubrique: e.target.value as Rubrique })}
            className="rounded-lg border border-ardoise-300 bg-white px-2 py-1 text-2xs text-ardoise-800"
          >
            {RUBRIQUES.map((r) => (
              <option key={r.code} value={r.code}>
                {r.libelle}
              </option>
            ))}
          </select>

          <select
            value={d.centre_id ?? ''}
            onChange={(e) => deplacer.mutate({ centre_id: e.target.value || null })}
            className="rounded-lg border border-ardoise-300 bg-white px-2 py-1 text-2xs text-ardoise-800"
          >
            <option value="">Tous les centres</option>
            {centres.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nom}
              </option>
            ))}
          </select>

          {GENRES_DEPOSABLES.includes(d.genre) && (
            <>
              <input
                ref={champFichier}
                type="file"
                accept=".pdf,video/mp4"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) remplacer.mutate(f);
                  e.target.value = '';
                }}
              />
              <button
                onClick={() => champFichier.current?.click()}
                disabled={remplacer.isPending}
                title="Remplacer le fichier, garder la fiche"
                className="flex items-center gap-1 rounded-lg border border-ardoise-300 px-2 py-1 text-2xs font-semibold text-ardoise-700 hover:border-marine-400 hover:text-marine-700 disabled:opacity-50"
              >
                {remplacer.isPending ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RefreshCw className="h-3 w-3" />
                )}
                Remplacer
              </button>
            </>
          )}

          <button
            onClick={() => setEnEdition((v) => !v)}
            title="Corriger le titre, la description, le rang"
            className="flex items-center gap-1 rounded-lg border border-ardoise-300 px-2 py-1 text-2xs font-semibold text-ardoise-700 hover:border-marine-400 hover:text-marine-700"
          >
            <Pencil className="h-3 w-3" />
            Modifier
          </button>

          <button
            onClick={() => onArchiver(!d.archive)}
            className="rounded-lg border border-ardoise-300 px-2 py-1 text-2xs font-semibold text-ardoise-700 hover:border-marine-400"
          >
            {d.archive ? 'Remettre' : 'Retirer'}
          </button>

          <button
            onClick={() => setASupprimer(true)}
            title="Supprimer définitivement"
            className="rounded-lg border border-ardoise-300 p-1.5 text-ardoise-500 hover:border-rose-400 hover:text-rose-600"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      {enEdition && (
        <div className="mt-3 grid gap-2 rounded-xl border border-marine-300 bg-marine-50 p-3 sm:grid-cols-2">
          <Champ label="Titre">
            <input value={titre} onChange={(e) => setTitre(e.target.value)} className={styleChamp} />
          </Champ>
          <Champ label="Description">
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Une phrase qui dit à quoi ça sert."
              className={styleChamp}
            />
          </Champ>
          <Champ label="Appareil ou sous-titre">
            <input
              value={sousRubrique}
              onChange={(e) => setSousRubrique(e.target.value)}
              className={styleChamp}
            />
          </Champ>
          <Champ label="Rang dans la rubrique">
            <input
              type="number"
              value={rang}
              onChange={(e) => setRang(Number(e.target.value))}
              className={styleChamp}
            />
          </Champ>
          <div className="flex gap-2 sm:col-span-2">
            <button
              onClick={() => enregistrer.mutate()}
              disabled={titre.trim().length < 2 || enregistrer.isPending}
              className="rounded-xl bg-marine-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-marine-700 disabled:opacity-50"
            >
              {enregistrer.isPending ? 'Enregistrement…' : 'Enregistrer'}
            </button>
            <button
              onClick={() => {
                setTitre(d.titre);
                setDescription(d.description ?? '');
                setSousRubrique(d.sous_rubrique ?? '');
                setRang(d.rang);
                setEnEdition(false);
              }}
              className="rounded-xl border border-ardoise-300 bg-white px-4 py-1.5 text-xs font-semibold text-ardoise-700"
            >
              Annuler
            </button>
          </div>
        </div>
      )}

      {aSupprimer && (
        <div className="mt-3 rounded-xl border border-rose-300 bg-rose-50 p-3">
          <p className="text-xs font-semibold text-rose-700">
            Supprimer « {d.titre} » définitivement ?
          </p>
          <p className="mt-1 text-2xs text-rose-600">
            Le fichier part avec la fiche, et rien ne le ramènera. Pour le cacher sans le
            détruire, utilisez « Retirer ».
          </p>
          <div className="mt-2 flex gap-2">
            <button
              onClick={() => {
                onSupprimer();
                setASupprimer(false);
              }}
              className="rounded-lg bg-rose-600 px-3 py-1.5 text-2xs font-semibold text-white hover:bg-rose-700"
            >
              Oui, supprimer
            </button>
            <button
              onClick={() => setASupprimer(false)}
              className="rounded-lg border border-ardoise-300 bg-white px-3 py-1.5 text-2xs font-semibold text-ardoise-700"
            >
              Annuler
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
