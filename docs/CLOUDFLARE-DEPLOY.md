# Déploiement ThreadLens sur Cloudflare Workers

Le domaine de production configuré est `https://threadlens.scholasync.com`.
Le site est livré par Workers Static Assets (`dist/`) et le même Worker expose `/api/metadata` et `/healthz`. Le client Android embarque le bundle Web dans l'APK ; il appelle l'API publique ThreadLens sur HTTPS pour l'extraction de métadonnées. Il ne dépend pas d'un `server.url` distant pour afficher l'interface.

## Ressources ciblées

- Worker : `threadlens`.
- Domaine personnalisé : `threadlens.scholasync.com` (rattachement via `routes`/`custom_domain` dans `wrangler.toml`).
- Assets statiques : `dist/`, avec navigation SPA.
- Rate limiting Worker binding : `METADATA_LIMITER`, 30 appels par minute et par clé d'adresse IP, appliqués de façon approximative par localisation Cloudflare. Le binding utilise un namespace ID numérique encodé comme chaîne TOML et une période de 60 secondes.
- Observability Workers Logs et Traces activées.

Aucun Worker ni enregistrement DNS de ThreadLens n'est créé par ce dépôt avant que le workflow soit exécuté. Le déploiement Wrangler attache le domaine personnalisé après publication du Worker. Le workflow ne touche pas aux scripts Workers `ecoleos`, `scholasync-ai`, `scholasync-bac`, `scholasync-foundations` ou `scholasync-restaurant`.

## Secret GitHub requis

Dans `Settings → Secrets and variables → Actions → New repository secret`, créer :

- `CLOUDFLARE_API_TOKEN` : un jeton Cloudflare utilisé uniquement par GitHub Actions. Pour créer le Worker absent et publier ses versions, donner le rôle `Workers Admin` au niveau du compte. Pour rattacher le domaine personnalisé, ajouter `Workers Routes Write` au niveau de la zone `scholasync.com`, ainsi que `Zone Read` pour la découverte de zone. Pour appliquer les migrations avant chaque déploiement, ajouter également `D1:Edit` sur la base `threadlens-prod` ; pour exécuter le workflow mobile de staging, autoriser aussi `threadlens-staging`. Le jeton ne doit être limité à aucune autre ressource que celles nécessaires à ThreadLens. Le domaine personnalisé crée son propre enregistrement DNS et son certificat côté Cloudflare ; aucun CNAME d’origine ni `DNS Edit` n’est nécessaire pour ce flux.

L'identifiant de compte utilisé par le workflow est `d7fdb76575ab4fbc507cfd4d0e7859e9`. Ne jamais placer un jeton dans les fichiers du dépôt.

## Ordre imposé du workflow

`.github/workflows/deploy-threadlens.yml` :

1. régénère le lockfile incomplet depuis `package.json`, installe les paquets, exécute les tests Node/Vitest et le contrôle TypeScript ;
2. applique les migrations D1 en attente sur `threadlens-prod` (`wrangler d1 migrations apply`) avant tout code qui utilise le nouveau schéma ;
3. construit la PWA et déploie `threadlens` avec Wrangler ;
4. attend et vérifie `https://threadlens.scholasync.com/healthz`, `/`, `/privacy` et `/support` ;
5. seulement après succès de ce déploiement, génère le projet Android, construit le bundle embarqué avec `VITE_METADATA_API_BASE_URL=https://threadlens.scholasync.com`, compile l'APK Debug et le publie comme artefact de 30 jours.

Si le secret Cloudflare est absent, expiré ou insuffisamment autorisé, le déploiement échoue et le job APK ne démarre pas. Aucun APK n'est publié en prétendant que l'API distante est déjà disponible.

## Limites de l'API de métadonnées

Le Worker valide le protocole, les ports, les noms locaux et les adresses IP spéciales, résout les enregistrements A/AAAA via `node:dns` et revalide chaque redirection avant de la suivre. Le runtime Workers effectue lui-même la connexion HTTP(S) ; son API `fetch` ne permet pas d'épingler explicitement l'adresse IP vérifiée pour cette requête. Il subsiste donc une fenêtre théorique DNS-rebinding entre la validation A/AAAA et la résolution interne de `fetch`. Ne pas présenter ce contrôle comme une garantie de pinning DNS.


## Abonnements et schéma D1

La migration `0002_google_play_subscriptions.sql` ajoute le statut de migration locale et la table des souscriptions Google Play. Le workflow de production l'applique avant le déploiement du Worker. Le compte de service Google Play et la clé AES de chiffrement restent des secrets du Worker, séparés du jeton GitHub :

- `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`
- `GOOGLE_PLAY_TOKEN_ENCRYPTION_KEY`

Pour le détail du catalogue, de la vérification et des limites de disponibilité, voir `docs/GOOGLE-PLAY-SUBSCRIPTIONS-FR.md`.

À la date de la validation staging du 24 décembre 2026, le jeton GitHub utilisé pour publier le Worker n'avait pas accès à la base D1 staging (API Cloudflare 7403). Le schéma staging a donc été provisionné via la connexion Cloudflare D1 dédiée. Le jeton GitHub doit disposer de `D1:Edit` sur chaque base ciblée avant d'activer l'application automatique des migrations sur cet environnement.
