/**
 * Fiche site commune NOVA (modèle Nova Pass) — FICHIER IDENTIQUE DANS TOUTES LES APPLICATIONS.
 * Ne pas le modifier dans un seul projet : le changer partout en même temps.
 *
 * Le Nova Store est la seule source des sites. À chaque création, modification, ouverture ou retrait
 * d'une application, désactivation ou suppression, il envoie la fiche complète à chaque application :
 *   POST <application>/api/public/sites/sync
 *   en-têtes : x-nova-horodatage (ms), x-nova-signature
 *   signature : HMAC-SHA256 Base64URL de `${horodatage}.${corps exact}`, clé du mois dérivée de
 *               NOVA_STORE_SSO_SECRET (HMAC-SHA256 de « nova-sync:AAAA-MM »), mois courant ou précédent.
 *   corps : { "sites": [FicheSite, …] }
 *
 * Règles côté application :
 *  - l'identifiant est celui du Store, partout ; un site n'est jamais reconnu par son nom ;
 *  - création si absent, mise à jour sinon ; un champ vide ou absent n'efface jamais une donnée ;
 *  - actif = false : site masqué / connexion de l'accueil refusée ;
 *  - supprime = true : site archivé (inactif), son historique n'est jamais effacé.
 */

export type FicheSite = {
  id: string;
  nom: string;
  adresse?: string | null;
  code_postal?: string | null;
  ville?: string | null;
  email_accueil?: string | null;
  /** Adresse https publique du logo du site (ou image data:… héritée de Nova Pass). */
  logo_url?: string | null;
  actif: boolean;
  supprime?: boolean;
  /** Codes des applications ouvertes au site dans le Store (pass, desk, space…). */
  applications: string[];
  /** Identifiant du site dans Nova Pass, s'il diffère (sites historiques). */
  pass_site_id?: string | null;
};

export const FENETRE_FICHE_MS = 5 * 60_000;
const enc = new TextEncoder();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function b64url(o: Uint8Array): string {
  let s = "";
  for (const x of o) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function hmac(cle: string, texte: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(cle), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(texte))));
}
function egal(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function mois(maintenant: number): string {
  return new Date(maintenant).toISOString().slice(0, 7);
}
function moisAvant(m: string): string {
  const [a, n] = m.split("-").map(Number) as [number, number];
  return n === 1 ? `${a - 1}-12` : `${a}-${String(n - 1).padStart(2, "0")}`;
}
const cleMois = (secret: string, m: string) => hmac(secret, `nova-sync:${m}`);

/** Prépare l'envoi signé (utilisé par le Store). */
export async function signerFiches(secret: string, sites: FicheSite[], maintenant = Date.now()) {
  if (secret.length < 32) throw new Error("Clé partagée NOVA_STORE_SSO_SECRET absente ou trop courte.");
  const body = JSON.stringify({ sites });
  const horodatage = String(maintenant);
  const signature = await hmac(await cleMois(secret, mois(maintenant)), `${horodatage}.${body}`);
  return {
    body,
    headers: { "Content-Type": "application/json", "x-nova-horodatage": horodatage, "x-nova-signature": signature },
  };
}

/** Vérifie un envoi reçu (utilisé par les applications). */
export async function verifierFiches(
  secret: string,
  horodatage: string | null,
  signature: string | null,
  corps: string,
  maintenant = Date.now(),
): Promise<boolean> {
  if (secret.length < 32 || !horodatage || !signature || !/^\d{10,15}$/.test(horodatage)) return false;
  if (Math.abs(maintenant - Number(horodatage)) > FENETRE_FICHE_MS) return false;
  const m = mois(maintenant);
  for (const x of [m, moisAvant(m)]) {
    if (egal(await hmac(await cleMois(secret, x), `${horodatage}.${corps}`), signature)) return true;
  }
  return false;
}

const texte = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};

/** Lit et contrôle le corps reçu ; renvoie null s'il est invalide. Les champs vides deviennent null. */
export function lireFiches(json: unknown): FicheSite[] | null {
  const liste = (json as { sites?: unknown } | null)?.sites;
  if (!Array.isArray(liste) || liste.length === 0 || liste.length > 500) return null;
  const sortie: FicheSite[] = [];
  for (const brut of liste) {
    const s = (brut ?? {}) as Partial<Record<keyof FicheSite, unknown>>;
    const id = typeof s.id === "string" && UUID.test(s.id) ? s.id.toLowerCase() : null;
    const nom = texte(s.nom, 200);
    if (!id || !nom) return null;
    const email = texte(s.email_accueil, 255);
    const logo = typeof s.logo_url === "string" && /^(https:\/\/|data:image\/)/.test(s.logo_url) ? s.logo_url.slice(0, 800_000) : null;
    const pass = typeof s.pass_site_id === "string" && UUID.test(s.pass_site_id) ? s.pass_site_id.toLowerCase() : null;
    sortie.push({
      id,
      nom,
      adresse: texte(s.adresse, 300),
      code_postal: texte(s.code_postal, 20),
      ville: texte(s.ville, 120),
      email_accueil: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email.toLowerCase() : null,
      logo_url: logo,
      actif: s.actif !== false && s.supprime !== true,
      supprime: s.supprime === true,
      applications: Array.isArray(s.applications)
        ? s.applications.filter((a): a is string => typeof a === "string" && /^[a-z]{2,20}$/.test(a))
        : [],
      pass_site_id: pass,
    });
  }
  return sortie;
}

/**
 * Champs à écrire : seulement ceux qui ont une valeur (une valeur vide n'efface jamais).
 * `colonnes` fait correspondre chaque champ de la fiche à la colonne locale (ou null si l'application ne l'a pas).
 */
export function champsAEcrire(
  f: FicheSite,
  colonnes: Partial<Record<"nom" | "adresse" | "code_postal" | "ville" | "email_accueil" | "logo_url" | "actif", string | null>>,
): Record<string, string | boolean> {
  const sortie: Record<string, string | boolean> = {};
  for (const [champ, colonne] of Object.entries(colonnes)) {
    if (!colonne) continue;
    const v = (f as unknown as Record<string, unknown>)[champ as string];
    if (champ === "actif") sortie[colonne] = f.actif;
    else if (typeof v === "string" && v) sortie[colonne] = v;
  }
  return sortie;
}

/** Réponse type d'une application : bilan par site. */
export type BilanFiche = { id: string; resultat: "cree" | "mis_a_jour" | "archive" | "ignore"; raison?: string };
