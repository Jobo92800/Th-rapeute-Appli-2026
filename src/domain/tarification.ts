/*
  Moteur de prix de la Méthode Empreinte.
  (« Empreinte » est le nom historique de la méthode ; le diagnostic, lui,
  s'appelle désormais le BioPortrait.)

  Remplace intégralement le catalogue de 60 lignes et les tables de
  répartition par palier de l'ancienne application. La règle tient
  désormais en une addition :

      59 € × total de séances
    + 29 €  guide de rééquilibrage — systématique
    + 60 €  tenue I-Shape — uniquement si électrostimulation
    + 37 €  par boîte de compléments choisie avec la cure (18 septembre 2026)

  Les montants ne sont jamais écrits en dur ici : ils viennent de la table
  `tarifs`, qui les date. Un programme copie les prix en vigueur au moment
  de sa validation, pour que les cures passées ne changent jamais de prix.
*/

export type Technologie =
  | 'luxo'
  | 'ishape'
  | 'presso'
  | 'dome'
  | 'relax'
  | 'advance_lift'
  | 'radiofrequence'
  | 'psio'
  | 'hydroporation';

export const LIBELLES_TECHNOLOGIE: Record<Technologie, string> = {
  luxo: 'Luxothérapie Perte de poids',
  relax: 'Luxothérapie Relaxation',
  ishape: 'I-Shape · électrostimulation',
  presso: 'Pressodynamie',
  dome: 'Dôme',
  /* Le soin du Bio-Portrait Anti-Âge, au Grau-du-Roi. 85 € la séance, ni guide ni tenue. */
  advance_lift: 'Advance Lift',
  /* Le soin du Profil Signature, au Crès et à Sérignan. Deux formats, deux prix. */
  radiofrequence: 'Radiofréquence visage',
  /* À Sérignan. Deux formules — 6 ou 8 séances — jamais prescrit par un bilan. */
  psio: 'Psio',
  /* Le second soin anti-âge de Sérignan, ajouté à la main. 179 € la séance. */
  hydroporation: 'Hydroporation',
};

export interface LigneProgramme {
  technologie: Technologie;
  seances: number;
  /** Prix unitaire figé à la validation. Le Dôme a le sien. */
  prixUnitaire: number;
}

export interface GrilleTarifaire {
  seance: number;
  guide: number;
  tenue: number;
  bilan: number;
  dome: number;
  /** La séance d'Advance Lift — le soin de l'anti-âge. */
  advance_lift: number;
  /** La séance de radiofréquence, visage et cou : 30 minutes. */
  radiofrequence: number;
  /** La même, décolleté compris : une heure. La thérapeute la propose en option. */
  radiofrequence_decollete: number;
  /** Le premier rendez-vous du Profil Signature : le bilan et la première séance. */
  bilan_signature: number;
  /**
   * La séance de Psio, à Sérignan : 58,50 €. Les deux formules en découlent
   * — 6 séances font 351 €, 8 en font 468.
   */
  psio: number;
  /** La séance d'hydroporation, à Sérignan : 179 €. */
  hydroporation: number;
  /** Une boîte de compléments, vendue à part de la cure. */
  complement: number;
}

export interface DetailMontant {
  totalSeances: number;
  montantSeances: number;
  montantGuide: number;
  montantTenue: number;
  /** Les boîtes de compléments choisies avec la cure. Zéro le plus souvent. */
  montantComplements: number;
  /**
   * Le bilan facturé avec la cure. Zéro le plus souvent — il n'existe que
   * sur une cure d'anti-âge composée sans repasser par un bilan, où la
   * cliente refait son Profil Signature le jour même (081).
   */
  montantBilan: number;
  total: number;
}

/**
 * Le total de séances additionne toutes les technologies prescrites.
 * Exemple de la présentation : 20 Luxo + 15 électro = 35 séances
 * → 2 065 € + 29 € de guide + 60 € de tenue = 2 094 €.
 *
 * Le guide et la tenue se facturent séparément : sur une cure suivante, la
 * cliente les a déjà et on ne les lui revend pas.
 *
 * Les compléments alimentaires s'ajoutent de la même façon, boîte par
 * boîte au tarif `complement` : ils font partie de la cure quand ils sont
 * choisis avec elle, et suivent le guide et la tenue sur la première
 * échéance.
 */
export function calculerMontant(
  lignes: LigneProgramme[],
  options: {
    tenue: boolean;
    guide: boolean;
    boites?: number;
    /** Le bilan anti-âge facturé avec la cure, quand la case est cochée. */
    bilan?: boolean;
  },
  grille: GrilleTarifaire,
): DetailMontant {
  const totalSeances = lignes.reduce((n, l) => n + Math.max(0, l.seances), 0);
  const montantSeances = lignes.reduce((n, l) => n + Math.max(0, l.seances) * l.prixUnitaire, 0);
  const montantGuide = options.guide ? grille.guide : 0;
  const montantTenue = options.tenue ? grille.tenue : 0;
  const montantComplements = arrondir(Math.max(0, Math.floor(options.boites ?? 0)) * grille.complement);
  const montantBilan = options.bilan ? grille.bilan_signature : 0;

  return {
    totalSeances,
    montantSeances,
    montantGuide,
    montantTenue,
    montantComplements,
    montantBilan,
    total: arrondir(
      montantSeances + montantGuide + montantTenue + montantComplements + montantBilan,
    ),
  };
}

/** Prix unitaire par défaut d'une technologie, selon la grille en vigueur. */
export function prixUnitaireParDefaut(techno: Technologie, grille: GrilleTarifaire): number {
  if (techno === 'dome') return grille.dome;
  if (techno === 'advance_lift') return grille.advance_lift;
  /*
    La radiofréquence a deux prix selon le format ; celui-ci est le format
    courant. Le devis du Profil Signature passe l'autre explicitement quand
    la thérapeute retient le décolleté.
  */
  if (techno === 'radiofrequence') return grille.radiofrequence;
  if (techno === 'psio') return grille.psio;
  if (techno === 'hydroporation') return grille.hydroporation;
  return grille.seance;
}

// ---------------------------------------------------------------------------
// Échéanciers
// ---------------------------------------------------------------------------

/**
 * Deux façons de régler, telles qu'elles se pratiquent au comptoir.
 *
 *   comptant   en une fois
 *   centre_Nx  chèques au centre, sans frais
 *   alma_Nx    carte, avec des frais Alma à la charge de la cliente
 *
 * « 4x_maison » et « 10x_alma » sont les anciennes valeurs, gardées pour
 * les cures déjà signées. « inconnu » ne concerne que les cures reprises du
 * CRM : Airtable ne garde aucune trace du règlement, et inventer une valeur
 * fausserait le tableau de bord.
 */
export type ModeReglement =
  | 'comptant'
  | 'centre_2x'
  | 'centre_3x'
  | 'centre_4x'
  | 'centre_5x'
  | 'alma_2x'
  | 'alma_3x'
  | 'alma_4x'
  | 'alma_10x'
  | 'alma_12x'
  | '4x_maison'
  | '10x_alma'
  | 'inconnu';

/** Frais Alma, en pourcentage du montant, selon le nombre d'échéances. */
/*
  Frais Alma à la charge de la cliente, en pourcentage du montant de la cure.

  D'OÙ VIENNENT CES CHIFFRES. Du tableau de bord Alma du compte MB3PRO,
  page Conditions, relevés le 4 septembre 2026 — et recoupés avec dix
  simulations réelles, montant par montant.

  ATTENTION AU PIÈGE QUI NOUS A COÛTÉ UNE ERREUR. Le tableau de bord affiche
  deux nombres par formule : le **taux de frais client**, qui est celui-ci,
  et le **taux d'usure**, écrit juste en dessous en rouge — un plafond légal
  qui ne se facture à personne. Le 4× avait été saisi à 2,58 %, qui est son
  taux d'usure ; le vrai taux client est 1,9 %. Sur une cure à 1 623 €, on
  réclamait 11 € de trop à la cliente.

  ET POURQUOI 10× ET 12× NE PORTENT PAS LES TAUX AFFICHÉS. Alma annonce
  6,5 % et 7,5 %, mais les applique au **total avec frais**, pas au montant
  de la cure. Rapporté au montant, ça fait 6,9489 % et 8,1063 % — les deux
  valeurs ci-dessous, calées au centime sur les relevés. La V1 avait déjà
  trouvé 6,9488 % de cette façon.

  Au-delà d'un certain montant, Alma baisse son taux. Ces paliers hauts ont
  été vérifiés à leur tour, sur une cure de 3 865 € : le 12× tombe au centime
  avec la conversion, le 10× demandait un léger recalage — 5,4336 % au lieu
  des 5,4297 % que donnait le calcul, soit quinze centimes sur 4 075 €. Il
  repose sur une seule mesure, faute d'une seconde cure au-dessus du seuil.
*/
interface PalierAlma {
  /** Montant au-delà duquel le taux baisse. Absent = un seul taux. */
  seuil?: number;
  taux: number;
  tauxAuDela?: number;
}

const TAUX_ALMA: Record<number, PalierAlma> = {
  2: { taux: 0.87 },
  3: { taux: 1.73 },
  4: { taux: 1.9 },
  10: { seuil: 3333, taux: 6.9489, tauxAuDela: 5.4336 },
  12: { seuil: 3273, taux: 8.1063, tauxAuDela: 6.6894 },
};

/** Le taux applicable, en pourcentage, pour ce nombre d'échéances et ce montant. */
export function tauxFraisAlma(n: number, montant: number): number {
  const p = TAUX_ALMA[n];
  if (!p) return 0;
  if (p.seuil != null && p.tauxAuDela != null && montant > p.seuil) return p.tauxAuDela;
  return p.taux;
}

/** Les frais en euros, à la charge de la cliente. */
export function fraisAlma(n: number, montant: number): number {
  return arrondir((montant * tauxFraisAlma(n, montant)) / 100);
}

export const ECHEANCES_CENTRE = [1, 2, 3, 4, 5];

/**
 * Le cinquième chèque ne s'ouvre qu'à partir de vingt luxo (Jonathan,
 * 15 septembre 2026) : c'est la cure la plus longue et la plus chère, la
 * seule où étaler sur cinq mois se justifie. En dessous, quatre au plus.
 */
export const SEANCES_LUXO_POUR_CINQ_CHEQUES = 20;
export const ECHEANCES_ALMA = [2, 3, 4, 10, 12];

/**
 * Combien de mois dure une cure.
 *
 * La durée ne se déduit pas du total des séances : les soins se font en
 * parallèle, sur les mêmes venues. C'est le soin le plus long qui donne le
 * tempo — une cure de 20 luxo et 4 presso dure le temps des 20 luxo.
 *
 * Un mois de plus dès trois soins principaux : il y a plus à caser dans une
 * semaine, et le rythme s'étire. La Relaxation ne compte pas dans ces trois,
 * elle s'ajoute à une venue existante.
 *
 * Les paliers viennent de la maquette du diagnostic, ils ne sont pas de moi.
 */
export function dureeCureEnMois(seancesDuSoinLePlusLong: number, soinsPrincipaux: number): number {
  if (seancesDuSoinLePlusLong <= 0) return 1;
  const mois = seancesDuSoinLePlusLong <= 13 ? 3 : seancesDuSoinLePlusLong <= 16 ? 4 : 5;
  return soinsPrincipaux >= 3 ? mois + 1 : mois;
}

/**
 * Les nombres de chèques proposables, plafonnés par la durée de la cure.
 *
 * On ne fait pas payer une cliente plus longtemps que son accompagnement ne
 * dure : quatre chèques sur une cure de trois mois, c'est un chèque encaissé
 * après la dernière séance. Quand la thérapeute réduit l'offre, la cure
 * raccourcit et le choix se resserre tout seul.
 *
 * Alma n'est pas concerné : c'est un crédit avancé par Alma, le centre est
 * payé tout de suite, la durée de la cure ne l'engage pas.
 */
/*
  LE NOMBRE DE CHÈQUES SUIT AUSSI LES SÉANCES DE LUXO (Jonathan, 21 septembre
  2026) — au centre seulement, Alma ne change pas :

      10 ou 12 luxo   →  3 chèques au plus
      15 luxo         →  4 au plus
      20 luxo         →  5 au plus (la règle du 15 septembre)

  La durée de la cure plafonnait déjà, mais elle suit le soin le plus long :
  dix luxo avec quinze I-Shape duraient quatre mois et ouvraient quatre
  chèques. La luxo est le soin qui porte la cure, c'est elle qui décide.
  Les deux règles s'appliquent, la plus stricte gagne. Sans luxo, la durée
  seule décide, comme avant.
*/
export const PALIERS_CHEQUES_LUXO: Array<{ des: number; cheques: number }> = [
  { des: SEANCES_LUXO_POUR_CINQ_CHEQUES, cheques: 5 },
  { des: 15, cheques: 4 },
  { des: 1, cheques: 3 },
];

/** Le plafond de chèques que donnent les séances de luxo ; null sans luxo. */
export function plafondChequesParLuxo(seancesLuxo: number): number | null {
  if (seancesLuxo <= 0) return null;
  return PALIERS_CHEQUES_LUXO.find((p) => seancesLuxo >= p.des)?.cheques ?? 3;
}

export function echeancesCentrePossibles(dureeMois: number, seancesLuxo = 0): number[] {
  const parLuxo = plafondChequesParLuxo(seancesLuxo);
  const plafond = Math.max(1, Math.min(dureeMois, parLuxo ?? Number.POSITIVE_INFINITY));
  return ECHEANCES_CENTRE.filter(
    (n) => n <= plafond && (n < 5 || seancesLuxo >= SEANCES_LUXO_POUR_CINQ_CHEQUES),
  );
}

/**
 * Le plus grand nombre d'échéances qu'on puisse écrire sur une cure.
 *
 * Ce n'est pas une règle de la maison, c'est la limite de la base : la
 * fonction `reechelonner_les_echeances` refuse au-delà de douze. On la
 * recopie ici pour que l'écran s'arrête avant elle, plutôt que de laisser
 * la cliente devant un message d'erreur.
 */
export const ECHEANCES_MAX = 12;

/**
 * Les crans proposés au redécoupage d'une cure déjà signée.
 *
 * LES CRANS HABITUELS, D'ABORD : ceux que les séances de luxothérapie
 * autorisent, trois, quatre ou cinq. C'est le plafond de la signature, et
 * il vaut aussi après coup — sans quoi une cure signée en trois se
 * redécouperait en cinq par la petite porte.
 *
 * ET UNE PORTE DE SORTIE (Jonathan, 23 décembre 2026). Une cliente qui ne
 * peut pas tenir le rythme convenu ne doit pas obliger à arrêter sa cure et
 * à la refaire pour une histoire de chèques. La direction peut donc ajouter
 * une échéance, puis une autre, au-delà du plafond. Chaque cran de plus est
 * un geste délibéré : on ne les propose pas d'avance, on les ouvre un par
 * un, et l'écran dit clairement qu'on est sorti du cadre.
 *
 * `n` est le nombre retenu : les crans au-delà du plafond n'apparaissent que
 * jusqu'à lui, pour que celui qui est choisi soit toujours visible, et qu'on
 * puisse revenir en arrière en cliquant un cran habituel.
 */
export function cransDeRedecoupe(plafond: number, n: number): number[] {
  const usuels = ECHEANCES_CENTRE.filter((k) => k <= plafond);
  const dernier = usuels[usuels.length - 1] ?? 1;
  const horsCadre: number[] = [];
  for (let k = dernier + 1; k <= Math.min(Math.floor(n), ECHEANCES_MAX); k += 1) {
    horsCadre.push(k);
  }
  return [...usuels, ...horsCadre];
}

/**
 * Pourquoi il n'y a pas plus de chèques que ça — la phrase que l'écran
 * affiche sous les boutons. Sans elle, la thérapeute croit à une panne :
 * le 4× était là il y a dix secondes. Null quand il n'y a rien à dire.
 */
export function pourquoiPasPlusDeCheques(dureeMois: number, seancesLuxo: number): string | null {
  const choix = echeancesCentrePossibles(dureeMois, seancesLuxo);
  const max = choix[choix.length - 1] ?? 1;
  const parLuxo = plafondChequesParLuxo(seancesLuxo);

  // Quatre chèques sur une cure de moins de cinq mois : le cas courant, rien à dire.
  if (max >= 5 || (max === 4 && dureeMois < 5)) return null;

  if (parLuxo != null && parLuxo === max) {
    return `Avec ${seancesLuxo} séance${seancesLuxo > 1 ? 's' : ''} de luxothérapie, ${max} chèque${max > 1 ? 's' : ''} au plus — 15 luxo ouvrent le quatrième, 20 le cinquième.`;
  }
  if (max < 4) {
    return `Cette cure dure ${dureeMois} mois : au-delà de ${max} chèque${max > 1 ? 's' : ''}, le dernier serait encaissé après la dernière séance.`;
  }
  if (max === 4 && dureeMois >= 5) {
    return `Le cinquième chèque est réservé aux cures d’au moins ${SEANCES_LUXO_POUR_CINQ_CHEQUES} luxo.`;
  }
  return null;
}

export function modeReglement(methode: 'centre' | 'alma', n: number): ModeReglement {
  if (methode === 'centre') return n <= 1 ? 'comptant' : (`centre_${n}x` as ModeReglement);
  return `alma_${n}x` as ModeReglement;
}

export const LIBELLES_MODE_REGLEMENT: Record<ModeReglement, string> = {
  comptant: 'Comptant',
  centre_2x: '2 fois au centre',
  centre_3x: '3 fois au centre',
  centre_4x: '4 fois au centre',
  centre_5x: '5 fois au centre',
  alma_2x: '2 fois Alma',
  alma_3x: '3 fois Alma',
  alma_4x: '4 fois Alma',
  alma_10x: '10 fois Alma',
  alma_12x: '12 fois Alma',
  '4x_maison': '4 fois sans frais',
  '10x_alma': '10 fois Alma',
  inconnu: 'Mode de règlement inconnu',
};

export interface Echeance {
  rang: number;
  montant: number;
  /**
   * « acompte » pour le premier versement quand il y en a un, « bilan »
   * pour le bilan déjà réglé en ligne — celui-là est encaissé avant même
   * que la cure existe, il ne se réclame pas.
   */
  type?: 'acompte' | 'echeance' | 'bilan';
}

/**
 * L'acompte demandé à une cliente qui dit oui mais ne peut pas tout régler
 * tout de suite.
 *
 * Il couvre exactement ce que le centre a déjà engagé pour elle : le bilan
 * qui vient d'être fait, et les créneaux bloqués dans le planning pour sa
 * prochaine venue — une demi-heure par soin. Trois soins enchaînés, c'est
 * une heure et demie réservée, donc trois séances dues.
 *
 * Il ne s'ajoute pas à la cure, il en fait partie : c'est son premier
 * règlement. Le bilan reste offert puisqu'elle démarre — son prix ne sert
 * qu'à mesurer ce que le centre perdrait si elle ne revenait pas.
 */
export function montantAcompte(args: {
  prixBilan: number;
  creneauxReserves: number;
  prixSeance: number;
}): number {
  const creneaux = Math.max(0, Math.floor(args.creneauxReserves));
  return arrondir(args.prixBilan + creneaux * args.prixSeance);
}

/** Autant de créneaux que de soins différents : ils s'enchaînent sur une venue. */
export function creneauxParDefaut(soinsRetenus: number): number {
  return Math.max(1, soinsRetenus);
}

export interface Echeancier {
  mode: ModeReglement;
  /** Frais du financement, nuls hors Alma. */
  frais: number;
  /** Ce que la cliente règle au total, frais compris. */
  montantARegler: number;
  echeances: Echeance[];
}

/** Taux Alma, repris tels quels de l'ancienne application. */
const TAUX_ALMA_10X_BAS = 0.065; // jusqu'à 3 333 €
const TAUX_ALMA_10X_HAUT = 0.0515; // au-delà
/**
 * Au-delà de 4×, Alma amortit réellement le crédit. Cette constante a été
 * calée empiriquement dans la V1 pour tomber au centime sur le montant
 * affiché par Alma en 10× sous 3 333 €.
 */
const TAUX_EFFECTIF_10X_BAS = 0.069488;

function tauxEffectifAlma10x(total: number): number {
  if (total <= 3333) return TAUX_EFFECTIF_10X_BAS;
  return TAUX_ALMA_10X_HAUT / (1 - TAUX_ALMA_10X_HAUT);
}

export function construireEcheancier(total: number, mode: ModeReglement): Echeancier {
  if (total <= 0) return { mode, frais: 0, montantARegler: 0, echeances: [] };

  // Une cure reprise du CRM n'a pas d'échéancier : on n'en invente pas un.
  if (mode === 'inconnu') return { mode, frais: 0, montantARegler: total, echeances: [] };

  if (mode === 'comptant') {
    return { mode, frais: 0, montantARegler: total, echeances: [{ rang: 1, montant: total }] };
  }

  if (mode === '4x_maison') {
    // Sans frais : on divise, et le reste de la division tombe sur la première.
    const base = arrondir(Math.floor((total / 4) * 100) / 100);
    const reste = arrondir(total - base * 4);
    return {
      mode,
      frais: 0,
      montantARegler: total,
      echeances: [
        { rang: 1, montant: arrondir(base + reste) },
        { rang: 2, montant: base },
        { rang: 3, montant: base },
        { rang: 4, montant: base },
      ],
    };
  }

  // 10× Alma, frais ajoutés au montant.
  const frais = arrondir(total * tauxEffectifAlma10x(total));
  const avecFrais = arrondir(total + frais);
  const base = Math.floor((avecFrais / 10) * 100) / 100;
  const reste = arrondir(avecFrais - base * 10);

  return {
    mode,
    frais,
    montantARegler: avecFrais,
    echeances: Array.from({ length: 10 }, (_, i) => ({
      rang: i + 1,
      montant: i === 0 ? arrondir(base + reste) : base,
    })),
  };
}

/** Taux affiché à la cliente pour le 10× Alma. */
export function tauxAffichealma10x(total: number): number {
  return total <= 3333 ? TAUX_ALMA_10X_BAS : TAUX_ALMA_10X_HAUT;
}

// ---------------------------------------------------------------------------

/**
 * Au centime. Tout ce qui s'additionne en euros passe par là : un montant
 * qui traîne trois décimales finit par s'écrire sur un contrat.
 */
export function arrondir(n: number): number {
  return Math.round(n * 100) / 100;
}

export function formaterEuros(n: number, decimales = 0): string {
  return (
    n.toLocaleString('fr-FR', {
      minimumFractionDigits: decimales,
      maximumFractionDigits: decimales,
    }) + ' €'
  );
}

/**
 * Un montant écrit au plus juste : les centimes seulement quand il y en a.
 *
 * Les chèques du centre tombent ronds — « 413 € » se lit d'un coup, quand
 * « 413,00 € » demande de vérifier les deux zéros. Les mensualités Alma,
 * elles, ont presque toujours des centimes et les gardent : on n'arrondit
 * jamais rien ici, on n'écrit que ce qui existe.
 */
export function formaterEurosJuste(n: number): string {
  return formaterEuros(n, Number.isInteger(arrondir(n)) ? 0 : 2);
}


// ---------------------------------------------------------------------------
// L'échéancier tel qu'il se négocie au comptoir
// ---------------------------------------------------------------------------

export interface EcheancierCure {
  methode: 'centre' | 'alma';
  /** Nombre d'échéances. 1 = comptant. */
  n: number;
  mode: ModeReglement;
  /** Frais Alma, à la charge de la cliente. Zéro au centre. */
  frais: number;
  /** Ce que la cliente règle en tout, frais compris. */
  montantARegler: number;
  echeances: Echeance[];
}

/**
 * Répartit des séances en N parts entières, le reste sur les premières.
 * On répartit les séances plutôt que les euros : chaque échéance
 * correspond alors à un nombre de séances entier, ce qui se justifie devant
 * la cliente — « vous payez vos quatre premières séances ».
 */
export function repartirSeances(total: number, n: number): number[] {
  const base = Math.floor(total / n);
  const reste = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < reste ? 1 : 0));
}

/**
 * Le découpage d'une cure entière : un nombre entier de séances par
 * échéance, le guide, la tenue et les boîtes de compléments sur la
 * première — la cliente repart avec. Le reliquat d'arrondi tombe là aussi.
 */
function decouperLaCure(
  seances: number,
  montantDesSeances: number,
  options: number,
  n: number,
): number[] {
  if (n <= 1) return [arrondir(montantDesSeances + options)];

  const parts = repartirSeances(seances, n);
  const parPart = parts.map((s) => arrondir((montantDesSeances * s) / Math.max(1, seances)));

  /*
    JAMAIS UN CHÈQUE À VIRGULE (21 octobre 2026).

    Tant qu'une cure n'avait qu'un prix de séance, répartir les séances
    donnait des montants ronds tout seuls. Avec deux prix dans la même cure
    — dix luxothérapies à 59 € et huit Psio à 58,50 —, la part
    proportionnelle tombe à 734,91 €, et personne n'écrit ça devant une
    cliente.

    On garde donc le découpage par séances, qui est la règle de la maison et
    qui s'explique en une phrase (« vous réglez vos huit premières séances »),
    puis on ramène chaque chèque à l'euro. Ce que l'arrondi laisse tomber
    rejoint le reliquat sur la première échéance, avec le guide et la tenue :
    la somme retombe au centime sur le montant annoncé, sinon le contrat
    serait faux.
  */
  const entiers = parPart.map((m) => Math.floor(m));
  const ecart = arrondir(montantDesSeances - entiers.reduce((a, b) => a + b, 0));

  return entiers.map((m, i) => arrondir(m + (i === 0 ? options + ecart : 0)));
}

/**
 * Retire d'un échéancier ce qui a déjà été versé, en partant de la
 * première échéance. Une échéance entièrement couverte disparaît : un
 * chèque de 0 € n'est pas un chèque.
 */
function imputerEnTete(montants: number[], verse: number): number[] {
  let reste = verse;

  return montants
    .map((m) => {
      const pris = Math.min(m, reste);
      reste = arrondir(reste - pris);
      return arrondir(m - pris);
    })
    .filter((m) => m > 0);
}

/**
 * L'échéancier d'une cure.
 *
 * Au centre, par chèques : sans frais, et le guide, la tenue et les
 * compléments (`options`, tout ce qui n'est pas une séance) tombent sur la
 * première échéance — la cliente repart avec, elle les règle tout de suite.
 *
 * Chez Alma, par carte : des mensualités égales, frais compris. Les frais
 * sont à la charge de la cliente et apparaissent en clair, sans quoi le
 * montant du contrat ne correspondrait pas à ce qu'elle paie.
 */
export function construireEcheancierCure(args: {
  seances: number;
  prixSeance: number;
  /** Ce qui n'est pas une séance : guide, tenue, boîtes de compléments. Sur la première échéance. */
  options: number;
  methode: 'centre' | 'alma';
  n: number;
  /**
   * Premier versement, réglé avant la prochaine séance. Il se déduit du
   * total : le reste se répartit sur les échéances suivantes. Au centre
   * seulement — chez Alma, le crédit couvre déjà la totalité.
   */
  acompte?: number;
  /**
   * Le bilan réglé en ligne avant la venue, sur la prise de rendez-vous.
   *
   * À ne pas confondre avec l'acompte, même s'ils se ressemblent à l'écran.
   * L'acompte répartit SA cure : elle ne peut pas tout donner aujourd'hui,
   * le total ne bouge pas et le reste suivra. Ici, l'argent est déjà entré,
   * ailleurs, avant qu'on la voie : la cure vaut toujours autant, mais elle
   * n'a plus que la différence à régler au centre. Cette ligne sort donc
   * déjà réglée, et ne se réclame jamais.
   */
  bilanDejaRegle?: number;
  /**
   * Montant des séances, quand tous les soins n'ont pas le même prix — le
   * Dôme est moins cher. Sans lui, on multiplie simplement le nombre de
   * séances par le prix unitaire.
   */
  montantSeances?: number;
}): EcheancierCure {
  const { seances, prixSeance, options, methode } = args;
  const montantDesSeances = arrondir(args.montantSeances ?? seances * prixSeance);
  const base = arrondir(montantDesSeances + options);
  const mode = modeReglement(methode, args.n);

  /*
    Le bilan déjà réglé sort du montant à répartir, quelle que soit la
    méthode : la cliente ne le doit plus, et chez Alma le crédit ne le
    finance pas non plus — les frais se calculent donc sur le reste.

    Le montant de la cure, lui, ne bouge pas : elle vaut ce qu'elle vaut, et
    le bilan en fait partie. C'est le partage entre ce qui est encaissé et
    ce qui reste dû qui change, pas le prix.
  */
  const dejaRegle = arrondir(Math.max(0, Math.min(args.bilanDejaRegle ?? 0, base)));
  const ligneBilan: Echeance[] =
    dejaRegle > 0 ? [{ rang: 1, montant: dejaRegle, type: 'bilan' as const }] : [];

  if (methode === 'centre') {
    const n = Math.max(1, Math.min(ECHEANCES_CENTRE[ECHEANCES_CENTRE.length - 1], args.n));

    const acompte = arrondir(Math.max(0, Math.min(args.acompte ?? 0, base - dejaRegle)));

    /*
      On découpe d'abord la cure entière, comme si rien n'avait été versé :
      un nombre entier de séances par échéance, le guide et la tenue sur la
      première. Ce découpage-là tombe rond, puisque le prix d'une séance
      l'est.

      Ce qui a déjà été versé — bilan réglé en ligne, acompte, ou les deux —
      se retire ENSUITE, sur la première échéance, et déborde sur les
      suivantes s'il la dépasse.

      L'ordre compte, et c'est tout l'objet de ce bloc. L'exemple qui suit
      date du bilan à 129 € ; les chiffres ont changé, la règle non.
      Retirer d'abord puis répartir le reste étalait les 129 € du bilan
      sur les quatre chèques et
      les rendait tous faux : 460,98 puis 403,34 trois fois. Aucune
      thérapeute n'écrit un chèque de 403,34 € devant une cliente. En
      retirant après, les échéances suivantes gardent leur montant rond et
      seule la première change — c'est aussi ce qui s'explique le mieux :
      « vous avez déjà réglé 129 €, ils viennent en moins du premier
      chèque ».
    */
    const montants = imputerEnTete(
      decouperLaCure(seances, montantDesSeances, options, n),
      arrondir(dejaRegle + acompte),
    );

    return {
      methode,
      n,
      mode: n === 1 && dejaRegle === 0 && acompte === 0 ? 'comptant' : mode,
      frais: 0,
      montantARegler: base,
      echeances: [
        ...ligneBilan,
        ...(acompte > 0 ? [{ rang: 1, montant: acompte, type: 'acompte' as const }] : []),
        ...montants.map((m, i) => ({ rang: i + 1, montant: m, type: 'echeance' as const })),
      ],
    };
  }

  const n = ECHEANCES_ALMA.includes(args.n) ? args.n : 4;
  /*
    Alma ne finance que ce qui reste : le bilan a été payé ailleurs, il ne
    passe pas par le crédit et n'a donc pas à porter de frais.
  */
  const aFinancer = arrondir(base - dejaRegle);
  const frais = fraisAlma(n, aFinancer);
  const total = arrondir(base + frais);

  /*
    Alma ne répartit pas de la même façon selon la formule, et il faut le
    suivre : le contrat annonce des montants qui seront débités sur le compte
    de la cliente. Se tromper, c'est lui promettre 550 € et lui en prélever
    569 le premier mois.

    2×, 3×, 4× — paiement fractionné. Alma prend **la totalité des frais sur
    le premier versement** ; les suivants valent le montant divisé, rond.
    Vérifié sur six simulations : 1 623 € en 3× donne 569,07 puis 541 et 541.
  */
  if (n <= 4) {
    const part = Math.floor((aFinancer / n) * 100) / 100;
    const reliquat = arrondir(aFinancer - part * n);

    return {
      methode,
      n,
      mode,
      frais,
      montantARegler: total,
      echeances: [
        ...ligneBilan,
        ...Array.from({ length: n }, (_, i) => ({
          rang: i + 1,
          montant: i === 0 ? arrondir(part + reliquat + frais) : part,
          type: 'echeance' as const,
        })),
      ],
    };
  }

  /*
    10× et 12× — crédit amorti. Là, Alma lisse : mensualités égales, le
    reliquat d'arrondi sur la première. Vérifié sur quatre simulations :
    973 € en 12× donne 87,72 puis onze fois 87,65.
  */
  const aMensualiser = arrondir(aFinancer + frais);
  const mensualite = Math.floor((aMensualiser / n) * 100) / 100;
  const reste = arrondir(aMensualiser - mensualite * n);

  return {
    methode,
    n,
    mode,
    frais,
    montantARegler: total,
    echeances: [
      ...ligneBilan,
      ...Array.from({ length: n }, (_, i) => ({
        rang: i + 1,
        montant: i === 0 ? arrondir(mensualite + reste) : mensualite,
        type: 'echeance' as const,
      })),
    ],
  };
}
