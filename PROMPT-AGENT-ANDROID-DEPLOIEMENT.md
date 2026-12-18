# Prompt pour l’agent — ThreadLens Android et déploiement web

Tu travailles sur le projet réel ThreadLens (React 19 + TypeScript + Vite, serveur Node.js `server/index.cjs`, extraction des métadonnées via `/api/metadata`, stockage personnel IndexedDB). La version de départ est `0.2.6`. Lis d’abord le code et les README, puis exécute les contrôles. Ne réécris pas l’application et ne remplace pas ses modèles de données sans justification. Préserve la bibliothèque locale et les exports existants.

## Objectif

Livrer deux produits issus du même code :
1. une application Android installable, avec APK de test signé et AAB de publication Google Play ;
2. la version web de production sur `https://threadlens.scholasync.com`, avec l’API Node nécessaire à l’extraction des métadonnées.

Ne déclare jamais une publication ou un déploiement terminé sans test réel et preuve de disponibilité. Ne contourne aucune politique Google Play. N’invente pas de DNS, d’identifiants, de certificats, de mots de passe, de comptes ou de secrets.

## A. Audit initial obligatoire

1. Confirme le dépôt, la branche, le commit, la version Node/npm, les versions React/Vite/TypeScript et la présence des scripts.
2. Vérifie `package.json`, `package-lock.json`, `vite.config.ts`, `server/index.cjs`, `server/metadata.cjs`, `src/integrations/metadata.ts`, `src/storage/db.ts`, `src/storage/backup.ts` et le code des vues.
3. Confirme que le stockage de la bibliothèque, des notes et des collections reste local à l’appareil. Vérifie précisément quelles données et quels journaux quittent l’appareil.
4. Repère les variables d’environnement et les intégrations déjà existantes. Ne supprime aucune fonctionnalité sans expliquer pourquoi.
5. Établis un état initial des tests et du build avant modification.

## B. Finition de l’interface et confidentialité

1. Conserve la maquette validée : identité télescope option 2, barre latérale indigo, galerie en deux colonnes, fiche détaillée, thèmes clair/sombre/coloré.
2. Élimine les formulations artificielles ou pseudo-compte qui ne correspondent pas au produit : pas de faux profil, de statut « actif » décoratif ou de slogans génériques. Utilise une rédaction sobre, factuelle et cohérente.
3. Utilise une seule famille typographique sans-serif pour tous les textes, titres, labels et contrôles. Intègre localement une police professionnelle (priorité : Inter Variable via `@fontsource-variable/inter`, ou une alternative licenciée équivalente), sans dépendance à Google Fonts/CDN. Mets à jour le lockfile. Réserve une police monospace aux URL et extraits techniques. Supprime les règles sérif résiduelles et les cascades contradictoires.
4. Vérifie la lisibilité et les contrastes WCAG AA, les tailles tactiles et le responsive en portrait/paysage.
5. La formulation de confidentialité doit refléter exactement le fonctionnement : bibliothèque, notes et collections stockées localement ; l’adresse du lien est transmise au serveur ThreadLens pour récupérer les métadonnées publiques ; des services publics de la plateforme peuvent être contactés. Ne promets pas « aucune donnée envoyée » si l’URL, l’adresse IP ou des logs sont traités.
6. Fournis une page de confidentialité publique, lisible en HTML et accessible depuis l’application et la fiche Google Play.

## C. Application Android — Capacitor natif, pas une simple WebView

1. Intègre Capacitor avec des versions stables compatibles entre `@capacitor/core`, `@capacitor/cli` et `@capacitor/android`. Vérifie les guides officiels à la date du build.
2. Utilise le build Vite comme assets embarqués (application locale). Configure séparément l’URL de l’API de métadonnées vers `https://threadlens.scholasync.com/api/metadata` via une variable de build (`VITE_METADATA_API_BASE_URL`). Ne charge pas simplement le site distant dans une WebView.
3. L’application doit apporter des fonctions Android utiles et réelles :
   - réception d’un lien partagé depuis le menu Android (intent `ACTION_SEND`, texte/URL) ;
   - ouverture d’un lien ThreadLens ou d’un lien web avec `ACTION_VIEW` lorsque pertinent ;
   - ouverture du formulaire d’ajout avec l’URL préremplie ;
   - navigation retour Android cohérente ;
   - import/export JSON via Storage Access Framework / sélecteur de documents ;
   - conservation locale de la bibliothèque hors ligne ; l’extraction de métadonnées indique clairement qu’une connexion est nécessaire.
4. Implémente la réception du partage avec un plugin Capacitor maintenu ou un pont Android Kotlin documenté. Valide les intents (schéma http/https, longueur, URL malformée) et n’accepte pas de contenu arbitraire comme HTML exécutable. Traite aussi les intents reçus lorsque l’application est déjà ouverte.
5. N’ajoute pas de permission sensible ou large inutile : pas de localisation, contacts, SMS, journal d’appels, accès global aux fichiers ou `MANAGE_EXTERNAL_STORAGE`. Utilise le sélecteur système pour les fichiers.
6. Configure icône Android, splash screen, nom ThreadLens, orientation responsive, liens externes via navigateur sûr, état réseau, erreurs et reprise après fermeture. Préserve les données IndexedDB entre mises à jour et vérifie qu’une mise à jour ne réinitialise pas la base.
7. Identifiant d’application : inspecte d’abord les versions antérieures ou la Play Console. S’il n’existe aucun identifiant publié, proposer `com.scholasync.threadlens` et le figer avant le premier build public. Ne change jamais l’applicationId après publication.
8. Target SDK : au 16 décembre 2026, une nouvelle application ou mise à jour Android classique soumise à Google Play doit cibler Android 16 / API 36 ou supérieur. Configure compileSdk et targetSdk conformément aux exigences en vigueur ; vérifie la dernière documentation officielle avant build.
9. Versioning : `versionCode` entier strictement croissant, `versionName` lisible. Vérifie aussi `minSdk` selon la version Capacitor retenue.
10. Génère :
    - un APK release signé pour installation directe et tests hors Play ;
    - un AAB release signé pour Google Play. Les nouvelles applications Google Play doivent être publiées en Android App Bundle ; ne présente pas l’APK comme le fichier à téléverser dans la piste Play.
11. Configure Play App Signing. Garde l’upload keystore, mots de passe et clés hors du dépôt, hors de l’archive et hors des logs. Ajoute les chemins secrets à `.gitignore`, documente leur sauvegarde sécurisée et ne demande jamais à l’utilisateur de les coller dans le chat. Ne remplace aucune clé existante sans procédure de migration explicite.

## D. Exigences et préparation Google Play

1. Vérifie la politique Developer Program, User Data, Data Safety, target API, permissions et contenu à la date de soumission. Ne prétends pas garantir l’acceptation : seule la revue Google Play décide.
2. La fiche Play et la politique de confidentialité doivent décrire exactement le traitement : URL partagée à l’API ThreadLens pour les métadonnées publiques, requêtes éventuelles vers les plateformes/public oEmbed, stockage local des contenus et notes, collecte technique réelle des journaux/IP, conservation et suppression. Fais correspondre la politique de confidentialité et le formulaire Data safety.
3. La politique de confidentialité doit être une page HTTPS publique sans connexion, sans restriction géographique et non fournie uniquement en PDF. Ajoute le lien dans l’application et prévois la même URL dans Play Console.
4. Le produit ne doit pas être une simple enveloppe WebView : la réception native des liens partagés, la bibliothèque locale hors ligne, l’import/export natif et une vraie gestion Android doivent être fonctionnels. Vérifie la politique anti-WebView/low-functionality.
5. N’intègre pas d’analytics, publicité, SDK tiers ou identifiant publicitaire non demandés. Si un SDK est ajouté, documente sa collecte et mets à jour Data safety.
6. N’affirme pas que l’application accède aux contenus privés. N’utilise que les métadonnées accessibles publiquement et les intégrations autorisées par les plateformes.
7. Prépare les éléments de fiche : nom, description courte et longue, icône Play 512×512, feature graphic et captures réelles de l’application. N’utilise pas de faux avis, de promesses non implémentées ou de captures qui montrent une interface fictive.
8. Vérifie la déclaration « contient des annonces », la classification du contenu, la cible d’âge, les instructions d’accès (aucun compte si cela reste vrai), le support développeur et les formulaires Play Console. Les exigences de test fermé peuvent dépendre du type et de l’ancienneté du compte développeur : vérifie ce que Play Console impose au compte réel.

## E. API de métadonnées et sécurité serveur

1. L’API doit être joignable depuis le site web et depuis l’origine exacte de Capacitor. Configure CORS en allowlist stricte, sans `*` en production. Confirme l’origine réelle utilisée par la version Android.
2. Protège `/api/metadata` contre SSRF : n’autorise que `http`/`https`, ports 80/443, bloque localhost, réseaux privés, loopback, link-local, adresses IPv4/IPv6 spéciales et metadata endpoints ; résous DNS et valide chaque adresse ; revalide chaque redirection ; limite les redirections, le temps, la taille de réponse et les types MIME. Résiste au DNS rebinding.
3. Ne récupère pas de HTML arbitraire depuis les clients et n’injecte jamais le HTML d’oEmbed dans le DOM. Parse les métadonnées en texte et nettoie les valeurs.
4. Applique rate limiting, délais d’expiration, cache public court si pertinent, limites de taille, erreurs non bavardes et journaux sans URL complète ni paramètres potentiellement privés. N’enregistre pas durablement les URL sans nécessité documentée.
5. Ajoute `/healthz` sans divulguer les secrets. Configure les en-têtes de sécurité adaptés (CSP, HSTS après TLS, X-Content-Type-Options, Referrer-Policy, frame-ancestors, Permissions-Policy). Ne casse pas les API ni les fontes locales.
6. Ajoute tests unitaires et tests d’intégration des cas SSRF, redirections, URL invalides, timeout, gros body, oEmbed incomplet, erreur 429/5xx et CORS.

## F. Déploiement web sur threadlens.scholasync.com

1. Inspecte l’hébergement disponible, le DNS A/AAAA/CNAME, la configuration reverse proxy, le gestionnaire de processus et les certificats. Ne change pas le DNS ni un virtual host existant sans vérifier les conséquences.
2. Si l’agent n’a pas accès au serveur ou au DNS, prépare les fichiers et fournis les enregistrements DNS exacts requis, sans annoncer que le site est déployé.
3. Utilise `npm run build`, puis déploie `dist/` et le serveur Node requis pour `/api/metadata`. Le `vite preview` seul ne suffit pas pour servir l’API en production.
4. Configure Node via un service supervisé adapté à l’hébergement existant (systemd/Docker/plateforme actuelle), variables d’environnement protégées, redémarrage automatique, rotation des logs et sauvegarde des fichiers de configuration.
5. Configure un reverse proxy HTTPS pour `threadlens.scholasync.com`, renouvellement TLS automatique, HTTP vers HTTPS, compression et cache statique prudent. Les réponses API ne doivent pas être mises en cache publiquement par erreur.
6. Déploie la page de confidentialité `/privacy` et les pages de support/contact. Vérifie que le domaine répond en HTTPS depuis l’extérieur et que l’API renvoie un résultat attendu.
7. Fournis une procédure rollback vers la release précédente. N’écrase pas les données ni les fichiers hors du périmètre ThreadLens.

## G. Tests de recette obligatoires

Web : installation propre, build production, bibliothèque vide, création/modification/suppression, recherche, collections, notes, tags, export/import, fermeture/réouverture, offline, métadonnées accessibles et refus propres si extraction impossible.

Android : installation APK, première ouverture, permission minimale, ajout par partage depuis Chrome/Reddit/YouTube, ouverture de lien, retour Android, lecture et modification hors ligne, export/import avec sélecteur, redémarrage, mise à jour sans perte IndexedDB, petites et grandes résolutions, mode clair/sombre, orientation portrait/paysage.

Déploiement : DNS, TLS, redirection HTTPS, CSP, `healthz`, API metadata, CORS, logs, rate limit, SSRF tests et rollback.

Lance réellement `npm ci`, tests, typecheck, build web, Gradle tests et builds Android. Ne remplace pas un test non exécuté par une simple vérification syntaxique. Conserve les logs utiles en masquant les secrets.

## H. Livrables requis

1. Code source mis à jour et diff lisible.
2. APK release signé pour test direct.
3. AAB release signé pour Play Console.
4. SHA-256 des deux artefacts et informations du certificat de signature (empreinte publique seulement).
5. URL de production réellement vérifiée : `https://threadlens.scholasync.com`.
6. Page de confidentialité, texte Data Safety proposé, descriptions Play et liste des captures.
7. Rapport de tests indiquant PASS / FAIL / NOT RUN sans embellir les résultats.
8. Étapes Play Console restantes et éléments que seul le propriétaire du compte peut valider.
9. Instructions de build local, de mise à jour de version et de rollback.

Commence maintenant par l’audit A. Puis avance par petits lots de modifications, en testant chaque lot. Si une information ou un accès manque, effectue tout ce qui est possible sans deviner et termine par une liste précise des actions manuelles nécessaires.
