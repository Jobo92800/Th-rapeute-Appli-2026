/*
  MAbeautyplus V2 — Migration 096 : les paliers du BioPortrait, version Flora

  Flora a réécrit le passage des points au nombre de séances (spécification
  de décembre 2026, auditée sur 60 000 profils). Jonathan a validé les trois
  arbitrages restants le 21 décembre 2026.

  LES QUESTIONS NE BOUGENT PAS. Ni leur nombre, ni leur ordre, ni un seul
  point. On l'a vérifié avant d'écrire une ligne : les maximums calculés
  depuis le barème en base tombent exactement sur ceux de la spécification —
  Luxo 14, Relax 15, I-Shape 14, Presso 6, et les dix axes 9/9/9/9/8 et
  8/10/8/8/7. Aucune réponse n'est donc à remigrer : les bilans déjà
  enregistrés gardent leurs réponses, à la même place, avec les mêmes points.

  CE QUI CHANGE, ET RIEN D'AUTRE.

  1. LES PALIERS. Les quatre barèmes `BAREME_PRESTA` sont remplacés. Les
     seuils descendent — l'I-Shape entre dès 3 points au lieu de 5, la
     presso dès 2 au lieu de 3 — et deux durées changent de taille : la
     relaxation se vend désormais en 6 ou 12 séances, et non plus en 5 ou
     10. Toutes les durées appartiennent à {6, 12, 15, 20}, la relaxation
     s'arrêtant à 12.

     Conséquence mesurée en rejouant les 238 derniers bilans : la cure
     proposée passe de 30,5 à 37,3 séances et de 1 872 € à 2 281 € en
     moyenne. Jonathan l'a validé en connaissance de cause.

  2. L'ÉVENTRATION PASSE DE « RETIRÉE » À « AVIS MÉDICAL » (Flora,
     21 décembre 2026). La 065 avait retiré l'I-Shape purement et
     simplement : une paroi abdominale ouverte ne se stimule pas. Flora
     tranche autrement — une éventration opérée et consolidée se stimule
     très bien, et c'est au médecin de le dire, pas au questionnaire. Le
     soin reste donc au programme, avec sa mise en garde.

  3. LA RELAXATION EST RETIRÉE PAR L'ÉPILEPSIE, LE CANCER ET LA GROSSESSE.
     Elle ne l'était pas, et c'était un oubli : la luxothérapie de
     relaxation est la même lumière pulsée que la luxothérapie perte de
     poids. Une cliente épileptique pouvait se voir proposer en relaxation
     exactement ce que son épilepsie interdisait.

  4. LE SOCLE D'I-SHAPE. Trois réponses gagnent le drapeau `ISHAPE_SOCLE` :
     « Jamais » à l'activité physique, « Très faible » et « Faible » à la
     masse musculaire. Le code en tire une règle — l'I-Shape entre alors
     d'office, avec douze séances au minimum — parce qu'une perte de poids
     sans muscle et sans sport emporte du muscle avec elle.

     Le drapeau est dans le barème et non dans le code : une question
     déplacée ne doit pas décrocher la règle en silence.

  DEUX RÈGLES DE PLUS VIVENT DANS LE CODE, et non ici, parce qu'elles
  portent sur la cure entière et non sur une réponse : aucune complémentaire
  ne dépasse la luxothérapie, et une cure ne dépasse pas 3 200 € — on allège
  la relaxation, puis la pressodynamie, l'I-Shape en dernier recours, jamais
  la luxothérapie. Elles sont dans `src/domain/prescription.ts`, avec le
  banc d'essai qui les tient.

  LE BARÈME GARDE SA VERSION 3. C'est le parti pris de la maison depuis la
  065 : le barème est la vérité d'aujourd'hui, et ce qui a été vendu est
  conservé dans `bilans.proposition`. Rouvrir un vieux bilan recalcule donc
  sa prescription avec les paliers d'aujourd'hui — mais le contrat, lui,
  reste celui qui a été signé.

  Le fichier 036 porte le même barème : rejouer l'un ou l'autre donne le
  même résultat.

  Pour revenir en arrière, il faut rejouer la 036 d'avant cette migration
  (elle est dans l'historique git) : les changements ci-dessous écrasent les
  valeurs précédentes et ne les conservent pas.
*/

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Les garde-fous. Si une question a bougé, la migration s'arrête ici
--    plutôt que d'écrire à côté.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM bareme_empreinte
    WHERE version = 3
      AND contenu->'STEPS'->0->>'t' LIKE 'Êtes-vous concerné%'
      AND lower(contenu->'STEPS'->1->>'t') LIKE '%enceinte%'
  ) THEN
    RAISE EXCEPTION 'Barème 3 : les deux questions de santé ne sont pas là où on les attend.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM bareme_empreinte b,
      LATERAL jsonb_array_elements(b.contenu->'STEPS') AS e
    WHERE b.version = 3 AND e->>'t' = 'Avez-vous une activité physique régulière ?'
  ) THEN
    RAISE EXCEPTION 'Barème 3 : la question de l''activité physique est introuvable.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM bareme_empreinte b,
      LATERAL jsonb_array_elements(b.contenu->'STEPS') AS e
    WHERE b.version = 3 AND e->>'t' = 'Masse musculaire'
  ) THEN
    RAISE EXCEPTION 'Barème 3 : la mesure de masse musculaire est introuvable.';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Les paliers : des points au nombre de séances.
-- ---------------------------------------------------------------------------
UPDATE bareme_empreinte
SET contenu = jsonb_set(contenu, '{BAREME_PRESTA}', '{
  "LUXO":   [{"l":"prop","s":12,"min":0},{"l":"fort","s":15,"min":5},{"l":"oblig","s":20,"min":11}],
  "RELAX":  [{"l":null,"s":0,"min":0},{"l":"prop","s":6,"min":4},{"l":"fort","s":12,"min":10}],
  "ISHAPE": [{"l":null,"s":0,"min":0},{"l":"prop","s":6,"min":3},{"l":"fort","s":12,"min":7},
             {"l":"oblig","s":15,"min":10},{"l":"oblig","s":20,"min":13}],
  "PRESSO": [{"l":null,"s":0,"min":0},{"l":"prop","s":6,"min":2},{"l":"fort","s":12,"min":5},
             {"l":"oblig","s":15,"min":6}]
}'::jsonb)
WHERE version = 3;

-- ---------------------------------------------------------------------------
-- 2. Les contre-indications des situations de santé. Les réponses se
--    cherchent par leur libellé : un rang se décale, un libellé non.
-- ---------------------------------------------------------------------------
UPDATE bareme_empreinte
SET contenu = jsonb_set(contenu, '{STEPS,0,o}', (
  SELECT jsonb_agg(
    CASE o->>0
      WHEN 'Éventration'
        THEN jsonb_set(o, '{3}', '{"ISHAPE":"med"}'::jsonb)
      WHEN 'Épilepsie ou maladie neurologique'
        THEN jsonb_set(o, '{3}', '{"LUXO":"rem","RELAX":"rem","ISHAPE":"rem"}'::jsonb)
      WHEN 'Cancer actif, maladie grave en cours, infection'
        THEN jsonb_set(o, '{3}', '{"LUXO":"rem","RELAX":"rem","ISHAPE":"rem","PRESSO":"rem"}'::jsonb)
      ELSE o
    END ORDER BY ord)
  FROM jsonb_array_elements(contenu->'STEPS'->0->'o') WITH ORDINALITY AS t(o, ord)
))
WHERE version = 3;

-- La grossesse : « Oui » retire les quatre soins, la relaxation comprise.
UPDATE bareme_empreinte
SET contenu = jsonb_set(contenu, '{STEPS,1,o,0,3}',
  '{"LUXO":"rem","RELAX":"rem","ISHAPE":"rem","PRESSO":"rem"}'::jsonb)
WHERE version = 3
  AND contenu->'STEPS'->1->'o'->0->>0 = 'Oui';

-- ---------------------------------------------------------------------------
-- 3. Le socle d'I-Shape : trois réponses le posent.
-- ---------------------------------------------------------------------------
UPDATE bareme_empreinte
SET contenu = jsonb_set(contenu, '{STEPS}', (
  SELECT jsonb_agg(
    CASE
      WHEN e->>'t' IN ('Avez-vous une activité physique régulière ?', 'Masse musculaire')
        THEN jsonb_set(e, '{o}', (
          SELECT jsonb_agg(
            CASE
              WHEN o->>0 IN ('Jamais', 'Très faible (inférieure)', 'Faible (norme basse)')
                THEN jsonb_set(o, '{3}', '"ISHAPE_SOCLE"'::jsonb)
              ELSE o
            END ORDER BY rang)
          FROM jsonb_array_elements(e->'o') WITH ORDINALITY AS u(o, rang)
        ))
      ELSE e
    END ORDER BY ord)
  FROM jsonb_array_elements(contenu->'STEPS') WITH ORDINALITY AS t(e, ord)
))
WHERE version = 3;

COMMIT;

-- ---------------------------------------------------------------------------
-- Contrôles. Les paliers, les contre-indications, et les trois drapeaux.
-- ---------------------------------------------------------------------------
SELECT 'paliers' AS controle, contenu->'BAREME_PRESTA' AS valeur
FROM bareme_empreinte WHERE version = 3;

SELECT 'contre-indications' AS controle, o->>0 AS reponse, o->3 AS effet
FROM bareme_empreinte b, jsonb_array_elements(b.contenu->'STEPS'->0->'o') AS o
WHERE b.version = 3 AND jsonb_typeof(o->3) = 'object'
UNION ALL
SELECT 'grossesse', o->>0, o->3
FROM bareme_empreinte b, jsonb_array_elements(b.contenu->'STEPS'->1->'o') AS o
WHERE b.version = 3 AND jsonb_typeof(o->3) = 'object';

SELECT 'socle I-Shape' AS controle, e->>'t' AS question, o->>0 AS reponse
FROM bareme_empreinte b,
  jsonb_array_elements(b.contenu->'STEPS') AS e,
  jsonb_array_elements(e->'o') AS o
WHERE b.version = 3 AND o->>3 = 'ISHAPE_SOCLE';
