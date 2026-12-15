/*
  Banc d'essai des règles métier de MAbeautyplus V2.

      npm test

  Ce qui est vérifié ici décide de ce qu'une cliente paie, de ce qu'elle
  reçoit et de ce qu'on lui interdit pour raison de santé. Aucun de ces
  calculs ne doit changer par accident.

  Aucune bibliothèque de test n'est installée : Node exécute le TypeScript
  directement, et le harnais tient en quarante lignes.
*/

import { bilan } from './harnais.mts';
import { controlerTarification } from './tarification.mts';
import { controlerPrescription } from './prescription.mts';
import { controlerMetier } from './metier.mts';
import { controlerAvoir } from './avoir.mts';
import { controlerRecapitulatif } from './recapitulatif.mts';
import { controlerMessages } from './messages.mts';
import { controlerCivilite } from './civilite.mts';
import { controlerSante } from './sante.mts';
import { controlerAntiAge } from './antiAge.mts';
import { controlerPodcasts } from './podcasts.mts';
import { controlerComplements, controlerCureSansSeance } from './complements.mts';
import { controlerProfilSignature, controlerReglementSignature } from './profilSignature.mts';
import { controlerRestitution } from './restitution.mts';
import { controlerCaisse } from './caisse.mts';
import { controlerLeJournalDeCaisse } from './journalDeCaisse.mts';
import { controlerCourses } from './courses.mts';
import { controlerDocuments } from './documents.mts';
import { controlerFournitures } from './fournitures.mts';
import { controlerLesPacks } from './packs.mts';
import { controlerCourrierDesCourses } from './courrierDesCourses.mts';

console.log('\n  MAbeautyplus V2 — contrôle des règles métier');

controlerTarification();
controlerPrescription();
controlerMetier();
controlerAvoir();
controlerRecapitulatif();
controlerMessages();
controlerCivilite();
controlerSante();
controlerAntiAge();
controlerPodcasts();
controlerComplements();
controlerCureSansSeance();
controlerProfilSignature();
controlerReglementSignature();
controlerRestitution();
controlerCaisse();
controlerLeJournalDeCaisse();
controlerCourses();
controlerDocuments();
controlerFournitures();
controlerCourrierDesCourses();
controlerLesPacks();

process.exit(bilan());
