import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Loader2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { texteErreur } from '../../lib/erreurs';
import CompositionCure, { type Prescription } from './CompositionCure';
import { creerProgramme, lireGrilleTarifaire } from '../../services/metier';
import { etatDuCentre } from '../../services/stock';
import { filleulesDe, seancesOffertesUtilisees } from '../../services/parrainage';
import { calculerSolde } from '../../domain/parrainage';
import type { Cliente } from '../../types/db';

interface Props {
  cliente: Cliente;
  centreId: string;
  /** Numéro qui sera attribué, pour l'afficher avant validation. */
  numero: number;
  onFerme: () => void;
  onCreee: () => void;
}

/**
 * Une cure supplémentaire pour une cliente qui revient.
 *
 * Elle est totalement distincte de la précédente : son propre échéancier,
 * son propre décompte de séances, sa propre ligne de montant dans Airtable
 * (« Montant cure 2 », « Montant cure 3 »…). Aucun bilan n'est demandé :
 * le BioPortrait du premier bilan reste valable.
 */
export default function ModaleNouvelleCure({
  cliente,
  centreId,
  numero,
  onFerme,
  onCreee,
}: Props) {
  const [prescription, setPrescription] = useState<Prescription | null>(null);
  const [totalSeances, setTotalSeances] = useState(0);
  const [enCours, setEnCours] = useState(false);

  const { data: grille } = useQuery({
    queryKey: ['tarifs'],
    queryFn: lireGrilleTarifaire,
    staleTime: 5 * 60_000,
  });

  // Ce que son parrainage lui a rapporté et qu'elle n'a pas encore utilisé.
  const { data: filleules = [] } = useQuery({
    queryKey: ['filleules', cliente.id],
    queryFn: () => filleulesDe(cliente.id),
  });

  const { data: offertesUtilisees = 0 } = useQuery({
    queryKey: ['seances-offertes-utilisees', cliente.id],
    queryFn: () => seancesOffertesUtilisees(cliente.id),
  });

  const solde = calculerSolde(filleules, offertesUtilisees);

  // Le rayon du centre, pour proposer les boîtes de compléments avec la cure.
  const { data: rayon = [] } = useQuery({
    queryKey: ['stock', centreId],
    queryFn: () => etatDuCentre(centreId),
  });

  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && !enCours && onFerme();
    document.addEventListener('keydown', echap);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', echap);
      document.body.style.overflow = '';
    };
  }, [onFerme, enCours]);

  async function valider() {
    if (!prescription) return;
    setEnCours(true);
    try {
      await creerProgramme({
        clienteId: cliente.id,
        bilanId: null,
        centreId,
        lignes: prescription.lignes,
        electro: prescription.electro,
        guide: prescription.guide,
        tenue: prescription.tenue,
        prixGuide: grille?.guide ?? 0,
        prixTenue: grille?.tenue ?? 0,
        prixBilan: prescription.prixBilan,
        montantTotal: prescription.montantTotal,
        modeReglement: prescription.modeReglement,
        fraisFinancement: prescription.frais,
        echeances: prescription.echeances,
        complementRecommande: null,
        offertes: prescription.offertes,
        complements: prescription.complements,
      });
      toast.success(`Cure ${numero} enregistrée`);
      onCreee();
    } catch (e) {
      console.error(e);
      // Le refus vient de la base et nomme la cause : on le montre.
      toast.error(texteErreur(e) || "La cure n'a pas pu être enregistrée. Réessayez.");
      setEnCours(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ardoise-950/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Nouvelle cure pour ${cliente.prenom} ${cliente.nom}`}
        className="my-4 w-full max-w-2xl overflow-hidden rounded-xl bg-white shadow-flottante"
      >
        <div className="flex items-center justify-between border-b border-ardoise-200 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-ardoise-900">
              Cure {numero} — {cliente.prenom} {cliente.nom}
            </h2>
            <p className="text-xs text-ardoise-500">
              Échéancier et décompte de séances séparés de la cure précédente.
            </p>
          </div>
          <button
            onClick={onFerme}
            disabled={enCours}
            aria-label="Fermer"
            className="rounded-lg p-1.5 text-ardoise-400 hover:bg-ardoise-100 hover:text-ardoise-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5">
          {!grille ? (
            <p className="py-10 text-center text-sm text-ardoise-400">Chargement des tarifs…</p>
          ) : (
            <CompositionCure
              grille={grille}
              catalogue={rayon}
              seancesOffertes={solde.disponibles}
              optionsModifiables
              /* Les packs ne se vendent qu'ici : à une cliente déjà suivie. */
              packsProposables
              /* Le centre décide des soins anti-âge proposés. */
              centreId={centreId}
              onChange={(p, n) => {
                setPrescription(p);
                setTotalSeances(n);
              }}
            />
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-ardoise-200 px-5 py-4">
          {/*
            Une cure sans séance se valide quand elle porte des compléments :
            une cliente qui ne reprend que ses boîtes passe par là (Jonathan,
            18 septembre 2026). Sans séance ni boîte, il n'y a rien à vendre.
          */}
          <p className="text-xs text-ardoise-500">
            {totalSeances > 0
              ? `${totalSeances} séance${totalSeances > 1 ? 's' : ''} au programme.`
              : (prescription?.montantTotal ?? 0) > 0
                ? 'Aucune séance : cette cure ne contient que des compléments.'
                : 'Ajoutez au moins une séance ou une boîte de compléments.'}
          </p>
          <div className="flex gap-3">
            <button onClick={onFerme} disabled={enCours} className="bouton-discret">
              Annuler
            </button>
            <button
              onClick={valider}
              disabled={enCours || !prescription || (totalSeances === 0 && prescription.montantTotal <= 0)}
              className="bouton-fort"
            >
              {enCours ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              Valider la cure {numero}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
