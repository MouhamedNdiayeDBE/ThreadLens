# ThreadLens 0.2.10 — Web + Android

ThreadLens est une bibliothèque personnelle pour enregistrer, annoter, organiser et retrouver des liens. Cloudflare D1 conserve les espaces et les fiches ; IndexedDB sert de cache local et de file de synchronisation hors connexion. Aucun compte e-mail n'est nécessaire : chaque espace utilise une clé privée dont seule l'empreinte est conservée côté serveur.

## Parcours public et application

- La racine / sert la landing page publique et les tarifs XOF.
- Le bouton « Commencer gratuitement » ouvre l'application hash-routed et son onboarding ; aucun espace n'est créé tant que le visiteur n'entre pas dans l'application.
- /terms/, /privacy et /support sont des pages publiques.
- Le checkout SasPay est réservé au site Web. Android affiche les droits actifs mais ne propose aucun achat SasPay ni lien externe.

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

La production utilise Cloudflare Workers Static Assets : `dist/` sert la PWA et `worker/index.js` expose `/healthz`, l'extraction `POST /api/metadata` et les API privées de bibliothèque (`/api/workspace`, `/api/library`). Cloudflare D1 (`threadlens-prod`) conserve les espaces anonymes et les contenus. Le schéma est versionné dans `migrations/`. Le domaine personnalisé est `https://threadlens.scholasync.com` (déclaré dans `wrangler.toml`). Le serveur Node `npm start` reste disponible pour le développement et les tests hors Workers ; il n’est pas requis en production. Le service worker `/sw.js` est servi avec `Cache-Control: no-store`.

Pour le client web, la variable `VITE_METADATA_API_BASE_URL` peut être vide (API de même origine) ou pointer vers l'origine de l'API. Pour Android release, le script utilise par défaut `https://threadlens.scholasync.com`.

## Android Capacitor

Le projet est préparé pour Capacitor 9.2 (Android Studio 2026.1.4 minimum, compile/target API 37, minSdk 26) :

```bash
npm install --package-lock-only
npm ci
npm run android:setup
npx cap sync android
```

Puis ouvrir `android/` dans Android Studio. L'application doit charger les fichiers Vite embarqués dans `dist/` ; aucun `server.url` distant n'est configuré. Les intents Android `SEND` et `VIEW`, le bouton retour et l'import/export natif sont implémentés dans `android-template/` et `src/integrations/`.

La release signée exige une clé d'envoi existante et les variables sécurisées listées dans `docs/ANDROID-RELEASE-FR.md` :

```bash
npm run android:release
```

## Identité graphique

- Logo officiel : télescope option 2 à deux pieds inclinés.
- Palette : indigo, violet et lavande.
- Deux espaces principaux : Bibliothèque et Paramètres.
- Thèmes clair, sombre et coloré.
- Police Inter locale, quatre fontes WOFF2 locales 400/500/600/700 avec licence OFL dans `public/assets/fonts/`.

Le fichier variable Inter n'était pas présent dans l'archive fournie ; quatre fontes statiques sont utilisées et aucun CDN n'est utilisé. Le type Node est ajouté pour le typage de `vite.config.ts`.

## Données et confidentialité

- Les contenus, notes, tags, collections, relations, passages surlignés, préférences et historique sont sauvegardés dans Cloudflare D1 ; une copie IndexedDB reste disponible pour l'accès local et la synchronisation hors connexion. La clé privée de l'espace reste dans IndexedDB, jamais dans localStorage.
- Lorsqu'une URL valide est saisie dans le formulaire, une extraction de métadonnées publiques démarre automatiquement après environ 500 ms. L'URL et la plateforme sont envoyées en HTTPS à l'API ThreadLens.
- Les aperçus d'image sont chargés directement depuis leur hébergeur lorsque l'utilisateur les affiche.
- Pas de compte, publicité ou analytics tiers dans le code fourni.
- `public/sw.js` est l’unique source du service worker (Vite le copie depuis `public/`) : il pré-cache la coque de l’application et les pages légales, puis met en cache les ressources locales consultées. Il ne traite jamais `/api/*`, `/healthz`, `/sw.js`, les requêtes avec paramètres ni les requêtes inter-origines. Les modifications hors connexion sont mises en file dans IndexedDB et synchronisées au retour du réseau.
- Les pages `/privacy` et `/support` et le service worker sont servis depuis `public/`.

## Déploiement Cloudflare

Le workflow `.github/workflows/deploy-threadlens.yml` reste dédié au **staging** : tests, Worker staging, smoke tests, parcours mobile et APK staging.

La **production** est centralisée dans le dépôt [EcoleOS](https://github.com/MouhamedNdiayeDBE/EcoleOS), workflow `.github/workflows/threadlens-production.yml`. Il réutilise les secrets Cloudflare déjà configurés dans l'environnement `production` d'EcoleOS. Aucun jeton Worker ou D1 supplémentaire n'est requis dans le dépôt ThreadLens pour publier `https://threadlens.scholasync.com`.

Le lancement reste manuel depuis EcoleOS → Actions → **ThreadLens — production via EcoleOS**, sur `main`, avec la confirmation exacte `DEPLOY_THREADLENS_PRODUCTION`. Le workflow teste et construit ThreadLens, applique les migrations ciblées sur `threadlens-prod`, publie le Worker, vérifie les pages/API et compile l'APK associé au commit publié.

Le jeton Cloudflare partagé doit avoir les droits Workers nécessaires et `Account D1 Edit`. Cette permission D1 couvre les bases de tout le compte Cloudflare (actuellement production et staging), même si la commande centrale ne migre que `threadlens-prod`. Voir `docs/CLOUDFLARE-DEPLOY.md` pour les détails et les garde-fous.

## Paiement SasPay

Le site Web peut ouvrir un checkout SasPay hébergé. Le Worker vérifie la session, la transaction, le montant et la devise avant d'accorder 30 jours d'accès. Le renouvellement est manuel ; aucune charge automatique n'est configurée. Les prix de lancement proposés sont 1 500 XOF (Plus) et 4 500 XOF (Pro), modifiables via SASPAY_PLUS_AMOUNT_XOF et SASPAY_PRO_AMOUNT_XOF.

Secrets Worker à configurer séparément : SASPAY_API_KEY sandbox sur staging et live sur production. La disponibilité effective exige un compte marchand SasPay validé et une clé correspondant au mode configuré. Voir docs/CLOUDFLARE-DEPLOY.md et docs/SASPAY-INTEGRATION-FR.md.

## Fichiers de livraison

- `README-DELIVERY-FR.md` : état global et limites constatées.
- `docs/ACQUISITION-STRATEGY-FR.md` : positionnement, vidéos organiques, aha moment et mesure du funnel avant les ads.
- `docs/GOOGLE-PLAY-FR.md` : textes et éléments de fiche Play.
- `docs/DATA-SAFETY-DRAFT.md` : flux à reporter et à valider dans Data safety.
- `docs/ANDROID-RELEASE-FR.md` : clés, signature et builds APK/AAB.
- `docs/QA-RESULTS.md` : résultats PASS/BLOCKED exécutés.

Avant tout build, `npm run verify:lockfile` vérifie que `package-lock.json` correspond exactement aux dépendances du `package.json`. Le lockfile de l’archive initiale ne contenait pas encore les sept dépendances Capacitor/Node ajoutées ; le workflow le régénère sur le runner connecté avant `npm ci`, puis persiste le lockfile corrigé dans le dépôt.
