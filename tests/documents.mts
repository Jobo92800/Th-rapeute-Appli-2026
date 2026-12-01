/*
  LA BIBLIOTHÈQUE — ce qui doit rester vrai du classement.

  Un document mal rangé n'est pas une faute visible : la page s'affiche, elle
  est belle, et la procédure d'encaissement est au fond du quatrième rayon.
  Ces contrôles tiennent l'ordre et la recherche.
*/

import { egal, section, verifie } from './harnais.mts';
import {
  RUBRIQUES,
  SANS_CRITERE,
  comparerDocuments,
  correspond,
  filtrer,
  grouper,
  libelleDeRubrique,
  nomDeTelechargement,
  poidsLisible,
  rangDeRubrique,
  sansAccents,
  type Document,
  type Rubrique,
} from '../src/domain/documents.ts';

function doc(p: Partial<Document> & { titre: string; rubrique: Rubrique }): Document {
  return {
    id: p.titre,
    titre: p.titre,
    description: p.description ?? null,
    rubrique: p.rubrique,
    sous_rubrique: p.sous_rubrique ?? null,
    centre_id: p.centre_id ?? null,
    genre: p.genre ?? 'pdf',
    chemin: p.lien ? null : (p.chemin ?? `x/${p.titre}.pdf`),
    lien: p.lien ?? null,
    taille_octets: p.taille_octets ?? 1024 * 500,
    rang: p.rang ?? 0,
    archive: p.archive ?? false,
    mis_a_jour_le: p.mis_a_jour_le ?? '2026-12-01T00:00:00Z',
  };
}

export function controlerDocuments() {
  section('La bibliothèque : les rubriques');

  egal('dix rubriques', RUBRIQUES.length, 10);
  egal('les procédures passent en premier', RUBRIQUES[0].code, 'procedures');
  egal('les tarifs juste après', RUBRIQUES[1].code, 'tarifs');
  verifie(
    'aucun code de rubrique en double',
    new Set(RUBRIQUES.map((r) => r.code)).size === RUBRIQUES.length,
  );
  verifie(
    'chaque rubrique dit à quoi elle sert',
    RUBRIQUES.every((r) => r.sous_titre.length > 20),
  );
  egal('un libellé se retrouve par son code', libelleDeRubrique('appareils'), 'Appareils et soins');
  verifie(
    'le rang suit l’ordre de la liste',
    rangDeRubrique('procedures') < rangDeRubrique('reseaux'),
  );

  section('La bibliothèque : chercher');

  egal('les accents tombent', sansAccents('Mésojet'), 'mesojet');
  egal('la ligature se défait', sansAccents('Manœuvre'), 'manoeuvre');
  const meso = doc({
    titre: 'Manœuvre RF corps, aller-retour',
    rubrique: 'appareils',
    sous_rubrique: 'Mésojet',
    genre: 'video',
  });
  verifie('on trouve sans taper les accents', correspond(meso, 'mesojet'));
  verifie("l'ordre des mots n'importe pas", correspond(meso, 'mesojet manoeuvre'));
  verifie('le genre est cherchable', correspond(meso, 'video mesojet'));
  verifie('un mot absent ferme la porte', !correspond(meso, 'mesojet luxo'));
  verifie('une recherche vide laisse tout passer', correspond(meso, '   '));

  const alma = doc({ titre: 'Procédure Alma', rubrique: 'procedures' });
  const tarifs = doc({ titre: 'Tarifs des soins', rubrique: 'tarifs', centre_id: 'le-cres' });
  const vieux = doc({ titre: 'Ancienne grille', rubrique: 'tarifs', archive: true });
  const tout = [meso, alma, tarifs, vieux];

  egal('sans critère, tout sauf les archives', filtrer(tout, SANS_CRITERE).length, 3);
  egal(
    'filtrer sur une rubrique',
    filtrer(tout, { ...SANS_CRITERE, rubriques: ['tarifs'] }).map((d) => d.titre),
    ['Tarifs des soins'],
  );
  egal(
    'filtrer sur un genre',
    filtrer(tout, { ...SANS_CRITERE, genres: ['video'] }).length,
    1,
  );
  egal(
    'le texte et les pastilles se cumulent',
    filtrer(tout, { ...SANS_CRITERE, texte: 'alma', rubriques: ['tarifs'] }).length,
    0,
  );
  verifie(
    'un document archivé ne remonte jamais, même cherché par son nom',
    filtrer(tout, { ...SANS_CRITERE, texte: 'ancienne grille' }).length === 0,
  );

  section('La bibliothèque : ranger');

  const groupes = grouper([tarifs, meso, alma]);
  egal('trois rubriques peuplées', groupes.length, 3);
  egal('les procédures sortent en tête', groupes[0].rubrique, 'procedures');
  egal('puis les tarifs', groupes[1].rubrique, 'tarifs');
  egal('puis les appareils', groupes[2].rubrique, 'appareils');
  verifie(
    'une rubrique vide ne crée pas de rayon',
    grouper([alma]).every((g) => g.nombre > 0) && grouper([alma]).length === 1,
  );

  const luxo = doc({ titre: 'Protocole relax', rubrique: 'appareils', sous_rubrique: 'Luxothérapie' });
  const general = doc({ titre: 'Entretien des appareils', rubrique: 'appareils' });
  const parAppareil = grouper([meso, luxo, general])[0];
  egal('trois paquets dans les appareils', parAppareil.paquets.length, 3);
  egal(
    'les généralités avant les appareils nommés',
    parAppareil.paquets[0].sous_rubrique,
    null,
  );
  egal(
    'les appareils dans l’ordre alphabétique français',
    parAppareil.paquets.slice(1).map((p) => p.sous_rubrique),
    ['Luxothérapie', 'Mésojet'],
  );
  egal('le compte de la rubrique est le total', parAppareil.nombre, 3);

  const a = doc({ titre: 'Beta', rubrique: 'procedures', rang: 1 });
  const b = doc({ titre: 'Alpha', rubrique: 'procedures', rang: 2 });
  const c = doc({ titre: 'Alpha bis', rubrique: 'procedures', rang: 1 });
  egal(
    'le rang commande, le titre tranche',
    [b, a, c].sort(comparerDocuments).map((d) => d.titre),
    ['Alpha bis', 'Beta', 'Alpha'],
  );

  section('La bibliothèque : dire');

  egal('un petit fichier se dit en kilo-octets', poidsLisible(1024 * 718), '718 Ko');
  egal('un gros fichier se dit en méga-octets', poidsLisible(1024 * 1024 * 2.6), '2,6 Mo');
  egal('au-delà de dix, on arrête les décimales', poidsLisible(1024 * 1024 * 49.4), '49 Mo');
  egal('un poids inconnu ne s’invente pas', poidsLisible(null), null);
  egal('un poids à zéro ne s’affiche pas', poidsLisible(0), null);

  egal(
    'le nom du téléchargement repart du titre',
    nomDeTelechargement(doc({ titre: 'Procédure déroulé des séances', rubrique: 'procedures' })),
    'Procedure-deroule-des-seances.pdf',
  );
  egal(
    'une vidéo garde son extension',
    nomDeTelechargement(meso),
    'Man-uvre-RF-corps-aller-retour.mp4',
  );

  section('La bibliothèque : le centre');

  /* Le tri par centre est fait par la base (RLS) et par la requête. Ce qu'on
     vérifie ici, c'est qu'un document rattaché à un centre porte bien la
     marque, pour que l'écran puisse le dire à la direction. */
  egal('un document commun n’a pas de centre', alma.centre_id, null);
  egal('un tarif porte son centre', tarifs.centre_id, 'le-cres');
}
