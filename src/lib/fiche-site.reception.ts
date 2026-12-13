/**
 * Réception de la fiche site commune (voir fiche-site.ts) — FICHIER IDENTIQUE DANS LES APPLICATIONS
 * qui reçoivent les sites du Nova Store. Chaque application ne fournit que sa configuration
 * (noms de ses colonnes) dans src/lib/fiche-site.server.ts.
 *
 * Règles :
 *  - site retrouvé par l'identifiant du Store → mise à jour ;
 *  - sinon, site historique de même nom (créé avant le Store) → son identifiant est remplacé par celui
 *    du Store avec tout son historique (fonction SQL remapper_site) ; si la fonction n'existe pas encore,
 *    le site est mis à jour sur place et signalé « identifiant à unifier » ;
 *  - sinon création avec l'identifiant du Store, seulement si l'application est ouverte au site
 *    (une suppression d'un site inconnu est ignorée) ;
 *  - une valeur vide n'efface jamais ; une colonne facultative absente de la base est ignorée.
 */
import { champsAEcrire, type BilanFiche, type FicheSite } from "@/lib/fiche-site";

type Sb = any;
type Champ = "nom" | "adresse" | "code_postal" | "ville" | "email_accueil" | "logo_url" | "actif";

export type ConfigReception = {
  /** Code de l'application dans le Store : un site n'est créé que s'il lui est ouvert. */
  code: string;
  /** Colonne locale de chaque champ de la fiche (null : l'application ne l'a pas). */
  colonnes: Partial<Record<Champ, string | null>>;
  /** Colonnes qui peuvent ne pas encore exister en base (ajout de schéma en attente). */
  facultatives?: string[];
  /** Rattacher un site historique de même nom (une seule fois) ; false pour Nova Pass. */
  rattacherParNom?: boolean;
  /** Valeurs fixes à la création (ex. lien d'avis vide). */
  aLaCreation?: Record<string, unknown>;
  /** Traitement propre à l'application après écriture (ex. identifiants par application). */
  apres?: (sb: Sb, fiche: FicheSite, idLocal: string) => Promise<void>;
};

const colonneAbsente = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "PGRST204" || e.code === "42703" || /column .* does not exist|Could not find the '.*' column/i.test(e.message ?? ""));

/** Écrit en retirant les colonnes facultatives si la base ne les a pas encore. */
async function ecrire(
  action: (champs: Record<string, unknown>) => Promise<{ error: { code?: string; message?: string } | null }>,
  champs: Record<string, unknown>,
  facultatives: string[],
) {
  let r = await action(champs);
  if (colonneAbsente(r.error) && facultatives.some((c) => c in champs)) {
    const reduits = Object.fromEntries(Object.entries(champs).filter(([k]) => !facultatives.includes(k)));
    r = await action(reduits);
  }
  return r;
}

export async function recevoirFiches(sb: Sb, fiches: FicheSite[], config: ConfigReception): Promise<BilanFiche[]> {
  const bilan: BilanFiche[] = [];
  const fac = config.facultatives ?? [];
  const colNom = config.colonnes.nom ?? "nom";
  for (const f of fiches) {
    const champs: Record<string, unknown> = champsAEcrire(f, config.colonnes);
    try {
      let idLocal: string | null = null;
      let note: string | undefined;
      const { data: parId } = await sb.from("sites").select("id").eq("id", f.id).maybeSingle();
      if (parId) idLocal = f.id;
      if (!idLocal && config.rattacherParNom) {
        const { data: homonymes } = await sb.from("sites").select("id").ilike(colNom, f.nom.replace(/[%_\\]/g, "\\$&")).limit(2);
        if (homonymes?.length === 1) {
          const ancien = homonymes[0].id as string;
          const { error } = await sb.rpc("remapper_site", { ancien, nouveau: f.id });
          if (!error) idLocal = f.id;
          else {
            idLocal = ancien;
            note = "rattaché par le nom, identifiant à unifier";
          }
        }
      }
      if (idLocal) {
        const { error } = await ecrire((c) => sb.from("sites").update(c).eq("id", idLocal), champs, fac);
        if (error) throw new Error(error.message);
        if (config.apres) await config.apres(sb, f, idLocal);
        bilan.push({ id: f.id, resultat: f.supprime ? "archive" : "mis_a_jour", ...(note ? { raison: note } : {}) });
        continue;
      }
      if (f.supprime || !f.applications.includes(config.code)) {
        bilan.push({ id: f.id, resultat: "ignore", raison: f.supprime ? "site inconnu" : "application non ouverte au site" });
        continue;
      }
      const { error } = await ecrire((c) => sb.from("sites").insert({ id: f.id, ...(config.aLaCreation ?? {}), ...c }), champs, fac);
      if (error) throw new Error(error.message);
      if (config.apres) await config.apres(sb, f, f.id);
      bilan.push({ id: f.id, resultat: "cree" });
    } catch (e) {
      bilan.push({ id: f.id, resultat: "ignore", raison: e instanceof Error ? e.message : "erreur" });
    }
  }
  return bilan;
}

/** Corps de la route POST /api/public/sites/sync, identique dans chaque application. */
export async function routeFicheSite(request: Request, config: ConfigReception): Promise<Response> {
  const { lireFiches, verifierFiches } = await import("@/lib/fiche-site");
  const corps = await request.text();
  const ok = await verifierFiches(
    process.env["NOVA_STORE_SSO_SECRET"] ?? "",
    request.headers.get("x-nova-horodatage"),
    request.headers.get("x-nova-signature"),
    corps,
  );
  if (!ok) return new Response("Signature invalide", { status: 401 });
  let json: unknown;
  try {
    json = JSON.parse(corps);
  } catch {
    return new Response("JSON invalide", { status: 400 });
  }
  const fiches = lireFiches(json);
  if (!fiches) return new Response("Données invalides", { status: 400 });
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const bilan = await recevoirFiches(supabaseAdmin, fiches, config);
  const echecs = bilan.filter(
    (b) => b.resultat === "ignore" && b.raison !== "site inconnu" && b.raison !== "application non ouverte au site",
  );
  return Response.json({ ok: echecs.length === 0, bilan }, { status: echecs.length === fiches.length ? 500 : 200 });
}
