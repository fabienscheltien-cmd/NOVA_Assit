import { createFileRoute } from "@tanstack/react-router";

/** Fiche site commune envoyée par le Nova Store (signée, clé du mois). Voir src/lib/fiche-site.ts. */
export const Route = createFileRoute("/api/public/sites/sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { routeFicheSite } = await import("@/lib/fiche-site.reception");
        const { CONFIG_FICHE_SITE } = await import("@/lib/fiche-site.server");
        return routeFicheSite(request, CONFIG_FICHE_SITE);
      },
    },
  },
});
