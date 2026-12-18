# Compilation Android et gestion des clés — ThreadLens

## Configuration préparée

- Capacitor 9.2.0 (core, Android et CLI), App/Share 9.0.2 et Filesystem 9.0.0 ; `@types/node` 22.20.8 pour typer `vite.config.ts`.
- `appId` proposé : `com.scholasync.threadlens`.
- Nom : `ThreadLens`.
- `webDir: dist` et aucune propriété `server.url` : les fichiers Vite doivent être intégrés à l'APK/AAB, pas servis depuis un site distant.
- SDK configuré par le script : minSdk 26, compileSdk 37, targetSdk 37. Capacitor 9 demande Android Studio 2026.1.4 ou plus récent ; API 37 est la version stable la plus récente documentée par Capacitor au moment de cette préparation.
- `versionName` tiré de `package.json` (0.2.6), `versionCode` 26 par défaut ; utiliser `THREADLENS_VERSION_CODE` pour une valeur supérieure au dernier téléversement Play Console.
- `usesCleartextTraffic=false`, permission applicative INTERNET seulement ; règles de suppression de permissions de stockage, localisation, contacts, SMS et appels provenant d'éventuelles dépendances. L’activité principale est exportée pour recevoir les intents ; les fournisseurs internes, dont le `FileProvider`, restent non exportés.
- Icônes, icônes adaptatives, écran de lancement et thème indigo natif générés par `npm run android:setup`.

Le compte Play Console et l'historique d'une application portant déjà cet identifiant ne sont pas accessibles depuis cette archive. Confirmer `applicationId` et `versionCode` avant d'initialiser un premier téléversement.

## Installation des dépendances et préparation

Sur un poste Android Studio récent avec Android SDK 37, JDK compatible, Node 22+ et les outils Android :

```bash
# Depuis la racine du dépôt, après actualisation du lockfile
npm install --package-lock-only
npm ci
npm run typecheck
npm run test
npm run test:server
npm run build
npm run android:setup
npx cap sync android
```

Ouvrir ensuite le dossier `android/` dans Android Studio, vérifier le manifeste fusionné, la signature, l'icône adaptative et l'écran de lancement, puis exécuter sur un téléphone réel.

## Clé d'envoi

Aucun keystore n'est présent dans l'archive fournie. Rechercher d'abord les sauvegardes du propriétaire et vérifier Play Console. Ne pas remplacer une clé existante.

Si aucune clé d'envoi n'existe et que le propriétaire valide la création, la générer avec `keytool` dans un dossier privé hors dépôt (l'outil demande les mots de passe de façon interactive) :

```bash
mkdir -p "$HOME/.keys/threadlens"
chmod 700 "$HOME/.keys/threadlens"
keytool -genkeypair -v \
  -keystore "$HOME/.keys/threadlens/threadlens-upload.jks" \
  -alias threadlens-upload \
  -keyalg RSA -keysize 4096 -validity 10000
```

Conserver une sauvegarde chiffrée hors du poste de build. Ne jamais committer le JKS, mots de passe, `local.properties` ou un fichier `gradle.properties` secret. Play App Signing doit être activé dans Play Console ; la clé créée localement est la clé d'envoi, pas la clé de signature de distribution Google Play.

Exporter les quatre variables d'environnement dans un terminal protégé ou un secret manager, sans les écrire dans les fichiers du dépôt :

```text
THREADLENS_KEYSTORE_PATH=/chemin/absolu/threadlens-upload.jks
THREADLENS_KEYSTORE_PASSWORD=(mot de passe saisi de façon sécurisée)
THREADLENS_KEY_ALIAS=threadlens-upload
THREADLENS_KEY_PASSWORD=(mot de passe saisi de façon sécurisée)
THREADLENS_VERSION_CODE=26
```

## Construire

```bash
npm run android:release
```

Sorties attendues :

- `android/app/build/outputs/apk/release/app-release.apk`
- `android/app/build/outputs/bundle/release/app-release.aab`

Le script refuse la Release si les variables de signature ou le keystore sont absents. Après compilation :

```bash
apksigner verify --verbose --print-certs android/app/build/outputs/apk/release/app-release.apk
jarsigner -verify -verbose -certs android/app/build/outputs/bundle/release/app-release.aab
sha256sum android/app/build/outputs/apk/release/app-release.apk android/app/build/outputs/bundle/release/app-release.aab
```

Puis installer l'APK sur au moins un appareil physique, tester mise à jour sans perte de données et les intents SEND/VIEW provenant de Chrome, Reddit et YouTube. Le AAB est envoyé à Play Console ; l'APK sert aux tests directs.
