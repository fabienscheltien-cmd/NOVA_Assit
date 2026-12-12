# Consigne à donner à Lovable — fiche site commune (Nova Assist)

Le Nova Store envoie désormais la fiche site commune (modèle Nova Pass) à `POST /api/public/sites/sync`,
signée avec la clé du mois (code : `src/lib/fiche-site.ts`, `src/lib/fiche-site.reception.ts`,
`src/lib/fiche-site.server.ts`). Le code fonctionne déjà avec la base actuelle (nom et ville) ; les autres
colonnes sont ignorées tant qu'elles n'existent pas.

**À copier dans Lovable :**

> Ajoute à la table `public.sites`, sans rien modifier d'autre : `adresse text`, `code_postal text`,
> `email_accueil text`, `logo_url text` (toutes nullables) et `actif boolean not null default true`.
> Un site dont `actif` vaut false (désactivé ou supprimé dans le Nova Store) n'apparaît plus dans le choix
> des sites et son accueil ne peut plus ouvrir Assist ; ses livrets et questions sont conservés.
> Affiche le logo du site (`logo_url`) à côté de son nom dans l'en-tête quand il existe.
