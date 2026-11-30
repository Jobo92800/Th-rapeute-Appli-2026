import type { MoyenDeReglement } from '../domain/caisse';

/*
  UNE COULEUR PAR MOYEN DE RÈGLEMENT.

  Les quatre premières viennent de la charte : les deux teals pour l'argent
  qui dort en caisse, le violet pour la carte, le gris pour le virement.
  L'ambre est à part, pour Alma — c'est la seule rentrée qui vient de
  l'extérieur et dont une part repart aussitôt. Le magenta reste ce qu'il
  est partout ailleurs dans l'application : ce qu'il faut aller corriger.

  Écrit une seule fois : le ticket Z et le journal des règlements montrent
  le même argent, et deux jeux de couleurs rendraient la lecture fausse.
*/
export const COULEUR_DU_MOYEN: Record<string, string> = {
  especes: 'bg-marine-800',
  cheque: 'bg-marine-500',
  cb: 'bg-violet-500',
  virement: 'bg-ardoise-400',
  alma: 'bg-amber-500',
  sans: 'bg-rose-500',
};

/** Les six moyens, toujours tous : une colonne qui disparaît ne se retient pas. */
export const TOUS_LES_MOYENS: Array<MoyenDeReglement | null> = [
  'especes',
  'cheque',
  'cb',
  'virement',
  'alma',
  null,
];

export default function PastilleDeMoyen({ moyen }: { moyen: MoyenDeReglement | null }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${COULEUR_DU_MOYEN[moyen ?? 'sans']}`}
    />
  );
}
