-- ---------------------------------------------------------------------------
-- LA BIBLIOTHÈQUE DES THÉRAPEUTES (Jonathan, 1er décembre 2026).
--
-- Les documents de travail vivaient dans un dossier Drive de 338 Mo, recopiés
-- à la main sur un Google Site — un dossier « ✅ Mises sur Google Site » et un
-- dossier « ➡️ A mettre sur Google Site » disaient assez le travail que ça
-- demandait. Ils vivent maintenant dans l'application : la thérapeute ouvre un
-- PDF sans compte Google, sur son téléphone, en une touche.
--
-- Deux choix portés ici :
--
--   — LE CENTRE. Les tarifs et les documents à imprimer existent en cinq
--     versions. `centre_id` à NULL veut dire « pour tout le monde » ; renseigné,
--     le document ne s'affiche que pour ce centre. Une thérapeute du Crès ne
--     voit donc pas cinq grilles tarifaires, elle voit la sienne.
--
--   — LA SOURCE. Un document est SOIT un fichier dans le stockage, SOIT un lien
--     vers l'extérieur (les tableaux Google que la direction tient à jour en
--     ligne). Jamais les deux, jamais aucun : la contrainte l'impose.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS documents (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titre          text NOT NULL,
  description    text,
  /* Le code de la rubrique. La liste, son ordre et son libellé vivent dans
     src/domain/documents.ts — le classement est une règle métier, pas une
     donnée que l'on modifie par mégarde. */
  rubrique       text NOT NULL,
  /* Dans « Appareils et soins », le nom de l'appareil : Luxothérapie, Mésojet… */
  sous_rubrique  text,
  centre_id      text REFERENCES centres(id) ON DELETE CASCADE,
  genre          text NOT NULL CHECK (genre IN ('pdf', 'video', 'tableau', 'lien')),
  /* Chemin dans le bucket `documents`. NULL pour un lien externe. */
  chemin         text UNIQUE,
  /* URL externe. NULL pour un fichier stocké. */
  lien           text,
  taille_octets  bigint,
  /* L'ordre d'affichage dans sa rubrique. À égalité, le titre tranche. */
  rang           int NOT NULL DEFAULT 0,
  /* Retiré de la bibliothèque sans être détruit : on garde l'historique. */
  archive        boolean NOT NULL DEFAULT false,
  cree_le        timestamptz NOT NULL DEFAULT now(),
  mis_a_jour_le  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT document_a_une_source_et_une_seule
    CHECK ((chemin IS NOT NULL) <> (lien IS NOT NULL))
);

COMMENT ON TABLE documents IS
  'La bibliothèque de travail des thérapeutes : procédures, formations, tarifs, fiches.';
COMMENT ON COLUMN documents.centre_id IS
  'NULL = visible par tous les centres. Renseigné = ce centre seulement.';

CREATE INDEX IF NOT EXISTS documents_rubrique_idx ON documents (rubrique, rang, titre);
CREATE INDEX IF NOT EXISTS documents_centre_idx   ON documents (centre_id);

-- Le seul champ dérivé que l'on garde : la date de dernière modification.
CREATE OR REPLACE FUNCTION documents_touche()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.mis_a_jour_le := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS documents_touche ON documents;
CREATE TRIGGER documents_touche BEFORE UPDATE ON documents
  FOR EACH ROW EXECUTE FUNCTION documents_touche();

-- ---------------------------------------------------------------------------
-- Qui voit quoi
-- ---------------------------------------------------------------------------

ALTER TABLE documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS documents_lecture ON documents;
CREATE POLICY documents_lecture ON documents FOR SELECT
  USING (
    est_direction()
    OR (NOT archive AND (centre_id IS NULL OR centre_id = centre_courant()))
  );

/* L'écriture est à la direction seule : la bibliothèque est une parole de
   l'entreprise, pas un espace d'échange. */
DROP POLICY IF EXISTS documents_ecriture ON documents;
CREATE POLICY documents_ecriture ON documents FOR ALL
  USING (est_direction()) WITH CHECK (est_direction());

-- ---------------------------------------------------------------------------
-- Le stockage des fichiers
-- ---------------------------------------------------------------------------

/* Bucket privé : rien ne s'ouvre sans une URL signée, demandée par une
   personne connectée. 60 Mo par fichier — la formation nutrition pèse 65 Mo,
   d'où la marge à 80. */
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('documents', 'documents', false, 83886080)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 83886080;

/* La lecture du bucket est ouverte à toute personne connectée, sans filtrer
   par centre. C'est volontaire : filtrer au niveau du stockage obligerait à
   écrire le centre dans le chemin du fichier, et le seul secret que ça
   protégerait serait la grille tarifaire d'un centre voisin. Le tri par centre
   se fait à la lecture de la table, qui est ce que la page affiche. */
DROP POLICY IF EXISTS documents_fichiers_lecture ON storage.objects;
CREATE POLICY documents_fichiers_lecture ON storage.objects FOR SELECT
  TO authenticated USING (bucket_id = 'documents');

DROP POLICY IF EXISTS documents_fichiers_ecriture ON storage.objects;
CREATE POLICY documents_fichiers_ecriture ON storage.objects FOR ALL
  TO authenticated
  USING (bucket_id = 'documents' AND est_direction())
  WITH CHECK (bucket_id = 'documents' AND est_direction());
