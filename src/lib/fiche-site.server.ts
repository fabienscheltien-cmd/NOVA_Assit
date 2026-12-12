/**
 * Nova Assist : correspondance entre la fiche site commune et la table sites.
 * Assist utilise déjà l'identifiant du Store. adresse, code_postal, email_accueil, logo_url et actif :
 * colonnes à ajouter par Lovable (docs/lovable/fiche-site-commune.md) ; ignorées en attendant.
 */
import type { ConfigReception } from "@/lib/fiche-site.reception";

export const CONFIG_FICHE_SITE: ConfigReception = {
  code: "assist",
  colonnes: {
    nom: "nom",
    adresse: "adresse",
    code_postal: "code_postal",
    ville: "ville",
    email_accueil: "email_accueil",
    logo_url: "logo_url",
    actif: "actif",
  },
  facultatives: ["adresse", "code_postal", "email_accueil", "logo_url", "actif"],
  rattacherParNom: false,
};
