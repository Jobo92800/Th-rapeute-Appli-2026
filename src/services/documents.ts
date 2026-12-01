import { supabase } from '../lib/supabase';
import type { Document, GenreDeDocument, Rubrique } from '../domain/documents';

/*
  L'accès à la bibliothèque.

  La base décide seule de ce qu'elle rend : une thérapeute reçoit les
  documents communs et ceux de SON centre, la direction reçoit tout, archives
  comprises. On ne filtre donc pas par centre ici — ce serait une deuxième
  vérité à tenir à jour à côté de la première.
*/

const COLONNES =
  'id, titre, description, rubrique, sous_rubrique, centre_id, genre, chemin, lien, taille_octets, rang, archive, mis_a_jour_le';

export async function lireLesDocuments(): Promise<Document[]> {
  const { data, error } = await supabase
    .from('documents')
    .select(COLONNES)
    .order('rang', { ascending: true })
    .order('titre', { ascending: true });
  if (error) throw error;
  return (data ?? []) as Document[];
}

/**
 * Les URL signées de tous les fichiers, en UN SEUL appel.
 *
 * LE PIÈGE QU'ON ÉVITE AINSI : signer au moment du clic oblige à attendre la
 * réponse avant d'ouvrir l'onglet, et Safari — surtout sur iPhone — bloque
 * une ouverture d'onglet qui ne suit pas immédiatement le geste de la
 * thérapeute. En signant tout d'avance, chaque document est un vrai lien :
 * il s'ouvre, se partage, s'enregistre, comme n'importe quel lien du web.
 *
 * Les URL valent une heure. Au-delà, la page se recharge et les resigne.
 */
export async function urlsDesDocuments(
  chemins: readonly string[],
): Promise<Map<string, string>> {
  if (chemins.length === 0) return new Map();
  const { data, error } = await supabase.storage
    .from('documents')
    .createSignedUrls([...chemins], 3600);
  if (error) throw error;
  const par = new Map<string, string>();
  for (const l of data ?? []) {
    if (l.signedUrl && l.path) par.set(l.path, l.signedUrl);
  }
  return par;
}

/**
 * La même URL, mais le navigateur enregistre au lieu d'afficher. Supabase
 * lit le paramètre `download` et renvoie le fichier en pièce jointe.
 */
export function versLeTelechargement(url: string, nom: string): string {
  return `${url}&download=${encodeURIComponent(nom)}`;
}

/* ------------------------------------------------------------------------- */
/* Côté direction                                                             */
/* ------------------------------------------------------------------------- */

export interface NouveauDocument {
  titre: string;
  description: string | null;
  rubrique: Rubrique;
  sous_rubrique: string | null;
  centre_id: string | null;
  genre: GenreDeDocument;
  rang: number;
}

/**
 * Dépose le fichier puis écrit la fiche. Dans cet ordre : une fiche sans
 * fichier donnerait une ligne qui ne s'ouvre pas, alors qu'un fichier sans
 * fiche n'est qu'un octet perdu dans un seau privé.
 *
 * Le chemin porte un identifiant tiré au sort, pas le nom d'origine : deux
 * centres peuvent déposer « Tarifs des soins.pdf » le même jour.
 */
export async function ajouterUnDocument(
  fiche: NouveauDocument,
  fichier: File,
): Promise<Document> {
  const extension = fichier.name.split('.').pop()?.toLowerCase() ?? 'pdf';
  const chemin = `${fiche.rubrique}/${crypto.randomUUID()}.${extension}`;

  const { error: erreurDepot } = await supabase.storage
    .from('documents')
    .upload(chemin, fichier, { contentType: fichier.type || undefined, upsert: false });
  if (erreurDepot) throw erreurDepot;

  const { data, error } = await supabase
    .from('documents')
    .insert({ ...fiche, chemin, taille_octets: fichier.size })
    .select(COLONNES)
    .single();

  if (error) {
    /* La fiche a échoué : on ne laisse pas le fichier derrière nous. */
    await supabase.storage.from('documents').remove([chemin]);
    throw error;
  }
  return data as Document;
}

/** Un tableau Google reste chez Google : on n'en garde qu'un lien. */
export async function ajouterUnLien(
  fiche: NouveauDocument,
  lien: string,
): Promise<Document> {
  const { data, error } = await supabase
    .from('documents')
    .insert({ ...fiche, lien, genre: 'lien' as GenreDeDocument })
    .select(COLONNES)
    .single();
  if (error) throw error;
  return data as Document;
}

export async function modifierUnDocument(
  id: string,
  champs: Partial<NouveauDocument> & { archive?: boolean },
): Promise<void> {
  const { error } = await supabase.from('documents').update(champs).eq('id', id);
  if (error) throw error;
}

/**
 * Remplace le fichier d'un document existant en gardant sa fiche, son rang et
 * sa place dans la bibliothèque. L'ancien fichier part après que le nouveau
 * soit arrivé, jamais avant.
 */
export async function remplacerLeFichier(d: Document, fichier: File): Promise<void> {
  if (d.chemin === null) throw new Error("Ce document est un lien : il n'a pas de fichier.");

  const extension = fichier.name.split('.').pop()?.toLowerCase() ?? 'pdf';
  const nouveau = `${d.rubrique}/${crypto.randomUUID()}.${extension}`;

  const { error: erreurDepot } = await supabase.storage
    .from('documents')
    .upload(nouveau, fichier, { contentType: fichier.type || undefined, upsert: false });
  if (erreurDepot) throw erreurDepot;

  const { error } = await supabase
    .from('documents')
    .update({ chemin: nouveau, taille_octets: fichier.size })
    .eq('id', d.id);
  if (error) {
    await supabase.storage.from('documents').remove([nouveau]);
    throw error;
  }
  await supabase.storage.from('documents').remove([d.chemin]);
}

/**
 * Retire le document de la bibliothèque. Le fichier part avec : garder un PDF
 * de 49 Mo dont plus aucune fiche ne parle, c'est payer pour rien.
 */
export async function supprimerUnDocument(d: Document): Promise<void> {
  const { error } = await supabase.from('documents').delete().eq('id', d.id);
  if (error) throw error;
  if (d.chemin !== null) {
    await supabase.storage.from('documents').remove([d.chemin]);
  }
}
