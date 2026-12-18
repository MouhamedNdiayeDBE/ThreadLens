# ThreadLens 0.2.6 — journal QA

Date d'exécution : 16 décembre 2026. Les résultats ci-dessous reflètent uniquement les commandes réellement exécutées dans l'environnement de travail. Ils ne certifient ni une compilation Gradle, ni l'installation sur un téléphone, ni la disponibilité du domaine de production.

## PASS — exécuté

| Contrôle | Résultat |
|---|---|
| `npm run test:server` | **26/26 PASS** : 1 intégration HTTP, 19 tests extraction/SSRF/statuts amont, 6 tests du service worker et de la configuration Vite. |
| API HTTP locale | PASS : `/healthz`, HSTS, CORS autorisé/refusé, `/privacy`, `/support`, `/sw.js`, `Cache-Control: no-store` pour le worker, méthodes, MIME, URL privée, limitation 429 et absence d'URL/IP dans les journaux applicatifs. |
| Service worker | 6/6 PASS : pré-cache shell/manifest/pages légales, bypass de l'API et de `/healthz`, cache des ressources statiques, navigation de repli hors ligne ; vérification que `public/sw.js` est l'unique source et que les URL avec paramètres, le script worker et les origines externes sont bypassés. Tests par exécution du vrai `public/sw.js` dans un harnais Worker simulé Node ; pas un test Chromium de l'application compilée. |
| Validateur URL client | PASS : 6/6 cas exécutés par transpilation directe du module TypeScript (ports HTTP/HTTPS, ports incohérents, IPv4 locale et URL publique). |
| Règle de ports | PASS côté serveur : refuse HTTPS:80 et HTTP:443, accepte HTTPS:443 et HTTP:80 sur des IP publiques de test. Le même contrôle est codé dans la validation TypeScript et dans le plugin Android ; Vitest n'a pas pu être exécuté. |
| Transpilation syntaxique TypeScript/TSX | PASS : 34 fichiers, 0 diagnostic syntaxique, avec TypeScript global 5.8.3. **Ce n'est pas un typecheck** et ne vérifie pas la résolution des modules. |
| Préparation Android sur fixture | PASS : 29 assertions sur package, namespace, `applicationId`, version, minSdk 26, compileSdk/targetSdk 37, permissions et marqueurs de retrait, filtres SEND/VIEW, activité exportée, `FileProvider` non exporté et ressources. Le dossier fixture temporaire a été supprimé. **Ce n'est pas un build Gradle.** |
| `node --check` | PASS pour les fichiers JavaScript serveur, tests Node et scripts `.mjs` ; `bash -n` passe sur les scripts de déploiement. |
| Scripts de déploiement | PASS : `bash -n deploy/deploy.sh` et `bash -n deploy/rollback.sh`. |
| Ressources statiques | PASS : XML des ressources Android contrôlé sur fixture ; icône PNG RGBA 512 × 512 et bannière PNG RGB 1024 × 500. |

## BLOCKED — dépendances / outils locaux

| Contrôle | Résultat et raison |
|---|---|
| `npm run verify:lockfile` | BLOQUÉ comme prévu : sept entrées de racine absentes du `package-lock.json` (`@capacitor/core`, `@capacitor/app`, `@capacitor/android`, `@capacitor/filesystem`, `@capacitor/share`, `@capacitor/cli`, `@types/node`). |
| `npm ci --offline` | ÉCHEC `ENOTCACHED` : archive npm de `@capacitor/android` absente du cache. |
| `npm ping` | ÉCHEC `EAI_AGAIN` : DNS/registre `registry.npmjs.org` inaccessible depuis cet environnement. |
| `npm run typecheck` | BLOQUÉ : le lockfile n'a pas permis d'installer `vite/client` et `@types/node`. La transpilation syntaxique listée plus haut ne remplace pas cette vérification. |
| `npm test` / Vitest | BLOQUÉ : exécutable `vitest` absent puisque `npm ci` ne peut pas aboutir. |
| `npm run build` / Vite | BLOQUÉ avant le build : dépendances Vite/TypeScript non installées. `dist/` de production n'a pas été produit. |
| `npx cap add/sync android` | Non exécuté : CLI Capacitor non installée. |
| Gradle, APK, AAB | Non exécutés : pas de Gradle, Gradle Wrapper généré, Android SDK ni Android Studio dans l'environnement. |
| Installation et tests physiques | Non exécutés : pas d'`adb`, d'émulateur ni d'appareil connecté. |
| Signature Release | Aucun APK/AAB signé : aucun keystore fourni ou retrouvé ; aucune clé nouvelle n'a été créée. |
| Inter Variable | Critère non satisfait : les quatre fontes statiques Inter 400/500/600/700 sont intégrées localement. Le fichier variable officiel n'était pas dans l'archive, l'accès réseau externe est impossible ici et les quatre CFF ne sont pas des masters compatibles pour une interpolation fontTools. Aucun faux fichier variable n'a été produit. |

## BLOCKED — production distante

- Le domaine `https://threadlens.scholasync.com` et ses routes `/`, `/healthz`, `/privacy`, `/support` et `/api/metadata` ne sont pas accessibles via le navigateur web de cet environnement ; le DNS depuis le conteneur échoue aussi. Aucun PASS externe n'est déclaré.
- Aucun accès DNS, Cloudflare, SSH ou à la machine serveur n'a été fourni. Les configurations Caddy/systemd et les scripts de déploiement sont des fichiers préparatoires uniquement.
- Les certificats TLS, DNS A/AAAA/CNAME, CORS réel, journaux du fournisseur, rétention et rollback réel ne sont pas vérifiés.

## Tests fonctionnels restant à jouer

Après installation des dépendances et création du build réel : ajout/modification, recherche, collections, tags, notes, export/import, suppression, persistance après redémarrage, premier démarrage et redémarrage hors connexion, reprise de métadonnées après connexion.

Sur appareil Android réel : partage depuis Chrome, Reddit et YouTube, `ACTION_VIEW`, réception lorsque l'application est déjà ouverte, retour Android, file chooser, export natif, redémarrage, mise à jour par-dessus une version précédente, portrait/paysage et plusieurs tailles d'écran.

Après déploiement sur l'infrastructure réelle : DNS, certificat et renouvellement, redirection HTTP→HTTPS, `/healthz`, pages juridiques, `POST /api/metadata`, CORS depuis le domaine et `https://localhost`, SSRF y compris redirections/DNS, 429/5xx, absence de cache API, rotation des journaux et rollback.
