/*
  MAbeautyplus V2 — Migration 093 : le journal des règlements

  CE QU'ON AJOUTE.

  Le ticket Z est un arrêté : il fige une période et une caisse, et il
  s'imprime. Il ne répond pas aux questions qu'on se pose entre deux
  arrêtés — « qu'est-ce que cette cliente a réglé depuis janvier ? »,
  « combien de chèques nous restent à encaisser à Sérignan ? », « qui n'a
  pas payé son échéance de novembre ? ». Pour ça il faut chercher, pas
  imprimer.

  Cette fonction rend, en un appel, TOUT ce qui bouge en argent sur une
  période : les échéances encaissées, celles qui attendent, celles qui
  sont impayées, celles qui ont été offertes, et les remboursements
  rendus en argent. L'écran filtre ensuite à la volée — par cliente, par
  moyen, par centre, par thérapeute, par montant — sans retourner en base
  à chaque frappe.

  LA DATE QUI COMPTE. Une échéance réglée se range au jour de son
  règlement, jamais au jour où elle était due : c'est la date de la
  banque. Une échéance qui n'est pas réglée n'a que sa date prévue, et
  c'est donc celle-là qui la situe. D'où le COALESCE.

  CE QU'ON LAISSE DEHORS.

    — les échéances annulées : une cure arrêtée n'attend plus rien, et
      les faire apparaître gonflerait l'attendu d'un argent qui ne
      viendra jamais ;
    — les avoirs accordés et utilisés : ce sont des écritures de compte,
      pas des mouvements d'argent. Seul le remboursement sort de la
      caisse, et lui seul est rendu ici ;
    — les bilans facturés sans cure et les ventes de compléments :
      l'application n'enregistre ni leur date de règlement ni leur moyen.
      Ils restent où ils sont, en « hors caisse » sur le ticket Z, plutôt
      que de fausser des totaux qu'on vient justement vérifier.

  Ainsi, l'encaissé du journal sur une semaine retombe exactement sur
  l'encaissé des tickets Z de la même semaine.

  RÉSERVÉ À LA DIRECTION, vérifié côté base.
*/

CREATE OR REPLACE FUNCTION journal_des_reglements(p_du date, p_au date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  resultat jsonb;
BEGIN
  IF NOT est_direction() THEN
    RAISE EXCEPTION 'Le journal des règlements est réservé à la direction.';
  END IF;

  IF p_du IS NULL OR p_au IS NULL THEN
    RAISE EXCEPTION 'Il faut un premier et un dernier jour.';
  END IF;

  IF p_du > p_au THEN
    RAISE EXCEPTION 'La période est à l''envers : le premier jour doit précéder le dernier.';
  END IF;

  /*
    Une borne, pour que personne ne demande dix ans d'un coup et fasse
    attendre l'écran sans comprendre pourquoi.
  */
  IF p_au - p_du > 1100 THEN
    RAISE EXCEPTION 'La période ne peut pas dépasser trois ans. Resserrez les dates.';
  END IF;

  SELECT jsonb_build_object(

    'du', p_du,
    'au', p_au,

    'centres', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'nom', c.nom) ORDER BY c.nom)
      FROM centres c
    ), '[]'::jsonb),

    /* Tout ce qui est dû ou réglé et qui tombe dans la période. */
    'echeances', COALESCE((
      SELECT jsonb_agg(l.ligne ORDER BY l.quand DESC, l.qui)
      FROM (
        SELECT
          COALESCE(e.date_reglement, e.date_prevue) AS quand,
          cl.prenom || ' ' || cl.nom AS qui,
          jsonb_build_object(
            'echeance_id',    e.id,
            'centre_id',      p.centre_id,
            'cliente',        cl.prenom || ' ' || cl.nom,
            'cliente_id',     cl.id,
            'statut',         e.statut,
            'date_reglement', e.date_reglement,
            'date_prevue',    e.date_prevue,
            'moyen',          e.moyen,
            'type',           e.type,
            'rang',           e.rang,
            'montant',        e.montant,
            'note',           COALESCE(e.note, ''),
            'programme_id',   p.id,
            'montant_cure',   p.montant_total,
            'frais',          COALESCE(p.frais_financement, 0),
            'mode_reglement', p.mode_reglement,
            /* Qui a vendu la cure : le suivi se fait aussi par thérapeute. */
            'therapeute',     COALESCE(t.prenom, ''),
            'nb_echeances',   (
              SELECT count(*) FROM echeances x
              WHERE x.programme_id = p.id AND x.type = 'echeance'
            ),
            'montant_alma',   COALESCE((
              SELECT sum(x.montant) FROM echeances x
              WHERE x.programme_id = p.id AND x.moyen = 'alma'
            ), 0)
          ) AS ligne
        FROM echeances e
        JOIN programmes  p  ON p.id = e.programme_id
        JOIN clientes    cl ON cl.id = p.cliente_id
        LEFT JOIN therapeutes t ON t.id = p.therapeute_id
        WHERE e.statut <> 'annule'
          AND COALESCE(e.date_reglement, e.date_prevue) BETWEEN p_du AND p_au
      ) l
    ), '[]'::jsonb),

    /* L'argent rendu : la seule sortie de caisse que l'application connaisse. */
    'remboursements', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'avoir_id',   a.id,
        'centre_id',  a.centre_id,
        'cliente',    cl.prenom || ' ' || cl.nom,
        'cliente_id', cl.id,
        'date',       a.date_avoir,
        'moyen',      a.moyen,
        'montant',    a.montant,
        'motif',      COALESCE(a.motif, ''),
        'therapeute', COALESCE(t.prenom, '')
      ) ORDER BY a.date_avoir DESC)
      FROM avoirs a
      JOIN clientes cl ON cl.id = a.cliente_id
      LEFT JOIN therapeutes t ON t.id = a.therapeute_id
      WHERE a.sens = 'rembourse'
        AND a.date_avoir BETWEEN p_du AND p_au
    ), '[]'::jsonb)

  ) INTO resultat;

  RETURN resultat;
END;
$$;

REVOKE ALL ON FUNCTION journal_des_reglements(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION journal_des_reglements(date, date) TO authenticated;
