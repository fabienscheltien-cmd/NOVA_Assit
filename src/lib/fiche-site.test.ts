// Test du contrat commun — identique dans toutes les applications.
import { describe, expect, it } from "vitest";
import { champsAEcrire, lireFiches, signerFiches, verifierFiches, type FicheSite } from "./fiche-site";

const secret = "cle-de-test-synchronisation-32-caracteres";
const fiche: FicheSite = {
  id: "9b6be6e4-c9a6-4565-a177-a8405aac8aba",
  nom: "Seine Avenue",
  adresse: "12 avenue des Grésillons",
  code_postal: "92600",
  ville: "Asnières-sur-Seine",
  email_accueil: "accueil.seine@nova-serenity.fr",
  logo_url: "https://exemple.supabase.co/storage/v1/object/public/logos-sites/x.png",
  actif: true,
  applications: ["pass", "desk"],
};

describe("fiche site commune", () => {
  it("signe et vérifie avec la clé du mois (et accepte le mois précédent)", async () => {
    const t = Date.UTC(2026, 11, 31, 23, 59);
    const { body, headers } = await signerFiches(secret, [fiche], t);
    expect(await verifierFiches(secret, headers["x-nova-horodatage"], headers["x-nova-signature"], body, t)).toBe(true);
    // Bascule au 1er janvier : la clé de décembre reste acceptée.
    expect(await verifierFiches(secret, headers["x-nova-horodatage"], headers["x-nova-signature"], body, t + 2 * 60_000)).toBe(true);
  });
  it("refuse un corps modifié, une mauvaise clé ou un envoi trop ancien", async () => {
    const t = Date.UTC(2026, 11, 12);
    const { body, headers } = await signerFiches(secret, [fiche], t);
    const h = headers["x-nova-horodatage"];
    const sig = headers["x-nova-signature"];
    expect(await verifierFiches(secret, h, sig, body.replace("Seine", "Seyne"), t)).toBe(false);
    expect(await verifierFiches(secret.replace("c", "k"), h, sig, body, t)).toBe(false);
    expect(await verifierFiches(secret, h, sig, body, t + 10 * 60_000)).toBe(false);
  });
  it("lit la fiche, vide les champs vides et rejette un identifiant invalide", () => {
    const r = lireFiches({ sites: [{ ...fiche, adresse: "  ", email_accueil: "pas-un-email" }] });
    expect(r?.[0]).toMatchObject({ id: fiche.id, nom: "Seine Avenue", adresse: null, email_accueil: null, actif: true });
    expect(lireFiches({ sites: [{ ...fiche, id: "abc" }] })).toBeNull();
    expect(lireFiches({ sites: [] })).toBeNull();
  });
  it("une suppression rend le site inactif", () => {
    expect(lireFiches({ sites: [{ ...fiche, supprime: true }] })?.[0]).toMatchObject({ actif: false, supprime: true });
  });
  it("n'écrit que les champs renseignés, sous le nom de colonne local", () => {
    const f = { ...fiche, adresse: null };
    expect(champsAEcrire(f, { nom: "name", adresse: "address", ville: "city", actif: "active", logo_url: null })).toEqual({
      name: "Seine Avenue",
      city: "Asnières-sur-Seine",
      active: true,
    });
  });
});
