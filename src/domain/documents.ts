/*
  LA BIBLIOTHÈQUE DES THÉRAPEUTES — ranger 338 Mo de documents de travail.

  Le dossier Drive d'origine était rangé par outil : un dossier par appareil,
  un dossier « PROCÉDURES », un dossier « TARIFICATION ». C'est le rangement de
  celui qui dépose les fichiers. Ici le rangement est celui de celle qui les
  cherche, et la question qu'elle se pose n'est jamais « dans quel dossier
  est-ce ? » mais « comment je fais ça ? ».

  D'où l'ordre des rubriques : ce dont on a besoin dix fois par jour en haut,
  les formations de fond en bas. Rien ici ne touche à l'écran ni au réseau :
  l'ordre, les libellés et le tri sont des règles, et elles s'éprouvent au banc
  d'essai sans ouvrir un navigateur.
*/

export type Rubrique =
  | 'procedures'
  | 'tarifs'
  | 'appareils'
  | 'vente'
  | 'nutrition'
  | 'fiches'
  | 'a_imprimer'
  | 'stocks'
  | 'reunions'
  | 'reseaux';

export type GenreDeDocument = 'pdf' | 'video' | 'tableau' | 'lien';

export interface Document {
  id: string;
  titre: string;
  description: string | null;
  rubrique: Rubrique;
  sous_rubrique: string | null;
  /** NULL : visible par tous les centres. Sinon, ce centre seulement. */
  centre_id: string | null;
  genre: GenreDeDocument;
  /** Chemin dans le stockage. NULL si le document est un lien. */
  chemin: string | null;
  /** URL externe. NULL si le document est un fichier. */
  lien: string | null;
  taille_octets: number | null;
  rang: number;
  archive: boolean;
  mis_a_jour_le: string;
}

interface DescriptionDeRubrique {
  code: Rubrique;
  libelle: string;
  /** Une phrase qui dit à qui ça sert, affichée sous le titre de la rubrique. */
  sous_titre: string;
}

/*
  L'ordre de cette liste EST l'ordre d'affichage. Les procédures d'abord : ce
  sont elles qu'on ouvre en urgence, un chèque rejeté à la main. Les tarifs
  juste après, parce qu'une cliente attend la réponse au comptoir.
*/
export const RUBRIQUES: readonly DescriptionDeRubrique[] = [
  { code: 'procedures', libelle: 'Procédures',
    sous_titre: "Comment on fait, au quotidien : encaissement, acompte, Alma, parrainage." },
  { code: 'tarifs', libelle: 'Tarifs',
    sous_titre: 'La grille de votre centre, et les offres en cours.' },
  { code: 'appareils', libelle: 'Appareils et soins',
    sous_titre: 'Un guide par appareil : protocoles, notices, manœuvres en vidéo.' },
  { code: 'vente', libelle: 'Vente et conseil',
    sous_titre: 'Les compléments, leurs promesses, et comment en parler juste.' },
  { code: 'nutrition', libelle: 'Nutrition',
    sous_titre: 'La formation de fond et les supports à donner aux clientes.' },
  { code: 'fiches', libelle: 'Fiches thérapeutes',
    sous_titre: 'Les cas particuliers : ce qu’on peut faire, ce qu’on évite.' },
  { code: 'a_imprimer', libelle: 'À imprimer',
    sous_titre: 'Ce qui doit exister sur papier dans le centre.' },
  { code: 'stocks', libelle: 'Stocks',
    sous_titre: 'Le suivi des stocks du centre.' },
  { code: 'reunions', libelle: 'Réunions',
    sous_titre: 'Comptes rendus et réponses aux questions posées en visio.' },
  { code: 'reseaux', libelle: 'Réseaux sociaux',
    sous_titre: 'Idées de contenu et ce qu’on peut publier.' },
];

const RANG_DE_RUBRIQUE = new Map<Rubrique, number>(
  RUBRIQUES.map((r, i) => [r.code, i]),
);

export function libelleDeRubrique(code: Rubrique): string {
  return RUBRIQUES.find((r) => r.code === code)?.libelle ?? code;
}

export const LIBELLES_GENRE: Record<GenreDeDocument, string> = {
  pdf: 'PDF',
  video: 'Vidéo',
  tableau: 'Tableau',
  lien: 'Lien',
};

/* ------------------------------------------------------------------------- */
/* Chercher                                                                   */
/* ------------------------------------------------------------------------- */

/**
 * « Mésojet » doit se trouver en tapant « mesojet ».
 *
 * Et « Manœuvre » en tapant « manoeuvre » : la ligature n'est pas un accent,
 * la normalisation Unicode ne la défait pas, et personne ne va chercher la
 * touche « œ » sur un clavier de téléphone pour trouver une vidéo.
 */
export function sansAccents(texte: string): string {
  return texte
    .replace(/\u0153/g, 'oe').replace(/\u0152/g, 'OE')
    .replace(/\u00e6/g, 'ae').replace(/\u00c6/g, 'AE')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Les mots cherchés doivent TOUS se retrouver, mais dans n'importe quel ordre
 * et n'importe où : titre, description, rubrique ou nom d'appareil. « video
 * mesojet » trouve donc la manœuvre filmée sans qu'on ait à deviner son nom.
 */
export function correspond(d: Document, texte: string): boolean {
  const mots = sansAccents(texte).split(/\s+/).filter(Boolean);
  if (mots.length === 0) return true;
  const botte = sansAccents(
    [d.titre, d.description ?? '', d.sous_rubrique ?? '', libelleDeRubrique(d.rubrique),
     LIBELLES_GENRE[d.genre]].join(' '),
  );
  return mots.every((m) => botte.includes(m));
}

export interface CriteresDeRecherche {
  texte: string;
  /** Vide = toutes les rubriques. */
  rubriques: readonly Rubrique[];
  /** Vide = tous les genres. */
  genres: readonly GenreDeDocument[];
}

export const SANS_CRITERE: CriteresDeRecherche = { texte: '', rubriques: [], genres: [] };

export function filtrer(
  documents: readonly Document[],
  criteres: CriteresDeRecherche,
): Document[] {
  return documents.filter(
    (d) =>
      !d.archive &&
      (criteres.rubriques.length === 0 || criteres.rubriques.includes(d.rubrique)) &&
      (criteres.genres.length === 0 || criteres.genres.includes(d.genre)) &&
      correspond(d, criteres.texte),
  );
}

/* ------------------------------------------------------------------------- */
/* Ranger                                                                     */
/* ------------------------------------------------------------------------- */

export interface GroupeDeDocuments {
  rubrique: Rubrique;
  libelle: string;
  sous_titre: string;
  /** Les documents sans appareil nommé arrivent dans un groupe au nom vide. */
  paquets: { sous_rubrique: string | null; documents: Document[] }[];
  /** Le compte total de la rubrique, paquets confondus. */
  nombre: number;
}

/**
 * Groupe par rubrique dans l'ordre de RUBRIQUES, puis par appareil à
 * l'intérieur. Une rubrique sans document n'apparaît pas : une page qui montre
 * des rayons vides donne l'impression d'une bibliothèque en travaux.
 */
export function grouper(documents: readonly Document[]): GroupeDeDocuments[] {
  const groupes: GroupeDeDocuments[] = [];

  for (const r of RUBRIQUES) {
    const dedans = documents.filter((d) => d.rubrique === r.code);
    if (dedans.length === 0) continue;

    const parAppareil = new Map<string, Document[]>();
    for (const d of dedans) {
      const cle = d.sous_rubrique ?? '';
      const liste = parAppareil.get(cle);
      if (liste) liste.push(d);
      else parAppareil.set(cle, [d]);
    }

    const paquets = [...parAppareil.entries()]
      .map(([cle, liste]) => ({
        sous_rubrique: cle === '' ? null : cle,
        documents: [...liste].sort(comparerDocuments),
      }))
      /* Les documents sans appareil nommé passent en premier : ce sont les
         généralités de la rubrique, avant d'entrer dans le détail. */
      .sort((a, b) => {
        if (a.sous_rubrique === null) return -1;
        if (b.sous_rubrique === null) return 1;
        return a.sous_rubrique.localeCompare(b.sous_rubrique, 'fr');
      });

    groupes.push({
      rubrique: r.code,
      libelle: r.libelle,
      sous_titre: r.sous_titre,
      paquets,
      nombre: dedans.length,
    });
  }

  return groupes;
}

/** Le rang d'abord, le titre pour trancher les égalités. */
export function comparerDocuments(a: Document, b: Document): number {
  if (a.rang !== b.rang) return a.rang - b.rang;
  return a.titre.localeCompare(b.titre, 'fr');
}

export function rangDeRubrique(code: Rubrique): number {
  return RANG_DE_RUBRIQUE.get(code) ?? RUBRIQUES.length;
}

/* ------------------------------------------------------------------------- */
/* Dire                                                                      */
/* ------------------------------------------------------------------------- */

/**
 * « 2,6 Mo », « 718 Ko ». On ne descend pas sous le kilo-octet : personne n'a
 * besoin de savoir qu'un PDF pèse 1 324 octets.
 */
export function poidsLisible(octets: number | null): string | null {
  if (octets === null || octets <= 0) return null;
  const ko = octets / 1024;
  if (ko < 1000) return `${Math.round(ko)} Ko`;
  const mo = ko / 1024;
  return `${mo.toFixed(mo < 10 ? 1 : 0).replace('.', ',')} Mo`;
}

/**
 * Le nom du fichier tel qu'il arrive sur le téléphone. On repart du titre, pas
 * du nom d'origine : « Formation-I-SHAPE-ESTHETIC-Guide-Pratique (1).pdf » ne
 * dit rien à personne, et le « (1) » est la trace d'un doublon.
 */
export function nomDeTelechargement(d: Document): string {
  const base = d.titre
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const extension = d.genre === 'video' ? 'mp4' : 'pdf';
  return `${base || 'document'}.${extension}`;
}

/** Un document stocké s'ouvre par une URL signée ; un lien s'ouvre tel quel. */
export function estUnFichier(d: Document): boolean {
  return d.chemin !== null;
}
