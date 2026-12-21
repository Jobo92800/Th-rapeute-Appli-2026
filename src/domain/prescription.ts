/**
 * Du BioPortrait à la cure.
 *
 * Chaque réponse du bilan donne des points à un soin. Un barème à paliers
 * en déduit deux choses d'un coup : le nombre de séances, et le degré de
 * recommandation. Rien n'est décidé à la main — la thérapeute ajuste
 * ensuite si la situation le demande, mais elle part d'une proposition qui
 * découle des réponses.
 *
 * Les contre-indications, elles, ne s'ajustent pas : une réponse peut
 * retirer un soin de la prescription. Un pacemaker retire l'électro et la
 * pressodynamie, une grossesse retire tout. C'est le seul endroit de
 * l'application où une réponse interdit quelque chose.
 */

import type {
  Bareme,
  ContreIndication,
  PalierPrestation,
  Prestation,
  Reponses,
} from './bioportrait';
import { choix } from './bioportrait';
import { FORMULES_PAR_SOIN } from './soins';

export const PRESTATIONS: Prestation[] = ['LUXO', 'RELAX', 'ISHAPE', 'PRESSO'];

export type NiveauPresta = 'prop' | 'fort' | 'oblig';

export const LIBELLES_NIVEAU: Record<NiveauPresta, string> = {
  prop: 'Proposé',
  fort: 'Fortement conseillé',
  oblig: 'Indispensable',
};

export interface LignePrescrite {
  presta: Prestation;
  niveau: NiveauPresta;
  seances: number;
  /** Null si rien ne s'y oppose. */
  contreIndication: ContreIndication | null;
  /**
   * Vrai quand la thérapeute a ajouté ce soin elle-même, alors que le bilan
   * ne le proposait pas. L'écran le dit : « proposé » serait un mensonge, et
   * la cliente doit savoir d'où vient chaque ligne de sa cure.
   */
  ajoute?: boolean;
  /**
   * Vrai quand la thérapeute a activé ce soin alors qu'une réponse de santé
   * l'écartait. La ligne redevient facturable, mais elle ne redevient pas
   * ordinaire : l'écran doit continuer à dire d'où elle vient.
   */
  forcee?: boolean;
}

export interface RaisonContreIndication {
  /** La question telle qu'elle a été posée. */
  question: string;
  /** Ce que la cliente a coché. */
  reponse: string;
}

export interface Depouillement {
  /** Points cumulés par prestation. */
  points: Record<Prestation, number>;
  /** Ce que les réponses de santé interdisent ou signalent. */
  contreIndications: Partial<Record<Prestation, ContreIndication>>;
  /**
   * POURQUOI un soin est écarté : les réponses qui l'ont fait, dans l'ordre
   * où elles ont été posées.
   *
   * Le devis disait « contre-indiqué par une réponse de santé » sans dire
   * laquelle (Jonathan, 9 novembre 2026). Devant une cliente qui demande
   * pourquoi elle n'a pas de pressodynamie, la thérapeute devait rouvrir le
   * questionnaire — et en sortir perdait la cure en cours.
   *
   * On garde **la question avec la réponse** : « Oui » ne veut rien dire
   * seul, il ne prend son sens qu'à côté de « Êtes-vous enceinte ou en
   * projet de grossesse ? ».
   */
  raisons: Partial<Record<Prestation, RaisonContreIndication[]>>;
  /** Engagement déclaré : LOW, MID, HIGH. Oriente le discours, pas le prix. */
  engagement: 'LOW' | 'MID' | 'HIGH';
  /**
   * LE SOCLE D'I-SHAPE (Flora, 21 décembre 2026).
   *
   * Vrai quand une réponse pose l'électrostimulation comme nécessaire et
   * non plus comme souhaitable : aucune activité physique, ou une masse
   * musculaire basse à l'InBody. Dans ces deux cas la cliente va perdre du
   * muscle en même temps que du gras, et le barème ne le voyait qu'à
   * travers quelques points — en dessous de son premier palier, l'I-Shape
   * ne sortait pas du tout.
   *
   * Le drapeau est posé par le barème (`ISHAPE_SOCLE`), pas par un numéro
   * de question écrit dans le code : une question déplacée ne doit pas
   * décrocher la règle sans que personne le voie.
   */
  socleIshape: boolean;
  /** Index de la réponse au score InBody, quand il a été saisi. */
  scoreInbody: number | null;
}

/**
 * Barème de repli, si le barème en base n'en porte pas.
 *
 * Les seuils viennent de la spécification de Flora (décembre 2026), auditée
 * sur 60 000 profils, et le barème en base porte les mêmes. Deux principes
 * les tiennent : un nombre de séances n'existe que dans {6, 12, 15, 20} —
 * la relaxation s'arrêtant à 12 —, et la luxothérapie ne descend jamais
 * sous douze séances.
 */
const PALIERS_DEFAUT: Record<Prestation, PalierPrestation[]> = {
  LUXO: [
    { min: 0, s: 12, l: 'prop' },
    { min: 5, s: 15, l: 'fort' },
    { min: 11, s: 20, l: 'oblig' },
  ],
  RELAX: [
    { min: 0, s: 0, l: null },
    { min: 4, s: 6, l: 'prop' },
    { min: 10, s: 12, l: 'fort' },
  ],
  ISHAPE: [
    { min: 0, s: 0, l: null },
    { min: 3, s: 6, l: 'prop' },
    { min: 7, s: 12, l: 'fort' },
    { min: 10, s: 15, l: 'oblig' },
    { min: 13, s: 20, l: 'oblig' },
  ],
  PRESSO: [
    { min: 0, s: 0, l: null },
    { min: 2, s: 6, l: 'prop' },
    { min: 5, s: 12, l: 'fort' },
    { min: 6, s: 15, l: 'oblig' },
  ],
  /* Jamais prescrit : le Dôme n'entre dans une cure qu'à la main. */
  DOME: [{ min: 0, s: 0, l: null }],
  PSIO: [{ min: 0, s: 0, l: null }],
};

/**
 * Dépouille les réponses : points par soin, contre-indications, engagement.
 * Une contre-indication franche ne se laisse jamais écraser par un simple
 * « avis médical » — c'est pour ça qu'on ne remplace que dans un sens.
 */
export function depouiller(bareme: Bareme, reponses: Reponses): Depouillement {
  const points = { LUXO: 0, RELAX: 0, ISHAPE: 0, PRESSO: 0, DOME: 0, PSIO: 0 } as Record<
    Prestation,
    number
  >;
  const contreIndications: Partial<Record<Prestation, ContreIndication>> = {};
  const raisons: Partial<Record<Prestation, RaisonContreIndication[]>> = {};
  let engagement: Depouillement['engagement'] = 'MID';
  let socleIshape = false;
  let scoreInbody: number | null = null;

  bareme.STEPS.forEach((etape, index) => {
    if (!etape.o) return;

    for (const i of choix(reponses, index)) {
      const option = etape.o[i];
      if (!option) continue;

      for (const [presta, n] of Object.entries(option[2] ?? {})) {
        points[presta as Prestation] += n as number;
      }

      const drapeau = option[3];
      if (typeof drapeau === 'string') {
        if (drapeau === 'ENG_LOW') engagement = 'LOW';
        if (drapeau === 'ENG_HIGH') engagement = 'HIGH';
        if (drapeau === 'ISHAPE_SOCLE') socleIshape = true;
      } else if (drapeau) {
        for (const [presta, etat] of Object.entries(drapeau)) {
          const p = presta as Prestation;
          if (!contreIndications[p] || etat === 'rem') contreIndications[p] = etat as ContreIndication;
          /*
            Toutes les réponses qui écartent ce soin, pas seulement la plus
            forte : une cliente peut en cocher deux, et n'en montrer qu'une
            laisserait croire qu'il suffit de la retirer.
          */
          (raisons[p] ??= []).push({
            question: String(etape.t ?? ''),
            reponse: String(option[0] ?? ''),
          });
        }
      }

      if (etape.score) scoreInbody = i;
    }
  });

  return { points, contreIndications, raisons, engagement, socleIshape, scoreInbody };
}

/** Le palier atteint pour un nombre de points donné. */
export function palier(bareme: Bareme, presta: Prestation, points: number): PalierPrestation {
  const paliers = bareme.BAREME_PRESTA?.[presta] ?? PALIERS_DEFAUT[presta];
  let atteint = paliers[0];
  for (const p of paliers) if (points >= p.min) atteint = p;
  return atteint;
}

/**
 * Le socle d'I-Shape : douze séances, quand une réponse l'impose.
 *
 * Sans activité physique, ou avec une masse musculaire déjà basse, la
 * perte de poids emporte du muscle avec elle. Six séances n'y changent
 * rien : c'est douze ou rien.
 */
export const SOCLE_ISHAPE = 12;

/** Ce que coûte une cure, pour le plafond. Les mêmes lignes que le devis. */
export interface TarifsCure {
  /** Le prix d'une séance — le même pour les quatre soins du bilan. */
  seance: number;
  /** Le guide alimentaire, dès qu'il y a de la luxothérapie ou de la relaxation. */
  guide: number;
  /** La tenue d'électrostimulation, dès qu'il y a de l'I-Shape. */
  tenue: number;
}

/**
 * LE PLAFOND D'UNE CURE (Flora, 21 décembre 2026).
 *
 * Au-dessus, le devis ne se discute plus : il se refuse. Ce n'est pas une
 * question de barème — les réponses peuvent légitimement appeler soixante
 * séances — c'est une question de ce qu'on peut présenter à une cliente
 * sans la perdre.
 */
export const PLAFOND_CURE = 3200;

/**
 * L'ordre dans lequel on allège quand le plafond est dépassé.
 *
 * La relaxation d'abord : c'est le confort. La pressodynamie ensuite.
 * L'I-Shape en dernier recours, parce qu'elle tient le muscle. LA
 * LUXOTHÉRAPIE N'Y EST PAS : elle est la cure, on ne la rabote pas pour
 * tenir un prix.
 */
const ORDRE_ALLEGEMENT: readonly Prestation[] = ['RELAX', 'PRESSO', 'ISHAPE'];

/** Le prix des séances et des options, comme le devis le calcule. */
export function prixDeLaCure(lignes: LignePrescrite[], tarifs: TarifsCure): number {
  const retenues = lignesRetenues(lignes);
  const seances = retenues.reduce((n, l) => n + l.seances, 0);
  if (seances === 0) return 0;

  const guide = retenues.some((l) => l.presta === 'LUXO' || l.presta === 'RELAX') ? tarifs.guide : 0;
  const tenue = retenues.some((l) => l.presta === 'ISHAPE') ? tarifs.tenue : 0;
  return seances * tarifs.seance + guide + tenue;
}

/** Le palier immédiatement en dessous, ou zéro quand il n'y en a plus. */
function cranEnDessous(presta: Prestation, seances: number): number {
  const paliers = PALIERS_SEANCES[presta];
  let dessous = 0;
  for (const p of paliers) if (p < seances) dessous = p;
  return dessous;
}

/**
 * Ramène la cure sous le plafond, un cran à la fois.
 *
 * On ne calcule pas quoi couper : on descend d'un palier, on regarde le
 * prix, et on recommence. Une prestation arrivée à son plancher sort de la
 * cure — en dessous elle ne produit plus rien, et la garder pour la forme
 * reviendrait à vendre un soin qui ne sert pas.
 */
export function plafonnerLePrix(
  lignes: LignePrescrite[],
  tarifs: TarifsCure,
  plafond: number = PLAFOND_CURE,
): LignePrescrite[] {
  let cure = lignes;

  /* Chaque tour retire au moins une séance : la boucle ne peut pas tourner. */
  while (prixDeLaCure(cure, tarifs) > plafond) {
    const i = ORDRE_ALLEGEMENT.map((presta) =>
      cure.findIndex((l) => l.presta === presta && l.contreIndication !== 'rem' && l.seances > 0),
    ).find((rang) => rang >= 0);

    /* Plus rien à alléger : il ne reste que la luxothérapie, qu'on ne touche pas. */
    if (i === undefined) return cure;

    const ligne = cure[i];
    cure = cure.map((l, rang) =>
      rang === i ? { ...l, seances: cranEnDessous(l.presta, ligne.seances) } : l,
    );
  }

  return cure;
}

/**
 * Aucune complémentaire au-dessus de la luxothérapie.
 *
 * Vingt séances d'I-Shape sur douze de luxo décrivent une cure qui n'est
 * plus une cure de perte de poids. Le barème pouvait l'écrire : les points
 * de chaque soin se comptent séparément, et rien ne les reliait.
 *
 * Les nombres de la luxothérapie — 12, 15, 20 — sont tous des paliers des
 * autres soins, donc le rabotage retombe toujours sur une durée qui
 * existe. Quand la luxothérapie est écartée pour raison de santé, la règle
 * ne s'applique pas : il n'y a plus de référence à respecter.
 */
function plafonnerSurLaLuxo(lignes: LignePrescrite[]): LignePrescrite[] {
  const luxo = lignes.find((l) => l.presta === 'LUXO');
  if (!luxo || luxo.contreIndication === 'rem') return lignes;

  return lignes.map((l) =>
    l.presta !== 'LUXO' && l.seances > luxo.seances ? { ...l, seances: luxo.seances } : l,
  );
}

/**
 * La prescription qui découle des réponses.
 *
 * La Luxothérapie est toujours là : c'est le soin de la perte de poids,
 * la raison même de la venue. Les autres n'apparaissent qu'au-dessus de
 * leur premier palier — sauf l'I-Shape, que deux réponses imposent.
 *
 * Les trois règles s'appliquent dans cet ordre, et l'ordre compte : le
 * socle peut faire entrer l'I-Shape, le plafond de la luxothérapie peut
 * ensuite la raboter, et le plafond de prix passe en dernier sur ce qui
 * reste.
 */
export function prescrire(
  bareme: Bareme,
  d: Depouillement,
  /**
   * Les tarifs, quand on veut que le plafond de prix s'applique. Sans eux
   * la prescription sort telle que le barème la calcule : un appel qui ne
   * parle pas d'argent n'a pas à inventer des prix pour être servi.
   */
  tarifs?: TarifsCure,
): LignePrescrite[] {
  const lignes: LignePrescrite[] = [];

  const luxo = palier(bareme, 'LUXO', d.points.LUXO);
  lignes.push({
    presta: 'LUXO',
    niveau: luxo.l ?? 'prop',
    seances: luxo.s,
    contreIndication: d.contreIndications.LUXO ?? null,
  });

  /*
    Le socle ne force rien que la santé interdit : une I-Shape retirée le
    reste, et aucune règle de composition ne la remet au programme.
  */
  const socle = d.socleIshape && d.contreIndications.ISHAPE !== 'rem' ? SOCLE_ISHAPE : 0;

  for (const presta of ['RELAX', 'ISHAPE', 'PRESSO'] as Prestation[]) {
    const p = palier(bareme, presta, d.points[presta]);
    const seances = presta === 'ISHAPE' ? Math.max(p.s, socle) : p.s;
    if (seances <= 0) continue;
    lignes.push({
      presta,
      /*
        Un soin que le socle impose se dit « fortement conseillé », même
        quand ses points n'en faisaient qu'une proposition : l'écran et la
        restitution ne peuvent pas présenter comme une option ce qu'une
        règle vient d'ajouter.
      */
      niveau: seances > p.s ? 'fort' : (p.l ?? 'prop'),
      seances,
      contreIndication: d.contreIndications[presta] ?? null,
    });
  }

  const cure = plafonnerSurLaLuxo(lignes);
  return tarifs ? plafonnerLePrix(cure, tarifs) : cure;
}

/*
  ===========================================================================
  LES TROIS FORMULES
  ===========================================================================

  Elles partent toutes de la même prescription — celle que le BioPortrait a
  calculée — et n'en changent que la taille. Aucune ne compose une cure de
  son côté : c'est le bilan qui décide de ce qui est utile, la formule ne
  décide que de ce que la cliente peut se permettre.

  INTÉGRALE ne transforme rien. C'est la référence.

  ÉQUILIBRE GARDE LA LUXOTHÉRAPIE ENTIÈRE et n'allège que les
  complémentaires (Flora, 21 décembre 2026). C'est un changement de sens :
  la formule réduisait tout de 40 %, la luxothérapie comprise, et proposait
  donc une perte de poids au rabais à celle qui regardait son budget. Elle
  propose maintenant la même perte de poids, avec moins d'accompagnement
  autour — ce qui est exactement la question que la cliente se pose.

  Les complémentaires suivent une table écrite à la main, pas un
  pourcentage : 20 → 12, 15 → 6, 12 → 6, 6 → 6. Un nombre de séances ne se
  divise pas, et le palier « le plus proche de 60 % » donnait des durées que
  personne n'avait choisies.

  DÉCOUVERTE ne réduit pas, elle choisit. Une seule prestation — la plus
  prioritaire — pour que la cliente voie un vrai résultat sur un point
  plutôt qu'un demi-résultat partout. La luxothérapie y garde son nombre de
  séances Intégrale ; une autre prestation prend sa dose Équilibre, sans
  quoi Découverte pourrait coûter plus cher qu'Équilibre.

  Et quand le bilan n'a prescrit qu'une seule prestation, choisir ne veut
  plus rien dire : Découverte serait la copie conforme de l'Intégrale. Elle
  descend alors au palier minimum de cette prestation — sans quoi l'échelle
  des trois prix cesserait d'être décroissante (Jonathan, 14 septembre
  2026).
*/

export type CodeFormule = 'integrale' | 'equilibre' | 'decouverte';

export interface Formule {
  code: CodeFormule;
  n: string;
  d: string;
  rec?: boolean;
}

export const FORMULES: Formule[] = [
  { code: 'integrale', n: 'Intégrale', d: 'Le programme complet, résultat optimal', rec: true },
  { code: 'equilibre', n: 'Équilibre', d: "L'essentiel, à un rythme plus accessible" },
  { code: 'decouverte', n: 'Découverte', d: 'Une prestation, pour un vrai résultat' },
];

/**
 * Les nombres de séances qui existent, prestation par prestation.
 *
 * Rien ne peut sortir de ces listes : ni une formule, ni un ajustement. Ce
 * sont des durées de protocole, pas des quantités qu'on découpe. Le premier
 * de chaque liste est le minimum — en dessous, le soin ne produit plus rien.
 */
export const PALIERS_SEANCES: Record<Prestation, number[]> = {
  LUXO: [12, 15, 20],
  RELAX: [6, 12],
  ISHAPE: [6, 12, 15, 20],
  PRESSO: [6, 12, 15],
  /* Le Dôme, ajouté à la main au Grau-du-Roi : les mêmes paliers que l'I-Shape, faute de règle écrite. */
  DOME: [6, 12, 15, 20],
  /*
    Le Psio, à Sérignan : DEUX FORMULES ET PAS UNE DE PLUS — 6 séances à
    351 €, 8 à 468 € (Jonathan, 16 octobre 2026). Ici la liste n'est pas une
    échelle sur laquelle on se cale, c'est l'offre entière : sept séances de
    Psio n'existent pas, et le « + » s'arrête donc à huit. Elle vient de
    `soins.ts`, qui la tient pour les deux écrans à la fois.
  */
  PSIO: [...FORMULES_PAR_SOIN.psio!],
};

/**
 * Les soins dont les séances ne se choisissent pas une par une : on passe
 * d'une formule à l'autre, et on ne sort jamais de la liste.
 *
 * Partout ailleurs, le « − » et le « + » bougent d'une séance : les paliers
 * servent aux formules, pas à la main de la thérapeute, et quatorze luxo
 * sont une cure qui existe. Le Psio, lui, se vend en 6 ou en 8 ; afficher
 * 409,50 € pour sept séances serait annoncer un prix que personne n'a fixé.
 */
export const PRESTATIONS_A_FORMULES: readonly Prestation[] = ['PSIO'];

/** Ce qu'on ne descend jamais : le premier palier de la prestation. */
export function minimumSeances(presta: Prestation): number {
  return PALIERS_SEANCES[presta][0];
}

/**
 * Une séance de plus ou de moins, à la main, sur le programme sur mesure.
 *
 * Le « − » s'arrête au minimum de la prestation — 12 en luxo, 6 en I-Shape
 * et en presso — et n'y descend jamais en dessous : sous ce nombre, le soin
 * ne produit plus rien, et une cure de quatre luxo n'est pas une cure plus
 * courte, c'est une cure qui ne marche pas (Jonathan, 14 septembre 2026).
 * Il descendait jusqu'à zéro, ce qui retirait le soin en quatorze clics
 * sans jamais le dire.
 */
export function ajusterSeances(presta: Prestation, actuelle: number, delta: number): number {
  if (PRESTATIONS_A_FORMULES.includes(presta)) return formuleVoisine(presta, actuelle, delta);
  return Math.max(minimumSeances(presta), actuelle + delta);
}

/**
 * La formule suivante ou précédente, sans jamais sortir de la liste.
 *
 * Un nombre de séances qui n'est dans aucune formule — une vieille ligne,
 * une reprise — se recale sur la plus proche avant de bouger, plutôt que de
 * rester coincé là où il est.
 */
function formuleVoisine(presta: Prestation, actuelle: number, delta: number): number {
  const paliers = PALIERS_SEANCES[presta];
  const rang = paliers.indexOf(actuelle);
  const depart = rang >= 0 ? rang : paliers.indexOf(palierLePlusProche(presta, actuelle));
  const vise = depart + (delta > 0 ? 1 : delta < 0 ? -1 : 0);
  return paliers[Math.min(paliers.length - 1, Math.max(0, vise))];
}

/**
 * Le palier le plus proche d'une cible.
 *
 * À égalité de distance, on prend le plus bas : la formule Équilibre existe
 * pour faire baisser le prix, elle ne va pas arrondir vers le haut au
 * prétexte que c'est aussi près.
 */
export function palierLePlusProche(presta: Prestation, cible: number): number {
  const paliers = PALIERS_SEANCES[presta];
  let retenu = paliers[0];
  let ecart = Math.abs(cible - retenu);

  for (const p of paliers.slice(1)) {
    const e = Math.abs(cible - p);
    if (e < ecart) {
      retenu = p;
      ecart = e;
    }
  }
  return retenu;
}

/**
 * Ce qu'une complémentaire devient en formule Équilibre.
 *
 * Une table, pas un calcul : les quatre durées qui existent ont chacune
 * leur allégée, décidée une fois pour toutes. Le 15 tombe à 6 et non à 12,
 * parce qu'entre les deux il n'y a pas d'économie qui se voie sur un
 * devis.
 */
const DOSES_EQUILIBRE: Record<number, number> = { 6: 6, 12: 6, 15: 6, 20: 12 };

/** Ce qu'Équilibre vise quand une durée n'est pas dans la table. */
const PART_EQUILIBRE = 0.6;

/**
 * Le nombre de séances d'une prestation en formule Équilibre.
 *
 * La luxothérapie ne bouge pas. Les autres suivent la table ; une durée
 * qui n'y figure pas — une vieille ligne, une reprise — retombe sur le
 * palier le plus proche de 60 %, sans descendre sous le minimum.
 */
function doseEquilibre(presta: Prestation, seances: number): number {
  if (presta === 'LUXO') return seances;
  return (
    DOSES_EQUILIBRE[seances] ??
    Math.max(minimumSeances(presta), palierLePlusProche(presta, seances * PART_EQUILIBRE))
  );
}

/**
 * L'ordre dans lequel on départage deux prestations de même niveau.
 *
 * La luxothérapie perte de poids d'abord : c'est le cœur de la méthode, et
 * une cliente qui ne prend qu'une chose doit prendre celle-là. Le reste suit
 * l'ordre de la spécification.
 */
const ORDRE_PRIORITE: Prestation[] = ['LUXO', 'ISHAPE', 'PRESSO', 'RELAX'];

const RANG_NIVEAU: Record<NiveauPresta, number> = { oblig: 3, fort: 2, prop: 1 };

/**
 * La prestation que Découverte retient.
 *
 * LA LUXOTHÉRAPIE PERTE DE POIDS D'ABORD, toujours, dès qu'elle est
 * faisable. C'est la raison de la venue : une Découverte sans elle vend un
 * accompagnement à une cliente venue perdre du poids.
 *
 * La règle était « le niveau le plus haut, puis l'ordre » — et elle
 * contredisait déjà son propre commentaire. Le socle d'I-Shape l'a rendue
 * visible : une cliente sédentaire peu marquée sur la luxothérapie voyait
 * sa Découverte composée de douze séances d'électrostimulation, sans une
 * seule séance de perte de poids (constaté à l'écran, 21 décembre 2026).
 * La spécification de Flora dit la même chose en creux, puisqu'elle ne
 * prévoit d'écarter la luxothérapie que lorsqu'elle est contre-indiquée.
 *
 * Quand elle ne l'est pas, on reprend le niveau le plus haut, puis l'ordre
 * de priorité. On ne choisit que parmi ce qui est réellement faisable —
 * une prestation écartée pour raison de santé ne peut pas devenir la
 * vitrine de la cure.
 */
export function prestationPrioritaire(lignes: LignePrescrite[]): LignePrescrite | null {
  const candidates = lignesRetenues(lignes);
  if (candidates.length === 0) return null;

  const luxo = candidates.find((l) => l.presta === 'LUXO');
  if (luxo) return luxo;

  return candidates.reduce((meilleure, l) => {
    const ecartNiveau = RANG_NIVEAU[l.niveau] - RANG_NIVEAU[meilleure.niveau];
    if (ecartNiveau !== 0) return ecartNiveau > 0 ? l : meilleure;
    return ORDRE_PRIORITE.indexOf(l.presta) < ORDRE_PRIORITE.indexOf(meilleure.presta)
      ? l
      : meilleure;
  });
}

/** Applique une formule à la prescription. */
export function appliquerFormule(
  lignes: LignePrescrite[],
  formule: CodeFormule,
): LignePrescrite[] {
  if (formule === 'integrale') return lignes;

  if (formule === 'equilibre') {
    return lignes.map((l) =>
      l.seances > 0 ? { ...l, seances: doseEquilibre(l.presta, l.seances) } : l,
    );
  }

  const gardee = prestationPrioritaire(lignes);
  if (!gardee) return lignes;

  /*
    Une seule prestation prescrite : Découverte n'a personne à écarter, elle
    serait l'Intégrale sous un autre nom. Elle descend donc au minimum de la
    prestation — c'est la seule façon qu'il lui reste d'être une porte
    d'entrée moins chère.
  */
  const seule = lignesRetenues(lignes).length === 1;

  return lignes.map((l) => {
    if (l.presta !== gardee.presta) return { ...l, seances: 0 };
    if (seule) return { ...l, seances: minimumSeances(l.presta) };
    /*
      La vitrine garde sa dose Intégrale quand c'est la luxothérapie : elle
      est le soin qu'on vient chercher. Une autre prestation prend sa dose
      Équilibre, sinon Découverte sortirait plus chère qu'Équilibre — une
      échelle de prix qui remonte au milieu ne s'explique pas.
    */
    return l.presta === 'LUXO' ? l : { ...l, seances: doseEquilibre(l.presta, l.seances) };
  });
}

/**
 * LES SOINS ACTIVÉS MALGRÉ LA CONTRE-INDICATION (Jonathan, 30 novembre 2026).
 *
 * Par défaut, une réponse de santé retire un soin et rien ne l'y remet :
 * c'est la bonne règle, et elle reste celle du bilan. Mais la réponse peut
 * être fausse — une case cochée de travers, un stimulateur retiré depuis —
 * ou levée par un avis médical que la cliente apporte au comptoir. La
 * thérapeute doit pouvoir passer outre, sans ressaisir le questionnaire.
 *
 * Trois garde-fous tiennent dans cette fonction :
 *
 *   — rien ne s'active tout seul : il faut nommer la prestation ;
 *   — la ligne garde la trace du geste (`forcee`), pour que l'écran le dise
 *     au lieu de faire passer le soin pour une ligne ordinaire ;
 *   — un soin sous avis médical n'est pas concerné : il n'était pas écarté.
 */
export function activerMalgreTout(
  lignes: LignePrescrite[],
  forcees: readonly Prestation[],
): LignePrescrite[] {
  return lignes.map((l) =>
    l.contreIndication === 'rem' && forcees.includes(l.presta)
      ? {
          ...l,
          contreIndication: null,
          forcee: true,
          /* Un soin que le barème laissait à zéro repart à son premier palier. */
          seances: l.seances > 0 ? l.seances : minimumSeances(l.presta),
        }
      : l,
  );
}


/** Ce qui reste après les contre-indications : la cure réellement faisable. */
export function lignesRetenues(lignes: LignePrescrite[]): LignePrescrite[] {
  return lignes.filter((l) => l.contreIndication !== 'rem' && l.seances > 0);
}

/*
  AJOUTER UN SOIN QUE LE BILAN N'A PAS PROPOSÉ.

  Le barème décide de ce qui est prescrit, et il a raison le plus souvent.
  Mais il ne voit que les réponses : une cliente peut dire en s'asseyant
  quelque chose qu'aucune question n'a posé. La thérapeute doit pouvoir
  ajouter le soin correspondant.

  UNE SEULE CHOSE RESTE INTERDITE : un soin retiré par une réponse de santé.
  Celui-là n'est pas « non proposé », il est contre-indiqué — et aucune
  conversation au comptoir ne doit pouvoir le remettre. C'est la seule ligne
  que ce module ne laisse pas franchir.

  Un soin sous « avis médical » reste ajoutable : il l'était déjà quand le
  bilan le proposait, et la mise en garde s'affiche de la même façon.
*/

export const PRESTATIONS_CURE: Prestation[] = ['LUXO', 'RELAX', 'ISHAPE', 'PRESSO'];

/**
 * Ce qu'on met dans un soin ajouté à la main : son premier palier.
 *
 * Le minimum, jamais un chiffre choisi ailleurs : un soin qu'on ajoute est
 * un soin dont on n'est pas sûr, et la thérapeute peut toujours monter.
 */
export function seancesALAjout(presta: Prestation): number {
  return minimumSeances(presta);
}

/**
 * Les soins absents de la cure et qu'on peut y ajouter.
 *
 * Absents veut dire « pas dans la liste » : un soin déjà présent, même
 * ramené à zéro séance, ne se propose pas à l'ajout — il se remonte avec
 * son bouton plus.
 */
export function prestationsAjoutables(
  d: Depouillement,
  cure: LignePrescrite[],
  /**
   * Les soins qu'aucun bilan ne prescrit et qui n'entrent que par ici, selon
   * ce que le centre tient : le Dôme au Grau-du-Roi, le Psio à Sérignan.
   * Proposer un soin qu'un centre ne tient pas revient à le vendre.
   */
  avecDome = false,
  avecPsio = false,
): Prestation[] {
  const presentes = new Set(cure.map((l) => l.presta));
  const candidates: Prestation[] = [
    ...PRESTATIONS_CURE,
    ...(avecDome ? (['DOME'] as Prestation[]) : []),
    ...(avecPsio ? (['PSIO'] as Prestation[]) : []),
  ];
  return candidates.filter(
    (p) => !presentes.has(p) && d.contreIndications[p] !== 'rem',
  );
}

/** La ligne d'un soin ajouté à la main, prête à rejoindre la cure. */
export function ligneAjoutee(d: Depouillement, presta: Prestation): LignePrescrite {
  return {
    presta,
    niveau: 'prop',
    seances: seancesALAjout(presta),
    contreIndication: d.contreIndications[presta] ?? null,
    ajoute: true,
  };
}
