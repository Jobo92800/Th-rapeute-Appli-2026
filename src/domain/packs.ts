/*
  LES PACKS DE SÉANCES.

  Trois formules, et pas une de plus : six séances plus une offerte, huit
  plus une, dix plus deux. Elles ne se négocient pas à la séance près —
  c'est ce qui en fait des packs plutôt qu'une composition libre, et c'est
  pourquoi elles sont écrites ici une bonne fois.

  LE PRIX NE COMPTE QUE LES SÉANCES PAYÉES. Une cliente qui prend le Boost
  règle dix séances et en fait douze. Étaler le prix sur les douze donnerait
  un prix unitaire que personne n'a fixé : le contrat annoncerait 49,17 € la
  séance là où le tarif de la maison dit 59 €. Les séances offertes passent
  donc par le même chemin que celles du parrainage — elles comptent dans le
  décompte, jamais dans le montant.

  Ils ne se vendent qu'en cure suivante, sans bilan : par construction, ce
  sont des clientes déjà suivies au centre (Jonathan, 15 décembre 2026).
*/

export type IdentifiantPack = 'decouverte' | 'relance' | 'boost';

export interface Pack {
  id: IdentifiantPack;
  nom: string;
  /** Les séances réglées. Elles seules font le prix. */
  payantes: number;
  /** Les séances offertes avec le pack. Jamais facturées. */
  offertes: number;
}

/** L'ordre de cette liste est celui des boutons à l'écran. */
export const PACKS: readonly Pack[] = [
  { id: 'decouverte', nom: 'Pack Découverte', payantes: 6, offertes: 1 },
  { id: 'relance', nom: 'Pack Relance', payantes: 8, offertes: 1 },
  { id: 'boost', nom: 'Pack Boost', payantes: 10, offertes: 2 },
];

/** Ce que la cliente vient faire : les séances payées et les offertes. */
export function seancesDuPack(p: Pack): number {
  return p.payantes + p.offertes;
}

/** Ce qu'elle règle : le prix d'une séance, autant de fois qu'elle en paie. */
export function prixDuPack(p: Pack, prixDeLaSeance: number): number {
  return p.payantes * prixDeLaSeance;
}

/** « 6 séances + 1 offerte », tel qu'on l'annonce au comptoir. */
export function libelleDuPack(p: Pack): string {
  return `${p.payantes} séances + ${p.offertes} offerte${p.offertes > 1 ? 's' : ''}`;
}
