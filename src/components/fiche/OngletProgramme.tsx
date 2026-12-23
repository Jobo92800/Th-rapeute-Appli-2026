import { useState } from 'react';
import { texteErreur } from '../../lib/erreurs';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Check, Loader2, OctagonX, Plus, RotateCcw, Sparkles, Trash2, Wallet } from 'lucide-react';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import toast from 'react-hot-toast';
import {
  majEcheance,
  programmesDeLaCliente,
  corrigerLesMontants,
  reechelonnerLesEcheances,
  ventesDeLaCliente,
} from '../../services/metier';
import type { ProgrammeComplet } from '../../services/metier';
import {
  ECHEANCES_MAX,
  LIBELLES_TECHNOLOGIE,
  cransDeRedecoupe,
  formaterEuros,
  plafondChequesParLuxo,
  formaterEurosJuste,
} from '../../domain/tarification';
import {
  STATUTS_SAISISSABLES,
  TEINTE_STATUT,
  echeanceIntouchable,
  etatEcheance,
  montantsCoherents,
  reechelonner,
  refusDeReechelonner,
  encaisseHorsFrais,
} from '../../domain/reglement';
import ModaleNouvelleCure from '../cure/ModaleNouvelleCure';
import ModaleArretCure from '../cure/ModaleArretCure';
import ModaleSuppressionCure from '../cure/ModaleSuppressionCure';
import CarteAvoir, { BoutonAvoir } from '../cure/CarteAvoir';
import { resteAEncaisser } from '../../domain/avoir';
import { rouvrirCure } from '../../services/avoirs';
import { etatDuCentre } from '../../services/stock';
import { useSession } from '../../lib/session';
import type { Cliente, Echeance, LigneProgramme, Programme, StatutEcheance } from '../../types/db';

const LIBELLE_MODE: Record<string, string> = {
  comptant: 'Comptant',
  '4x_maison': '4 fois sans frais',
  '10x_alma': '10 fois Alma',
  inconnu: 'Mode de règlement inconnu',
};

export default function OngletProgramme({
  cliente,
  centreId,
}: {
  cliente: Cliente;
  centreId: string;
}) {
  const clienteId = cliente.id;
  const { role } = useSession();
  const qc = useQueryClient();
  const [nouvelleCure, setNouvelleCure] = useState(false);
  const [arret, setArret] = useState<ProgrammeComplet | null>(null);
  const [suppression, setSuppression] = useState<Programme | null>(null);

  const { data: programmes = [], isLoading } = useQuery({
    queryKey: ['programmes', clienteId],
    queryFn: () => programmesDeLaCliente(clienteId),
  });

  // Les boîtes de compléments choisies avec une cure : elles figurent dans
  // son contenu, à côté du guide et de la tenue.
  const { data: ventes = [] } = useQuery({
    queryKey: ['ventes', clienteId],
    queryFn: () => ventesDeLaCliente(clienteId),
  });
  // Le rayon, pour écrire « DÉTOX » plutôt que son code.
  const { data: rayon = [] } = useQuery({
    queryKey: ['stock', centreId],
    queryFn: () => etatDuCentre(centreId),
  });
  const nomProduit = (code: string) => rayon.find((r) => r.code === code)?.nom ?? code;

  function rafraichir() {
    qc.invalidateQueries({ queryKey: ['programmes', clienteId] });
    qc.invalidateQueries({ queryKey: ['situations', centreId] });
    // Une cure emporte ou apporte des boîtes : l'onglet Compléments et le rayon suivent.
    qc.invalidateQueries({ queryKey: ['ventes', clienteId] });
    qc.invalidateQueries({ queryKey: ['stock', centreId] });
  }

  async function changerStatut(e: Echeance, statut: StatutEcheance) {
    try {
      await majEcheance(e.id, {
        statut,
        /*
          La date de règlement suit le statut : elle se pose le jour où l'on
          dit « payé », et disparaît si l'on revient en arrière. Sans ça, une
          échéance repassée en « à venir » resterait comptée dans l'encaissé
          du mois.
        */
        date_reglement: statut === 'paye' ? new Date().toISOString().slice(0, 10) : null,
      });
      qc.invalidateQueries({ queryKey: ['programmes', clienteId] });
      qc.invalidateQueries({ queryKey: ['situations', centreId] });
    } catch {
      toast.error("Le statut n'a pas pu être modifié.");
    }
  }

  async function rouvrir(programmeId: string) {
    try {
      await rouvrirCure(programmeId);
      qc.invalidateQueries({ queryKey: ['programmes', clienteId] });
      qc.invalidateQueries({ queryKey: ['avoir', clienteId] });
      qc.invalidateQueries({ queryKey: ['avoir-mouvements', clienteId] });
      qc.invalidateQueries({ queryKey: ['situations', centreId] });
      toast.success('Cure rouverte');
    } catch (err) {
      // Le refus vient de la base et dit précisément pourquoi : on le montre.
      toast.error(texteErreur(err) || "La cure n'a pas pu être rouverte.");
    }
  }

  async function changerDate(e: Echeance, date: string) {
    try {
      await majEcheance(e.id, { date_prevue: date || null });
      qc.invalidateQueries({ queryKey: ['programmes', clienteId] });
      qc.invalidateQueries({ queryKey: ['situations', centreId] });
    } catch {
      toast.error("La date n'a pas pu être modifiée.");
    }
  }

  async function changerMoyen(e: Echeance, moyen: string) {
    try {
      await majEcheance(e.id, { moyen: (moyen || null) as Echeance['moyen'] });
      qc.invalidateQueries({ queryKey: ['programmes', clienteId] });
    } catch {
      toast.error("Le moyen de paiement n'a pas pu être modifié.");
    }
  }

  if (isLoading) {
    return <p className="carte px-5 py-10 text-center text-sm text-ardoise-400">Chargement…</p>;
  }

  if (programmes.length === 0) {
    return (
      <div className="carte px-5 py-12 text-center">
        <p className="text-sm text-ardoise-600">Aucune cure enregistrée sur cette fiche.</p>
        <p className="mt-1 text-xs text-ardoise-400">
          Une cure se crée à la fin d'un Bilan BioPortrait.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link to="/bilan" className="bouton-fort">
            <Sparkles className="h-4 w-4" />
            Démarrer un bilan
          </Link>
          <button onClick={() => setNouvelleCure(true)} className="bouton-discret">
            <Plus className="h-4 w-4" />
            Créer une cure sans bilan
          </button>
        </div>

        {nouvelleCure && (
          <ModaleNouvelleCure
            cliente={cliente}
            centreId={centreId}
            numero={1}
            onFerme={() => setNouvelleCure(false)}
            onCreee={() => {
              setNouvelleCure(false);
              rafraichir();
            }}
          />
        )}
      </div>
    );
  }

  const prochainNumero = Math.max(0, ...programmes.map((p) => p.programme.numero)) + 1;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ardoise-500">
          {programmes.length} cure{programmes.length > 1 ? 's' : ''} enregistrée
          {programmes.length > 1 ? 's' : ''}
        </p>
        <div className="flex flex-wrap gap-2">
          <BoutonAvoir clienteId={clienteId} centreId={centreId} />
          <button onClick={() => setNouvelleCure(true)} className="bouton-fort">
            <Plus className="h-4 w-4" />
            Nouvelle cure
          </button>
        </div>
      </div>

      <CarteAvoir
        clienteId={clienteId}
        centreId={centreId}
        cures={programmes.map((p) => ({ programme: p.programme, echeances: p.echeances }))}
      />

      {programmes.map(({ programme: p, lignes, echeances, suivi }) => {
        const totalPrevu = suivi.reduce((n, s) => n + s.seances_prevues, 0);
        const totalFait = suivi.reduce((n, s) => n + s.seances_faites, 0);
        /*
          Les frais Alma ne sont pas du chiffre d'affaires du centre : ils
          vont à l'organisme qui avance le crédit. Comptés ici, ils lui
          attribuaient de l'argent qu'il n'a jamais reçu.
        */
        const paye = echeances
          .filter((e) => e.statut === 'paye')
          .reduce((n, e) => n + Number(e.montant), 0);
        const frais = Number(p.frais_financement);
        const encaisse = encaisseHorsFrais(paye, Number(p.montant_total), frais);
        // Ce que l'échéancier réclame encore, et non « montant moins encaissé » :
        // après un avoir posé ou une échéance offerte, les deux divergent.
        const reste = resteAEncaisser(echeances);
        const arretee = p.statut === 'abandonne';
        const enRetard = echeances
          .filter((e) => etatEcheance(e).etat === 'retard')
          .reduce((n, e) => n + Number(e.montant), 0);
        const alma = p.mode_reglement.startsWith('alma');

        return (
          <section key={p.id} className="carte overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ardoise-100 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-ardoise-900">
                  Cure {p.numero}
                  {p.date_validation && (
                    <span className="ml-2 font-normal text-ardoise-400">
                      validée le {format(new Date(p.date_validation), 'd MMM yyyy', { locale: fr })}
                    </span>
                  )}
                </h2>
                <p className="text-xs text-ardoise-500">
                  {LIBELLE_MODE[p.mode_reglement]}
                  {Number(p.frais_financement) > 0 &&
                    ` · frais ${formaterEuros(Number(p.frais_financement), 2)}`}
                </p>
              </div>
              <span className="chiffres text-2xl font-bold text-marine-800">
                {formaterEuros(Number(p.montant_total))}
              </span>
            </div>

            {arretee && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ardoise-200 bg-ardoise-100 px-5 py-2.5">
                <p className="text-xs text-ardoise-700">
                  <strong className="font-semibold text-ardoise-900">Cure arrêtée</strong>
                  {p.date_arret &&
                    ` le ${format(new Date(p.date_arret), 'd MMMM yyyy', { locale: fr })}`}
                  {p.motif_arret && ` — ${p.motif_arret}`}
                  <span className="ml-1 text-ardoise-500">
                    Elle ne compte plus nulle part : ni à encaisser, ni en retard, ni au tableau de
                    bord.
                  </span>
                </p>
                {role === 'direction' && (
                  <button
                    onClick={() => rouvrir(p.id)}
                    className="bouton-discret shrink-0 text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Rouvrir
                  </button>
                )}
              </div>
            )}

            {p.origine === 'import_v1' && (
              <p className="border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-xs text-amber-900">
                Cure reprise de l’ancienne application : seul le montant est connu. Le détail des
                séances, l’échéancier et la date exacte n’existaient pas dans le CRM — la date
                affichée est celle de création de la fiche.
              </p>
            )}

            <div className="grid gap-px bg-ardoise-100 sm:grid-cols-2 lg:grid-cols-4">
              <Bloc libelle="Séances au programme" valeur={`${totalFait} / ${totalPrevu}`} />
              <Bloc
                libelle="Encaissé"
                valeur={formaterEuros(encaisse)}
                note={
                  frais > 0
                    ? `hors ${formaterEuros(frais, 2)} de frais Alma, à la charge de la cliente`
                    : undefined
                }
              />
              <Bloc libelle="Reste à encaisser" valeur={formaterEuros(reste)} />
              <Bloc
                libelle="En retard"
                valeur={enRetard > 0 ? formaterEuros(enRetard, 2) : '—'}
                alerte={enRetard > 0}
              />
            </div>

            <div className="px-5 py-4">
              <h3 className="text-2xs font-semibold uppercase tracking-widest text-ardoise-400">
                Prescription
              </h3>
              <div className="mt-2 space-y-1.5">
                {lignes.map((l) => {
                  const s = suivi.find((x) => x.technologie === l.technologie);
                  return (
                    <div
                      key={l.id}
                      className="flex items-center justify-between border-b border-ardoise-50 py-1.5 text-sm last:border-0"
                    >
                      <span className="text-ardoise-700">
                        {LIBELLES_TECHNOLOGIE[l.technologie]}
                      </span>
                      <span className="chiffres text-ardoise-500">
                        {s?.seances_faites ?? 0} / {l.seances_prevues} séances
                      </span>
                    </div>
                  );
                })}
                {Number(p.prix_guide) > 0 && (
                  <div className="flex items-center justify-between py-1.5 text-sm">
                    <span className="text-ardoise-700">Guide de rééquilibrage</span>
                    <span className="chiffres text-ardoise-500">
                      {formaterEuros(Number(p.prix_guide))}
                    </span>
                  </div>
                )}
                {Number(p.prix_tenue) > 0 && (
                  <div className="flex items-center justify-between py-1.5 text-sm">
                    <span className="text-ardoise-700">Tenue I-Shape</span>
                    <span className="chiffres text-ardoise-500">
                      {formaterEuros(Number(p.prix_tenue))}
                    </span>
                  </div>
                )}
                {ventes
                  .filter((v) => v.programme_id === p.id && v.comprise_dans_la_cure)
                  .map((v) => (
                    <div
                      key={v.id}
                      className="flex items-center justify-between py-1.5 text-sm"
                    >
                      <span className="text-ardoise-700">
                        Compléments {nomProduit(v.produit)} · {v.quantite} boîte
                        {v.quantite > 1 ? 's' : ''}
                      </span>
                      <span className="chiffres text-ardoise-500">
                        {formaterEuros(v.quantite * Number(v.prix_unitaire))}
                      </span>
                    </div>
                  ))}
              </div>

              {p.complement_recommande && (
                <p className="mt-3 rounded-lg bg-ardoise-50 px-3 py-2 text-xs text-ardoise-600">
                  Complément orienté par le terrain :{' '}
                  <strong className="font-semibold text-ardoise-800">
                    {p.complement_recommande}
                  </strong>
                </p>
              )}
            </div>

            <div className="border-t border-ardoise-100 px-5 py-4">
              <h3 className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-widest text-ardoise-400">
                <Wallet className="h-3.5 w-3.5" />
                Échéancier
              </h3>
              {/*
                CHEZ ALMA, L'ÉCHÉANCIER NE NOUS REGARDE PAS.

                L'organisme a payé le centre à la signature ; les mensualités
                qui suivent sont entre lui et la cliente. Les afficher ligne à
                ligne, avec un statut à choisir et une date à corriger,
                donnait à croire qu'il y avait là quelque chose à suivre —
                douze lignes dont aucune n'appelle un geste. Elles restent en
                base pour le contrat, qui doit les annoncer à la cliente.
              */}
              {alma ? (
                <p className="mt-1 text-xs text-ardoise-500">
                  Réglé par <b>Alma</b> en {echeances.length} fois, avancé au centre à la
                  signature. Les mensualités sont prélevées par l’organisme : il n’y a rien à
                  encaisser ni à relancer ici. Le contrat en porte le détail.
                  {/*
                    Même chez Alma, la direction peut corriger le montant : le
                    calendrier appartient à l'organisme, pas le prix de la cure.
                  */}
                  {role === 'direction' && (
                    <CorrigerLesMontants programme={p} echeances={echeances} onFait={rafraichir} />
                  )}
                </p>
              ) : (
                <>
                  <p className="mt-1 text-xs text-ardoise-500">
                    {echeances.some((e) => e.type === 'acompte')
                      ? "L’acompte est versé le jour de la cure, la première échéance quinze jours plus tard, puis une par mois."
                      : 'La première échéance tombe le jour de la cure, puis une par mois.'}{' '}
                    Les dates restent modifiables, et le statut se choisit dans son menu, comme le
                    moyen de règlement.
                  </p>

                  <div className="flex flex-wrap items-center gap-x-5">
                    <Reechelonner
                      programme={p}
                      lignes={lignes}
                      echeances={echeances}
                      horsCadreAutorise={role === 'direction'}
                      onFait={rafraichir}
                    />
                    {role === 'direction' && (
                      <CorrigerLesMontants programme={p} echeances={echeances} onFait={rafraichir} />
                    )}
                  </div>
                </>
              )}

              <div className={`mt-3 space-y-1.5 ${alma ? 'hidden' : ''}`}>
                {echeances.map((e) => {
                  const st = etatEcheance(e);
                  return (
                    <div
                      key={e.id}
                      className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2.5 ${st.classe}`}
                    >
                      <span className="w-24 shrink-0 text-2xs font-semibold uppercase tracking-wide text-ardoise-500">
                        {e.type === 'bilan'
                          ? 'Bilan'
                          : e.type === 'acompte'
                            ? 'Acompte'
                            : `${e.rang}${e.rang === 1 ? 'ère' : 'ème'} éch.`}
                      </span>

                      <span className="chiffres w-24 shrink-0 text-base font-bold text-ardoise-900">
                        {formaterEurosJuste(Number(e.montant))}
                      </span>

                      <input
                        type="date"
                        value={e.date_prevue ?? ''}
                        onChange={(ev) => changerDate(e, ev.target.value)}
                        aria-label={`Date de l'échéance ${e.rang}`}
                        className="w-36 shrink-0 rounded-lg border border-ardoise-300 bg-white px-2 py-1 text-xs text-ardoise-800 focus:border-marine-500 focus:outline-none focus:ring-1 focus:ring-marine-500"
                      />

                      <select
                        value={e.moyen ?? ''}
                        onChange={(ev) => changerMoyen(e, ev.target.value)}
                        aria-label={`Moyen de paiement de l'échéance ${e.rang}`}
                        className="w-32 shrink-0 rounded-lg border border-ardoise-300 bg-white px-2 py-1 text-xs text-ardoise-800 focus:border-marine-500 focus:outline-none focus:ring-1 focus:ring-marine-500"
                      >
                        <option value="">Moyen…</option>
                        <option value="cb">Carte bancaire</option>
                        <option value="cheque">Chèque</option>
                        <option value="especes">Espèces</option>
                        <option value="virement">Virement</option>
                        <option value="alma">Alma</option>
                      </select>

                      {/*
                        Ce que la date impose, à côté de ce qu'on a saisi : le
                        retard et l'échéance du jour ne se choisissent pas, ils
                        se constatent.
                      */}
                      {(st.etat === 'retard' || st.etat === 'aujourdhui') && (
                        <span
                          className={`ml-auto rounded-full px-3 py-1 text-2xs font-semibold uppercase tracking-wide ${st.pastille}`}
                        >
                          {/*
                            « À encaisser aujourd'hui » est juste, mais deux fois
                            trop long pour cette ligne : il y poussait le menu de
                            statut à la ligne suivante. La colonne dit assez.
                          */}
                          {st.etat === 'aujourdhui' ? 'Aujourd’hui' : st.libelle}
                        </span>
                      )}

                      <select
                        value={e.statut}
                        onChange={(ev) => changerStatut(e, ev.target.value as StatutEcheance)}
                        disabled={e.statut === 'annule'}
                        title={
                          e.statut === 'annule'
                            ? 'Annulée : rouvrez la cure, ou reprenez l’avoir qui l’a couverte.'
                            : undefined
                        }
                        aria-label={`Statut de l’échéance ${e.rang}`}
                        className={`w-32 shrink-0 rounded-lg border px-2 py-1 text-xs focus:border-marine-500 focus:outline-none focus:ring-1 focus:ring-marine-500 disabled:cursor-default ${
                          st.etat === 'retard' || st.etat === 'aujourdhui' ? '' : 'ml-auto'
                        } ${TEINTE_STATUT[e.statut]}`}
                      >
                        {e.statut === 'annule' && <option value="annule">Annulée</option>}
                        {STATUTS_SAISISSABLES.map((s) => (
                          <option key={s.valeur} value={s.valeur}>
                            {s.libelle}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>

              {/*
                Arrêter une cure décide d'un montant qu'on ne réclamera plus
                et, souvent, d'un avoir. C'est une décision d'argent : elle
                revient à la direction. La cure arrêtée reste lisible par
                tout le monde — c'est le geste qui est réservé, pas
                l'information.
              */}
              {role === 'direction' && (
                <div className="mt-4 grid gap-3 border-t border-ardoise-100 pt-3 sm:grid-cols-2">
                  {!arretee && p.origine !== 'import_v1' && (
                    <div>
                      <button
                        onClick={() =>
                          setArret(
                            programmes.find((x) => x.programme.id === p.id) as ProgrammeComplet,
                          )
                        }
                        className="bouton-discret border-rose-200 text-xs text-rose-700 hover:bg-rose-50"
                      >
                        <OctagonX className="h-3.5 w-3.5" />
                        Arrêter cette cure
                      </button>
                      <p className="mt-1.5 text-xs text-ardoise-400">
                        La cure s’arrête en cours de route : on annule ce qui reste à payer, et
                        on lui fait un avoir si les règlements dépassent ce qui a été reçu.
                      </p>
                    </div>
                  )}
                  {/*
                    Supprimer n'est pas arrêter : une cure ajoutée par erreur
                    n'a pas existé, et l'arrêter lui fabriquerait un avoir —
                    sur une cure Alma, du montant entier. Définitif, direction
                    seulement, vérifié côté base.
                  */}
                  <div>
                    <button
                      onClick={() => setSuppression(p)}
                      className="bouton-discret border-rose-200 text-xs text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Supprimer cette cure
                    </button>
                    <p className="mt-1.5 text-xs text-ardoise-400">
                      Pour une cure qui n’aurait jamais dû exister : elle s’efface avec ses
                      séances, ses règlements et son contrat, sans avoir. Définitif.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </section>
        );
      })}

      {arret && (
        <ModaleArretCure
          programme={arret.programme}
          lignes={arret.lignes}
          suivi={arret.suivi}
          echeances={arret.echeances}
          clienteId={clienteId}
          centreId={centreId}
          onFerme={() => setArret(null)}
        />
      )}

      {suppression && (
        <ModaleSuppressionCure
          cliente={cliente}
          programme={suppression}
          centreId={centreId}
          onFerme={() => setSuppression(null)}
        />
      )}

      {nouvelleCure && (
        <ModaleNouvelleCure
          cliente={cliente}
          centreId={centreId}
          numero={prochainNumero}
          onFerme={() => setNouvelleCure(false)}
          onCreee={() => {
            setNouvelleCure(false);
            rafraichir();
          }}
        />
      )}
    </div>
  );
}

function Bloc({
  libelle,
  valeur,
  note,
  alerte = false,
}: {
  libelle: string;
  valeur: string;
  /** Une précision sous le chiffre, quand il en appelle une. */
  note?: string;
  alerte?: boolean;
}) {
  return (
    <div className="bg-white px-5 py-3.5">
      <div className="text-2xs font-semibold uppercase tracking-widest text-ardoise-400">
        {libelle}
      </div>
      <div
        className={`chiffres mt-0.5 text-lg font-bold ${alerte ? 'text-rose-700' : 'text-ardoise-900'}`}
      >
        {valeur}
      </div>
      {note && <div className="mt-0.5 text-2xs text-ardoise-500">{note}</div>}
    </div>
  );
}

/**
 * Corriger à la main le montant d'une cure et de ses échéances.
 *
 * **Direction seulement**, et la base le vérifie aussi. Changer un montant
 * après coup, c'est décider de ce qu'on ne réclamera plus — un geste de la
 * même famille que l'avoir et l'arrêt de cure, pas une décision de comptoir.
 *
 * CE QUI SE CORRIGE ET CE QUI NE SE CORRIGE PAS. Le montant de la cure et
 * les échéances encore dues, oui. Une échéance déjà réglée, non : c'est un
 * fait, pas une prévision — il faut d'abord la remettre « À venir » dans son
 * menu, ce qui se voit. L'acompte et le bilan déjà versé non plus.
 *
 * LA SOMME DOIT TOMBER JUSTE. Le total et les échéances se corrigent
 * ensemble, et l'écran refuse d'enregistrer tant que la somme ne retombe pas
 * sur le montant — frais Alma compris, puisque les mensualités les portent.
 * Sans ce contrôle, la fiche annoncerait un prix et en réclamerait un autre.
 *
 * Les lignes de la cure ne bougent pas : une séance reste vendue au prix
 * qu'elle valait. C'est une correction de montant, pas une renégociation —
 * et le contrat signé, lui, garde ce qui a été signé.
 */
function CorrigerLesMontants({
  programme,
  echeances,
  onFait,
}: {
  programme: Programme;
  echeances: Echeance[];
  onFait: () => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [total, setTotal] = useState(String(Number(programme.montant_total)));
  const [montants, setMontants] = useState<Record<string, string>>({});
  const [enCours, setEnCours] = useState(false);

  const frais = Number(programme.frais_financement ?? 0);

  /* Ce qui est réglé est un fait : on l'affiche, on ne le propose pas. */
  const figee = (e: Echeance) =>
    e.statut === 'paye' || e.statut === 'donne' || e.type === 'bilan' || e.type === 'acompte';

  function ouvrir() {
    setTotal(String(Number(programme.montant_total)));
    setMontants(Object.fromEntries(echeances.map((e) => [e.id, String(Number(e.montant))])));
    setOuvert(true);
  }

  const lu = (v: string) => Number(String(v).replace(',', '.'));
  const totalVoulu = lu(total);
  const somme = echeances.reduce((n, e) => n + (lu(montants[e.id] ?? '0') || 0), 0);
  const attendu = Math.round((totalVoulu + frais) * 100) / 100;
  /* La règle vit dans le domaine, avec son banc d'essai : la base la tient aussi. */
  const juste =
    Number.isFinite(totalVoulu) &&
    montantsCoherents({
      montantTotal: totalVoulu,
      frais,
      echeances: echeances.map((e) => lu(montants[e.id] ?? '0') || 0),
    });
  const valide = Number.isFinite(totalVoulu) && totalVoulu >= 0 && juste;

  async function appliquer() {
    setEnCours(true);
    try {
      await corrigerLesMontants(
        programme.id,
        totalVoulu,
        echeances.map((e) => ({ id: e.id, montant: lu(montants[e.id] ?? '0') })),
      );
      toast.success('Montants corrigés');
      setOuvert(false);
      onFait();
    } catch (err) {
      // Le refus vient de la base et dit précisément pourquoi : on le montre.
      toast.error(texteErreur(err) || "Les montants n'ont pas pu être corrigés.");
    } finally {
      setEnCours(false);
    }
  }

  if (!ouvert) {
    return (
      <button
        onClick={ouvrir}
        className="mt-2 text-xs font-medium text-marine-700 underline underline-offset-2 hover:text-marine-900"
      >
        Corriger les montants
      </button>
    );
  }

  return (
    <div className="mt-3 w-full rounded-xl border border-ardoise-300 bg-white p-4">
      <p className="text-xs text-ardoise-600">
        <b className="text-ardoise-900">Direction.</b> Un geste commercial, une erreur de saisie :
        on réécrit le montant de la cure et ses échéances. Les séances vendues ne changent pas, et
        le contrat déjà signé garde ce qui a été signé.
      </p>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div>
          <span className="etiquette">Montant de la cure</span>
          <input
            type="text"
            inputMode="decimal"
            value={total}
            onChange={(e) => setTotal(e.target.value)}
            className="champ w-36"
            aria-label="Montant de la cure"
          />
        </div>
        {frais > 0 && (
          <p className="pb-2 text-xs text-ardoise-500">
            + {formaterEuros(frais, 2)} de frais Alma, à la charge de la cliente — les mensualités
            les portent.
          </p>
        )}
      </div>

      <div className="mt-3 space-y-1.5">
        {echeances.map((e) => (
          <div key={e.id} className="flex flex-wrap items-center gap-3">
            <span className="w-24 shrink-0 text-2xs font-semibold uppercase tracking-wide text-ardoise-500">
              {e.type === 'bilan'
                ? 'Bilan'
                : e.type === 'acompte'
                  ? 'Acompte'
                  : `${e.rang}${e.rang === 1 ? 'ère' : 'ème'} éch.`}
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={montants[e.id] ?? ''}
              onChange={(ev) => setMontants((m) => ({ ...m, [e.id]: ev.target.value }))}
              disabled={figee(e)}
              aria-label={`Montant de l'échéance ${e.rang}`}
              className="champ w-32 disabled:bg-ardoise-50 disabled:text-ardoise-400"
            />
            {figee(e) && (
              <span className="text-xs text-ardoise-500">
                Déjà réglée — remettez-la « À venir » pour la corriger.
              </span>
            )}
          </div>
        ))}
      </div>

      <p
        className={`mt-3 rounded-lg px-3 py-2 text-xs ${
          juste ? 'bg-marine-50 text-marine-800' : 'border border-amber-200 bg-amber-50 text-amber-900'
        }`}
      >
        {juste ? (
          <>
            La somme tombe juste : <b>{formaterEuros(somme, 2)}</b>.
          </>
        ) : (
          <>
            Les échéances font <b>{formaterEuros(somme, 2)}</b> pour{' '}
            <b>{formaterEuros(attendu, 2)}</b> attendus
            {frais > 0 ? ' (montant et frais Alma)' : ''}. Tant que la somme ne tombe pas juste, la
            fiche annoncerait un prix et en réclamerait un autre.
          </>
        )}
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={appliquer} disabled={!valide || enCours} className="bouton-principal">
          {enCours ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          Enregistrer les montants
        </button>
        <button onClick={() => setOuvert(false)} className="bouton-discret">
          Annuler
        </button>
      </div>
    </div>
  );
}

/**
 * Changer le nombre de chèques d'une cure déjà signée.
 *
 * Elle a signé en quatre fois et rappelle trois jours plus tard pour en
 * demander trois. Jusqu'ici il fallait arrêter la cure et la refaire — un
 * geste lourd, qui crée un avoir et fausse le tableau de bord pour une
 * histoire de chèques.
 *
 * Ce bloc reste replié : le cas courant est de ne rien changer, et un
 * sélecteur ouvert au milieu de l'échéancier inviterait à y toucher.
 */
function Reechelonner({
  programme,
  lignes,
  echeances,
  horsCadreAutorise,
  onFait,
}: {
  programme: Programme;
  lignes: LigneProgramme[];
  echeances: Echeance[];
  /** La direction seulement : ajouter une échéance au-delà du plafond. */
  horsCadreAutorise: boolean;
  onFait: () => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [nChoisi, setN] = useState<number | null>(null);
  const [enCours, setEnCours] = useState(false);

  const refus = refusDeReechelonner({
    modeReglement: programme.mode_reglement,
    statutCure: programme.statut,
    echeances,
  });
  if (refus) return null;

  const aRedecouper = echeances.filter((e) => !echeanceIntouchable(e));
  const restantes = aRedecouper.length;
  const n = nChoisi ?? restantes;

  /*
    La première nouvelle échéance reprend la date qui était déjà annoncée à
    la cliente. Recommencer au mois prochain repousserait tout d'un cran
    sans qu'on l'ait demandé, et une échéance en retard cesserait de l'être
    au seul motif qu'on a changé le nombre de chèques.
  */
  const premiereDate = aRedecouper
    .map((e) => e.date_prevue)
    .filter((d): d is string => Boolean(d))
    .sort()[0];

  /*
    Une cure se redécoupe en séances entières — des multiples de 59 €, ou
    de 85 € pour l'Advance Lift — comme à la signature. Le prix unitaire
    est celui figé sur les lignes de la cure, jamais un nombre écrit ici ;
    il ne sert que si tous les soins de la cure ont le même (un Dôme à
    49 € à côté d'une luxo à 59 € n'a pas d'unité commune : on redécoupe
    alors en euros entiers).
  */
  const prix = Array.from(
    new Set(
      lignes
        .filter((l) => l.seances_prevues > 0 && Number(l.prix_unitaire) > 0)
        .map((l) => Number(l.prix_unitaire)),
    ),
  );
  const unite = prix.length === 1 ? prix[0] : undefined;

  /*
    Le même plafond qu'à la signature : les séances de luxo décident — trois
    chèques jusqu'à quatorze luxo, quatre à partir de quinze, cinq à partir
    de vingt. Sans quoi une cure signée en trois se redécouperait en cinq
    par la petite porte. Sans luxo, quatre au plus.
  */
  const seancesLuxo = lignes.find((l) => l.technologie === 'luxo')?.seances_prevues ?? 0;
  const plafond = plafondChequesParLuxo(seancesLuxo) ?? 4;
  const choix = cransDeRedecoupe(plafond, n);
  const horsCadre = n > plafond;
  const peutEnAjouter = horsCadreAutorise && n < ECHEANCES_MAX;

  const apercu = reechelonner(
    echeances,
    n,
    premiereDate ? new Date(premiereDate) : new Date(),
    unite,
  );

  async function appliquer() {
    setEnCours(true);
    try {
      await reechelonnerLesEcheances(programme.id, apercu.echeances);
      toast.success(
        n === 1 ? 'Échéancier ramené à une seule échéance' : `Échéancier redécoupé en ${n} fois`,
      );
      setOuvert(false);
      setN(null);
      onFait();
    } catch (err) {
      // Le refus vient de la base et dit précisément pourquoi : on le montre.
      toast.error(texteErreur(err) || "L'échéancier n'a pas pu être redécoupé.");
    } finally {
      setEnCours(false);
    }
  }

  if (!ouvert) {
    return (
      <button
        onClick={() => setOuvert(true)}
        className="mt-2 text-xs font-medium text-marine-700 underline underline-offset-2 hover:text-marine-900"
      >
        Changer le nombre d’échéances
      </button>
    );
  }

  return (
    <div className="mt-3 rounded-xl border border-marine-200 bg-marine-50/60 px-4 py-3">
      <p className="text-xs text-ardoise-700">
        <b>{formaterEuros(apercu.totalRedecoupe)}</b> restent dus sur cette cure.
        {restantes > 1 ? ` Ils sont aujourd’hui répartis en ${restantes} fois.` : ''} Le montant
        de la cure ne change pas, et ce qui est déjà réglé n’est pas touché.
      </p>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {choix.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setN(c)}
            aria-pressed={n === c}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
              n === c
                ? 'border-marine-600 bg-marine-600 text-white'
                : 'border-ardoise-300 bg-white text-ardoise-700 hover:border-marine-400'
            }`}
          >
            {c}×
          </button>
        ))}
        {peutEnAjouter && (
          <button
            type="button"
            onClick={() => setN(n + 1)}
            className="inline-flex items-center gap-1 rounded-full border border-dashed border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 transition-colors hover:border-amber-500 hover:bg-amber-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Une échéance de plus
          </button>
        )}
      </div>

      {horsCadre && (
        <p className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <b>Hors du cadre habituel.</b> Cette cure ouvre {plafond} chèque
          {plafond > 1 ? 's' : ''} au plus, vous en écrivez {n}. Le montant ne change pas, mais le
          dernier chèque sera encaissé bien après la dernière séance. À réserver à une cliente qui
          ne peut pas tenir le rythme convenu.
        </p>
      )}

      <ul className="mt-2.5 space-y-0.5 text-xs text-ardoise-600">
        {apercu.echeances.map((e) => (
          <li key={e.rang} className="flex justify-between gap-3">
            <span>
              Échéance {e.rang} · {format(new Date(e.date_prevue), 'd MMM yyyy', { locale: fr })}
            </span>
            <span className="chiffres font-semibold text-ardoise-900">
              {formaterEurosJuste(e.montant)}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          onClick={appliquer}
          disabled={enCours || n === restantes}
          className="bouton-fort text-xs"
          title={n === restantes ? 'C’est déjà le découpage actuel.' : undefined}
        >
          {enCours ? 'Enregistrement…' : `Redécouper en ${n} fois`}
        </button>
        <button
          onClick={() => {
            setOuvert(false);
            setN(null);
          }}
          className="bouton-discret text-xs"
        >
          Annuler
        </button>
      </div>

      <p className="mt-2 text-2xs text-ardoise-500">
        Si le contrat est déjà signé, il porte l’ancien échéancier : refaites-le si la cliente
        doit en garder une trace.
      </p>
    </div>
  );
}
