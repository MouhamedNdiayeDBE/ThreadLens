# ThreadLens 0.2.6

ThreadLens est une bibliothèque personnelle pour enregistrer, annoter, organiser et retrouver des liens. Le stockage de la bibliothèque reste local dans IndexedDB ; Cloudflare Workers sert le site et l'extraction de métadonnées publiques sur la même origine.

## Développement web

```bash
npm install
npm run dev
```

Ouvrir `http://localhost:5173/#/library`.

## Tests et production

```bash
npm run test:server
npm test
npm run typecheck
npm run build
```

En production, le Worker `threadlens` sert `dist/` via Workers Static Assets et traite `/healthz` et `POST /api/metadata` dans le même Worker. Le sous-domaine personnalisé `threadlens.scholasync.com` est déclaré dans `wrangler.toml`. Aucun VPS, Render, Pages séparé, conteneur, base de données ou stockage externe n'est requis.

Pour le client web, la variable `VITE_METADATA_API_BASE_URL` peut être vide (API de même origine) ou pointer vers l'origine de l'API.

## Données et confidentialité

- Les contenus, notes, tags, collections, relations, passages surlignés, préférences et historique restent dans IndexedDB sur l'appareil.
- Lorsqu'une URL valide est saisie, l'application demande des métadonnées publiques via l'API ThreadLens.
- L'API valide les destinations DNS, refuse les plages IP privées/réservées et revalide les redirections.
- Pas de compte, publicité ou analytics tiers dans le code fourni.
- `public/sw.js` est l’unique source du service worker. Il ne met jamais en cache l’API ou le health check.

## Déploiement Cloudflare Workers

Voir `docs/CLOUDFLARE-WORKERS-DEPLOY-FR.md`. La commande de publication est `npm run deploy:cloudflare`, après correction du lockfile, tests, build et authentification Wrangler.

## État de livraison

L'API et le Worker ont passé 35 tests Node. Le lockfile fourni reste incomplet par rapport à `package.json` ; la compilation Vite et la publication doivent attendre sa régénération avec `npm install --package-lock-only` sur une machine connectée, suivie de `npm ci`.
