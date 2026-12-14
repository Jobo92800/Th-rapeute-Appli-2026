/*
  MAbeautyplus V2 — Migration 095 : le bilan seul passe à 29 €

  Il valait 87 € jusqu'au 3 septembre, puis 129 €. Il vaut 29 € à partir
  d'aujourd'hui. La règle, elle, ne change pas : offert dès que la cliente
  démarre une cure.

  La décision date du vendredi 11, mais la ligne porte le lundi 14 : une
  cliente du Crès a réglé 129 € le 11. Antidater aurait fait dire à la
  table que le bilan valait 29 € le jour où elle en a payé 129.

  Comme en 038, on n'écrase pas la ligne existante, on en ajoute une datée.
  Le prix en vigueur est celui de la ligne la plus récente dont la date est
  passée, et les bilans déjà facturés gardent le montant recopié sur eux au
  moment de leur validation. Corriger la ligne de septembre réécrirait
  l'histoire : le tableau de bord annoncerait 29 € pour des bilans encaissés
  à 129 €.

  Ce tarif ne concerne QUE le bilan BioPortrait. Le Profil Signature garde
  ses 89 € : c'est une autre ligne (`bilan_signature`), un autre rendez-vous.

  Pour revenir en arrière, il suffit de supprimer cette ligne :

    DELETE FROM tarifs WHERE code = 'bilan' AND effet_le = '2026-12-14';
*/

INSERT INTO tarifs (code, effet_le, montant, libelle) VALUES
  ('bilan', '2026-12-14', 29.00, 'Bilan BioPortrait seul — offert si la cure démarre')
ON CONFLICT (code, effet_le) DO UPDATE
  SET montant = EXCLUDED.montant, libelle = EXCLUDED.libelle;
