# ThreadLens 0.2.6 — livraison Cloudflare + Android

## Architecture prévue

- **Web/PWA :** React + Vite, servi par Cloudflare Workers Static Assets à `https://threadlens.scholasync.com`.
- **API :** Worker `threadlens` avec `/healthz` et `POST /api/metadata`, sur le même domaine HTTPS.
- **Android :** Capacitor 9 embarque la build Vite dans l’APK. L’interface n’a pas besoin de charger un site distant pour démarrer ; les extractions de métadonnées utilisent l’API HTTPS de ThreadLens. Aucun `server.url` distant n’est défini.
- **Stockage :** les données de bibliothèque, notes, tags, collections et préférences restent dans IndexedDB sur l’appareil.

## Contrôles locaux effectués

- Empreinte ZIP source conforme au manifeste : `a1a1a6aaab1c1d17c01520e86ac4195540856930cd1cfeb30fa0993098ca39a7`.
- `node --test server/*.test.cjs worker/*.test.js` : **34/34 tests réussis**.
- Contrôles syntaxiques Node sur `worker/index.js` et `worker/metadata.js` : réussis.
- La configuration `wrangler.toml` et le workflow GitHub doivent encore être exécutés dans un runner connecté.

## Déploiement et APK

`.github/workflows/deploy-threadlens.yml` impose l’ordre suivant :

1. régénérer `package-lock.json` depuis `package.json`, installer les dépendances et exécuter les tests, tests Vitest et TypeScript ;
2. construire la PWA et déployer Worker + assets ;
3. vérifier `/healthz`, `/`, `/privacy` et `/support` en HTTPS ;
4. après succès seulement, générer Android Capacitor et compiler `app-debug.apk` ;
5. téléverser l’APK comme artefact GitHub Actions pendant 30 jours.

Le workflow requiert un secret GitHub `CLOUDFLARE_API_TOKEN` limité au compte Cloudflare et à la zone `scholasync.com`. Le détail des droits attendus figure dans `docs/CLOUDFLARE-DEPLOY.md`. Le lockfile initial est incomplet (sept paquets Capacitor/Node sont absents) ; le workflow le corrige et pousse le lockfile régénéré.

## Limite de sécurité connue

Le Worker résout et valide les DNS A/AAAA, refuse les plages IP privées/spéciales et revalide chaque redirection. Cloudflare Workers `fetch` effectue sa propre résolution pendant la connexion et n’expose pas de mécanisme d’épinglage IP par requête : une fenêtre théorique DNS-rebinding subsiste entre validation et connexion. Cette architecture ne doit donc pas être décrite comme un pinning DNS garanti.

## État opérationnel honnête

À ce stade, les modifications et le workflow sont préparés localement. **Le dépôt GitHub distant n’a pas encore reçu ce nouveau contenu ; `threadlens.scholasync.com` n’est pas publié et aucun APK n’a été construit.** Le conteneur ne résout pas `github.com` ni le registre npm, n’a pas Android SDK, et le jeton de session Cloudflare n’est pas disponible comme secret GitHub Actions.
