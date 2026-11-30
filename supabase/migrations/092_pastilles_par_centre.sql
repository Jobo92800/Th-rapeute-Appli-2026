/*
  MAbeautyplus V2 — Migration 092 : savoir quel centre attend, et depuis
  quand.

  CE QUI MANQUAIT. La pastille du menu dit à la direction qu'il y a des
  courses à faire quelque part. Mais au moment de choisir un centre, les
  cinq boutons se ressemblaient : il fallait les ouvrir un par un pour
  savoir lequel attend.

  POURQUOI AUSSI LA DATE. « Des nouvelles courses » n'est pas la même
  chose que « des courses ». Une liste de trois produits posée il y a une
  heure n'appelle pas la même réaction qu'une liste de trois produits qui
  traîne depuis mardi. La fonction rend donc la date de la demande la plus
  récente, et l'écran la dit en clair.

  Le reste ne bouge pas : un centre « attend » quand sa liste de la
  semaine porte au moins un produit ni déjà rapporté par une thérapeute,
  ni déjà commandé par la direction.
*/

CREATE OR REPLACE FUNCTION courses_a_faire()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_centres jsonb;
BEGIN
  IF est_direction() IS NOT TRUE THEN
    RETURN jsonb_build_object('centres', '[]'::jsonb);
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'centre_id',        s.centre_id,
           'nom',              s.nom,
           'produits',         s.produits,
           'derniere_demande', s.derniere_demande
         ) ORDER BY s.nom), '[]'::jsonb)
    INTO v_centres
    FROM (
      SELECT l.centre_id,
             c.nom,
             count(x.id)     AS produits,
             max(x.cree_le)  AS derniere_demande
        FROM listes_de_courses l
        JOIN centres c ON c.id = l.centre_id
        JOIN lignes_de_courses x ON x.liste_id = l.id AND x.faite_le IS NULL
       WHERE l.semaine = date_trunc('week', CURRENT_DATE)::date
         AND l.commandee_le IS NULL
       GROUP BY l.centre_id, c.nom
    ) s;

  RETURN jsonb_build_object('centres', v_centres);
END;
$$;
