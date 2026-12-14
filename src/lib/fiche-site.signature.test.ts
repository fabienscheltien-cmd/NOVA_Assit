import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signerFiches, verifierFiches } from "./fiche-site";
import { routeFicheSite, type ConfigReception } from "./fiche-site.reception";

const SECRET = "s".repeat(48);
const AUTRE = "a".repeat(48);
const fiche = { id: "11111111-1111-4111-8111-111111111111", nom: "Site test", applications: ["assist"] } as never;
const config: ConfigReception = { code: "assist", colonnes: { nom: "nom" } };

const envoyer = (body: string, headers: Record<string, string>) =>
  routeFicheSite(new Request("http://localhost/api/public/sites/sync", { method: "POST", body, headers }), config);

describe("route /api/public/sites/sync : signature clé du mois", () => {
  beforeEach(() => {
    vi.stubEnv("NOVA_STORE_SSO_SECRET", SECRET);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("refuse un envoi sans signature", async () => {
    const { body, headers } = await signerFiches(SECRET, [fiche]);
    const { ["x-nova-signature"]: _s, ...h } = headers;
    expect((await envoyer(body, h)).status).toBe(401);
  });

  it("refuse un envoi sans horodatage", async () => {
    const { body, headers } = await signerFiches(SECRET, [fiche]);
    const { ["x-nova-horodatage"]: _h, ...h } = headers;
    expect((await envoyer(body, h)).status).toBe(401);
  });

  it("refuse une signature faite avec un autre secret", async () => {
    const { body, headers } = await signerFiches(AUTRE, [fiche]);
    expect((await envoyer(body, headers)).status).toBe(401);
  });

  it("refuse une signature illisible", async () => {
    const { body, headers } = await signerFiches(SECRET, [fiche]);
    expect((await envoyer(body, { ...headers, "x-nova-signature": "abc" })).status).toBe(401);
  });

  it("refuse un corps modifié après signature", async () => {
    const { headers } = await signerFiches(SECRET, [fiche]);
    expect((await envoyer('{"sites":[]}', headers)).status).toBe(401);
  });

  it("refuse un envoi de plus de 5 minutes", async () => {
    const { body, headers } = await signerFiches(SECRET, [fiche], Date.now() - 6 * 60_000);
    expect((await envoyer(body, headers)).status).toBe(401);
  });

  it("refuse tout si le secret du serveur est absent", async () => {
    const { body, headers } = await signerFiches(SECRET, [fiche]);
    vi.stubEnv("NOVA_STORE_SSO_SECRET", "");
    expect((await envoyer(body, headers)).status).toBe(401);
  });

  it("laisse passer une bonne signature jusqu'au contrôle des données", async () => {
    const corps = '{"sites":[]}';
    const t = String(Date.now());
    const { headers } = await signerFiches(SECRET, [fiche]);
    // signature correcte d'un corps sans site : franchit la signature puis 400 « Données invalides »
    const bon = await signerFiches(SECRET, [] as never);
    expect(bon.body).toBe(corps);
    expect(headers["x-nova-horodatage"]).toBe(t);
    expect((await envoyer(corps, bon.headers)).status).toBe(400);
  });
});

describe("clé du mois : changement de mois", () => {
  it("accepte la clé du mois précédent juste après le changement de mois", async () => {
    const s = await signerFiches(SECRET, [fiche], Date.parse("2026-11-30T23:58:00Z"));
    const ok = await verifierFiches(SECRET, s.headers["x-nova-horodatage"], s.headers["x-nova-signature"], s.body, Date.parse("2026-12-01T00:01:00Z"));
    expect(ok).toBe(true);
  });

  it("refuse une clé plus ancienne que le mois précédent", async () => {
    const s = await signerFiches(SECRET, [fiche], Date.parse("2026-10-15T12:00:00Z"));
    const ok = await verifierFiches(SECRET, s.headers["x-nova-horodatage"], s.headers["x-nova-signature"], s.body, Date.parse("2026-12-14T12:00:00Z"));
    expect(ok).toBe(false);
  });
});
