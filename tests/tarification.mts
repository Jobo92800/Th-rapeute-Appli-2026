/*
  La tarification et les échéanciers.

  C'est ce qui décide de ce que la cliente paie, et de ce qui figure sur son
  contrat. Une erreur d'un euro ici est une erreur sur un document signé.
*/

import { section, verifie, egal, egalEuros } from './harnais.mts';
import {
  ECHEANCES_ALMA,
  ECHEANCES_CENTRE,
  calculerMontant,
  construireEcheancier,
  construireEcheancierCure,
  modeReglement,
  prixUnitaireParDefaut,
  repartirSeances,
  type GrilleTarifaire,
  dureeCureEnMois,
  ECHEANCES_MAX,
  cransDeRedecoupe,
  echeancesCentrePossibles,
  plafondChequesParLuxo,
  pourquoiPasPlusDeCheques,
  creneauxParDefaut,
  montantAcompte,
  fraisAlma,
  tauxFraisAlma,
  formaterEurosJuste,
} from '../src/domain/tarification.ts';

const GRILLE: GrilleTarifaire = {
  seance: 59,
  guide: 29,
  tenue: 60,
  bilan: 87,
  dome: 39,
  radiofrequence: 79,
  radiofrequence_decollete: 139,
  bilan_signature: 89,
  complement: 37,
};

export function controlerTarification() {
  section('Le montant d’une cure');

  const detail = calculerMontant(
    [
      { technologie: 'luxo', seances: 20, prixUnitaire: 59 },
      { technologie: 'ishape', seances: 15, prixUnitaire: 59 },
    ],
    { tenue: true, guide: true },
    GRILLE,
  );

  egal('35 séances comptées', detail.totalSeances, 35);
  egalEuros('35 × 59 €', detail.montantSeances, 2065);
  egalEuros('le total ajoute le guide et la tenue', detail.total, 2065 + 29 + 60);

  const sansOptions = calculerMontant(
    [{ technologie: 'luxo', seances: 12, prixUnitaire: 59 }],
    { tenue: false, guide: false },
    GRILLE,
  );
  egalEuros('sans guide ni tenue, rien ne s’ajoute', sansOptions.total, 708);

  const negatif = calculerMontant(
    [{ technologie: 'luxo', seances: -5, prixUnitaire: 59 }],
    { tenue: false, guide: false },
    GRILLE,
  );
  egalEuros('un nombre de séances négatif ne retire pas d’argent', negatif.total, 0);

  egal('le Dôme a son propre prix', prixUnitaireParDefaut('dome', GRILLE), 39);
  egal('la Relaxation est au prix d’une séance', prixUnitaireParDefaut('relax', GRILLE), 59);

  section('La répartition des séances entre échéances');

  for (const [total, n] of [[17, 4], [12, 3], [20, 4], [7, 2], [10, 4]] as const) {
    const parts = repartirSeances(total, n);
    verifie(
      `${total} séances en ${n} fois : la somme est juste`,
      parts.reduce((a, b) => a + b, 0) === total,
      parts.join('+'),
    );
    verifie(
      `${total} séances en ${n} fois : le reste va aux premières`,
      parts.every((p, i) => i === 0 || parts[i - 1] >= p),
      parts.join('+'),
    );
  }

  section('L’échéancier au centre, par chèques');

  const centre4 = construireEcheancierCure({
    seances: 17,
    prixSeance: 59,
    options: 89,
    methode: 'centre',
    n: 4,
  });

  egal('quatre échéances', centre4.echeances.length, 4);
  egal('mode enregistré', centre4.mode, 'centre_4x');
  egalEuros('aucun frais au centre', centre4.frais, 0);
  egalEuros(
    'la somme des échéances fait le montant à régler',
    centre4.echeances.reduce((n, e) => n + e.montant, 0),
    centre4.montantARegler,
  );
  verifie(
    'le guide et la tenue tombent sur la première échéance',
    centre4.echeances[0].montant - centre4.echeances[1].montant >= 89,
    `${centre4.echeances[0].montant} contre ${centre4.echeances[1].montant}`,
  );

  const comptant = construireEcheancierCure({
    seances: 12,
    prixSeance: 59,
    options: 29,
    methode: 'centre',
    n: 1,
  });
  egal('en une fois, le mode est « comptant »', comptant.mode, 'comptant');
  egal('en une fois, une seule échéance', comptant.echeances.length, 1);
  egalEuros('en une fois, le total y est entier', comptant.echeances[0].montant, 12 * 59 + 29);

  section('L’échéancier quand les prix diffèrent (le Dôme)');

  // 12 séances à 59 € et 4 de Dôme à 39 € : 708 + 156 = 864 €.
  const mixte = construireEcheancierCure({
    seances: 16,
    prixSeance: 59,
    montantSeances: 12 * 59 + 4 * 39,
    options: 29,
    methode: 'centre',
    n: 4,
  });

  egalEuros('le montant à régler suit les prix réels', mixte.montantARegler, 864 + 29);
  egalEuros(
    'la somme des échéances tombe juste malgré les prix mêlés',
    mixte.echeances.reduce((n, e) => n + e.montant, 0),
    mixte.montantARegler,
  );

  section('L’échéancier chez Alma, par carte');

  for (const n of ECHEANCES_ALMA) {
    const alma = construireEcheancierCure({
      seances: 20,
      prixSeance: 59,
      options: 89,
      methode: 'alma',
      n,
    });

    const base = 20 * 59 + 89;
    egal(`${n}× : mode enregistré`, alma.mode, `alma_${n}x`);
    egalEuros(`${n}× : les frais suivent le barème`, alma.frais, fraisAlma(n, base), 0.005);
    egalEuros(
      `${n}× : la somme des mensualités fait le total`,
      alma.echeances.reduce((s, e) => s + e.montant, 0),
      alma.montantARegler,
      0.01,
    );
    verifie(
      `${n}× : les mensualités sont égales, au centime près`,
      alma.echeances.slice(1).every((e) => Math.abs(e.montant - alma.echeances[1].montant) < 0.011),
    );
    verifie(`${n}× : la cliente paie plus que la base`, alma.montantARegler > base);
  }

  const almaInvalide = construireEcheancierCure({
    seances: 12,
    prixSeance: 59,
    options: 0,
    methode: 'alma',
    n: 7,
  });
  egal('un nombre d’échéances Alma inconnu retombe sur 4', almaInvalide.n, 4);

  section('Les modes de règlement');

  egal('centre en 1 fois', modeReglement('centre', 1), 'comptant');
  egal('centre en 3 fois', modeReglement('centre', 3), 'centre_3x');
  egal('Alma en 10 fois', modeReglement('alma', 10), 'alma_10x');
  egal('cinq choix au centre, le cinquième sous condition', ECHEANCES_CENTRE, [1, 2, 3, 4, 5]);
  egal('cinq choix chez Alma', ECHEANCES_ALMA, [2, 3, 4, 10, 12]);

  section('L’échéancier des cures suivantes (ancien modèle)');

  const quatreFois = construireEcheancier(1200, '4x_maison');
  egal('4× sans frais : quatre échéances', quatreFois.echeances.length, 4);
  egalEuros('4× sans frais : aucun frais', quatreFois.frais, 0);
  egalEuros(
    '4× sans frais : la somme fait le total',
    quatreFois.echeances.reduce((n, e) => n + e.montant, 0),
    1200,
  );

  const dixAlma = construireEcheancier(1200, '10x_alma');
  egal('10× Alma : dix échéances', dixAlma.echeances.length, 10);
  verifie('10× Alma : des frais s’ajoutent', dixAlma.frais > 0);
  egalEuros(
    '10× Alma : la somme fait le montant à régler',
    dixAlma.echeances.reduce((n, e) => n + e.montant, 0),
    dixAlma.montantARegler,
    0.01,
  );

  const repris = construireEcheancier(900, 'inconnu');
  egal('une cure reprise du CRM n’invente pas d’échéancier', repris.echeances.length, 0);

  section('La durée de la cure plafonne les chèques');

  /*
    On n'encaisse pas un chèque après la dernière séance. Les paliers
    viennent de la maquette du diagnostic : le soin le plus long donne le
    tempo, et trois soins principaux ajoutent un mois.
  */
  egal('dix séances tiennent en trois mois', dureeCureEnMois(10, 1), 3);
  egal('treize aussi', dureeCureEnMois(13, 1), 3);
  egal('quatorze font quatre mois', dureeCureEnMois(14, 1), 4);
  egal('seize aussi', dureeCureEnMois(16, 2), 4);
  egal('dix-sept font cinq mois', dureeCureEnMois(17, 1), 5);
  egal('trois soins principaux ajoutent un mois', dureeCureEnMois(12, 3), 4);
  egal('deux soins n’ajoutent rien', dureeCureEnMois(12, 2), 3);
  egal('une cure vide ne dure pas zéro mois', dureeCureEnMois(0, 0), 1);

  egal('une cure de trois mois n’accepte que trois chèques', echeancesCentrePossibles(3), [1, 2, 3]);
  egal('quatre mois rouvrent le quatrième', echeancesCentrePossibles(4), [1, 2, 3, 4]);
  /*
    LE CINQUIÈME CHÈQUE, À PARTIR DE VINGT LUXO SEULEMENT (Jonathan,
    15 septembre 2026). Cinq mois ne suffisent pas : vingt I-Shape durent
    aussi cinq mois et restent à quatre chèques.
  */
  egal('cinq mois sans vingt luxo ne vont pas au-delà de quatre', echeancesCentrePossibles(5), [1, 2, 3, 4]);
  egal('cinq mois et dix-neuf luxo non plus', echeancesCentrePossibles(5, 19), [1, 2, 3, 4]);
  egal('cinq mois et vingt luxo ouvrent le cinquième', echeancesCentrePossibles(5, 20), [1, 2, 3, 4, 5]);
  egal('vingt luxo sur une cure plus courte ne suffisent pas', echeancesCentrePossibles(4, 20), [1, 2, 3, 4]);
  egal('un mois ne laisse que le comptant', echeancesCentrePossibles(1), [1]);

  /*
    LES SÉANCES DE LUXO PLAFONNENT AUSSI (Jonathan, 21 septembre 2026) :
    10 ou 12 luxo → 3 chèques, 15 → 4, 20 → 5. Au centre seulement.
  */
  egal('dix luxo : trois chèques au plus', plafondChequesParLuxo(10), 3);
  egal('douze luxo : trois aussi', plafondChequesParLuxo(12), 3);
  egal('quinze luxo : quatre', plafondChequesParLuxo(15), 4);
  egal('vingt luxo : cinq', plafondChequesParLuxo(20), 5);
  egal('sans luxo, la règle ne dit rien', plafondChequesParLuxo(0), null);
  egal(
    'dix luxo avec quinze I-Shape : quatre mois, mais trois chèques',
    echeancesCentrePossibles(dureeCureEnMois(15, 2), 10),
    [1, 2, 3],
  );
  egal('douze luxo en trois soins (quatre mois) : trois chèques', echeancesCentrePossibles(4, 12), [1, 2, 3]);
  egal('quinze luxo : quatre chèques', echeancesCentrePossibles(dureeCureEnMois(15, 1), 15), [1, 2, 3, 4]);
  egal('vingt luxo : cinq chèques', echeancesCentrePossibles(dureeCureEnMois(20, 1), 20), [1, 2, 3, 4, 5]);
  egal('vingt I-Shape sans luxo : quatre, comme avant', echeancesCentrePossibles(dureeCureEnMois(20, 1), 0), [1, 2, 3, 4]);
  verifie(
    'l’écran explique le plafond par la luxo quand c’est elle qui décide',
    (pourquoiPasPlusDeCheques(4, 10) ?? '').includes('10 séances de luxothérapie'),
  );
  verifie(
    'et par la durée quand c’est elle',
    (pourquoiPasPlusDeCheques(3, 0) ?? '').includes('dure 3 mois'),
  );
  egal('rien à expliquer avec quatre chèques sur quatre mois', pourquoiPasPlusDeCheques(4, 15), null);

  /*
    LES CRANS DU REDÉCOUPAGE, ET LA PORTE DE SORTIE (Jonathan, 23 décembre
    2026). La direction peut ajouter une échéance au-delà du plafond, une
    par une, pour une cliente qui ne tient pas le rythme convenu — sans
    avoir à arrêter sa cure et à la refaire.
  */
  egal('sans sortir du cadre, les crans sont ceux du plafond', cransDeRedecoupe(3, 3), [1, 2, 3]);
  egal('un plafond de cinq les donne tous', cransDeRedecoupe(5, 5), [1, 2, 3, 4, 5]);
  egal('un cran de plus apparaît quand on le choisit', cransDeRedecoupe(3, 4), [1, 2, 3, 4]);
  egal('et les suivants avec lui', cransDeRedecoupe(3, 6), [1, 2, 3, 4, 5, 6]);
  /* On revient en arrière en cliquant un cran habituel : les autres disparaissent. */
  egal('revenir dans le cadre referme la porte', cransDeRedecoupe(3, 2), [1, 2, 3]);
  /*
    LA BASE S'ARRÊTE À DOUZE, l'écran s'arrête avant elle : mieux vaut un
    bouton qui ne s'ouvre plus qu'un message d'erreur devant la cliente.
  */
  egal('la limite de la base vaut douze', ECHEANCES_MAX, 12);
  egal('on ne propose jamais au-delà', cransDeRedecoupe(3, 20).at(-1), 12);
  egal('douze crans au plus', cransDeRedecoupe(3, 99).length, 12);
  /* Le plafond le plus bas reste un plancher de crans : le comptant existe toujours. */
  egal('une cure d’un mois garde le comptant', cransDeRedecoupe(1, 1), [1]);
  egal('et peut quand même s’étaler si la direction le décide', cransDeRedecoupe(1, 3), [1, 2, 3]);

  const centre5 = construireEcheancierCure({
    seances: 20,
    prixSeance: 59,
    options: 89,
    methode: 'centre',
    n: 5,
  });
  egal('cinq échéances', centre5.echeances.length, 5);
  egal('mode enregistré en 5 fois', centre5.mode, 'centre_5x');
  egalEuros('vingt luxo en cinq chèques : 325 puis 236 quatre fois', centre5.echeances[0].montant, 4 * 59 + 89);
  verifie('les quatre suivants sont ronds', centre5.echeances.slice(1).every((e) => e.montant === 4 * 59));

  /*
    Le cas qui a motivé la règle : la thérapeute réduit l'offre, et le
    quatrième chèque doit disparaître de lui-même.
  */
  const pleine = dureeCureEnMois(20, 2);
  const reduite = dureeCureEnMois(Math.round(20 * 0.5), 2);
  egal('la cure entière tient sur quatre chèques', echeancesCentrePossibles(pleine).length, 4);
  egal('la formule Découverte les ramène à trois', echeancesCentrePossibles(reduite).length, 3);

  section('L’acompte de celle qui ne peut pas tout régler');

  /*
    La règle de Jonathan, mot pour mot : le prix du bilan, plus une séance
    par créneau bloqué dans le planning. Trois soins enchaînés, c'est 1h30
    réservée, donc trois séances dues.
  */
  egalEuros(
    'bilan + trois créneaux = 306 €',
    montantAcompte({ prixBilan: 129, creneauxReserves: 3, prixSeance: 59 }),
    306,
  );
  egalEuros(
    'un seul créneau, un seul soin',
    montantAcompte({ prixBilan: 129, creneauxReserves: 1, prixSeance: 59 }),
    188,
  );
  egalEuros(
    'aucun créneau réservé : le bilan seul',
    montantAcompte({ prixBilan: 129, creneauxReserves: 0, prixSeance: 59 }),
    129,
  );
  egal('autant de créneaux que de soins', creneauxParDefaut(3), 3);
  egal('jamais zéro créneau par défaut', creneauxParDefaut(0), 1);

  section('L’acompte se déduit, il ne s’ajoute pas');

  const avecAcompte = construireEcheancierCure({
    seances: 27,
    prixSeance: 59,
    options: 89,
    methode: 'centre',
    n: 3,
    acompte: 306,
  });

  egalEuros('le total ne bouge pas', avecAcompte.montantARegler, 27 * 59 + 89);
  egal('l’acompte est la première ligne', avecAcompte.echeances[0].type, 'acompte');
  egalEuros('et vaut ce qui a été calculé', avecAcompte.echeances[0].montant, 306);
  egal('les suivantes sont des échéances', avecAcompte.echeances[1].type, 'echeance');
  egal('trois échéances après l’acompte', avecAcompte.echeances.filter((e) => e.type === 'echeance').length, 3);
  egalEuros(
    'tout est réparti, rien n’est perdu',
    avecAcompte.echeances.reduce((n, e) => n + e.montant, 0),
    27 * 59 + 89,
  );

  section('Sans acompte, rien ne change');

  const sansAcompte = construireEcheancierCure({
    seances: 27,
    prixSeance: 59,
    options: 89,
    methode: 'centre',
    n: 3,
  });
  egal('aucune ligne d’acompte', sansAcompte.echeances.some((e) => e.type === 'acompte'), false);
  egal('trois échéances', sansAcompte.echeances.length, 3);
  egalEuros('même total', sansAcompte.montantARegler, avecAcompte.montantARegler);

  section('Les cas limites de l’acompte');

  const comptantAvecAcompte = construireEcheancierCure({
    seances: 12, prixSeance: 59, options: 29, methode: 'centre', n: 1, acompte: 188,
  });
  egal(
    'un acompte n’est jamais avalé par le règlement comptant',
    comptantAvecAcompte.echeances[0].type,
    'acompte',
  );
  egalEuros(
    'et le solde suit',
    comptantAvecAcompte.echeances.reduce((n, e) => n + e.montant, 0),
    12 * 59 + 29,
  );

  const trop = construireEcheancierCure({
    seances: 10, prixSeance: 59, options: 29, methode: 'centre', n: 2, acompte: 5000,
  });
  egalEuros(
    'un acompte plus gros que la cure se ramène à la cure',
    trop.echeances.reduce((n, e) => n + e.montant, 0),
    10 * 59 + 29,
  );

  section('Les frais Alma, relevés sur le compte MB3PRO');

  /*
    Dix simulations réelles, faites par Jonathan le 4 septembre 2026 dans son
    propre compte Alma. Ce ne sont pas des valeurs théoriques : c'est ce qui
    est prélevé sur le compte de la cliente.

    Le piège qui nous avait fait facturer 11 € de trop : le tableau de bord
    Alma affiche le taux client ET le taux d'usure juste en dessous, en
    rouge. Le 4× avait été saisi à 2,58 %, son taux d'usure, au lieu de 1,9 %.
  */
  const relevesAlma: Array<[number, number, number]> = [
    // [montant, échéances, frais réellement prélevés]
    [1800, 3, 31.14],
    [1623, 4, 30.84],
    [1800, 4, 34.2],
    [1853, 4, 35.21],
    [2153, 4, 40.91],
    [973, 10, 67.61],
    [2153, 10, 149.61],
    [973, 12, 78.87],
    [2153, 12, 174.53],
  ];

  for (const [montant, n, attendu] of relevesAlma) {
    egalEuros(`${montant} € en ${n}×`, fraisAlma(n, montant), attendu, 0.005);
  }

  /*
    Le seul écart connu : 1 623 € en 3×. Alma prélève 28,07 €, notre taux
    publié de 1,73 % donne 28,08 €. Un centime, sur un cas sur dix. On garde
    le taux qu'Alma publie plutôt que d'en inventer un pour rattraper un
    arrondi.
  */
  egalEuros('1 623 € en 3× : un centime au-dessus d’Alma, assumé', fraisAlma(3, 1623), 28.08, 0.005);

  egalEuros('le 4× n’est plus au taux d’usure', tauxFraisAlma(4, 1000), 1.9);
  egalEuros('le 10× baisse au-delà de 3 333 €', tauxFraisAlma(10, 3400), 5.4336);
  egalEuros('le 12× baisse au-delà de 3 273 €', tauxFraisAlma(12, 3300), 6.6894);

  /*
    Les paliers hauts, vérifiés sur une cure de 3 865 € — le seul montant
    d'essai qui ait dépassé les deux seuils.
  */
  egalEuros('3 865 € en 10× : les frais d’Alma', fraisAlma(10, 3865), 210.01, 0.005);
  egalEuros('3 865 € en 12× : les frais d’Alma', fraisAlma(12, 3865), 258.55, 0.005);

  const gros10 = construireEcheancierCure({
    seances: 3865 / 59, prixSeance: 59, options: 0, methode: 'alma', n: 10,
  });
  egalEuros('3 865 € en 10× : le total', gros10.montantARegler, 4075.01, 0.005);
  egalEuros('3 865 € en 10× : le premier prélèvement', gros10.echeances[0].montant, 407.51, 0.005);
  egalEuros('3 865 € en 10× : les neuf suivants', gros10.echeances[9].montant, 407.5, 0.005);

  const gros12 = construireEcheancierCure({
    seances: 3865 / 59, prixSeance: 59, options: 0, methode: 'alma', n: 12,
  });
  egalEuros('3 865 € en 12× : le total', gros12.montantARegler, 4123.55, 0.005);
  egalEuros('3 865 € en 12× : le premier prélèvement', gros12.echeances[0].montant, 343.73, 0.005);
  egalEuros('3 865 € en 12× : les onze suivants', gros12.echeances[11].montant, 343.62, 0.005);
  egalEuros('en dessous du seuil, le taux plein', tauxFraisAlma(10, 3000), 6.9489);

  section('Alma ne répartit pas pareil selon la formule');

  /*
    2×, 3×, 4× : la totalité des frais tombe sur le premier versement.
    Relevé : 1 623 € en 3× → 569,07 aujourd'hui, puis 541,00 et 541,00.
  */
  const fractionne = construireEcheancierCure({
    seances: 27, prixSeance: 59, options: 30, methode: 'alma', n: 3,
  });
  egalEuros('le montant de la cure est bien 1 623 €', fractionne.montantARegler - fractionne.frais, 1623);
  egalEuros('les deux dernières valent le montant divisé, rond', fractionne.echeances[1].montant, 541);
  egalEuros('la dernière aussi', fractionne.echeances[2].montant, 541);
  egalEuros(
    'la première porte toute la charge des frais',
    fractionne.echeances[0].montant,
    541 + fractionne.frais,
  );
  egalEuros(
    'et rien ne se perd',
    fractionne.echeances.reduce((n, e) => n + e.montant, 0),
    fractionne.montantARegler,
  );

  /*
    10× et 12× : crédit amorti, mensualités égales, reliquat sur la première.
    Relevé : 973 € en 12× → 87,72 puis onze fois 87,65.
  */
  const credit = construireEcheancierCure({
    seances: 16, prixSeance: 59, options: 29, methode: 'alma', n: 12,
  });
  egalEuros('le montant de la cure est bien 973 €', credit.montantARegler - credit.frais, 973);
  egalEuros('douze mensualités', credit.echeances.length, 12);
  egalEuros('la première absorbe le reliquat', credit.echeances[0].montant, 87.72);
  egalEuros('les onze suivantes sont égales', credit.echeances[11].montant, 87.65);
  egalEuros(
    'et rien ne se perd non plus',
    credit.echeances.reduce((n, e) => n + e.montant, 0),
    credit.montantARegler,
  );

  /*
    Le bilan réglé en ligne.

    Il ressemble à l'acompte et n'a rien à voir : l'acompte répartit sa cure,
    ici l'argent est entré ailleurs avant qu'on la voie. Le prix de la cure
    ne bouge donc pas — c'est le choix retenu — mais elle ne doit plus au
    centre que la différence, et cette ligne-là ne se réclame jamais.
  */
  section('Le bilan réglé en ligne se déduit de ce qui reste dû');

  const CURE = 15 * 59 + 5 * 59 + 29; // 1 209 €, la cure de l'écran
  const bilanPaye = construireEcheancierCure({
    seances: 20,
    prixSeance: 59,
    options: 29,
    methode: 'centre',
    n: 4,
    bilanDejaRegle: 129,
  });

  egalEuros('la cure vaut toujours autant', bilanPaye.montantARegler, CURE);
  egal('le bilan est la première ligne', bilanPaye.echeances[0].type, 'bilan');
  egalEuros('et vaut le prix du bilan', bilanPaye.echeances[0].montant, 129);
  egal('quatre échéances suivent', bilanPaye.echeances.filter((e) => e.type === 'echeance').length, 4);
  egalEuros(
    'elles ne réclament que le reste',
    bilanPaye.echeances.filter((e) => e.type === 'echeance').reduce((n, e) => n + e.montant, 0),
    CURE - 129,
  );
  egalEuros(
    'et tout retombe sur le prix de la cure',
    bilanPaye.echeances.reduce((n, e) => n + e.montant, 0),
    CURE,
  );

  /*
    LES ÉCHÉANCES RESTENT RONDES.

    Le défaut relevé par Jonathan le 10 septembre 2026, sur sa capture : les
    129 € du bilan étaient étalés sur les quatre chèques, qui devenaient tous
    faux — 460,98 € puis 403,34 € trois fois. On n'écrit pas un chèque de
    403,34 € devant une cliente.

    Ce qui est déjà versé se retire de la PREMIÈRE échéance, après le
    découpage, pas avant. Les suivantes ne bougent pas d'un centime : ce sont
    les mêmes qu'une cliente qui n'aurait rien réglé en ligne.
  */
  section('Le bilan déjà réglé ne sort que de la première échéance');

  const CURE_ECRAN = {
    seances: 29, prixSeance: 59, options: 89, methode: 'centre' as const, n: 4,
  };
  const rondes = construireEcheancierCure(CURE_ECRAN);
  const rognees = construireEcheancierCure({ ...CURE_ECRAN, bilanDejaRegle: 129 });

  const suite = (e: typeof rondes) => e.echeances.filter((x) => x.type === 'echeance').map((x) => x.montant);

  egal('sans bilan réglé : 561 · 413 · 413 · 413', suite(rondes).join(' · '), '561 · 413 · 413 · 413');
  egal('avec : la première baisse de 129, les autres ne bougent pas', suite(rognees).join(' · '), '432 · 413 · 413 · 413');
  verifie(
    'aucune échéance à virgule',
    suite(rognees).every((m) => Number.isInteger(m)),
    suite(rognees).join(' · '),
  );
  egalEuros('et le compte retombe sur la cure', rognees.echeances.reduce((n, e) => n + e.montant, 0), 1800);

  section('Un montant s’écrit au plus juste');

  egal('un chèque rond se lit sans les zéros', formaterEurosJuste(413), '413 €');
  egal('une mensualité Alma garde ses centimes', formaterEurosJuste(403.34), '403,34 €');
  /*
    Au-dessus de mille, le français sépare les milliers par une espace fine
    insécable — celle qui s'imprime « / » dans un PDF. On la remplace ici
    pour comparer, comme `pourPdf` le fait avant d'écrire.
  */
  egal(
    'et rien n’est jamais arrondi à l’affichage',
    formaterEurosJuste(2114.38).replace(/[\u202f\u2009\u00a0]/g, ' '),
    '2 114,38 €',
  );

  section('Bilan réglé et acompte se cumulent sans se recouvrir');

  const lesDeux = construireEcheancierCure({
    seances: 20, prixSeance: 59, options: 29, methode: 'centre', n: 3,
    bilanDejaRegle: 129, acompte: 177,
  });

  egal('les deux lignes sont là', lesDeux.echeances[0].type + '+' + lesDeux.echeances[1].type, 'bilan+acompte');
  egalEuros('le total reste le prix de la cure', lesDeux.echeances.reduce((n, e) => n + e.montant, 0), CURE);
  egalEuros('le montant annoncé ne bouge pas non plus', lesDeux.montantARegler, CURE);

  section('Chez Alma, le crédit ne finance pas ce qui est déjà payé');

  const almaSans = construireEcheancierCure({
    seances: 20, prixSeance: 59, options: 29, methode: 'alma', n: 4,
  });
  const almaAvec = construireEcheancierCure({
    seances: 20, prixSeance: 59, options: 29, methode: 'alma', n: 4,
    bilanDejaRegle: 129,
  });

  verifie('les frais Alma baissent avec le montant financé', almaAvec.frais < almaSans.frais);
  egal('le bilan sort du crédit, en tête', almaAvec.echeances[0].type, 'bilan');
  egalEuros(
    'et le tout vaut la cure plus les frais',
    almaAvec.echeances.reduce((n, e) => n + e.montant, 0),
    almaAvec.montantARegler,
  );
  egalEuros('la cure garde son prix, frais compris', almaAvec.montantARegler, CURE + almaAvec.frais);

  section('Un bilan réglé plus grand que la cure ne creuse pas de trou');

  const minuscule = construireEcheancierCure({
    seances: 1, prixSeance: 59, options: 0, methode: 'centre', n: 1,
    bilanDejaRegle: 129,
  });
  verifie(
    'rien de négatif',
    minuscule.echeances.every((e) => e.montant >= 0),
    minuscule.echeances.map((e) => e.montant).join(' · '),
  );
  verifie(
    'et aucun chèque de zéro euro',
    minuscule.echeances.every((e) => e.montant > 0),
    minuscule.echeances.map((e) => `${e.type ?? 'echeance'} ${e.montant}`).join(' · '),
  );
  egalEuros(
    'et le compte tombe juste',
    minuscule.echeances.reduce((n, e) => n + e.montant, 0),
    minuscule.montantARegler,
  );

  /*
    LE MONTANT À SAISIR SUR LE SITE D'ALMA.

    Alma demande le montant de la VENTE et calcule ses frais dessus. Saisir
    le total les ferait payer deux fois, et toutes les mensualités
    dériveraient. Ce contrôle fixe la soustraction que l'écran affiche à la
    thérapeute : montant réglé − frais − bilan déjà payé en ligne.
  */
  section('Ce qu’on tape sur le site d’Alma');

  const CURE_CAPTURE = { seances: 32, prixSeance: 59, options: 29 + 60, methode: 'alma' as const, n: 10 };

  const sansBilan = construireEcheancierCure(CURE_CAPTURE);
  egalEuros(
    'le montant à financer est la cure, sans les frais',
    sansBilan.montantARegler - sansBilan.frais,
    32 * 59 + 89,
  );

  const avecBilan = construireEcheancierCure({ ...CURE_CAPTURE, bilanDejaRegle: 129 });
  egalEuros(
    'et le bilan déjà réglé en sort aussi — Alma ne le finance pas',
    avecBilan.montantARegler - avecBilan.frais - 129,
    32 * 59 + 89 - 129,
  );
  verifie(
    'moins à financer, donc moins de frais',
    avecBilan.frais < sansBilan.frais,
    `${avecBilan.frais} contre ${sansBilan.frais}`,
  );
  egalEuros(
    'et ce que la cliente règle reste la cure plus les frais',
    avecBilan.montantARegler,
    32 * 59 + 89 + avecBilan.frais,
  );
}
