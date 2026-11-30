/*
  Le journal de caisse : chercher dans l'argent sans le déformer.

  Deux promesses y sont tenues, et elles coûteraient cher si elles
  tombaient. La première : l'encaissé du journal retombe exactement sur
  l'encaissé du ticket Z de la même période — sinon on a deux vérités sur
  la même semaine, et plus aucune des deux n'est croyable. La seconde :
  une liste de critères vide veut dire « tous », jamais « aucun ».
*/

import { section, verifie, egal, egalEuros } from './harnais.mts';
import {
  SANS_CRITERE,
  composerLeJournal,
  enCsv,
  filtrerLeJournal,
  montantAffiche,
  nomDuFichier,
  parMoyenDeReglement,
  sansAccents,
  totauxDuJournal,
  trierLeJournal,
  type CriteresDuJournal,
  type LigneDeRemboursement,
  type LigneDuJournal,
} from '../src/domain/journalDeCaisse.ts';
import {
  arreterLaCaisse,
  regrouperLesReglements,
  type LigneDeReglement,
} from '../src/domain/caisse.ts';
/*
  L'espace des milliers en français n'est pas une espace ordinaire : la
  comparer à la main ferait échouer un contrôle sur une différence qu'aucun
  œil ne voit. On construit donc l'attendu avec le même formateur.
*/
import { formaterEuros } from '../src/domain/tarification.ts';

function echeance(p: Partial<LigneDuJournal> = {}): LigneDuJournal {
  return {
    echeance_id: 'e1',
    centre_id: 'avignon',
    cliente: 'Bénédicte Copin',
    cliente_id: 'c1',
    statut: 'paye',
    date_reglement: '2026-11-23',
    date_prevue: '2026-11-23',
    moyen: 'especes',
    type: 'echeance',
    rang: 1,
    montant: 383,
    note: '',
    programme_id: 'p1',
    montant_cure: 1327,
    frais: 0,
    mode_reglement: '4x_maison',
    therapeute: 'Alexandra',
    nb_echeances: 4,
    montant_alma: 0,
    ...p,
  };
}

function remboursement(p: Partial<LigneDeRemboursement> = {}): LigneDeRemboursement {
  return {
    avoir_id: 'a1',
    centre_id: 'avignon',
    cliente: 'Monique LAPEYRE',
    cliente_id: 'c9',
    date: '2026-11-25',
    moyen: 'virement',
    montant: 200,
    motif: 'Cure arrêtée ; solde rendu',
    therapeute: 'Alexandra',
    ...p,
  };
}

function criteres(p: Partial<CriteresDuJournal> = {}): CriteresDuJournal {
  return { ...SANS_CRITERE, ...p };
}

const AUJOURDHUI = '2026-11-30';

export function controlerLeJournalDeCaisse() {
  section('Le journal compose les mouvements');

  const simple = composerLeJournal([echeance()], [], AUJOURDHUI);
  egal('une échéance réglée fait un mouvement', simple.length, 1);
  egal('elle est encaissée', simple[0].nature, 'encaisse');
  egal('elle porte sa date de règlement', simple[0].date, '2026-11-23');
  egal('et le nom de la thérapeute qui a vendu', simple[0].therapeute, 'Alexandra');
  egal(
    'son objet dit ce qu’elle paie',
    simple[0].objet,
    `échéance 1 sur 4 · cure de ${formaterEuros(1327, 2)}`,
  );

  /*
    LA DATE QUI SITUE. Une échéance non réglée n'a que sa date prévue :
    la ranger ailleurs la ferait disparaître de la période où on la
    cherche.
  */
  const attendue = composerLeJournal(
    [echeance({ statut: 'a_venir', date_reglement: null, date_prevue: '2026-12-23' })],
    [],
    AUJOURDHUI,
  );
  egal('une échéance à venir se range à sa date prévue', attendue[0].date, '2026-12-23');
  egal('elle est attendue', attendue[0].nature, 'attendu');
  verifie('et elle n’est pas en retard', attendue[0].enRetard === false);

  const enRetard = composerLeJournal(
    [echeance({ statut: 'a_venir', date_reglement: null, date_prevue: '2026-11-02' })],
    [],
    AUJOURDHUI,
  );
  verifie('une échéance attendue dont le jour est passé est en retard', enRetard[0].enRetard);

  const impayee = composerLeJournal([echeance({ statut: 'impaye' })], [], AUJOURDHUI);
  egal('un impayé reste un impayé, pas un retard', impayee[0].nature, 'impaye');

  const offerte = composerLeJournal([echeance({ statut: 'donne' })], [], AUJOURDHUI);
  egal('une échéance offerte est offerte', offerte[0].nature, 'offert');

  verifie(
    'une échéance annulée qui passerait ne devient pas un mouvement muet',
    composerLeJournal([echeance({ statut: 'annule' })], [], AUJOURDHUI).length === 0,
  );
  verifie(
    'une échéance sans aucune date ne s’invente pas de place',
    composerLeJournal(
      [echeance({ statut: 'a_venir', date_reglement: null, date_prevue: null })],
      [],
      AUJOURDHUI,
    ).length === 0,
  );

  /*
    LE REGROUPEMENT ALMA, comme sur le ticket Z : douze échéances réglées
    le jour de la signature ne font qu'une entrée.
  */
  section('Alma se regroupe comme sur le ticket Z');

  const almaBrut = [
    echeance({ echeance_id: 'a1', moyen: 'alma', rang: 1, montant: 100.58, programme_id: 'pA', montant_cure: 1209, frais: 98.01, nb_echeances: 12, montant_alma: 1307.01 }),
    echeance({ echeance_id: 'a2', moyen: 'alma', rang: 2, montant: 100.58, programme_id: 'pA', montant_cure: 1209, frais: 98.01, nb_echeances: 12, montant_alma: 1307.01 }),
    echeance({ echeance_id: 'a3', moyen: 'alma', rang: 3, montant: 100.58, programme_id: 'pA', montant_cure: 1209, frais: 98.01, nb_echeances: 12, montant_alma: 1307.01 }),
  ];
  const alma = composerLeJournal(almaBrut, [], AUJOURDHUI);
  egal('trois échéances Alma du même jour font un mouvement', alma.length, 1);
  egal('qui rassemble les trois', alma[0].echeances, 3);
  egalEuros('et porte leur somme', alma[0].montant, 301.74);
  egal(
    'son objet dit que la cure est encaissée à la signature',
    alma[0].objet,
    `cure de ${formaterEuros(1209, 2)} · 3 échéances · encaissée à la signature`,
  );

  verifie(
    'deux jours de règlement différents ne se mélangent pas',
    composerLeJournal(
      [almaBrut[0], echeance({ ...almaBrut[1], date_reglement: '2026-11-24' })],
      [],
      AUJOURDHUI,
    ).length === 2,
  );
  verifie(
    'une échéance Alma qui attendrait encore garde sa ligne',
    composerLeJournal(
      [echeance({ moyen: 'alma', statut: 'a_venir', date_reglement: null, date_prevue: '2026-12-01' }), almaBrut[0]],
      [],
      AUJOURDHUI,
    ).length === 2,
  );

  /*
    LA PROMESSE QUI COMPTE : le journal et le ticket Z disent le même
    encaissé. On rejoue ici le même jeu de lignes des deux côtés.
  */
  section('Le journal et le ticket Z tombent sur le même encaissé');

  const pourLeTicket: LigneDeReglement[] = [
    { centre_id: 'avignon', cliente: 'Bénédicte Copin', cliente_id: 'c1', date_reglement: '2026-11-23', moyen: 'especes', type: 'echeance', rang: 1, montant: 383, programme_id: 'p1', montant_cure: 1327, frais: 0, mode_reglement: '4x_maison', nb_echeances: 4, montant_alma: 0 },
    ...almaBrut.map((l) => ({
      centre_id: l.centre_id, cliente: l.cliente, cliente_id: l.cliente_id,
      date_reglement: l.date_reglement!, moyen: l.moyen, type: l.type, rang: l.rang,
      montant: l.montant, programme_id: l.programme_id, montant_cure: l.montant_cure,
      frais: l.frais, mode_reglement: l.mode_reglement, nb_echeances: l.nb_echeances,
      montant_alma: l.montant_alma,
    })),
  ];
  const ticket = arreterLaCaisse(regrouperLesReglements(pourLeTicket));
  const journal = totauxDuJournal(
    composerLeJournal([echeance(), ...almaBrut], [], AUJOURDHUI),
  );

  egalEuros('le même encaissé', journal.encaisse, ticket.encaisse);
  egalEuros('les mêmes frais Alma', journal.frais, ticket.frais);

  section('Les totaux du journal');

  const melange = composerLeJournal(
    [
      echeance({ echeance_id: '1', montant: 383 }),
      echeance({ echeance_id: '2', statut: 'a_venir', date_reglement: null, date_prevue: '2026-12-23', montant: 354 }),
      echeance({ echeance_id: '3', statut: 'a_venir', date_reglement: null, date_prevue: '2026-11-02', montant: 100 }),
      echeance({ echeance_id: '4', statut: 'impaye', montant: 59 }),
      echeance({ echeance_id: '5', statut: 'donne', montant: 29 }),
    ],
    [remboursement({ montant: 200 })],
    AUJOURDHUI,
  );
  const t = totauxDuJournal(melange);

  egal('six mouvements', t.nb, 6);
  egalEuros('encaissé', t.encaisse, 383);
  egalEuros('attendu', t.attendu, 454);
  egalEuros('impayé', t.impaye, 59);
  egalEuros('offert', t.offert, 29);
  egalEuros('remboursé', t.rembourse, 200);
  egalEuros('à aller chercher : le retard et l’impayé', t.enRetard, 159);
  egalEuros('net : encaissé moins les frais moins les remboursements', t.net, 183);

  verifie(
    'un montant offert n’entre jamais dans l’encaissé',
    totauxDuJournal(composerLeJournal([echeance({ statut: 'donne', montant: 500 })], [], AUJOURDHUI))
      .encaisse === 0,
  );

  section('La ventilation par moyen');

  const ventile = parMoyenDeReglement(
    composerLeJournal(
      [
        echeance({ echeance_id: '1', moyen: 'especes', montant: 383 }),
        echeance({ echeance_id: '2', moyen: 'cb', montant: 561 }),
        echeance({ echeance_id: '3', moyen: 'especes', montant: 100 }),
        echeance({ echeance_id: '4', moyen: 'cheque', statut: 'a_venir', date_reglement: null, date_prevue: '2026-12-10', montant: 999 }),
      ],
      [],
      AUJOURDHUI,
    ),
  );
  egal('deux moyens seulement sont entrés', ventile.length, 2);
  egal('les espèces d’abord, comme sur le ticket', ventile[0].moyen, 'especes');
  egalEuros('et elles s’additionnent', ventile[0].montant, 483);
  verifie(
    'un chèque attendu n’est pas un chèque en caisse',
    !ventile.some((v) => v.moyen === 'cheque'),
  );

  section('La recherche');

  egal('les accents ne comptent pas', sansAccents('Bénédicte COPIN'), 'benedicte copin');

  const tout = composerLeJournal(
    [
      echeance({ echeance_id: '1', cliente: 'Bénédicte Copin', centre_id: 'avignon', moyen: 'especes', montant: 383, therapeute: 'Alexandra' }),
      echeance({ echeance_id: '2', cliente: 'Laurens Abel-Rodet', centre_id: 'avignon', moyen: 'cb', montant: 561, therapeute: 'Alexandra' }),
      echeance({ echeance_id: '3', cliente: 'Geneviève NEDELEC', centre_id: 'le-cres', moyen: 'alma', montant: 1103.71, therapeute: 'Flora' }),
    ],
    [],
    AUJOURDHUI,
  );

  egal('sans critère, tout ressort', filtrerLeJournal(tout, criteres()).length, 3);
  egal(
    'on trouve une cliente sans taper ses accents',
    filtrerLeJournal(tout, criteres({ texte: 'benedicte' })).length,
    1,
  );
  egal(
    'les mots se cherchent dans n’importe quel ordre',
    filtrerLeJournal(tout, criteres({ texte: 'copin benedicte' })).length,
    1,
  );
  egal(
    'par centre',
    filtrerLeJournal(tout, criteres({ centres: ['le-cres'] })).length,
    1,
  );
  egal(
    'par moyen',
    filtrerLeJournal(tout, criteres({ moyens: ['cb', 'alma'] })).length,
    2,
  );
  egal(
    'par thérapeute',
    filtrerLeJournal(tout, criteres({ therapeutes: ['Flora'] })).length,
    1,
  );
  egal(
    'par montant',
    filtrerLeJournal(tout, criteres({ montantMin: 400, montantMax: 600 })).length,
    1,
  );
  egal(
    'les critères se cumulent',
    filtrerLeJournal(tout, criteres({ centres: ['avignon'], moyens: ['cb'] })).length,
    1,
  );
  egal(
    'un critère qui ne trouve rien rend une liste vide, pas tout',
    filtrerLeJournal(tout, criteres({ texte: 'personne' })).length,
    0,
  );

  /* Un moyen non renseigné se cherche comme les autres. */
  const sansMoyen = composerLeJournal([echeance({ moyen: null })], [], AUJOURDHUI);
  egal(
    'on peut isoler les règlements sans moyen',
    filtrerLeJournal(sansMoyen, criteres({ moyens: [null] })).length,
    1,
  );

  section('Le tri');

  const aTrier = composerLeJournal(
    [
      echeance({ echeance_id: '1', cliente: 'Zoé', date_reglement: '2026-11-10', montant: 100 }),
      echeance({ echeance_id: '2', cliente: 'Anne', date_reglement: '2026-11-25', montant: 900 }),
      echeance({ echeance_id: '3', cliente: 'Marie', date_reglement: '2026-11-18', montant: 500 }),
    ],
    [],
    AUJOURDHUI,
  );

  egal('du plus récent', trierLeJournal(aTrier, 'date_recent').map((m) => m.cle), ['2', '3', '1']);
  egal('du plus ancien', trierLeJournal(aTrier, 'date_ancien').map((m) => m.cle), ['1', '3', '2']);
  egal('du plus gros montant', trierLeJournal(aTrier, 'montant_fort').map((m) => m.cle), ['2', '3', '1']);
  egal('par cliente', trierLeJournal(aTrier, 'cliente').map((m) => m.cliente), ['Anne', 'Marie', 'Zoé']);
  verifie(
    'trier ne touche pas la liste qu’on lui donne',
    trierLeJournal(aTrier, 'montant_fort') !== aTrier && aTrier[0].cle === '1',
  );

  section('L’export pour le comptable');

  const csv = enCsv(
    composerLeJournal([echeance({ montant: 383 })], [remboursement()], AUJOURDHUI),
    (id) => (id === 'avignon' ? 'Avignon' : id),
  );
  const lignesCsv = csv.split('\r\n');

  egal('une ligne d’en-tête et deux lignes', lignesCsv.length, 3);
  verifie('les colonnes sont séparées par des points-virgules', lignesCsv[0].startsWith('Date;Nature;Centre;Cliente'));
  verifie('le centre est nommé, pas numéroté', lignesCsv[1].includes(';Avignon;'));
  verifie('le montant porte une virgule décimale', lignesCsv[1].includes(';383,00;'));
  verifie(
    'un motif qui contient un point-virgule ne décale pas les colonnes',
    lignesCsv[2].includes('"Cure arrêtée ; solde rendu"'),
  );
  verifie('le remboursement est nommé', lignesCsv[2].includes('Remboursé'));

  egal(
    'le fichier est daté et triable',
    nomDuFichier('2026-11-01', '2026-11-30'),
    'reglements-2026-11-01-au-2026-11-30.csv',
  );

  egal(
    'un remboursement s’affiche en négatif',
    montantAffiche(composerLeJournal([], [remboursement({ montant: 200 })], AUJOURDHUI)[0]),
    `− ${formaterEuros(200, 2)}`,
  );
  egal(
    'un encaissement s’affiche tel quel',
    montantAffiche(composerLeJournal([echeance({ montant: 383 })], [], AUJOURDHUI)[0]),
    formaterEuros(383, 2),
  );
}
