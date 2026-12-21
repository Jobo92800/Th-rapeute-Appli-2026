/*
  La prescription : ce que le bilan décide de proposer, et ce qu'il refuse.

  Deux choses s'y jouent. Le nombre de séances, donc le prix. Et les
  contre-indications, donc la sécurité de la cliente : un soin retiré pour
  raison de santé ne réapparaît par aucun chemin de calcul. Une seule porte
  l'ouvre, depuis le 30 novembre 2026 : `activerMalgreTout`, qu'il faut
  appeler en nommant le soin, et qui marque la ligne pour que l'écran le
  dise. Tout le reste doit continuer de la tenir fermée.
*/

import { readFileSync } from 'node:fs';
import { section, verifie, egal } from './harnais.mts';
import type { Bareme, Prestation } from '../src/domain/bioportrait.ts';
import { mesuresInbody } from '../src/domain/bioportrait.ts';
import {
  PALIERS_SEANCES,
  PLAFOND_CURE,
  SOCLE_ISHAPE,
  ajusterSeances,
  appliquerFormule,
  depouiller,
  minimumSeances,
  palierLePlusProche,
  prestationPrioritaire,
  activerMalgreTout,
  ligneAjoutee,
  lignesRetenues,
  palier,
  plafonnerLePrix,
  prescrire,
  prixDeLaCure,
  prestationsAjoutables,
  seancesALAjout,
} from '../src/domain/prescription.ts';

/** Le barème tel qu'il est réellement livré en base, pas une copie d'essai. */
export function baremeLivre(): Bareme {
  const sql = readFileSync('supabase/migrations/036_bioportrait_v3.sql', 'utf8');
  const debut = sql.indexOf("VALUES (3, '") + "VALUES (3, '".length;
  const fin = sql.indexOf("'::jsonb", debut);
  return JSON.parse(sql.slice(debut, fin).replaceAll("''", "'")) as Bareme;
}

const PRESTATIONS: Prestation[] = ['LUXO', 'RELAX', 'ISHAPE', 'PRESSO'];

export function controlerPrescription() {
  const bareme = baremeLivre();

  section('Le barème livré en base');

  verifie('vingt-huit questions posées à la cliente', bareme.STEPS.filter((e) => e.phase === 'client' && e.o).length === 28);
  verifie('cinq mesures InBody', bareme.STEPS.filter((e) => e.phase === 'analyse').length === 5);
  verifie('plus d’étape de coordonnées dans le questionnaire', !bareme.STEPS.some((e) => e.type === 'contact'));
  verifie('les dix axes du BioPortrait sont décrits', Object.keys(bareme.AX).length === 10);
  verifie('les quatre prestations sont nommées', Object.keys(bareme.PRESTA ?? {}).length === 4);

  for (const e of bareme.STEPS) {
    if (!e.o) continue;
    verifie(
      `« ${(e.t ?? '').slice(0, 34)}… » a des réponses`,
      e.o.length >= 2 && e.o.every((o) => typeof o[0] === 'string' && o[0].length > 0),
    );
  }

  section('Chaque palier de prescription reste atteignable');

  // Points maximum qu'une cliente peut accumuler, réponse la plus forte partout.
  const maxi: Record<string, number> = { LUXO: 0, RELAX: 0, ISHAPE: 0, PRESSO: 0 };
  for (const e of bareme.STEPS) {
    if (!e.o) continue;
    const parEtape: Record<string, number> = { LUXO: 0, RELAX: 0, ISHAPE: 0, PRESSO: 0 };
    for (const o of e.o) {
      for (const [p, v] of Object.entries(o[2] ?? {})) {
        // Sur une question à cases à cocher, les réponses s'additionnent.
        parEtape[p] = e.type === 'multi' ? parEtape[p] + (v as number) : Math.max(parEtape[p], v as number);
      }
    }
    for (const p of PRESTATIONS) maxi[p] += parEtape[p];
  }

  for (const p of PRESTATIONS) {
    const paliers = bareme.BAREME_PRESTA?.[p] ?? [];
    const dernier = paliers[paliers.length - 1];
    verifie(
      `${p} : le dernier palier (${dernier?.min} points) peut être atteint`,
      maxi[p] >= (dernier?.min ?? 0),
      `maximum atteignable ${maxi[p]}`,
    );
    verifie(
      `${p} : les paliers sont croissants`,
      paliers.every((x, i) => i === 0 || x.min > paliers[i - 1].min),
    );
  }

  section('Une cliente sans particularité');

  const neutre = depouiller(bareme, {});
  egal('aucun point', neutre.points, {
    LUXO: 0,
    RELAX: 0,
    ISHAPE: 0,
    PRESSO: 0,
    /* Le Dôme et le Psio n'ont aucun point : aucune question ne leur en donne. */
    DOME: 0,
    PSIO: 0,
  });
  egal('aucune contre-indication', neutre.contreIndications, {});

  const cureNeutre = prescrire(bareme, neutre);
  egal('la Luxothérapie est toujours proposée', cureNeutre[0]?.presta, 'LUXO');
  verifie('elle porte des séances', (cureNeutre[0]?.seances ?? 0) > 0);
  egal('elle est seule quand rien ne ressort', cureNeutre.length, 1);

  section('Les contre-indications');

  // La première question est celle des situations de santé.
  const iSante = bareme.STEPS.findIndex((e) => e.cat === 'elig' && e.type === 'multi');
  const options = bareme.STEPS[iSante].o ?? [];
  const iPacemaker = options.findIndex((o) => o[0].toLowerCase().includes('pacemaker'));
  const iCancer = options.findIndex((o) => o[0].toLowerCase().includes('cancer'));
  const iDiabete = options.findIndex((o) => o[0].toLowerCase().includes('diabète'));

  const pacemaker = depouiller(bareme, { [iSante]: [iPacemaker] });
  egal('pacemaker : l’électrostimulation est retirée', pacemaker.contreIndications.ISHAPE, 'rem');
  egal('pacemaker : la pressodynamie est retirée', pacemaker.contreIndications.PRESSO, 'rem');
  verifie('pacemaker : la luxothérapie reste possible', !pacemaker.contreIndications.LUXO);

  /*
    L'ÉVENTRATION DEMANDE UN AVIS MÉDICAL (Flora, 21 décembre 2026,
    migration 096). La 065 retirait l'I-Shape purement et simplement — une
    paroi abdominale ouverte ne se stimule pas. Flora tranche autrement :
    une éventration opérée et consolidée se stimule très bien, et c'est au
    médecin de le dire, pas au questionnaire. Le soin reste donc au
    programme, avec sa mise en garde.
  */
  const iEventration = options.findIndex((o) => o[0].toLowerCase().includes('éventration'));
  verifie('la question de santé propose l’éventration', iEventration >= 0);
  const eventration = depouiller(bareme, { [iSante]: [iEventration] });
  egal('éventration : l’électrostimulation passe sous avis médical', eventration.contreIndications.ISHAPE, 'med');
  verifie('éventration : la luxothérapie reste possible', !eventration.contreIndications.LUXO);
  verifie('éventration : la pressodynamie reste possible', !eventration.contreIndications.PRESSO);
  verifie(
    'l’I-Shape reste proposable à la main : un avis médical n’interdit pas',
    prestationsAjoutables(eventration, prescrire(bareme, eventration).filter((l) => l.presta === 'LUXO')).includes('ISHAPE'),
  );
  verifie(
    'et la mise en garde voyage avec la ligne',
    ligneAjoutee(eventration, 'ISHAPE').contreIndication === 'med',
  );

  /*
    POURQUOI UN SOIN EST ÉCARTÉ (Jonathan, 9 novembre 2026). Le devis
    affiche la réponse qui l'a fait, derrière un petit « i ». Sans elle, la
    thérapeute devait rouvrir le questionnaire devant la cliente — et en
    sortir perdait la cure en cours.
  */
  egal('l’éventration donne une raison, et une seule', eventration.raisons.ISHAPE?.length, 1);
  verifie(
    'et c’est bien la réponse cochée',
    (eventration.raisons.ISHAPE?.[0]?.reponse ?? '').toLowerCase().includes('éventration'),
  );
  verifie(
    'la question est gardée avec elle',
    (eventration.raisons.ISHAPE?.[0]?.question ?? '').length > 0,
  );
  verifie(
    'un soin non contre-indiqué n’a aucune raison',
    (eventration.raisons.LUXO ?? []).length === 0,
  );

  /*
    DEUX RÉPONSES QUI ÉCARTENT LE MÊME SOIN EN DONNENT DEUX : n'en montrer
    qu'une laisserait croire qu'il suffit de la retirer pour débloquer le
    soin.
  */
  const deuxRaisons = depouiller(bareme, { [iSante]: [iPacemaker, iCancer] });
  egal('pacemaker et cancer : deux raisons sur la presso', deuxRaisons.raisons.PRESSO?.length, 2);

  /*
    « Oui » ne veut rien dire seul : la question de la grossesse doit
    voyager avec sa réponse.
  */
  const iGrossesse = bareme.STEPS.findIndex(
    (e) => (e.t ?? '').toLowerCase().includes('enceinte'),
  );
  const grossesse = depouiller(bareme, { [iGrossesse]: [0] });
  verifie(
    'la grossesse retire les quatre soins',
    grossesse.contreIndications.LUXO === 'rem' &&
      grossesse.contreIndications.RELAX === 'rem' &&
      grossesse.contreIndications.ISHAPE === 'rem' &&
      grossesse.contreIndications.PRESSO === 'rem',
  );
  /*
    LA RELAXATION AUSSI (Flora, 21 décembre 2026). Elle ne l'était pas, et
    c'était un oubli : la luxothérapie de relaxation est la même lumière
    pulsée que la luxothérapie perte de poids. Une cliente enceinte pouvait
    se voir proposer en relaxation exactement ce que sa grossesse
    interdisait.
  */
  verifie(
    'et sa question est rappelée, puisque la réponse est « Oui »',
    (grossesse.raisons.LUXO?.[0]?.question ?? '').toLowerCase().includes('enceinte'),
  );

  /*
    Un avis médical se justifie aussi : la thérapeute doit pouvoir dire
    pourquoi elle demande un accord au médecin.
  */
  const sousAvis = depouiller(bareme, { [iSante]: [iDiabete] });
  egal('le diabète met la presso sous avis médical', sousAvis.contreIndications.PRESSO, 'med');
  verifie(
    'et la raison est là aussi',
    (sousAvis.raisons.PRESSO?.[0]?.reponse ?? '').toLowerCase().includes('diabète'),
  );
  egal('« Aucune » reste la dernière réponse', options[options.length - 1][0], 'Aucune de ces situations');

  const diabete = depouiller(bareme, { [iSante]: [iDiabete] });
  egal('diabète : avis médical, pas un retrait', diabete.contreIndications.ISHAPE, 'med');

  // Une contre-indication franche ne doit jamais être écrasée par un avis médical.
  const deuxCoches = depouiller(bareme, { [iSante]: [iDiabete, iPacemaker] });
  egal(
    'un retrait l’emporte sur un avis médical, quel que soit l’ordre',
    deuxCoches.contreIndications.ISHAPE,
    'rem',
  );

  const cancer = depouiller(bareme, { [iSante]: [iCancer] });
  egal('cancer actif : tout est retiré, relaxation comprise',
    [cancer.contreIndications.LUXO, cancer.contreIndications.RELAX,
     cancer.contreIndications.ISHAPE, cancer.contreIndications.PRESSO],
    ['rem', 'rem', 'rem', 'rem']);

  /* L'épilepsie aussi : c'est la même lumière pulsée des deux côtés. */
  const iEpilepsie = options.findIndex((o) => o[0].toLowerCase().includes('épilepsie'));
  const epilepsie = depouiller(bareme, { [iSante]: [iEpilepsie] });
  egal('épilepsie : la relaxation est retirée elle aussi', epilepsie.contreIndications.RELAX, 'rem');
  verifie('mais la pressodynamie reste possible', !epilepsie.contreIndications.PRESSO);

  const cureCancer = prescrire(bareme, cancer);
  egal('les soins retirés restent affichés, pour être expliqués', cureCancer.length >= 1, true);
  egal('mais aucun n’est retenu pour la facturation', lignesRetenues(cureCancer).length, 0);

  section('Les formules et leurs planchers');

  const forte = prescrire(bareme, {
    points: { LUXO: 14, RELAX: 15, ISHAPE: 14, PRESSO: 6 },
    contreIndications: {},
    engagement: 'MID',
    scoreInbody: null,
  });

  verifie('les quatre soins ressortent quand tout est au maximum', forte.length === 4);

  const integrale = appliquerFormule(forte, 'integrale');
  verifie(
    'la formule intégrale ne change rien à la prescription',
    integrale.every((l, i) => l.seances === forte[i].seances),
  );

  /*
    ÉQUILIBRE. La cible est −40 %, mais un nombre de séances ne se divise
    pas : on retombe sur un palier réel, et jamais sous le minimum.
  */
  const equilibre = appliquerFormule(forte, 'equilibre');

  verifie(
    'Équilibre garde toutes les prestations de l’Intégrale',
    lignesRetenues(equilibre).length === lignesRetenues(forte).length,
  );
  verifie(
    'aucune séance hors des paliers autorisés',
    equilibre.every((l) => l.seances === 0 || PALIERS_SEANCES[l.presta].includes(l.seances)),
  );
  verifie(
    'aucune prestation sous son minimum',
    lignesRetenues(equilibre).every((l) => l.seances >= minimumSeances(l.presta)),
  );
  verifie(
    'et jamais plus de séances qu’à l’Intégrale',
    equilibre.every((l, i) => l.seances <= forte[i].seances),
  );

  /*
    La table de correspondance de la spécification, reprise telle quelle.
    Elle a été écrite à la main : si le calcul s'en écarte, c'est l'un des
    deux qui a tort, et il faut le savoir avant une cliente.

    LA LUXOTHÉRAPIE NE BOUGE PAS (Flora, 21 décembre 2026) : Équilibre
    propose la même perte de poids avec moins d'accompagnement autour, et
    non une perte de poids au rabais.
  */
  section('Équilibre : la table de correspondance de la spécification');

  const dose = (presta: Prestation, seances: number) =>
    appliquerFormule(
      [{ presta, niveau: 'prop' as const, seances, contreIndication: null }],
      'equilibre',
    )[0].seances;

  const TABLE: Array<[Prestation, number, number]> = [
    ['LUXO', 20, 20], ['LUXO', 15, 15], ['LUXO', 12, 12],
    ['ISHAPE', 20, 12], ['ISHAPE', 15, 6], ['ISHAPE', 12, 6], ['ISHAPE', 6, 6],
    ['PRESSO', 15, 6], ['PRESSO', 12, 6], ['PRESSO', 6, 6],
    ['RELAX', 12, 6], ['RELAX', 6, 6],
  ];

  for (const [presta, depart, attendu] of TABLE) {
    egal(`${presta} ${depart} → ${attendu}`, dose(presta, depart), attendu);
  }

  /* Le repli, pour une durée que la table ne connaît pas : une reprise, une vieille ligne. */
  egal('une durée hors table retombe sur un palier', dose('ISHAPE', 14), 6);
  egal('à égalité de distance, le palier le plus bas l’emporte', palierLePlusProche('ISHAPE', 9), 6);

  section('Découverte : une seule prestation, la prioritaire');

  const decouverte = appliquerFormule(forte, 'decouverte');
  const gardees = lignesRetenues(decouverte);

  egal('une seule prestation reste', gardees.length, 1);
  egal('et c’est la luxothérapie perte de poids', gardees[0].presta, 'LUXO');
  egal(
    'gardée à son nombre de séances Intégrale',
    gardees[0].seances,
    forte.find((l) => l.presta === 'LUXO')!.seances,
  );

  /* À égalité de niveau, la luxothérapie passe devant. */
  const exAequo = [
    { presta: 'PRESSO' as Prestation, niveau: 'fort' as const, seances: 12, contreIndication: null },
    { presta: 'LUXO' as Prestation, niveau: 'fort' as const, seances: 15, contreIndication: null },
    { presta: 'ISHAPE' as Prestation, niveau: 'fort' as const, seances: 12, contreIndication: null },
  ];
  egal('à égalité, la luxothérapie l’emporte', prestationPrioritaire(exAequo)!.presta, 'LUXO');

  /*
    LA LUXOTHÉRAPIE PASSE DEVANT TOUT, même une prestation jugée
    indispensable : Découverte sans perte de poids n'est pas une cure de
    perte de poids. Avant le 21 décembre 2026, le niveau l'emportait, et
    une cliente sédentaire se voyait proposer une Découverte composée de
    douze séances d'électrostimulation.
  */
  const presoIndispensable = [
    { presta: 'LUXO' as Prestation, niveau: 'prop' as const, seances: 12, contreIndication: null },
    { presta: 'PRESSO' as Prestation, niveau: 'oblig' as const, seances: 12, contreIndication: null },
  ];
  egal(
    'même un soin indispensable ne lui passe pas devant',
    prestationPrioritaire(presoIndispensable)!.presta,
    'LUXO',
  );

  /* Sans luxothérapie, le niveau le plus haut reprend la main. */
  const sansLaLuxo = [
    { presta: 'RELAX' as Prestation, niveau: 'prop' as const, seances: 6, contreIndication: null },
    { presta: 'PRESSO' as Prestation, niveau: 'oblig' as const, seances: 12, contreIndication: null },
  ];
  egal(
    'sans elle, le niveau le plus haut l’emporte',
    prestationPrioritaire(sansLaLuxo)!.presta,
    'PRESSO',
  );

  /* Un soin écarté pour raison de santé ne peut pas devenir la vitrine. */
  const luxoInterdite = [
    { presta: 'LUXO' as Prestation, niveau: 'oblig' as const, seances: 20, contreIndication: 'rem' as const },
    { presta: 'ISHAPE' as Prestation, niveau: 'prop' as const, seances: 6, contreIndication: null },
  ];
  egal(
    'un soin contre-indiqué n’est jamais la prestation retenue',
    prestationPrioritaire(luxoInterdite)!.presta,
    'ISHAPE',
  );

  section('Découverte quand le bilan n’a prescrit qu’une prestation');

  /*
    Choisir n'a plus de sens : Découverte serait l'Intégrale sous un autre
    nom, et l'échelle des trois prix cesserait de descendre. Elle tombe donc
    au minimum de la prestation.
  */
  const seuleLuxo = [
    { presta: 'LUXO' as Prestation, niveau: 'oblig' as const, seances: 20, contreIndication: null },
  ];
  egal(
    'elle descend au palier minimum',
    appliquerFormule(seuleLuxo, 'decouverte')[0].seances,
    12,
  );
  egal(
    'là où Équilibre garde la luxothérapie entière',
    appliquerFormule(seuleLuxo, 'equilibre')[0].seances,
    20,
  );

  /*
    QUAND LA VITRINE N'EST PAS LA LUXOTHÉRAPIE, elle prend sa dose
    Équilibre et non sa dose Intégrale : sans ça, Découverte pourrait
    sortir plus chère qu'Équilibre, et l'échelle des trois prix remonterait
    au milieu.
  */
  const sansLuxo = [
    { presta: 'LUXO' as Prestation, niveau: 'prop' as const, seances: 12, contreIndication: 'rem' as const },
    { presta: 'ISHAPE' as Prestation, niveau: 'oblig' as const, seances: 20, contreIndication: null },
    { presta: 'PRESSO' as Prestation, niveau: 'prop' as const, seances: 6, contreIndication: null },
  ];
  const vitrineIshape = appliquerFormule(sansLuxo, 'decouverte');
  egal('la prestation retenue est l’I-Shape', lignesRetenues(vitrineIshape)[0]?.presta, 'ISHAPE');
  egal('et elle prend sa dose Équilibre', lignesRetenues(vitrineIshape)[0]?.seances, 12);

  const TARIFS = { seance: 59, guide: 29, tenue: 60 };
  verifie(
    'Découverte ne coûte jamais plus qu’Équilibre',
    prixDeLaCure(vitrineIshape, TARIFS) <= prixDeLaCure(appliquerFormule(sansLuxo, 'equilibre'), TARIFS),
  );

  /*
    Le libellé de la question du transit.

    Il a été élargi (051) parce qu'une cliente sujette à la diarrhée ne se
    reconnaissait dans aucune réponse et cochait « Réguliers » — ce qui
    effaçait un terrain digestif. La 074 a ajouté « Irrégulier » pour la
    même raison. Ce contrôle tient les deux bouts : les réponses affichées,
    et le fait que les points montent sans jamais redescendre.

    LES RÉPONSES SE CHERCHENT PAR LEUR LIBELLÉ, jamais par leur rang : une
    réponse insérée au milieu décalerait toutes les suivantes, et le
    contrôle se mettrait à parler d'autre chose sans rien dire.
  */
  section('La question du transit couvre les deux sens du désordre');

  const transit = bareme.STEPS.find((e) => e.t === 'Votre digestion / transit :');
  verifie('la question du transit est bien au questionnaire', Boolean(transit));

  const reponsesTransit = (transit?.o ?? []).map((o) => String(o[0]));
  egal(
    'elle va du plus léger au plus marqué',
    reponsesTransit.join(' · '),
    'Réguliers · Irrégulier · Ballonnements fréquents · Constipation / Diarrhée / Ventre gonflé',
  );

  const pointsTransit = (libelle: string) =>
    (transit?.o ?? []).find((o) => o[0] === libelle);

  egal(
    'le terrain digestif monte d’un cran à chaque réponse',
    reponsesTransit.map((l) => pointsTransit(l)?.[1]?.T5 ?? 0).join('·'),
    '0·1·2·3',
  );
  egal(
    'la pressodynamie suit, sans redescendre',
    reponsesTransit.map((l) => pointsTransit(l)?.[2]?.PRESSO ?? 0).join('·'),
    '0·1·1·2',
  );

  /*
    ==========================================================================
    LES TROIS RÈGLES DE COMPOSITION (spécification de Flora, décembre 2026)
    ==========================================================================

    Le barème dit, soin par soin, combien de séances méritent les réponses.
    Il ne dit rien de la cure dans son ensemble : rien ne l'empêchait de
    proposer vingt I-Shape sur douze luxo, ni un devis à 3 700 €, ni
    d'oublier l'électrostimulation chez une cliente qui perd déjà du
    muscle. Ces trois règles-là portent sur la cure entière.
  */

  /** Un dépouillement d'essai, pour ne pas réécrire six champs à chaque fois. */
  const essai = (points: Record<string, number>, reste: Record<string, unknown> = {}) => ({
    points: { LUXO: 0, RELAX: 0, ISHAPE: 0, PRESSO: 0, DOME: 0, PSIO: 0, ...points },
    contreIndications: {},
    raisons: {},
    engagement: 'MID' as const,
    socleIshape: false,
    scoreInbody: null,
    ...reste,
  });

  section('Le socle d’I-Shape : douze séances que deux réponses imposent');

  const iSport = bareme.STEPS.findIndex((e) => (e.t ?? '').startsWith('Avez-vous une activité physique'));
  const iJamais = (bareme.STEPS[iSport]?.o ?? []).findIndex((o) => o[0] === 'Jamais');
  const iMuscle = bareme.STEPS.findIndex((e) => e.t === 'Masse musculaire');
  const iTresFaible = (bareme.STEPS[iMuscle]?.o ?? []).findIndex((o) => o[0].startsWith('Très faible'));

  verifie('la question de l’activité physique est au questionnaire', iSport >= 0 && iJamais >= 0);
  verifie('la masse musculaire est relevée à l’InBody', iMuscle >= 0 && iTresFaible >= 0);

  const sedentaire = depouiller(bareme, { [iSport]: [iJamais] });
  verifie('« Jamais » de sport pose le socle', sedentaire.socleIshape);
  verifie('une cliente ordinaire ne l’a pas', !neutre.socleIshape);
  verifie(
    'une masse musculaire très faible le pose aussi',
    depouiller(bareme, { [iMuscle]: [iTresFaible] }).socleIshape,
  );
  verifie(
    'une activité régulière ne le pose pas',
    !depouiller(bareme, { [iSport]: [0] }).socleIshape,
  );

  const cureSedentaire = prescrire(bareme, sedentaire);
  const ishapeSocle = cureSedentaire.find((l) => l.presta === 'ISHAPE');
  egal('l’I-Shape entre au programme', ishapeSocle?.seances, SOCLE_ISHAPE);
  verifie('et elle n’est pas présentée comme une simple option', ishapeSocle?.niveau !== 'prop');
  verifie(
    'sans le socle, les mêmes points n’en donneraient que six',
    palier(bareme, 'ISHAPE', sedentaire.points.ISHAPE).s === 6,
  );

  /*
    LE SOCLE NE PASSE PAS DEVANT LA SANTÉ. C'est la seule chose qui compte
    vraiment ici : une règle de composition ne doit jamais remettre au
    programme un soin qu'une réponse de santé a retiré.
  */
  const sedentaireEnceinte = depouiller(bareme, { [iSport]: [iJamais], [iGrossesse]: [0] });
  const cureInterdite = prescrire(bareme, sedentaireEnceinte);
  egal(
    'enceinte, l’I-Shape reste au palier du barème, sans socle',
    cureInterdite.find((l) => l.presta === 'ISHAPE')?.seances,
    6,
  );
  egal(
    'et elle reste barrée',
    cureInterdite.find((l) => l.presta === 'ISHAPE')?.contreIndication,
    'rem',
  );
  verifie(
    'donc elle n’entre pas dans la cure facturée',
    !lignesRetenues(cureInterdite).some((l) => l.presta === 'ISHAPE'),
  );

  /* Un soin sous avis médical, lui, n'est pas écarté : le socle s'y applique. */
  const sedentaireEventree = depouiller(bareme, { [iSport]: [iJamais], [iSante]: [iEventration] });
  egal(
    'sous avis médical, le socle s’applique quand même',
    prescrire(bareme, sedentaireEventree).find((l) => l.presta === 'ISHAPE')?.seances,
    SOCLE_ISHAPE,
  );

  section('Aucune complémentaire au-dessus de la luxothérapie');

  /*
    Les points de chaque soin se comptent séparément, et rien ne les
    reliait : une cliente très marquée sur l'I-Shape et peu sur la
    luxothérapie se voyait proposer vingt séances d'électrostimulation
    pour douze de perte de poids. Ce n'est plus une cure de perte de poids.
  */
  const desequilibree = prescrire(bareme, essai({ ISHAPE: 14 }));
  egal('la luxothérapie est à son plancher', desequilibree.find((l) => l.presta === 'LUXO')?.seances, 12);
  egal('l’I-Shape est ramenée au même nombre', desequilibree.find((l) => l.presta === 'ISHAPE')?.seances, 12);
  verifie(
    'et c’est un nombre de séances qui existe',
    PALIERS_SEANCES.ISHAPE.includes(desequilibree.find((l) => l.presta === 'ISHAPE')!.seances),
  );

  const presoForte = prescrire(bareme, essai({ PRESSO: 6 }));
  egal('la pressodynamie est rabotée de la même façon', presoForte.find((l) => l.presta === 'PRESSO')?.seances, 12);

  /* Quand la luxothérapie est écartée, il n'y a plus de référence à respecter. */
  const sansReference = prescrire(bareme, essai({ ISHAPE: 14 }, { contreIndications: { LUXO: 'rem' } }));
  egal(
    'luxothérapie écartée, l’I-Shape garde ses vingt séances',
    sansReference.find((l) => l.presta === 'ISHAPE')?.seances,
    20,
  );

  section('Une cure ne dépasse pas 3 200 €');

  const TARIFS_CURE = { seance: 59, guide: 29, tenue: 60 };
  const maximale = essai({ LUXO: 14, RELAX: 15, ISHAPE: 14, PRESSO: 6 });

  const sansPlafond = prescrire(bareme, maximale);
  verifie(
    'sans tarifs, la prescription sort telle que le barème la calcule',
    prixDeLaCure(sansPlafond, TARIFS_CURE) > PLAFOND_CURE,
  );

  const plafonnee = prescrire(bareme, maximale, TARIFS_CURE);
  egal('la cure la plus lourde possible coûte 3 157 €', prixDeLaCure(plafonnee, TARIFS_CURE), 3157);
  verifie('le plafond est tenu', prixDeLaCure(plafonnee, TARIFS_CURE) <= PLAFOND_CURE);

  const seancesDe = (lignes: ReturnType<typeof prescrire>, presta: Prestation) =>
    lignes.find((l) => l.presta === presta)?.seances ?? 0;

  egal('la luxothérapie n’a pas été touchée', seancesDe(plafonnee, 'LUXO'), 20);
  egal('l’I-Shape non plus : elle tient le muscle', seancesDe(plafonnee, 'ISHAPE'), 20);
  egal('la relaxation a cédé la première, jusqu’à sortir', seancesDe(plafonnee, 'RELAX'), 0);
  egal('la pressodynamie est descendue d’un cran', seancesDe(plafonnee, 'PRESSO'), 12);

  verifie(
    'tout ce qui reste tient sur des paliers réels',
    lignesRetenues(plafonnee).every((l) => PALIERS_SEANCES[l.presta].includes(l.seances)),
  );

  /*
    Le cas qui pourrait faire tourner la boucle sans fin : une luxothérapie
    seule, au-dessus du plafond. Il n'y a plus rien à alléger, et on ne
    rabote pas la luxothérapie — la fonction doit rendre la main.
  */
  const luxoTresLongue = [
    { presta: 'LUXO' as Prestation, niveau: 'oblig' as const, seances: 60, contreIndication: null },
  ];
  egal(
    'une luxothérapie seule n’est jamais rabotée, même au-dessus du plafond',
    plafonnerLePrix(luxoTresLongue, TARIFS_CURE)[0].seances,
    60,
  );

  section('Les invariants, sur toutes les combinaisons de points');

  /*
    Les contrôles ci-dessus prennent des cas choisis. Celui-ci passe sur
    toutes les combinaisons de points possibles — c'est le seul moyen de
    savoir qu'aucune ne sort une cure impossible.
  */
  let cas = 0;
  let horsPaliers = 0;
  let auDessusDeLaLuxo = 0;
  let tropCher = 0;
  let luxoManquante = 0;
  let echelleCassee = 0;

  for (let pLuxo = 0; pLuxo <= 14; pLuxo++) {
    for (let pRelax = 0; pRelax <= 15; pRelax += 3) {
      for (let pIshape = 0; pIshape <= 14; pIshape += 2) {
        for (let pPresso = 0; pPresso <= 6; pPresso++) {
          for (const socle of [false, true]) {
            cas++;
            const cure = prescrire(
              bareme,
              essai(
                { LUXO: pLuxo, RELAX: pRelax, ISHAPE: pIshape, PRESSO: pPresso },
                { socleIshape: socle },
              ),
              TARIFS_CURE,
            );
            const retenues = lignesRetenues(cure);
            const luxo = retenues.find((l) => l.presta === 'LUXO');

            if (!luxo || luxo.seances < 12) luxoManquante++;
            if (retenues.some((l) => !PALIERS_SEANCES[l.presta].includes(l.seances))) horsPaliers++;
            if (luxo && retenues.some((l) => l.seances > luxo.seances)) auDessusDeLaLuxo++;
            if (prixDeLaCure(cure, TARIFS_CURE) > PLAFOND_CURE) tropCher++;

            const prixIntegrale = prixDeLaCure(appliquerFormule(cure, 'integrale'), TARIFS_CURE);
            const prixEquilibre = prixDeLaCure(appliquerFormule(cure, 'equilibre'), TARIFS_CURE);
            const prixDecouverte = prixDeLaCure(appliquerFormule(cure, 'decouverte'), TARIFS_CURE);
            if (!(prixDecouverte <= prixEquilibre && prixEquilibre <= prixIntegrale)) echelleCassee++;
          }
        }
      }
    }
  }

  verifie(`${cas} combinaisons de points passées en revue`, cas > 3000);
  egal('la luxothérapie est toujours là, jamais sous douze séances', luxoManquante, 0);
  egal('aucune séance hors des paliers autorisés', horsPaliers, 0);
  egal('aucune complémentaire au-dessus de la luxothérapie', auDessusDeLaLuxo, 0);
  egal('aucune cure au-dessus de 3 200 €', tropCher, 0);
  egal('Découverte ≤ Équilibre ≤ Intégrale, partout', echelleCassee, 0);

  section('Les paliers, un par un');

  for (const p of PRESTATIONS) {
    for (const seuil of bareme.BAREME_PRESTA?.[p] ?? []) {
      const trouve = palier(bareme, p, seuil.min);
      egal(`${p} à ${seuil.min} points → ${seuil.s} séances`, trouve.s, seuil.s);
    }
  }

  section('Ajouter un soin que le bilan n’a pas proposé');

  /*
    Le barème ne voit que les réponses. Une cliente peut dire en s'asseyant
    quelque chose qu'aucune question n'a posé, et la thérapeute doit pouvoir
    ajouter le soin. Ce qui suit vérifie surtout la seule chose qui reste
    interdite.
  */
  const rien = depouiller(bareme, {});
  const cureVide = prescrire(bareme, rien).filter((l) => l.presta === 'LUXO');

  verifie(
    'les soins absents de la cure sont proposés à l’ajout',
    ['RELAX', 'ISHAPE', 'PRESSO'].every((p) =>
      prestationsAjoutables(rien, cureVide).includes(p as never),
    ),
  );
  verifie(
    'un soin déjà présent ne se propose pas deux fois',
    !prestationsAjoutables(rien, cureVide).includes('LUXO' as never),
  );

  /*
    LA RÈGLE QUI PROTÈGE. Un soin retiré par une réponse de santé n'est pas
    « non proposé », il est contre-indiqué : aucune conversation au comptoir
    ne doit pouvoir le remettre. Si ce contrôle tombe, une cliente
    épileptique peut se voir vendre de la luxothérapie.
  */
  const interdits = depouiller(bareme, {});
  interdits.contreIndications.ISHAPE = 'rem';
  verifie(
    'un soin contre-indiqué ne s’ajoute jamais',
    !prestationsAjoutables(interdits, cureVide).includes('ISHAPE' as never),
  );

  /*
    LA PORTE, ET SA CLÉ (Jonathan, 30 novembre 2026).

    La thérapeute doit pouvoir activer un soin écarté : la réponse peut être
    fausse, ou levée par un avis médical apporté au comptoir. Ce qui se
    contrôle ici, c'est que la porte ne s'ouvre que sur un nom, qu'elle ne
    s'ouvre pas toute seule, et que la ligne activée se dénonce.
  */
  section('Un soin écarté peut être activé, mais seulement à la main');

  const barrees = [
    { presta: 'LUXO' as Prestation, niveau: 'fort' as const, seances: 15, contreIndication: null },
    { presta: 'ISHAPE' as Prestation, niveau: 'fort' as const, seances: 12, contreIndication: 'rem' as const },
    { presta: 'PRESSO' as Prestation, niveau: 'prop' as const, seances: 6, contreIndication: 'med' as const },
  ];

  egal(
    'sans rien demander, rien ne bouge',
    activerMalgreTout(barrees, []),
    barrees,
  );

  const activee = activerMalgreTout(barrees, ['ISHAPE']);

  egal('le soin nommé perd sa contre-indication', activee[1].contreIndication, null);
  verifie('et il porte la marque du geste', activee[1].forcee === true);
  egal('il garde le nombre de séances du barème', activee[1].seances, 12);
  verifie(
    'il entre alors dans la cure facturée',
    lignesRetenues(activee).some((l) => l.presta === 'ISHAPE'),
  );
  verifie(
    'les autres lignes ne sont pas touchées',
    activee[0].forcee === undefined && activee[2].contreIndication === 'med',
  );
  verifie(
    'un soin sous avis médical n’est pas concerné : il n’était pas écarté',
    activerMalgreTout(barrees, ['PRESSO'])[2].forcee === undefined,
  );

  /*
    Un soin que le barème laissait à zéro ne doit pas être activé à zéro
    séance : il repartirait au programme sans rien y faire, et la ligne
    afficherait « 0 séances » à la cliente.
  */
  const aZero = [
    { presta: 'PRESSO' as Prestation, niveau: 'prop' as const, seances: 0, contreIndication: 'rem' as const },
  ];
  egal(
    'activé depuis zéro, il repart à son premier palier',
    activerMalgreTout(aZero, ['PRESSO'])[0].seances,
    minimumSeances('PRESSO'),
  );

  /*
    La porte reste fermée partout ailleurs : la liste des soins ajoutables
    ignore toujours un soin contre-indiqué, et Découverte ne le choisit
    jamais comme vitrine tant qu'il n'a pas été activé.
  */
  verifie(
    'activer un soin ne déverrouille pas la liste des ajoutables',
    !prestationsAjoutables(interdits, cureVide).includes('ISHAPE' as never),
  );
  verifie(
    'une fois activé, Découverte peut le retenir comme les autres',
    prestationPrioritaire(activerMalgreTout(
      [{ presta: 'ISHAPE' as Prestation, niveau: 'oblig' as const, seances: 12, contreIndication: 'rem' as const }],
      ['ISHAPE'],
    ))?.presta === 'ISHAPE',
  );
  verifie(
    'tant qu’il ne l’est pas, elle ne le retient pas',
    prestationPrioritaire([
      { presta: 'ISHAPE' as Prestation, niveau: 'oblig' as const, seances: 12, contreIndication: 'rem' as const },
    ]) === null,
  );

  /* Un avis médical n'interdit pas : il accompagne. */
  const surveille = depouiller(bareme, {});
  surveille.contreIndications.PRESSO = 'med';
  verifie(
    'un soin sous avis médical reste ajoutable',
    prestationsAjoutables(surveille, cureVide).includes('PRESSO' as never),
  );
  egal(
    'et il garde sa mise en garde une fois ajouté',
    ligneAjoutee(surveille, 'PRESSO').contreIndication,
    'med',
  );

  section('Ce qu’on met dans un soin ajouté');

  egal('la luxothérapie démarre à son plancher', seancesALAjout('LUXO'), 12);
  egal('l’I-Shape au sien', seancesALAjout('ISHAPE'), 6);
  egal('la relaxation au sien', seancesALAjout('RELAX'), 6);
  verifie('la ligne se dit ajoutée', ligneAjoutee(rien, 'RELAX').ajoute === true);

  /*
    Les mesures InBody, nommées par le barème.

    Une liste de sept intitulés vivait dans le code, héritée d'un
    questionnaire qui posait sept questions d'analyse. La version 3 n'en pose
    que cinq : « Rétention d'eau » s'affichait sous le nom « Localisation »
    et le « Score InBody » sous celui de « Rétention » — sur la fiche, et
    dans le récapitulatif envoyé à la cliente. Ce contrôle refuse que les
    libellés se remettent à diverger du questionnaire.
  */
  section('Les mesures InBody portent leur vrai nom');

  const etapesAnalyse = bareme.STEPS.map((e, i) => ({ e, i })).filter(({ e }) => e.phase === 'analyse');
  const toutesRepondues = Object.fromEntries(etapesAnalyse.map(({ i }) => [String(i), [0]]));
  const releve = mesuresInbody(bareme, toutesRepondues as never);

  egal('les cinq mesures ressortent', releve.length, 5);

  for (const [rang, { e }] of etapesAnalyse.entries()) {
    egal(
      `la mesure ${rang + 1} s'appelle comme dans le questionnaire`,
      releve[rang].libelle,
      e.t ?? '',
    );
  }

  verifie(
    'aucune mesure ne sort sans nom',
    releve.every((m) => m.libelle.trim().length > 0),
  );

  /*
    LE DÔME, AU GRAU-DU-ROI SEULEMENT.

    Jamais prescrit par le bilan — aucune question ne lui donne de points —,
    il s'ajoute à la main sous « Modifier », là où il se tient. Ailleurs,
    il n'apparaît même pas parmi les soins ajoutables.
  */
  section('Le Dôme ne vient que par la main, et qu’au Grau-du-Roi');

  const chargeeDome = prescrire(bareme, neutre);
  verifie('un bilan ne prescrit jamais le Dôme', !chargeeDome.some((l) => l.presta === 'DOME'));
  verifie('sans le Dôme, la liste des soins ajoutables l’ignore', !prestationsAjoutables(neutre, chargeeDome).includes('DOME'));
  verifie('avec, il s’y trouve', prestationsAjoutables(neutre, chargeeDome, true).includes('DOME'));
  egal('ajouté, il démarre à son premier palier, marqué « Ajouté »', ligneAjoutee(neutre, 'DOME'), {
    presta: 'DOME', niveau: 'prop', seances: 6, contreIndication: null, ajoute: true,
  });

  /*
    LES PETITS « − » S'ARRÊTENT AU MINIMUM.

    Douze luxo, six I-Shape, six presso : en dessous, le soin ne produit
    plus rien. Le bouton descendait jusqu'à zéro, ce qui retirait le soin
    sans le dire (Jonathan, 14 septembre 2026). Le plancher de la
    luxothérapie est passé de dix à douze avec les paliers de Flora
    (21 décembre 2026) : douze est désormais la plus courte cure qui
    existe.
  */
  section('Le « − » du programme sur mesure ne descend pas sous le minimum');

  egal('luxo : de 13 on descend à 12', ajusterSeances('LUXO', 13, -1), 12);
  egal('luxo : de 12 on reste à 12', ajusterSeances('LUXO', 12, -1), 12);
  egal('relaxation : plancher à 6', ajusterSeances('RELAX', 6, -1), 6);
  egal('I-Shape : plancher à 6', ajusterSeances('ISHAPE', 6, -1), 6);
  egal('presso : plancher à 6', ajusterSeances('PRESSO', 6, -1), 6);
  egal('le « + » n’est pas borné', ajusterSeances('LUXO', 20, 1), 21);
  verifie(
    'le plancher de chaque soin est son premier palier',
    (Object.keys(PALIERS_SEANCES) as Prestation[]).every((p) => ajusterSeances(p, 0, -1) === minimumSeances(p)),
  );
}
