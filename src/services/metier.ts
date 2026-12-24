import { supabase } from '../lib/supabase';
import { messageDeLaFonction } from '../lib/erreurs';
import type { ComplementChoisi } from '../domain/complements';
import type { Bareme } from '../domain/bioportrait';
import type { BaremeAntiAge } from '../domain/antiAge';
import type { BaremeSignature } from '../domain/profilSignature';
import type {
  Bilan,
  Consentement,
  Echeance,
  Jeu,
  LigneProgramme,
  Mensuration,
  NoteCliente,
  Programme,
  ResumeContrat,
  ResumeNotes,
  Seance,
  SuiviSeances,
  TailleTenue,
  Technologie,
  VenteComplement,
} from '../types/db';
import type { GrilleTarifaire } from '../domain/tarification';
import {
  datesEcheancier,
  datesEcheancierApresAcompte,
  type SituationReglement,
} from '../domain/reglement';

// ---------------------------------------------------------------------------
// Tarifs et barème
// ---------------------------------------------------------------------------

export async function lireGrilleTarifaire(): Promise<GrilleTarifaire> {
  const { data, error } = await supabase
    .from('tarifs')
    .select('code, montant, effet_le')
    .lte('effet_le', new Date().toISOString().slice(0, 10))
    .order('effet_le', { ascending: false });

  if (error) throw error;

  // La première occurrence de chaque code est la plus récente en vigueur.
  const vus = new Map<string, number>();
  for (const t of data ?? []) {
    if (!vus.has(t.code)) vus.set(t.code, Number(t.montant));
  }

  return {
    seance: vus.get('seance') ?? 59,
    guide: vus.get('guide') ?? 29,
    tenue: vus.get('tenue') ?? 60,
    bilan: vus.get('bilan') ?? 29,
    dome: vus.get('dome') ?? 49,
    advance_lift: vus.get('advance_lift') ?? 85,
    radiofrequence: vus.get('radiofrequence') ?? 79,
    radiofrequence_decollete: vus.get('radiofrequence_decollete') ?? 139,
    bilan_signature: vus.get('bilan_signature') ?? 89,
    psio: vus.get('psio') ?? 58.5,
    hydroporation: vus.get('hydroporation') ?? 179,
    complement: vus.get('complement') ?? 37,
  };
}

export async function lireBaremeActif(): Promise<{ version: number; bareme: Bareme }> {
  const { data, error } = await supabase
    .from('bareme_empreinte')
    .select('version, contenu')
    .eq('actif', true)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error('Aucun barème actif : la migration 005 a-t-elle été exécutée ?');
  return { version: data.version, bareme: data.contenu as Bareme };
}

/**
 * Le barème d'une version donnée — celle qu'un bilan a retenue.
 *
 * Les réponses d'un bilan sont indexées sur les étapes de SON barème : relire
 * un bilan de la version 2 avec le barème 3 décalerait toutes les questions
 * d'un cran et ferait dire à la cliente ce qu'elle n'a pas dit.
 */
export async function lireBareme(version: number): Promise<Bareme> {
  const { data, error } = await supabase
    .from('bareme_empreinte')
    .select('contenu')
    .eq('version', version)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error(`Le barème version ${version} est introuvable.`);
  return data.contenu as Bareme;
}

/** Le Bio-Portrait Anti-Âge actif — le questionnaire du Grau-du-Roi. */
export async function lireBaremeAntiAgeActif(): Promise<{ version: number; bareme: BaremeAntiAge }> {
  const { data, error } = await supabase
    .from('bareme_anti_age')
    .select('version, contenu')
    .eq('actif', true)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error('Aucun barème anti-âge actif : la migration 056 a-t-elle été exécutée ?');
  return { version: data.version, bareme: data.contenu as BaremeAntiAge };
}

/** Le Profil Signature actif — le questionnaire du Crès et de Sérignan. */
export async function lireBaremeSignatureActif(): Promise<{ version: number; bareme: BaremeSignature }> {
  const { data, error } = await supabase
    .from('bareme_signature')
    .select('version, contenu')
    .eq('actif', true)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error('Aucun questionnaire Profil Signature actif : la migration 071 a-t-elle été exécutée ?');
  return { version: data.version, bareme: data.contenu as BaremeSignature };
}

export async function lireBaremeSignature(version: number): Promise<BaremeSignature> {
  const { data, error } = await supabase
    .from('bareme_signature')
    .select('contenu')
    .eq('version', version)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error(`Le questionnaire Profil Signature version ${version} est introuvable.`);
  return data.contenu as BaremeSignature;
}

export async function lireBaremeAntiAge(version: number): Promise<BaremeAntiAge> {
  const { data, error } = await supabase
    .from('bareme_anti_age')
    .select('contenu')
    .eq('version', version)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error(`Le barème anti-âge version ${version} est introuvable.`);
  return data.contenu as BaremeAntiAge;
}

// ---------------------------------------------------------------------------
// Bilans
// ---------------------------------------------------------------------------

export async function enregistrerBilan(bilan: Partial<Bilan>): Promise<Bilan> {
  const { data, error } = await supabase.from('bilans').insert(bilan).select().single();
  if (error) throw error;
  return data as Bilan;
}

export async function majBilan(id: string, patch: Partial<Bilan>): Promise<Bilan> {
  const { data, error } = await supabase
    .from('bilans')
    .update(patch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  declencherSynchro();
  return data as Bilan;
}

export async function bilansDeLaCliente(clienteId: string): Promise<Bilan[]> {
  const { data, error } = await supabase
    .from('bilans')
    .select('*')
    .eq('cliente_id', clienteId)
    .order('date_bilan', { ascending: false });
  if (error) throw error;
  return (data ?? []) as Bilan[];
}

// ---------------------------------------------------------------------------
// Programmes
// ---------------------------------------------------------------------------

export interface ProgrammeComplet {
  programme: Programme;
  lignes: LigneProgramme[];
  echeances: Echeance[];
  suivi: SuiviSeances[];
}

export async function programmesDeLaCliente(clienteId: string): Promise<ProgrammeComplet[]> {
  const { data: programmes, error } = await supabase
    .from('programmes')
    .select('*')
    .eq('cliente_id', clienteId)
    .order('numero');
  if (error) throw error;
  if (!programmes?.length) return [];

  const ids = programmes.map((p) => p.id);

  const [lignes, echeances, suivi] = await Promise.all([
    supabase.from('programme_lignes').select('*').in('programme_id', ids),
    supabase.from('echeances').select('*').in('programme_id', ids).order('rang'),
    supabase.from('suivi_seances').select('*').in('programme_id', ids),
  ]);

  return (programmes as Programme[]).map((p) => ({
    programme: p,
    lignes: ((lignes.data ?? []) as LigneProgramme[]).filter((l) => l.programme_id === p.id),
    echeances: ((echeances.data ?? []) as Echeance[])
      .filter((e) => e.programme_id === p.id)
      .sort((a, b) => (a.type === b.type ? a.rang - b.rang : a.type === 'acompte' ? -1 : 1)),
    suivi: ((suivi.data ?? []) as SuiviSeances[]).filter((s) => s.programme_id === p.id),
  }));
}

export interface NouveauProgramme {
  clienteId: string;
  bilanId: string | null;
  centreId: string;
  lignes: Array<{ technologie: Technologie; seances: number; prixUnitaire: number }>;
  electro: boolean;
  /** Le guide et la tenue sont-ils facturés sur cette cure ? */
  guide: boolean;
  tenue: boolean;
  prixGuide: number;
  prixTenue: number;
  /**
   * Le bilan facturé avec cette cure, zéro le plus souvent. Il est dans
   * `montantTotal` ; on le range aussi à part pour que la composition d'une
   * cure se reconstitue — séances + guide + tenue + boîtes + bilan doit
   * retomber sur le montant, et un écart que rien n'explique se découvre
   * six mois plus tard sans pouvoir être tranché.
   */
  prixBilan?: number;
  montantTotal: number;
  modeReglement: Programme['mode_reglement'];
  fraisFinancement: number;
  echeances: Array<{
    rang: number;
    montant: number;
    type?: 'acompte' | 'echeance' | 'bilan';
    /** Ce que l'échéancier de la fiche écrit sur la ligne déjà réglée. */
    note?: string;
  }>;
  complementRecommande: string | null;
  /**
   * Les séances offertes, soin par soin. Jamais facturées.
   *
   * Elles viennent de deux endroits qui ne tombent pas forcément sur le même
   * soin : le parrainage, que la thérapeute pose où elle veut, et les packs,
   * qui offrent sur le soin vendu. Un seul couple ne suffisait donc plus —
   * une cliente qui pose son parrainage sur la pressodynamie en prenant un
   * pack de luxothérapie aurait perdu l'un des deux.
   */
  offertes?: Array<{ technologie: Technologie; seances: number }> | null;
  /**
   * Les boîtes de compléments choisies avec la cure, comptées dans son
   * montant. Elles deviennent des ventes ordinaires, marquées « comprises
   * dans la cure » : l'onglet Compléments les voit, et le rayon se
   * décompte tout seul.
   */
  complements?: ComplementChoisi[];
}

/**
 * La taille est choisie avec la cliente au moment de la signature. Elle est
 * écrite avant l'enregistrement du contrat : c'est elle qui dit quelle tenue
 * sortir du rayon.
 */
export async function enregistrerTailleTenue(
  programmeId: string,
  taille: TailleTenue,
): Promise<void> {
  const { error } = await supabase
    .from('programmes')
    .update({ taille_tenue: taille })
    .eq('id', programmeId);
  if (error) throw error;
}

export async function creerProgramme(n: NouveauProgramme): Promise<Programme> {
  /*
    Numéro de cure : le plus haut existant, plus un — PAS le nombre de cures
    plus un. Les deux se confondent tant que les numéros se suivent, et ils
    ne se suivent pas toujours : la reprise du CRM garde les numéros
    d'Airtable (« Montant cure 3 » fait une cure 3 même sans cure 2), et une
    cure supprimée laisse un trou. Compter donnait alors un numéro déjà
    pris, la base refusait (unique cliente_id + numero), et « Nouvelle
    cure » échouait sur toute fiche reprise à trous — Arlette Cottin,
    15 septembre 2026.
  */
  const { data: derniere } = await supabase
    .from('programmes')
    .select('numero')
    .eq('cliente_id', n.clienteId)
    .order('numero', { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: programme, error } = await supabase
    .from('programmes')
    .insert({
      cliente_id: n.clienteId,
      bilan_id: n.bilanId,
      centre_id: n.centreId,
      numero: (derniere?.numero ?? 0) + 1,
      statut: 'valide',
      electro: n.electro,
      guide: n.guide,
      tenue: n.tenue,
      prix_guide: n.guide ? n.prixGuide : 0,
      prix_tenue: n.tenue ? n.prixTenue : 0,
      prix_bilan: n.prixBilan ?? 0,
      montant_total: n.montantTotal,
      mode_reglement: n.modeReglement,
      frais_financement: n.fraisFinancement,
      complement_recommande: n.complementRecommande,
      date_validation: new Date().toISOString().slice(0, 10),
    })
    .select()
    .single();

  if (error) throw error;

  /*
    Une technologie qui ne porte que des séances offertes doit exister quand
    même : sans sa ligne, les séances gagnées n'auraient nulle part où aller.
  */
  const offertes = new Map<string, number>();
  for (const o of n.offertes ?? []) {
    if (o.seances > 0) offertes.set(o.technologie, (offertes.get(o.technologie) ?? 0) + o.seances);
  }
  const lignes = n.lignes
    .filter((l) => l.seances > 0 || (offertes.get(l.technologie) ?? 0) > 0)
    .map((l) => ({
      programme_id: programme.id,
      technologie: l.technologie,
      seances_prevues: l.seances,
      seances_offertes: offertes.get(l.technologie) ?? 0,
      prix_unitaire: l.prixUnitaire,
    }));

  if (lignes.length > 0) {
    const { error: e } = await supabase.from('programme_lignes').insert(lignes);
    if (e) throw e;
  }

  /*
    Les boîtes choisies avec la cure : une vente par produit, à la date de
    la validation, rattachée à la cure et marquée comme comprise dans son
    montant. Le déclencheur du stock (015) fait sortir les boîtes du rayon
    à l'insertion — c'est le même geste que « Ajouter un complément » sur
    la fiche, écrit une seule fois.
  */
  const complements = (n.complements ?? []).filter((c) => c.quantite > 0);
  if (complements.length > 0) {
    const { error: e } = await supabase.from('ventes_complements').insert(
      complements.map((c) => ({
        cliente_id: n.clienteId,
        centre_id: n.centreId,
        programme_id: programme.id,
        date_vente: new Date().toISOString().slice(0, 10),
        produit: c.produit,
        quantite: c.quantite,
        prix_unitaire: c.prixUnitaire,
        comprise_dans_la_cure: true,
      })),
    );
    if (e) throw e;
  }

  if (n.echeances.length > 0) {
    /*
      Le bilan réglé en ligne ne consomme pas de date : il est déjà encaissé,
      il porte celle du jour et naît payé. Les dates du calendrier sont donc
      calculées pour les seules échéances qu'il restera à réclamer — sinon la
      première d'entre elles hériterait de la date du bilan et tout le
      calendrier glisserait d'un cran.
    */
    const aujourdhui = new Date().toISOString().slice(0, 10);
    const alma = n.modeReglement.startsWith('alma');
    const aReclamer = n.echeances.filter((e) => e.type !== 'bilan');

    /*
      Avec un acompte, la première échéance ne se réclame pas un mois plus
      tard : elle glisse de quinze jours seulement. Le reste du calendrier ne
      bouge pas.
    */
    const aujourdHui = new Date();
    const dates =
      aReclamer[0]?.type === 'acompte'
        ? datesEcheancierApresAcompte(aujourdHui, aReclamer.length)
        : datesEcheancier(aujourdHui, aReclamer.length);
    let rangDate = 0;

    const { error: e } = await supabase.from('echeances').insert(
      n.echeances.map((ech) => {
        // L'acompte et le bilan portent leur propre type : le contrat les
        // annonce à part, et l'échéancier de la fiche ne doit pas les
        // confondre avec une mensualité.
        const type = ech.type ?? ('echeance' as const);

        if (type === 'bilan') {
          return {
            programme_id: programme.id,
            type,
            rang: ech.rang,
            montant: ech.montant,
            date_prevue: aujourdhui,
            moyen: 'cb' as const,
            statut: 'paye' as const,
            date_reglement: aujourdhui,
            note: ech.note ?? 'Réglé en ligne à la prise de rendez-vous',
          };
        }

        /*
          CHEZ ALMA, LE CENTRE EST PAYÉ À LA SIGNATURE.

          C'est l'organisme qui avance l'argent et qui porte le risque : les
          mensualités regardent la cliente et Alma, jamais le centre. Écrites
          « à venir », elles faisaient réclamer chaque mois un argent déjà
          reçu — sur l'écran du matin, dans les relances Airtable — et
          sortaient du chiffre d'affaires encaissé, qui ne compte que le
          payé. Elles naissent donc réglées, à la date de la signature.

          On les garde quand même : le contrat annonce le calendrier à la
          cliente, et c'est bien ce qu'elle va payer.
        */
        if (alma) {
          return {
            programme_id: programme.id,
            type,
            rang: ech.rang,
            montant: ech.montant,
            date_prevue: dates[rangDate++],
            moyen: 'alma' as const,
            statut: 'paye' as const,
            date_reglement: aujourdhui,
            note: 'Avancé par Alma à la signature',
          };
        }

        /*
          TOUTES LES LIGNES ONT LES MÊMES COLONNES (Jonathan, 24 décembre 2026).

          Les trois formes ci-dessus doivent décrire exactement les mêmes
          colonnes, même pour n'y mettre que du vide. Une insertion groupée
          part en une seule requête, dont les colonnes sont la réunion de
          celles qu'on envoie : une ligne qui n'en nomme pas une s'en voit
          écrire NULL, et non la valeur par défaut de la base. Avec une cure
          réglée par chèques et un bilan déjà payé, le bilan apportait les
          colonnes « statut » et « moyen », et les chèques recevaient NULL
          dans « statut », que la base refuse. La cure ne s'enregistrait plus.
        */
        return {
          programme_id: programme.id,
          type,
          rang: ech.rang,
          montant: ech.montant,
          date_prevue: dates[rangDate++],
          moyen: null,
          statut: 'a_venir' as const,
          date_reglement: null,
          note: null,
        };
      }),
    );
    if (e) throw e;
  }

  declencherSynchro();
  return programme as Programme;
}

export async function situationsDuCentre(centreId: string | null): Promise<SituationReglement[]> {
  let requete = supabase.from('situation_reglement').select('*');
  if (centreId) requete = requete.eq('centre_id', centreId);

  const { data, error } = await requete;

  if (error) throw error;
  return (data ?? []) as SituationReglement[];
}

/**
 * Les clientes qui ont réglé un bilan sans ouvrir de cure.
 *
 * Un bilan facturé n'a pas d'échéancier : la vue des règlements ne le voit
 * pas, et la liste affichait « — » pour une cliente qui a pourtant payé
 * son bilan. Jonathan veut le lire d'un coup d'œil (15 septembre 2026). On
 * rend les identifiants des clientes ayant au moins un bilan facturé ;
 * c'est l'écran qui décide de ne l'afficher que si aucune cure ne prend
 * le dessus.
 */
/**
 * Les clientes qui ont fait un bilan dont on parle encore d'argent :
 * celui qu'elles ont **réglé**, et celui qu'on leur a **offert en
 * promotion** (079). Les deux disent « elle est venue et n'a pas pris de
 * cure », et ce sont celles-là qu'on rappelle — mais pas pour la même
 * raison, et la liste les sépare.
 *
 * Un bilan simplement `offert` n'y figure pas : il est compris dans une
 * cure signée, ou c'est un point de suivi. Dans les deux cas la colonne
 * Règlement a mieux à dire que le bilan.
 *
 * Une seule requête pour les deux : la liste des clientes en lance déjà
 * plusieurs, et deux appels pour un même filtre seraient deux de trop.
 */
/**
 * Déplace des séances restant à faire d'un soin vers un autre.
 *
 * Le montant de la cure ne bouge pas : on échange des séances, pas de
 * l'argent. La base refait tous les contrôles — ce qu'une cliente a droit de
 * recevoir ne se décide pas à l'affichage.
 */
export async function basculerLesSeances(args: {
  programmeId: string;
  de: Technologie;
  vers: Technologie;
  nombre: number;
}): Promise<void> {
  const { error } = await supabase.rpc('basculer_les_seances', {
    p_programme_id: args.programmeId,
    p_de: args.de,
    p_vers: args.vers,
    p_nombre: args.nombre,
  });
  if (error) throw error;
  declencherSynchro();
}

export async function clientesAvecBilanSansCure(
  centreId: string | null,
): Promise<{ regle: Set<string>; offert: Set<string> }> {
  let requete = supabase
    .from('bilans')
    .select('cliente_id, facturation')
    .in('facturation', ['facture', 'offert_promo']);
  if (centreId) requete = requete.eq('centre_id', centreId);
  const { data, error } = await requete;
  if (error) throw error;

  const regle = new Set<string>();
  const offert = new Set<string>();
  for (const b of data ?? []) {
    (b.facturation === 'facture' ? regle : offert).add(b.cliente_id as string);
  }
  /*
    Un bilan réglé l'emporte : une cliente peut avoir reçu un bilan en
    promotion puis en avoir réglé un autre, et « Bilan seul » est alors ce
    qu'il faut lire.
  */
  for (const id of regle) offert.delete(id);
  return { regle, offert };
}

/**
 * Redécoupe ce qui reste dû sur une cure réglée au centre.
 *
 * Le calcul vient du domaine ; la base, elle, refait ses propres
 * vérifications avant d'écrire — un écran peut se tromper, et la somme doit
 * tomber au centime.
 */
export async function reechelonnerLesEcheances(
  programmeId: string,
  echeances: Array<{ montant: number; date_prevue: string }>,
): Promise<void> {
  const { error } = await supabase.rpc('reechelonner_les_echeances', {
    p_programme_id: programmeId,
    p_montants: echeances.map((e) => e.montant),
    p_dates: echeances.map((e) => e.date_prevue),
  });
  if (error) throw error;
  declencherSynchro();
}

/**
 * Corriger à la main le montant d'une cure et de ses échéances.
 *
 * **Direction seulement**, vérifié par la base : changer un montant après
 * coup, c'est décider de ce qu'on ne réclamera plus — comme un avoir ou un
 * arrêt de cure. La commande refuse elle-même une cure arrêtée, une échéance
 * déjà réglée, et toute somme qui ne retombe pas sur le montant plus les
 * frais : l'écran prévient, la base tranche.
 */
export async function corrigerLesMontants(
  programmeId: string,
  montantTotal: number,
  echeances: Array<{ id: string; montant: number }>,
): Promise<void> {
  const { error } = await supabase.rpc('corriger_les_montants', {
    p_programme_id: programmeId,
    p_montant_total: montantTotal,
    p_echeances: echeances,
  });
  if (error) throw error;
  declencherSynchro();
}

export async function majEcheance(id: string, patch: Partial<Echeance>): Promise<void> {
  const { error } = await supabase.from('echeances').update(patch).eq('id', id);
  if (error) throw error;
  declencherSynchro();
}

// ---------------------------------------------------------------------------
// Séances et jeux
// ---------------------------------------------------------------------------

export async function lireBibliotheque(): Promise<Jeu[]> {
  const { data, error } = await supabase.from('jeux').select('*').order('code');
  if (error) throw error;
  return (data ?? []) as Jeu[];
}

export async function seancesDuProgramme(programmeId: string): Promise<Seance[]> {
  const { data, error } = await supabase
    .from('seances')
    .select('*')
    .eq('programme_id', programmeId)
    .order('date_seance', { ascending: false })
    .order('cree_le', { ascending: false });
  if (error) throw error;
  return (data ?? []) as Seance[];
}

export async function ouvrirSeance(s: {
  programmeId: string;
  clienteId: string;
  centreId: string;
  technologie: Technologie;
  jeuCode: string | null;
}): Promise<Seance> {
  const { data, error } = await supabase
    .from('seances')
    .insert({
      programme_id: s.programmeId,
      cliente_id: s.clienteId,
      centre_id: s.centreId,
      technologie: s.technologie,
      jeu_code: s.jeuCode,
    })
    .select()
    .single();
  if (error) throw error;
  return data as Seance;
}

export async function majSeance(id: string, patch: Partial<Seance>): Promise<Seance> {
  const { data, error } = await supabase
    .from('seances')
    .update(patch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data as Seance;
}

export async function supprimerSeance(id: string): Promise<void> {
  const { error } = await supabase.from('seances').delete().eq('id', id);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Mensurations et compléments
// ---------------------------------------------------------------------------

export async function mensurationsDeLaCliente(clienteId: string): Promise<Mensuration[]> {
  const { data, error } = await supabase
    .from('mensurations')
    .select('*')
    .eq('cliente_id', clienteId)
    .order('date_mesure', { ascending: false });
  if (error) throw error;
  return (data ?? []) as Mensuration[];
}

export async function ajouterMensuration(m: Partial<Mensuration>): Promise<void> {
  const { error } = await supabase.from('mensurations').insert(m);
  if (error) throw error;
}

/** Corriger un relevé : une valeur mal lue, une date fausse. La courbe se redessine. */
export async function majMensuration(id: string, m: Partial<Mensuration>): Promise<void> {
  const { error } = await supabase.from('mensurations').update(m).eq('id', id);
  if (error) throw error;
}

export async function supprimerMensuration(id: string): Promise<void> {
  const { error } = await supabase.from('mensurations').delete().eq('id', id);
  if (error) throw error;
}

export async function ventesDeLaCliente(clienteId: string): Promise<VenteComplement[]> {
  const { data, error } = await supabase
    .from('ventes_complements')
    .select('*')
    .eq('cliente_id', clienteId)
    .order('date_vente', { ascending: false });
  if (error) throw error;
  return (data ?? []) as VenteComplement[];
}

export async function ajouterVente(v: Partial<VenteComplement>): Promise<void> {
  const { error } = await supabase.from('ventes_complements').insert(v);
  if (error) throw error;
}

/**
 * Supprimer la vente rend la boîte au rayon : le mouvement de stock qu'elle
 * avait créé part avec elle.
 */
export async function supprimerVente(id: string): Promise<void> {
  const { error } = await supabase.from('ventes_complements').delete().eq('id', id);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Notes entre thérapeutes
// ---------------------------------------------------------------------------

export async function notesDeLaCliente(clienteId: string): Promise<NoteCliente[]> {
  const { data, error } = await supabase
    .from('notes_cliente')
    .select('*')
    .eq('cliente_id', clienteId)
    .order('epinglee', { ascending: false })
    .order('cree_le', { ascending: false });

  if (error) throw error;
  return (data ?? []) as NoteCliente[];
}

export async function ajouterNote(n: {
  clienteId: string;
  centreId: string;
  auteur: string;
  texte: string;
  epinglee: boolean;
}): Promise<void> {
  const { error } = await supabase.from('notes_cliente').insert({
    cliente_id: n.clienteId,
    centre_id: n.centreId,
    auteur: n.auteur,
    texte: n.texte.trim(),
    epinglee: n.epinglee,
  });
  if (error) throw error;
}

export async function epinglerNote(id: string, epinglee: boolean): Promise<void> {
  const { error } = await supabase.from('notes_cliente').update({ epinglee }).eq('id', id);
  if (error) throw error;
}

export async function supprimerNote(id: string): Promise<void> {
  const { error } = await supabase.from('notes_cliente').delete().eq('id', id);
  if (error) throw error;
}

/** Compteurs pour le bouton de la liste des clientes. */
export async function resumeNotesDuCentre(centreId: string | null): Promise<ResumeNotes[]> {
  let requete = supabase.from('notes_resume').select('*');
  if (centreId) requete = requete.eq('centre_id', centreId);

  const { data, error } = await requete;

  if (error) throw error;
  return (data ?? []) as ResumeNotes[];
}

// ---------------------------------------------------------------------------
// Contrats et consentements
// ---------------------------------------------------------------------------

export async function contratsDeLaCliente(clienteId: string): Promise<ResumeContrat[]> {
  const { data, error } = await supabase
    .from('contrats_resume')
    .select('*')
    .eq('cliente_id', clienteId)
    .order('signe_le', { ascending: false });

  if (error) throw error;
  return (data ?? []) as ResumeContrat[];
}

export async function enregistrerContrat(c: {
  clienteId: string;
  programmeId: string | null;
  centreId: string;
  nomCliente: string;
  pdfBase64: string;
  donnees: unknown;
  consentements: Array<{ serviceId: string; filename: string; pdfBase64: string }>;
}): Promise<string> {
  const { data, error } = await supabase
    .from('contrats')
    .insert({
      cliente_id: c.clienteId,
      programme_id: c.programmeId,
      centre_id: c.centreId,
      nom_cliente: c.nomCliente,
      pdf_base64: c.pdfBase64,
      donnees: c.donnees,
    })
    .select('id')
    .single();

  if (error) throw error;

  if (c.consentements.length > 0) {
    const { error: e } = await supabase.from('consentements').insert(
      c.consentements.map((x) => ({
        contrat_id: data.id,
        service_id: x.serviceId,
        nom_fichier: x.filename,
        pdf_base64: x.pdfBase64,
      })),
    );
    if (e) throw e;
  }

  /*
    Le déclencheur de la base (011) met le contrat en file vers Airtable ;
    encore faut-il que la synchro parte. Elle ne partait pas : la signature
    était le seul geste qui n'appelait pas `declencherSynchro`, et le
    contrat attendait la prochaine action dans l'application — parfois
    jusqu'au lendemain, quand quelqu'un pensait à « Envoyer au CRM »
    (Jonathan, 18 septembre 2026).
  */
  declencherSynchro();
  return data.id as string;
}

/**
 * Quand chaque contrat de la cliente est arrivé dans Airtable — `null`
 * tant qu'il est en route. Lu sur la table, la vue résumé ne le porte pas.
 */
export async function arriveeDesContratsAuCrm(clienteId: string): Promise<Map<string, string | null>> {
  const { data, error } = await supabase
    .from('contrats')
    .select('id, airtable_le')
    .eq('cliente_id', clienteId);
  if (error) throw error;
  return new Map((data ?? []).map((c) => [c.id as string, (c.airtable_le as string | null) ?? null]));
}

/** Le PDF n'est chargé qu'au moment du téléchargement. */
export async function lirePdfContrat(contratId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('contrats')
    .select('pdf_base64')
    .eq('id', contratId)
    .maybeSingle();

  if (error) throw error;
  return data?.pdf_base64 ?? null;
}

export async function consentementsDuContrat(contratId: string): Promise<Consentement[]> {
  const { data, error } = await supabase
    .from('consentements')
    .select('*')
    .eq('contrat_id', contratId)
    .order('nom_fichier');

  if (error) throw error;
  return (data ?? []) as Consentement[];
}

// ---------------------------------------------------------------------------
// Synchronisation Airtable
// ---------------------------------------------------------------------------

let minuterieSynchro: ReturnType<typeof setTimeout> | null = null;

/**
 * Demande au serveur de vider la file d'attente.
 *
 * Le parcours du bilan enchaîne trois écritures en une seconde (cliente,
 * bilan, cure). On attend donc un court instant et on ne lance qu'un seul
 * appel : la file sera de toute façon complète à ce moment-là.
 *
 * Volontairement silencieuse : l'écriture en base a déjà réussi, et la file
 * garde la trace de ce qui reste à envoyer.
 */
export function declencherSynchro(): void {
  if (minuterieSynchro) clearTimeout(minuterieSynchro);
  minuterieSynchro = setTimeout(() => {
    minuterieSynchro = null;
    supabase.functions.invoke('synchro-airtable').catch(() => undefined);
  }, 1200);
}

export interface ResultatSynchro {
  reprises: number;
  traitees: number;
  echecs: number;
  erreurs: Array<{ entite: string; message: string }>;
}

/**
 * Relance explicite, déclenchée par la thérapeute.
 *
 * Remet à zéro le compteur des tâches en échec — sans quoi celles qui ont
 * dépassé cinq tentatives resteraient écartées et le bouton n'aurait aucun
 * effet visible — puis attend le résultat pour pouvoir l'annoncer.
 */
export async function relancerSynchro(): Promise<ResultatSynchro> {
  const { data: reprises } = await supabase.rpc('reprendre_taches_airtable');

  const { data, error } = await supabase.functions.invoke('synchro-airtable', { body: {} });
  if (error) {
    throw new Error(
      (data as { error?: string })?.error ?? "La synchronisation n'a pas pu être lancée.",
    );
  }

  const r = data as Omit<ResultatSynchro, 'reprises'>;
  return {
    reprises: Number(reprises) || 0,
    traitees: r?.traitees ?? 0,
    echecs: r?.echecs ?? 0,
    erreurs: r?.erreurs ?? [],
  };
}

/**
 * Repose dans la file du CRM la fiche d'une cliente et tous ses contrats,
 * puis vide la file sans attendre.
 *
 * C'est ce que faisait « Enregistrer » dans l'onglet Coordonnées, sans le
 * dire : réenregistrer une fiche la remet en file, et la synchro qui suit
 * emporte aussi le contrat resté en route. Ici, c'est le geste qu'on
 * nomme, à l'endroit où on le cherche.
 */
export async function renvoyerAuCrm(clienteId: string): Promise<ResultatSynchro> {
  const { data: remises, error: erreurFile } = await supabase.rpc('renvoyer_au_crm', {
    p_cliente: clienteId,
  });
  if (erreurFile) throw erreurFile;

  const { data, error } = await supabase.functions.invoke('synchro-airtable', { body: {} });
  if (error) {
    throw new Error(
      (data as { error?: string })?.error ?? "L'envoi au CRM n'a pas pu être lancé.",
    );
  }

  const r = data as Omit<ResultatSynchro, 'reprises'>;
  return {
    reprises: Number(remises) || 0,
    traitees: r?.traitees ?? 0,
    echecs: r?.echecs ?? 0,
    erreurs: r?.erreurs ?? [],
  };
}

export interface EtatSynchro {
  enAttente: number;
  enErreur: number;
  dernieresErreurs: Array<{ entite: string; message: string }>;
}

/**
 * Retire de la file les tâches en échec. Utile quand l'échec est voulu : une
 * fiche supprimée à la main dans Airtable ne pourra jamais être mise à jour,
 * et la V2 réessaierait sans fin.
 *
 * Rien n'est perdu : la prochaine modification de la fiche la remet en file.
 */
export async function oublierErreursSynchro(): Promise<number> {
  const { data, error } = await supabase.rpc('oublier_taches_airtable');
  if (error) throw error;
  return (data as number) ?? 0;
}

export async function etatSynchro(): Promise<EtatSynchro> {
  const [attente, erreur, details] = await Promise.all([
    supabase.from('airtable_sync').select('*', { count: 'exact', head: true }).eq('statut', 'en_attente'),
    supabase.from('airtable_sync').select('*', { count: 'exact', head: true }).eq('statut', 'erreur'),
    supabase
      .from('airtable_sync')
      .select('entite, derniere_erreur')
      .eq('statut', 'erreur')
      .order('cree_le', { ascending: false })
      .limit(3),
  ]);

  return {
    enAttente: attente.count ?? 0,
    enErreur: erreur.count ?? 0,
    dernieresErreurs: (details.data ?? []).map((d) => ({
      entite: d.entite as string,
      message: (d.derniere_erreur as string) ?? '',
    })),
  };
}

// ---------------------------------------------------------------------------
// Parcours audio
// ---------------------------------------------------------------------------

/**
 * Crée le compte de la cliente sur l'application « Mon Parcours » et
 * déclenche son invitation par email. Le code d'accès de cette application
 * vit côté serveur, jamais dans le navigateur.
 */
export const MOT_DE_PASSE_MIN = 8;

/**
 * Crée l'accès de la cliente sur « Mon Parcours ».
 *
 * Avec un mot de passe, le compte est utilisable immédiatement : la cliente
 * repart du centre en sachant se connecter. Sans, elle reçoit une invitation
 * par email — plus fragile, le lien expire et se perd.
 */
export async function donnerAccesParcours(
  clienteId: string,
  parcours: 'A' | 'B' | 'C',
  motDePasse?: string,
): Promise<{ dejaLa: boolean; motDePasseDefini: boolean }> {
  const { data, error } = await supabase.functions.invoke('acces-parcours-audio', {
    body: { clienteId, parcours, action: 'creer', motDePasse: motDePasse || undefined },
  });

  if (error) {
    throw new Error(
      await messageDeLaFonction(error, "L'accès au parcours audio n'a pas pu être créé."),
    );
  }
  const d = data as { dejaLa?: boolean; motDePasseDefini?: boolean };
  return { dejaLa: Boolean(d?.dejaLa), motDePasseDefini: Boolean(d?.motDePasseDefini) };
}

/**
 * Le renvoi d'invitation, **plus appelé par aucun écran** (6 octobre 2026).
 *
 * Il faisait partir un email dont le lien ne valait qu'une fois, vingt-quatre
 * heures. Depuis que le compte se crée dans deux applications — le parcours
 * audio et la nutrition, le temps de la bascule —, chacune envoyait la
 * sienne : deux mails, deux liens, dont un vers une application qui n'est pas
 * encore ouverte au public. On redonne un mot de passe à la place, ce qui
 * n'envoie rien et marche tout de suite.
 *
 * La fonction reste : le jour où la bascule sera faite et où les deux
 * applications n'en feront plus qu'une, l'invitation redeviendra un chemin
 * de secours légitime.
 */
export async function renvoyerInvitationParcours(clienteId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('acces-parcours-audio', {
    body: { clienteId, action: 'renvoyer' },
  });

  if (error) {
    throw new Error(await messageDeLaFonction(error, "L'invitation n'a pas pu être renvoyée."));
  }
  return (data as { email?: string })?.email ?? '';
}

export interface CompteParcours {
  id: string;
  parcoursCode: string;
  compteActive: boolean;
  terminees: number;
  total: number;
  derniereActivite: string | null;
}

/**
 * L'adresse d'écoute d'un podcast, signée par Mon Parcours pour une heure.
 * Pour la thérapeute qui veut entendre ce que la cliente a entendu, sans
 * quitter la fiche.
 */
export async function urlEcoutePodcast(
  parcours: 'B' | 'C',
  etape: number,
): Promise<{ url: string; titre: string }> {
  const { data, error } = await supabase.functions.invoke('acces-parcours-audio', {
    body: { action: 'ecouter', parcours, etape },
  });
  if (error) {
    throw new Error(await messageDeLaFonction(error, 'Mon Parcours ne répond pas.'));
  }
  const r = data as { url?: string; titre?: string; error?: string };
  if (!r?.url) throw new Error(r?.error || 'Mon Parcours ne répond pas.');
  return { url: r.url, titre: r.titre ?? '' };
}

/**
 * Ce que la cliente fait dans son application entre deux rendez-vous.
 *
 * Lecture seule, et tolérante : une cliente sans compte, une application qui
 * ne répond pas, un secret absent — tout cela renvoie `null`, et la fiche
 * n'affiche simplement rien de plus.
 */
export interface ActiviteCliente {
  prenom: string;
  email: string;
  statut: string;
  jamaisVenue: boolean;
  derniereOuverture: string | null;
  joursDepuisOuverture: number | null;
  parcours: {
    cure: string;
    terminees: number;
    total: number;
    etapeEnCours: number;
    titreEnCours: string | null;
    tauxEnCours: number;
    derniereEcoute: string | null;
    joursDepuisEcoute: number | null;
  } | null;
  poids: {
    nombre: number;
    premier: number | null;
    dernier: number | null;
    dernierLe: string | null;
    ecart: number | null;
    joursDepuis: number | null;
  };
  objectifs: { cochees: number; total: number; joursParfaits7: number };
  repas: { planifiesCetteSemaine: number; joursPlanifies: number };
}

export async function activiteCliente(clienteId: string): Promise<ActiviteCliente | null> {
  const { data, error } = await supabase.functions.invoke('acces-parcours-audio', {
    body: { clienteId, action: 'activite' },
  });
  if (error) return null;
  return ((data as { activite?: ActiviteCliente | null })?.activite ?? null) as ActiviteCliente | null;
}

/** État du compte de la cliente côté Mon Parcours, ou null s'il n'existe pas. */
export async function etatParcours(clienteId: string): Promise<CompteParcours | null> {
  const { data, error } = await supabase.functions.invoke('acces-parcours-audio', {
    body: { clienteId, action: 'etat' },
  });
  if (error) return null;
  return ((data as { compte?: CompteParcours | null })?.compte ?? null) as CompteParcours | null;
}
