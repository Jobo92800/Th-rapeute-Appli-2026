/*
  LE JOURNAL DE CAISSE — chercher dans l'argent, au lieu de l'arrêter.

  Le ticket Z fige une période et s'imprime. Le journal, lui, répond aux
  questions qu'on se pose entre deux arrêtés : ce que cette cliente a réglé
  depuis janvier, les chèques qui restent à encaisser à Sérignan, qui n'a
  pas payé son échéance de novembre, ce qu'a vendu telle thérapeute.

  Tout ce qui est ici est une règle, pas un écran : composer les mouvements
  à partir de ce que rend la base, les filtrer, les trier, les additionner,
  les écrire en CSV. L'écran ne fait que les afficher.

  DEUX PRINCIPES HÉRITÉS DE LA CAISSE, qu'on ne rejoue pas différemment :

    — une cure Alma est encaissée EN ENTIER le jour de la signature. Ses
      échéances portent la même date de règlement et se regroupent en un
      seul mouvement, comme sur le ticket Z, sans quoi une cure en douze
      fois noierait la recherche sous douze lignes du même jour ;

    — les frais du crédit repartent à l'organisme. Ils sont rapportés au
      prorata de la part réellement vue, jamais déduits d'un règlement qui
      n'est pas passé par Alma.

  Conséquence voulue : l'encaissé du journal sur une semaine retombe au
  centime sur l'encaissé des tickets Z de la même semaine.
*/

import { arrondir, formaterEuros } from './tarification.ts';
import {
  fraisImputables,
  libelleDeLEntree,
  libelleDuMoyen,
  parOrdreDesMoyens,
  type MoyenDeReglement,
} from './caisse.ts';

/*
  Ce qu'un mouvement est. « Attendu » et « impayé » ne sont pas la même
  chose : le premier est une échéance qui n'est pas encore pointée, le
  second une échéance que la thérapeute a explicitement marquée impayée.
  Les confondre reviendrait à traiter en incident tout ce qui n'est pas
  encore passé.
*/
export type NatureDuMouvement = 'encaisse' | 'attendu' | 'impaye' | 'offert' | 'rembourse';

export const LIBELLES_NATURE: Record<NatureDuMouvement, string> = {
  encaisse: 'Encaissé',
  attendu: 'Attendu',
  impaye: 'Impayé',
  offert: 'Offert',
  rembourse: 'Remboursé',
};

/** L'ordre de la liste des natures : ce qui est entré d'abord. */
export const TOUTES_LES_NATURES: NatureDuMouvement[] = [
  'encaisse',
  'attendu',
  'impaye',
  'offert',
  'rembourse',
];

/** Une échéance telle que la base la rend au journal. */
export interface LigneDuJournal {
  echeance_id: string;
  centre_id: string;
  cliente: string;
  cliente_id: string;
  statut: string;
  date_reglement: string | null;
  date_prevue: string | null;
  moyen: MoyenDeReglement | null;
  type: string;
  rang: number;
  montant: number;
  note: string;
  programme_id: string;
  montant_cure: number;
  frais: number;
  mode_reglement: string | null;
  therapeute: string;
  nb_echeances: number;
  montant_alma: number;
}

/** Un remboursement : la seule sortie d'argent que l'application connaisse. */
export interface LigneDeRemboursement {
  avoir_id: string;
  centre_id: string;
  cliente: string;
  cliente_id: string;
  date: string;
  moyen: MoyenDeReglement | null;
  montant: number;
  motif: string;
  therapeute: string;
}

/** Un mouvement, tel que le journal le liste. Le montant est toujours positif. */
export interface Mouvement {
  /** Identité stable d'une ligne, pour la liste et pour le repli du détail. */
  cle: string;
  nature: NatureDuMouvement;
  /** La date qui situe le mouvement : celle du règlement, sinon celle prévue. */
  date: string;
  cliente: string;
  clienteId: string;
  centreId: string;
  therapeute: string;
  moyen: MoyenDeReglement | null;
  montant: number;
  /** La part qui repart à l'organisme de crédit. Zéro hors Alma. */
  frais: number;
  /** Ce que ce mouvement paie, en clair. */
  objet: string;
  /** Combien d'échéances ce mouvement rassemble. Un, sauf pour Alma. */
  echeances: number;
  programmeId: string | null;
  /** Attendu dont le jour est passé : ni réglé, ni déclaré impayé. */
  enRetard: boolean;
  /** Ce que la thérapeute a écrit sur la ligne, ou le motif du remboursement. */
  note: string;
}

const NATURE_DU_STATUT: Record<string, NatureDuMouvement> = {
  paye: 'encaisse',
  a_venir: 'attendu',
  impaye: 'impaye',
  donne: 'offert',
};

/**
 * Les mouvements d'une période, à partir de ce que rend la base.
 *
 * `aujourdhui` est passé plutôt que lu : une règle qui interroge l'horloge
 * ne se contrôle pas, et le retard d'une échéance se juge sur un jour qu'on
 * doit pouvoir choisir dans le banc d'essai.
 */
export function composerLeJournal(
  lignes: LigneDuJournal[],
  remboursements: LigneDeRemboursement[],
  aujourdhui: string,
): Mouvement[] {
  const mouvements: Mouvement[] = [];
  /* Les regroupements Alma en cours, par cure et par jour de règlement. */
  const groupes = new Map<
    string,
    { m: Mouvement; almaVu: number; almaTotal: number; fraisCure: number; rang: number; nbEcheances: number; montantCure: number }
  >();

  for (const l of lignes) {
    const nature = NATURE_DU_STATUT[l.statut];
    /* Un statut qu'on ne connaît pas ne devient pas un mouvement muet. */
    if (!nature) continue;

    const date = l.date_reglement ?? l.date_prevue;
    if (!date) continue;

    const base: Mouvement = {
      cle: l.echeance_id,
      nature,
      date,
      cliente: l.cliente,
      clienteId: l.cliente_id,
      centreId: l.centre_id,
      therapeute: l.therapeute,
      moyen: l.moyen,
      montant: l.montant,
      frais: 0,
      objet: libelleDeLEntree({
        moyen: l.moyen,
        rang: l.rang,
        nbEcheances: l.nb_echeances,
        montantCure: l.montant_cure,
        echeances: 1,
      }),
      echeances: 1,
      programmeId: l.programme_id,
      enRetard: nature === 'attendu' && date < aujourdhui,
      note: l.note,
    };

    /*
      Seules les échéances Alma RÉGLÉES se regroupent. Une échéance Alma
      qui attendrait encore garde sa ligne : c'est une anomalie, et une
      anomalie ne doit pas se cacher dans un paquet.
    */
    if (l.moyen !== 'alma' || nature !== 'encaisse') {
      mouvements.push(base);
      continue;
    }

    const cle = `${l.programme_id}|${date}`;
    const deja = groupes.get(cle);
    if (deja) {
      deja.m.montant += l.montant;
      deja.almaVu += l.montant;
      deja.m.echeances += 1;
      continue;
    }

    groupes.set(cle, {
      m: base,
      almaVu: l.montant,
      almaTotal: l.montant_alma,
      fraisCure: l.frais,
      rang: l.rang,
      nbEcheances: l.nb_echeances,
      montantCure: l.montant_cure,
    });
    mouvements.push(base);
  }

  /*
    L'arrondi n'arrive qu'ici. Arrondir chaque addition ferait dériver le
    total d'un centime par échéance : sur une cure en douze fois, le
    journal ne retomberait plus sur le ticket Z.
  */
  for (const g of groupes.values()) {
    g.m.frais = fraisImputables(g.almaVu, g.almaTotal, g.fraisCure);
    g.m.montant = arrondir(g.m.montant);
    g.m.objet = libelleDeLEntree({
      moyen: 'alma',
      rang: g.rang,
      nbEcheances: g.nbEcheances,
      montantCure: g.montantCure,
      echeances: g.m.echeances,
    });
  }

  for (const r of remboursements) {
    mouvements.push({
      cle: r.avoir_id,
      nature: 'rembourse',
      date: r.date,
      cliente: r.cliente,
      clienteId: r.cliente_id,
      centreId: r.centre_id,
      therapeute: r.therapeute,
      moyen: r.moyen,
      montant: r.montant,
      frais: 0,
      objet: 'remboursement',
      echeances: 1,
      programmeId: null,
      enRetard: false,
      note: r.motif,
    });
  }

  return mouvements;
}

/**
 * Le texte débarrassé de ses accents et de sa casse.
 *
 * On cherche « benedicte » et on trouve « Bénédicte » : personne ne tape
 * les accents dans un champ de recherche, et un nom qui ne ressort pas
 * fait croire que la cliente n'existe pas.
 */
export function sansAccents(texte: string): string {
  return texte
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

export interface CriteresDuJournal {
  /** Le nom de la cliente, même partiel, même sans accents. */
  texte: string;
  /** Vide = tous les centres. Idem pour les listes qui suivent. */
  centres: string[];
  moyens: Array<MoyenDeReglement | null>;
  natures: NatureDuMouvement[];
  therapeutes: string[];
  montantMin: number | null;
  montantMax: number | null;
}

export const SANS_CRITERE: CriteresDuJournal = {
  texte: '',
  centres: [],
  moyens: [],
  natures: [],
  therapeutes: [],
  montantMin: null,
  montantMax: null,
};

/**
 * Le tri des mouvements qui répondent aux critères.
 *
 * Une liste vide ne veut jamais dire « rien » : elle veut dire « tous ».
 * C'est ce qui permet de n'avoir aucune case à cocher au départ et de
 * voir tout de suite tout ce qui s'est passé.
 */
export function filtrerLeJournal(
  mouvements: Mouvement[],
  criteres: CriteresDuJournal,
): Mouvement[] {
  const cherche = sansAccents(criteres.texte);
  /* « benedicte copin » doit trouver « Bénédicte Copin » : chaque mot compte. */
  const mots = cherche.split(/\s+/).filter(Boolean);

  return mouvements.filter((m) => {
    if (mots.length > 0) {
      const nom = sansAccents(m.cliente);
      if (!mots.every((mot) => nom.includes(mot))) return false;
    }
    if (criteres.centres.length > 0 && !criteres.centres.includes(m.centreId)) return false;
    if (criteres.moyens.length > 0 && !criteres.moyens.includes(m.moyen)) return false;
    if (criteres.natures.length > 0 && !criteres.natures.includes(m.nature)) return false;
    if (criteres.therapeutes.length > 0 && !criteres.therapeutes.includes(m.therapeute))
      return false;
    if (criteres.montantMin !== null && m.montant < criteres.montantMin) return false;
    if (criteres.montantMax !== null && m.montant > criteres.montantMax) return false;
    return true;
  });
}

export type TriDuJournal = 'date_recent' | 'date_ancien' | 'montant_fort' | 'montant_faible' | 'cliente';

export const LIBELLES_TRI: Record<TriDuJournal, string> = {
  date_recent: 'Du plus récent',
  date_ancien: 'Du plus ancien',
  montant_fort: 'Du plus gros montant',
  montant_faible: 'Du plus petit montant',
  cliente: 'Par cliente',
};

export function trierLeJournal(mouvements: Mouvement[], tri: TriDuJournal): Mouvement[] {
  const range = [...mouvements];

  switch (tri) {
    case 'date_recent':
      return range.sort((a, b) => b.date.localeCompare(a.date) || a.cliente.localeCompare(b.cliente, 'fr'));
    case 'date_ancien':
      return range.sort((a, b) => a.date.localeCompare(b.date) || a.cliente.localeCompare(b.cliente, 'fr'));
    case 'montant_fort':
      return range.sort((a, b) => b.montant - a.montant);
    case 'montant_faible':
      return range.sort((a, b) => a.montant - b.montant);
    case 'cliente':
      return range.sort((a, b) => a.cliente.localeCompare(b.cliente, 'fr') || a.date.localeCompare(b.date));
  }
}

export interface TotauxDuJournal {
  nb: number;
  encaisse: number;
  /** Les frais du crédit, sur la part encaissée. */
  frais: number;
  rembourse: number;
  /** Ce qui reste au centre : encaissé, moins les frais, moins les remboursements. */
  net: number;
  attendu: number;
  impaye: number;
  /** Attendu dont le jour est passé, impayés compris : l'argent à aller chercher. */
  enRetard: number;
  offert: number;
}

/** Ce que pèse ce que l'on regarde — toujours sur les mouvements filtrés. */
export function totauxDuJournal(mouvements: Mouvement[]): TotauxDuJournal {
  const somme = (n: NatureDuMouvement) =>
    mouvements.filter((m) => m.nature === n).reduce((t, m) => t + m.montant, 0);

  const encaisse = arrondir(somme('encaisse'));
  const frais = arrondir(mouvements.reduce((t, m) => t + m.frais, 0));
  const rembourse = arrondir(somme('rembourse'));
  const impaye = arrondir(somme('impaye'));

  return {
    nb: mouvements.length,
    encaisse,
    frais,
    rembourse,
    net: arrondir(encaisse - frais - rembourse),
    attendu: arrondir(somme('attendu')),
    impaye,
    enRetard: arrondir(
      mouvements.filter((m) => m.enRetard).reduce((t, m) => t + m.montant, 0) + impaye,
    ),
    offert: arrondir(somme('offert')),
  };
}

export interface PoidsDuMoyen {
  moyen: MoyenDeReglement | null;
  nb: number;
  montant: number;
}

/**
 * Ce qui est entré, moyen par moyen : la ventilation qu'on emporte à la
 * banque. Elle ne compte que l'encaissé — un chèque attendu n'est pas un
 * chèque, et le mélanger fausserait le bordereau.
 */
export function parMoyenDeReglement(mouvements: Mouvement[]): PoidsDuMoyen[] {
  const par = new Map<string, PoidsDuMoyen>();

  for (const m of mouvements) {
    if (m.nature !== 'encaisse') continue;
    const cle = m.moyen ?? '';
    const deja = par.get(cle);
    if (deja) {
      deja.nb += 1;
      deja.montant += m.montant;
    } else {
      par.set(cle, { moyen: m.moyen, nb: 1, montant: m.montant });
    }
  }

  return [...par.values()]
    .map((p) => ({ ...p, montant: arrondir(p.montant) }))
    .sort((a, b) => parOrdreDesMoyens(a.moyen, b.moyen));
}

/*
  L'EXPORT.

  Point-virgule et virgule décimale : c'est ce qu'attend un tableur en
  français, et un comptable qui reçoit un fichier illisible le renvoie.
  Chaque champ est protégé — un motif de remboursement peut contenir un
  point-virgule, et il décalerait toutes les colonnes de la ligne.
*/
const COLONNES = [
  'Date',
  'Nature',
  'Centre',
  'Cliente',
  'Thérapeute',
  'Moyen',
  'Montant',
  'Frais',
  'Objet',
  'Note',
];

function protege(valeur: string): string {
  return /[";\n\r]/.test(valeur) ? `"${valeur.replace(/"/g, '""')}"` : valeur;
}

/** Un nombre comme le tableur français le lit : 1234,56 — jamais 1234.56. */
function nombreCsv(n: number): string {
  return n.toFixed(2).replace('.', ',');
}

export function enCsv(mouvements: Mouvement[], nomDuCentre: (id: string) => string): string {
  const lignes = mouvements.map((m) =>
    [
      m.date,
      LIBELLES_NATURE[m.nature] + (m.enRetard ? ' (en retard)' : ''),
      nomDuCentre(m.centreId),
      m.cliente,
      m.therapeute,
      libelleDuMoyen(m.moyen),
      nombreCsv(m.montant),
      nombreCsv(m.frais),
      m.objet,
      m.note,
    ]
      .map((v) => protege(String(v)))
      .join(';'),
  );

  return [COLONNES.join(';'), ...lignes].join('\r\n');
}

/** Le nom du fichier exporté : lisible, daté, triable dans un dossier. */
export function nomDuFichier(du: string, au: string): string {
  return `reglements-${du}-au-${au}.csv`;
}

/** Ce que vaut un mouvement, à l'écran comme dans un total. */
export function montantAffiche(m: Mouvement): string {
  return (m.nature === 'rembourse' ? '− ' : '') + formaterEuros(m.montant, 2);
}
