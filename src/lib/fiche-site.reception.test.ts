// Test de la réception commune — identique dans les applications qui reçoivent les sites.
import { describe, expect, it } from "vitest";
import { recevoirFiches, type ConfigReception } from "./fiche-site.reception";
import type { FicheSite } from "./fiche-site";

type Ligne = Record<string, unknown>;

/** Base minimale en mémoire, avec les seuls appels utilisés par la réception. */
function fausseBase(sites: Ligne[], opts: { rpc?: boolean; colonnes?: string[] } = {}) {
  const appels: string[] = [];
  const verif = (champs: Ligne) => {
    const inconnue = opts.colonnes && Object.keys(champs).find((k) => !opts.colonnes!.includes(k));
    return inconnue ? { code: "PGRST204", message: `Could not find the '${inconnue}' column` } : null;
  };
  const sb = {
    rpc: async (_nom: string, a: { ancien: string; nouveau: string }) => {
      appels.push("rpc");
      if (!opts.rpc) return { error: { message: "absente" } };
      const s = sites.find((x) => x["id"] === a.ancien)!;
      s["id"] = a.nouveau;
      return { error: null };
    },
    from: () => {
      let filtre: (l: Ligne) => boolean = () => true;
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => ((filtre = (l) => l[c] === v), q),
        ilike: (c: string, v: string) => ((filtre = (l) => String(l[c]).toLowerCase() === v.toLowerCase()), q),
        limit: async () => ({ data: sites.filter(filtre) }),
        maybeSingle: async () => ({ data: sites.find(filtre) ?? null }),
        update: (champs: Ligne) => ({
          eq: async (c: string, v: unknown) => {
            const e = verif(champs);
            if (e) return { error: e };
            appels.push("update");
            Object.assign(sites.find((l) => l[c] === v)!, champs);
            return { error: null };
          },
        }),
        insert: async (l: Ligne) => {
          const e = verif(l);
          if (e) return { error: e };
          appels.push("insert");
          sites.push({ ...l });
          return { error: null };
        },
      };
      return q;
    },
  };
  return { sb, sites, appels };
}

const ID = "9b6be6e4-c9a6-4565-a177-a8405aac8aba";
const fiche = (x: Partial<FicheSite> = {}): FicheSite => ({ id: ID, nom: "Iéna", ville: "Paris", actif: true, applications: ["desk"], ...x });
const config: ConfigReception = {
  code: "desk",
  colonnes: { nom: "name", ville: "ville", logo_url: "logo_url", actif: "active" },
  facultatives: ["logo_url"],
  rattacherParNom: true,
};

describe("réception de la fiche site", () => {
  it("met à jour par identifiant sans effacer un champ vide", async () => {
    const b = fausseBase([{ id: ID, name: "Ancien nom", ville: "Paris" }]);
    const r = await recevoirFiches(b.sb, [fiche({ nom: "Iéna", ville: null })], config);
    expect(r[0]!.resultat).toBe("mis_a_jour");
    expect(b.sites[0]).toMatchObject({ name: "Iéna", ville: "Paris", active: true });
  });
  it("rattache un site historique de même nom à l'identifiant du Store", async () => {
    const b = fausseBase([{ id: "ancien", name: "IÉNA" }], { rpc: true });
    const r = await recevoirFiches(b.sb, [fiche({ nom: "iéna" })], config);
    expect(b.sites[0]!["id"]).toBe(ID);
    expect(r[0]!.resultat).toBe("mis_a_jour");
  });
  it("sans la fonction de rattachement : mise à jour sur place, signalée", async () => {
    const b = fausseBase([{ id: "ancien", name: "Iéna" }]);
    const r = await recevoirFiches(b.sb, [fiche()], config);
    expect(b.sites[0]!["id"]).toBe("ancien");
    expect(r[0]!.raison).toBe("rattaché par le nom, identifiant à unifier");
  });
  it("ne crée le site que s'il est ouvert à l'application", async () => {
    const b = fausseBase([]);
    const r = await recevoirFiches(b.sb, [fiche({ applications: ["pass"] })], config);
    expect(b.sites).toHaveLength(0);
    expect(r[0]!.raison).toBe("application non ouverte au site");
    await recevoirFiches(b.sb, [fiche()], config);
    expect(b.sites[0]).toMatchObject({ id: ID, name: "Iéna" });
  });
  it("ignore une colonne facultative absente de la base", async () => {
    const b = fausseBase([], { colonnes: ["id", "name", "ville", "active"] });
    const r = await recevoirFiches(b.sb, [fiche({ logo_url: "https://x.fr/l.png" })], config);
    expect(r[0]!.resultat).toBe("cree");
    expect(b.sites[0]).not.toHaveProperty("logo_url");
  });
  it("une suppression archive le site connu et ignore un site inconnu", async () => {
    const b = fausseBase([{ id: ID, name: "Iéna", active: true }]);
    const r = await recevoirFiches(b.sb, [fiche({ supprime: true, actif: false }), fiche({ id: "1b6be6e4-c9a6-4565-a177-a8405aac8abb", nom: "Autre", supprime: true, actif: false })], config);
    expect(b.sites[0]!["active"]).toBe(false);
    expect(r.map((x) => x.resultat)).toEqual(["archive", "ignore"]);
  });
});
