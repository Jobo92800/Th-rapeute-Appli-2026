import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  endOfMonth,
  endOfYear,
  format,
  startOfMonth,
  startOfYear,
  subDays,
  subMonths,
} from 'date-fns';
import { fr } from 'date-fns/locale';
import { Download, ReceiptText, Search, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useSession } from '../lib/session';
import { lireLeJournal } from '../services/caisse';
import { libelleDuMoyen } from '../domain/caisse';
import PastilleDeMoyen, { TOUS_LES_MOYENS } from '../components/PastilleDeMoyen';
import {
  LIBELLES_NATURE,
  LIBELLES_TRI,
  SANS_CRITERE,
  TOUTES_LES_NATURES,
  composerLeJournal,
  enCsv,
  filtrerLeJournal,
  montantAffiche,
  nomDuFichier,
  parMoyenDeReglement,
  totauxDuJournal,
  trierLeJournal,
  type CriteresDuJournal,
  type NatureDuMouvement,
  type TriDuJournal,
} from '../domain/journalDeCaisse';
import { formaterEuros } from '../domain/tarification';

/*
  LA RECHERCHE DES RÈGLEMENTS.

  Le ticket Z arrête une caisse et s'imprime. Cet écran-ci cherche : ce
  qu'une cliente a réglé depuis janvier, les chèques qui restent à
  encaisser à Sérignan, qui n'a pas payé son échéance de novembre, ce
  qu'une thérapeute a vendu dans le mois.

  La base rend la période entière en un appel ; tout le reste — le nom, le
  moyen, le centre, la thérapeute, le montant, le tri — se filtre dans la
  page, pour que la liste réponde à la frappe sans attendre le réseau.

  Les totaux affichés sont TOUJOURS ceux de ce qui est filtré, jamais ceux
  de la période entière : un chiffre qui ne correspond pas à la liste qu'on
  a sous les yeux ne sert qu'à tromper.

  Réservé à la direction, côté écran comme côté base.
*/

type Periode = 'ce_mois' | 'mois_dernier' | 'trois_mois' | 'cette_annee' | 'perso';

const PERIODES: { id: Periode; libelle: string }[] = [
  { id: 'trois_mois', libelle: '3 derniers mois' },
  { id: 'ce_mois', libelle: 'Ce mois' },
  { id: 'mois_dernier', libelle: 'Mois dernier' },
  { id: 'cette_annee', libelle: 'Cette année' },
  { id: 'perso', libelle: 'Dates au choix' },
];

const jour = (d: Date) => format(d, 'yyyy-MM-dd');

function bornes(p: Periode, perso: { du: string; au: string }): { du: string; au: string } {
  const maintenant = new Date();

  switch (p) {
    case 'ce_mois':
      return { du: jour(startOfMonth(maintenant)), au: jour(endOfMonth(maintenant)) };
    case 'mois_dernier': {
      const m = subMonths(maintenant, 1);
      return { du: jour(startOfMonth(m)), au: jour(endOfMonth(m)) };
    }
    case 'trois_mois':
      return { du: jour(subDays(maintenant, 90)), au: jour(endOfMonth(maintenant)) };
    case 'cette_annee':
      return { du: jour(startOfYear(maintenant)), au: jour(endOfYear(maintenant)) };
    case 'perso':
      return perso;
  }
}

/* La teinte de chaque nature. Le rose reste ce qu'il est partout : à régler. */
const TEINTE_NATURE: Record<NatureDuMouvement, string> = {
  encaisse: 'bg-marine-100 text-marine-800',
  attendu: 'bg-ardoise-100 text-ardoise-600',
  impaye: 'bg-rose-100 text-rose-700',
  offert: 'bg-violet-100 text-violet-700',
  rembourse: 'bg-amber-100 text-amber-800',
};

const leJour = (iso: string) => format(new Date(`${iso}T12:00:00`), 'EEEE d MMMM', { locale: fr });
const leJourCourt = (iso: string) =>
  format(new Date(`${iso}T12:00:00`), 'EEE d MMM', { locale: fr });

/* Au-delà, on arrête de dessiner : les totaux, eux, comptent tout. */
const LIGNES_AFFICHEES = 200;

export default function RechercheDesReglements() {
  const { role } = useSession();
  const aujourdhui = jour(new Date());
  const [periode, setPeriode] = useState<Periode>('trois_mois');
  const [perso, setPerso] = useState({ du: aujourdhui, au: aujourdhui });
  const [criteres, setCriteres] = useState<CriteresDuJournal>(SANS_CRITERE);
  const [tri, setTri] = useState<TriDuJournal>('date_recent');
  const [toutAfficher, setToutAfficher] = useState(false);

  const { du, au } = useMemo(() => bornes(periode, perso), [periode, perso]);
  const periodeAlEnvers = du > au;

  const { data, isLoading, error } = useQuery({
    queryKey: ['journal-des-reglements', du, au],
    queryFn: () => lireLeJournal(du, au),
    enabled: role === 'direction' && !periodeAlEnvers,
  });

  const mouvements = useMemo(
    () => (data ? composerLeJournal(data.echeances, data.remboursements, aujourdhui) : []),
    [data, aujourdhui],
  );

  const retenus = useMemo(
    () => trierLeJournal(filtrerLeJournal(mouvements, criteres), tri),
    [mouvements, criteres, tri],
  );

  const totaux = useMemo(() => totauxDuJournal(retenus), [retenus]);
  const moyens = useMemo(() => parMoyenDeReglement(retenus), [retenus]);

  /* Les thérapeutes qui apparaissent réellement : une liste figée vieillirait. */
  const therapeutes = useMemo(
    () => [...new Set(mouvements.map((m) => m.therapeute).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')),
    [mouvements],
  );

  const nomDuCentre = (id: string) => data?.centres.find((c) => c.id === id)?.nom ?? id;

  const filtre = (
    cle: 'centres' | 'moyens' | 'natures' | 'therapeutes',
    valeur: string | null,
  ) => {
    setCriteres((c) => {
      const liste = c[cle] as Array<string | null>;
      const dedans = liste.includes(valeur);
      return {
        ...c,
        [cle]: dedans ? liste.filter((v) => v !== valeur) : [...liste, valeur],
      } as CriteresDuJournal;
    });
    setToutAfficher(false);
  };

  const aDesCriteres =
    criteres.texte.trim() !== '' ||
    criteres.centres.length > 0 ||
    criteres.moyens.length > 0 ||
    criteres.natures.length > 0 ||
    criteres.therapeutes.length > 0 ||
    criteres.montantMin !== null ||
    criteres.montantMax !== null;

  /*
    L'export. Le BOM en tête n'est pas une coquetterie : sans lui, Excel
    lit le fichier en latin-1 et « Geneviève » arrive en « GeneviÃ¨ve » sur
    le bureau du comptable.
  */
  function exporter() {
    const contenu = '﻿' + enCsv(retenus, nomDuCentre);
    const lien = document.createElement('a');
    lien.href = URL.createObjectURL(new Blob([contenu], { type: 'text/csv;charset=utf-8;' }));
    lien.download = nomDuFichier(du, au);
    lien.click();
    URL.revokeObjectURL(lien.href);
  }

  if (role !== 'direction') {
    return (
      <div className="carte p-6">
        <h1 className="text-lg font-semibold text-ardoise-900">Recherche des règlements</h1>
        <p className="mt-2 text-sm text-ardoise-600">
          Le journal de caisse est réservé à la direction.
        </p>
      </div>
    );
  }

  const affiches = toutAfficher ? retenus : retenus.slice(0, LIGNES_AFFICHEES);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ardoise-900">Recherche des règlements</h1>
          <p className="text-sm text-ardoise-600">
            Tout ce qui est entré, attendu ou rendu — par cliente, par moyen, par centre.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/tickets-z" className="bouton-discret">
            <ReceiptText className="h-4 w-4" />
            Tickets Z
          </Link>
          <button
            type="button"
            onClick={exporter}
            disabled={retenus.length === 0}
            className="bouton-discret disabled:opacity-40"
          >
            <Download className="h-4 w-4" />
            Exporter ({retenus.length})
          </button>
        </div>
      </div>

      {/* La période */}
      <div className="carte flex flex-col gap-4 p-4">
        <div className="flex flex-wrap gap-2">
          {PERIODES.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setPeriode(p.id);
                setToutAfficher(false);
              }}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                periode === p.id
                  ? 'bg-marine-600 text-white'
                  : 'bg-ardoise-50 text-ardoise-700 hover:bg-ardoise-100'
              }`}
            >
              {p.libelle}
            </button>
          ))}
        </div>

        {periode === 'perso' && (
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="etiquette">Du</span>
              <input
                type="date"
                className="champ"
                value={perso.du}
                onChange={(e) => setPerso((v) => ({ ...v, du: e.target.value }))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="etiquette">Au</span>
              <input
                type="date"
                className="champ"
                value={perso.au}
                onChange={(e) => setPerso((v) => ({ ...v, au: e.target.value }))}
              />
            </label>
          </div>
        )}

        {periodeAlEnvers && (
          <p className="text-sm font-medium text-rose-600">
            La période est à l'envers : le premier jour doit précéder le dernier.
          </p>
        )}

        {/* Le nom de la cliente */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ardoise-400" />
          <input
            type="search"
            className="champ pl-9"
            placeholder="Le nom d'une cliente — les accents ne comptent pas"
            value={criteres.texte}
            onChange={(e) => {
              setCriteres((c) => ({ ...c, texte: e.target.value }));
              setToutAfficher(false);
            }}
          />
        </div>

        <div className="flex flex-col gap-3 border-t border-ardoise-200 pt-4">
          <Rangee titre="Centres">
            {(data?.centres ?? []).map((c) => (
              <Puce
                key={c.id}
                actif={criteres.centres.includes(c.id)}
                onClick={() => filtre('centres', c.id)}
              >
                {c.nom}
              </Puce>
            ))}
          </Rangee>

          <Rangee titre="Moyens">
            {TOUS_LES_MOYENS.map((m) => (
              <Puce
                key={m ?? 'sans'}
                actif={criteres.moyens.includes(m)}
                onClick={() => filtre('moyens', m)}
              >
                <PastilleDeMoyen moyen={m} />
                {libelleDuMoyen(m)}
              </Puce>
            ))}
          </Rangee>

          <Rangee titre="État">
            {TOUTES_LES_NATURES.map((n) => (
              <Puce
                key={n}
                actif={criteres.natures.includes(n)}
                onClick={() => filtre('natures', n)}
              >
                {LIBELLES_NATURE[n]}
              </Puce>
            ))}
          </Rangee>

          {therapeutes.length > 0 && (
            <Rangee titre="Thérapeutes">
              {therapeutes.map((t) => (
                <Puce
                  key={t}
                  actif={criteres.therapeutes.includes(t)}
                  onClick={() => filtre('therapeutes', t)}
                >
                  {t}
                </Puce>
              ))}
            </Rangee>
          )}

          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="etiquette">Montant d'au moins</span>
              <input
                type="number"
                inputMode="decimal"
                className="champ w-36"
                placeholder="€"
                value={criteres.montantMin ?? ''}
                onChange={(e) =>
                  setCriteres((c) => ({
                    ...c,
                    montantMin: e.target.value === '' ? null : Number(e.target.value),
                  }))
                }
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="etiquette">Au plus</span>
              <input
                type="number"
                inputMode="decimal"
                className="champ w-36"
                placeholder="€"
                value={criteres.montantMax ?? ''}
                onChange={(e) =>
                  setCriteres((c) => ({
                    ...c,
                    montantMax: e.target.value === '' ? null : Number(e.target.value),
                  }))
                }
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="etiquette">Trier</span>
              <select
                className="champ"
                value={tri}
                onChange={(e) => setTri(e.target.value as TriDuJournal)}
              >
                {Object.entries(LIBELLES_TRI).map(([cle, libelle]) => (
                  <option key={cle} value={cle}>
                    {libelle}
                  </option>
                ))}
              </select>
            </label>
            {aDesCriteres && (
              <button
                type="button"
                onClick={() => {
                  setCriteres(SANS_CRITERE);
                  setToutAfficher(false);
                }}
                className="bouton-discret"
              >
                <X className="h-4 w-4" />
                Tout effacer
              </button>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="carte p-4 text-sm text-rose-600">
          Le journal n'a pas pu être lu. Rechargez la page ; si ça recommence, c'est à signaler.
        </div>
      )}

      {isLoading && (
        <div className="carte p-6 text-sm text-ardoise-500">Lecture des règlements…</div>
      )}

      {data && !periodeAlEnvers && (
        <>
          {/* Ce que pèse ce qu'on regarde */}
          <div className="carte p-5">
            <div className="text-2xs font-semibold uppercase tracking-widest text-ardoise-400">
              Du {leJour(du)} au {leJour(au)}
              {aDesCriteres && ' · sur ce qui est filtré'}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-10 gap-y-4">
              <Chiffre titre="Encaissé" valeur={formaterEuros(totaux.encaisse, 2)} />
              {totaux.frais > 0 && (
                <Chiffre
                  titre="Frais Alma"
                  valeur={`− ${formaterEuros(totaux.frais, 2)}`}
                  teinte="text-rose-600"
                />
              )}
              {totaux.rembourse > 0 && (
                <Chiffre
                  titre="Remboursé"
                  valeur={`− ${formaterEuros(totaux.rembourse, 2)}`}
                  teinte="text-rose-600"
                />
              )}
              {/* Le net ne s'affiche que s'il dit autre chose que l'encaissé :
                  répéter deux fois le même chiffre fait douter des deux. */}
              {totaux.net !== totaux.encaisse && (
                <Chiffre
                  titre="Net"
                  valeur={formaterEuros(totaux.net, 2)}
                  teinte="text-marine-700"
                  gros
                />
              )}
              <Chiffre titre="Attendu" valeur={formaterEuros(totaux.attendu, 2)} />
              <Chiffre
                titre="À aller chercher"
                valeur={formaterEuros(totaux.enRetard, 2)}
                teinte={totaux.enRetard > 0 ? 'text-rose-600' : 'text-ardoise-900'}
              />
              {totaux.offert > 0 && (
                <Chiffre titre="Offert" valeur={formaterEuros(totaux.offert, 2)} />
              )}
            </div>

            {moyens.length > 0 && (
              <div className="mt-4 flex flex-col gap-1.5 border-t border-ardoise-200 pt-3">
                {moyens.map((m) => (
                  <div key={m.moyen ?? 'sans'} className="flex items-baseline gap-2 text-sm">
                    <PastilleDeMoyen moyen={m.moyen} />
                    <span className={m.moyen ? 'text-ardoise-700' : 'font-medium text-rose-600'}>
                      {libelleDuMoyen(m.moyen)}
                    </span>
                    {/* Alma compte des cures, pas des règlements : douze échéances
                        du même jour n'ont été qu'un geste. Dit comme sur le ticket Z. */}
                    <span className="text-2xs text-ardoise-400">
                      {m.nb} {m.moyen === 'alma' ? 'cure' : 'règlement'}
                      {m.nb > 1 ? 's' : ''}
                    </span>
                    <span className="flex-1 border-b border-dotted border-ardoise-200" />
                    <span className="tabular-nums text-ardoise-900">
                      {formaterEuros(m.montant, 2)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Le journal */}
          <div className="carte p-5">
            {retenus.length === 0 ? (
              <p className="text-sm text-ardoise-500">
                {mouvements.length === 0
                  ? "Aucun règlement sur cette période."
                  : 'Aucun règlement ne répond à cette recherche. Élargissez la période ou effacez un filtre.'}
              </p>
            ) : (
              <>
                <ul className="flex flex-col divide-y divide-dotted divide-ardoise-200">
                  {affiches.map((m) => (
                    <li key={m.cle} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5">
                      <span className="w-24 shrink-0 text-2xs tabular-nums text-ardoise-400">
                        {leJourCourt(m.date)}
                      </span>

                      <div className="min-w-40 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {/*
                            Le nom ouvre la fiche dans un nouvel onglet : on
                            vient vérifier une ligne, on revient à sa
                            recherche sans l'avoir perdue.
                          */}
                          <Link
                            to={`/clientes/${m.clienteId}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-sm font-semibold text-ardoise-900 transition-colors hover:text-marine-700 hover:underline"
                          >
                            {m.cliente}
                          </Link>
                          {m.nature !== 'encaisse' && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${TEINTE_NATURE[m.nature]}`}
                            >
                              {LIBELLES_NATURE[m.nature]}
                            </span>
                          )}
                          {m.enRetard && (
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-700">
                              En retard
                            </span>
                          )}
                        </div>
                        <div className="flex items-baseline gap-1.5 text-2xs text-ardoise-500">
                          <PastilleDeMoyen moyen={m.moyen} />
                          <span>
                            {libelleDuMoyen(m.moyen)} · {m.objet} · {nomDuCentre(m.centreId)}
                            {m.therapeute && ` · ${m.therapeute}`}
                            {m.frais > 0 && ` · dont ${formaterEuros(m.frais, 2)} de frais`}
                          </span>
                        </div>
                        {m.note && (
                          <p className="text-2xs italic text-ardoise-400">{m.note}</p>
                        )}
                      </div>

                      {/* `ml-auto` : sur un téléphone le montant passe à la ligne,
                          et il doit rester collé à droite plutôt que de
                          retomber sous la date. */}
                      <span
                        className={`ml-auto tabular-nums text-sm font-semibold ${
                          m.nature === 'encaisse'
                            ? 'text-ardoise-900'
                            : m.nature === 'rembourse' || m.nature === 'impaye'
                              ? 'text-rose-600'
                              : 'text-ardoise-500'
                        }`}
                      >
                        {montantAffiche(m)}
                      </span>
                    </li>
                  ))}
                </ul>

                {retenus.length > affiches.length && (
                  <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-ardoise-200 pt-3">
                    <p className="text-2xs text-ardoise-500">
                      {affiches.length} mouvements affichés sur {retenus.length}. Les totaux
                      ci-dessus comptent les {retenus.length}, et l'export aussi.
                    </p>
                    <button type="button" onClick={() => setToutAfficher(true)} className="bouton-discret">
                      Tout afficher
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          <p className="text-2xs text-ardoise-400">
            Une échéance réglée se range au jour de son règlement ; une échéance qui attend, au jour
            où elle est due. Une cure Alma est encaissée en entier à la signature : ses échéances du
            même jour ne font qu'une ligne, et ses frais repartent chez l'organisme. Les bilans
            facturés sans cure et les ventes de compléments n'apparaissent pas : l'application
            n'enregistre ni leur date de règlement ni leur moyen — ils restent en « hors caisse » sur
            le ticket Z. Les échéances d'une cure arrêtée ne sont pas comptées.
          </p>
        </>
      )}
    </div>
  );
}

function Rangee({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-24 shrink-0 text-2xs font-semibold uppercase tracking-widest text-ardoise-400">
        {titre}
      </span>
      {children}
    </div>
  );
}

function Puce({
  actif,
  onClick,
  children,
}: {
  actif: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={actif}
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
        actif
          ? 'bg-marine-600 text-white'
          : 'bg-white text-ardoise-600 ring-1 ring-ardoise-200 hover:bg-ardoise-50'
      }`}
    >
      {children}
    </button>
  );
}

function Chiffre({
  titre,
  valeur,
  teinte = 'text-ardoise-900',
  gros = false,
}: {
  titre: string;
  valeur: string;
  teinte?: string;
  gros?: boolean;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-2xs font-semibold uppercase tracking-widest text-ardoise-400">
        {titre}
      </span>
      <span className={`tabular-nums font-bold ${gros ? 'text-2xl' : 'text-lg'} ${teinte}`}>
        {valeur}
      </span>
    </div>
  );
}
