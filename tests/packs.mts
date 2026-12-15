/*
  Les packs de séances.

  Jonathan, 15 décembre 2026 : « pour le prix c'est 59 × le nombre de
  séances sans compter les séances offertes ». Les contrôles qui suivent
  tiennent cette phrase, et surtout la conséquence : un pack coûte
  exactement ce que coûteraient ses séances payées vendues à l'unité. Pas
  de remise cachée sur le prix de la séance — la remise, c'est la séance
  offerte, et elle se voit.
*/

import { section, verifie, egal, egalEuros } from './harnais.mts';
import { PACKS, libelleDuPack, prixDuPack, seancesDuPack } from '../src/domain/packs.ts';
import { calculerMontant, type GrilleTarifaire } from '../src/domain/tarification.ts';

const GRILLE: GrilleTarifaire = {
  seance: 59,
  guide: 29,
  tenue: 60,
  bilan: 29,
  dome: 49,
  advance_lift: 85,
  radiofrequence: 79,
  radiofrequence_decollete: 139,
  bilan_signature: 89,
  psio: 58.5,
  hydroporation: 65,
  complement: 37,
};

export function controlerLesPacks() {
  section('Les packs de séances');

  const decouverte = PACKS[0]!;
  const relance = PACKS[1]!;
  const boost = PACKS[2]!;

  verifie('Il y a trois packs, pas un de plus', PACKS.length === 3);
  egal('Découverte : 6 payées, 1 offerte', `${decouverte.payantes}+${decouverte.offertes}`, '6+1');
  egal('Relance : 8 payées, 1 offerte', `${relance.payantes}+${relance.offertes}`, '8+1');
  egal('Boost : 10 payées, 2 offertes', `${boost.payantes}+${boost.offertes}`, '10+2');

  section('Ce que la cliente vient faire');
  egal('Découverte, 7 venues', seancesDuPack(decouverte), 7);
  egal('Relance, 9 venues', seancesDuPack(relance), 9);
  egal('Boost, 12 venues', seancesDuPack(boost), 12);

  section('Ce que la cliente règle');
  egalEuros('Découverte, 6 × 59 €', prixDuPack(decouverte, GRILLE.seance), 354);
  egalEuros('Relance, 8 × 59 €', prixDuPack(relance, GRILLE.seance), 472);
  egalEuros('Boost, 10 × 59 €', prixDuPack(boost, GRILLE.seance), 590);

  /*
    Le contrôle qui compte : un pack passé au calcul de la cure doit donner
    le même montant que la formule. Si un jour quelqu'un posait les douze
    séances du Boost en payantes, ce contrôle tomberait — et c'est bien
    pour ça qu'il est là.
  */
  section('Le pack et le calcul de la cure disent la même chose');
  for (const p of PACKS) {
    const detail = calculerMontant(
      [{ technologie: 'luxo', seances: p.payantes, prixUnitaire: GRILLE.seance }],
      { tenue: false, guide: false },
      GRILLE,
    );
    egalEuros(`${p.nom} : la cure vaut le prix du pack`, detail.total, prixDuPack(p, GRILLE.seance));
    egal(`${p.nom} : seules les payantes sont facturées`, detail.totalSeances, p.payantes);
  }

  section("Ce qu'on annonce au comptoir");
  egal('Découverte', libelleDuPack(decouverte), '6 séances + 1 offerte');
  egal('Boost, au pluriel', libelleDuPack(boost), '10 séances + 2 offertes');

  /*
    Le prix suit la grille. Le jour où la séance ne vaudra plus 59 €, les
    packs suivront sans qu'on y touche — comme le bilan a suivi.
  */
  section('Le prix suit le tarif de la séance');
  egalEuros('Découverte à 65 € la séance', prixDuPack(decouverte, 65), 390);
}
