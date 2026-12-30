# Déploiement ThreadLens sur Cloudflare Workers

## Environnements

- Worker production : `threadlens`.
- Worker staging : `threadlens-staging`.
- D1 production : `threadlens-prod`.
- D1 staging : `threadlens-staging`.
- Domaine de production : https://threadlens.scholasync.com.
- Staging : https://threadlens-staging.mn4043607.workers.dev.

## Pourquoi le dernier déploiement push a échoué

Le run push du 29 décembre 2026 (`52533672315`) a échoué à l'étape `wrangler d1 migrations apply threadlens-prod --remote` avec l'erreur Cloudflare **7403** : le jeton GitHub `CLOUDFLARE_API_TOKEN` n'était pas autorisé à accéder au service D1. Les tests serveur, Worker, UI, TypeScript et le build PWA avaient réussi ; le déploiement a été arrêté avant toute publication Worker. L'APK dépendait de ce job et a donc été marqué skipped.

Une vérification en lecture seule de la base `threadlens-prod` a confirmé les tables historiques `workspaces` et `library_records`, mais aucune table `d1_migrations` et pas encore les tables SasPay. Aucune migration de production n'a été exécutée pendant le diagnostic.

## Séparation des workflows

### Push sur `main` : staging et APK de validation

Le workflow `.github/workflows/deploy-threadlens.yml` :
1. exécute tests serveur/Worker, tests UI, TypeScript et build ;
2. construit la PWA avec l'API staging ;
3. applique les migrations D1 staging uniquement lorsque le jeton dédié est présent ;
4. déploie uniquement `threadlens-staging` ;
5. vérifie healthz, pages publiques et catalogue XOF ;
6. exécute le parcours Playwright mobile ;
7. compile et publie un APK Debug connecté à l'API staging.

**Un push sur `main` ne modifie plus `threadlens-prod` et ne publie plus automatiquement le domaine de production.**

### Production : déploiement centralisé depuis EcoleOS

Le workflow autonome de production a été retiré de ce dépôt pour éviter de dupliquer les secrets Cloudflare. Le déploiement de production est désormais centralisé dans le dépôt **MouhamedNdiayeDBE/EcoleOS**, fichier `.github/workflows/threadlens-production.yml`.

Il récupère le code ThreadLens depuis `main`, exécute les tests serveur/Worker, les tests UI, TypeScript et le build PWA, puis applique les migrations sur `threadlens-prod`, publie le Worker `threadlens` et vérifie le domaine et les API.

Pour lancer la production :
1. Ouvrir le dépôt **EcoleOS** → **Actions** → **ThreadLens — production via EcoleOS**.
2. Lancer le workflow depuis la branche `main`.
3. Saisir exactement `DEPLOY_THREADLENS_PRODUCTION`.

Le workflow utilise les secrets déjà enregistrés dans l'environnement GitHub `production` d'EcoleOS :
- `CLOUDFLARE_API_TOKEN` : le même jeton que celui utilisé pour publier EcoleOS ;
- `CLOUDFLARE_ACCOUNT_ID` : l'identifiant du compte Cloudflare.

Le jeton doit conserver `Account Workers Scripts Edit` et disposer également de `Account D1 Edit`. **Aucun secret Cloudflare ni second jeton D1 n'est requis dans le dépôt ThreadLens pour la production.** La modification des permissions du jeton existant doit être faite dans Cloudflare, sans rotation de sa valeur, afin que le secret GitHub déjà enregistré dans EcoleOS reste utilisable.

Attention : `Account D1 Edit` est une permission au niveau du compte Cloudflare. Elle couvre donc les bases `threadlens-prod` et `threadlens-staging` présentes dans ce compte. Le workflow central ne cible que `threadlens-prod`, mais la portée du jeton n'est pas limitée à cette seule base.

La production reste strictement manuelle : aucun push ThreadLens, build staging ou simple CI ne lance de migration ni de publication production. Les protections du Worker, les vérifications de santé et la confirmation exacte sont conservées.

## SasPay

Variables non secrètes dans `wrangler.toml` :
- Production : `SASPAY_MODE=live`, Plus 1 500 XOF et Pro 4 500 XOF pour 30 jours.
- Staging : `SASPAY_MODE=sandbox`, mêmes prix de référence.

Secret SasPay côté Worker :
- `SASPAY_API_KEY` sandbox sur `threadlens-staging`.
- `SASPAY_API_KEY` live sur `threadlens`, uniquement après validation du compte marchand.

Ne jamais mettre une clé SasPay dans GitHub, dans le dépôt ou dans le bundle navigateur. Tant que le secret Worker n'est pas configuré, le catalogue renvoie `paymentAvailable=false` et désactive les boutons de paiement.

## Limites commerciales et sécurité

Un paiement confirmé ouvre 30 jours d'accès ; le renouvellement est manuel, sans débit récurrent. Le webhook SasPay signé n'est pas encore branché. Avant la commercialisation, compléter les mentions légales de l'éditeur, valider le compte marchand et publier la procédure de remboursement.


## Durcissement du Worker et budget d'observabilité — 30 décembre 2026

Le Worker de production `threadlens` conserve uniquement son Custom Domain `threadlens.scholasync.com` :
- `workers_dev = false` et `preview_urls = false` ferment les URL secondaires Worker et Version/Preview.
- Workers Logs sont activés avec un échantillonnage à 25 %.
- Workers Traces sont activés avec un échantillonnage à 5 %.
- `redact_query_string = true` évite d'ingérer les paramètres d'URL dans les données d'observabilité.
- Workers Issues restent activés.

Le Worker `threadlens-staging` conserve son URL persistante `threadlens-staging.mn4043607.workers.dev` pour les tests, mais ses Version/Preview URLs restent désactivées. Il utilise sa propre base D1 staging et la même politique d'échantillonnage/redaction. Un push sur `main` continue de publier uniquement staging ; la publication de production reste un workflow manuel avec confirmation `DEPLOY_THREADLENS_PRODUCTION`.

Les valeurs d'échantillonnage limitent le volume, mais elles ne garantissent pas la capture de chaque erreur rare. Les événements de paiement et preuves financières ne doivent pas dépendre de Workers Logs/Traces. Le compte Cloudflare partagé est sur Free avec un plafond d'ingestion Observability quotidien de 500 MB ; vérifier la consommation du compte avant d'augmenter les taux.

## Historique de l'incident de production — 30 décembre 2026

Les runs de production `52806600985` et `52808351202` se sont arrêtés avant toute écriture parce que le secret séparé `CLOUDFLARE_D1_PROD_API_TOKEN` était absent du job ThreadLens. Aucun de ces runs n'a appliqué de migration ni publié le Worker.

**Résolution adoptée : centraliser la production dans EcoleOS.** Le dépôt ThreadLens ne contient plus de workflow de production autonome. Le workflow `ThreadLens — production via EcoleOS` utilise les secrets existants de l'environnement GitHub `production` EcoleOS (`CLOUDFLARE_API_TOKEN` et `CLOUDFLARE_ACCOUNT_ID`) pour publier le Worker et migrer D1. Il exige la confirmation `DEPLOY_THREADLENS_PRODUCTION` depuis `main`.

Le jeton commun doit conserver ses droits Worker et inclure `Account D1 Edit`. Cette permission est au niveau du compte, donc elle couvre `threadlens-prod` et `threadlens-staging` ; la commande du workflow est ciblée uniquement sur `threadlens-prod`. Aucun deuxième secret D1 n'est requis dans ThreadLens.

