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

## Incident de production — 30 décembre 2026

Le workflow manuel `ThreadLens — Déploiement production`, run [52806600985](https://github.com/MouhamedNdiayeDBE/ThreadLens/actions/runs/52806600985), s'est arrêté dans le job `Migrer D1 et déployer ThreadLens production` (job `163457344882`), à l'étape de pré-vérification des secrets.

**Cause exacte observée dans les logs :** le secret GitHub `CLOUDFLARE_D1_PROD_API_TOKEN` était absent. Ce n'était pas une erreur SQL ni un refus d'accès renvoyé par D1 : l'étape a arrêté le job avant les tests, la migration, le déploiement Worker et les smoke tests. Aucune écriture D1 ni publication Worker n'a été effectuée par ce run.

### Correction requise dans GitHub

1. Dans Cloudflare, créer un jeton API distinct pour les migrations, avec la permission **Account D1 Edit** sur le compte ThreadLens.
2. Dans GitHub, ouvrir `MouhamedNdiayeDBE/ThreadLens` → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**.
3. Nom exact : `CLOUDFLARE_D1_PROD_API_TOKEN`. Coller la valeur du jeton Cloudflare puis enregistrer.
4. Conserver `CLOUDFLARE_API_TOKEN` séparé : il sert au déploiement du Worker et ne doit pas être élargi pour remplacer le jeton D1.
5. Après vérification des secrets et des prérequis marchands, relancer manuellement le workflow et saisir exactement `DEPLOY_THREADLENS_PRODUCTION`.

**Limite importante de Cloudflare :** `Account D1 Edit` est une permission au niveau du compte, non au niveau d'une base individuelle. Sur le compte actuel, ce jeton peut donc agir sur `threadlens-prod` et `threadlens-staging`, même si la commande de migration cible explicitement `threadlens-prod`. Pour une isolation stricte, déplacer la base de production dans un compte Cloudflare séparé ou isoler les migrations dans un service d'administration dédié.

### État D1 production observé en lecture seule après l'échec

La lecture de `sqlite_master` a montré les tables `workspaces`, `library_records` et `_cf_KV`, sans registre `d1_migrations`, ni tables `workspace_payments` et `workspace_entitlements`. Aucune donnée n'a été modifiée pendant cette vérification.

### Ajustement du workflow

La pré-vérification des secrets est déplacée après l'installation, les tests et le build PWA, juste avant la première commande de migration. Ainsi, une absence de secret ne masque plus l'état des tests et de la compilation. La barrière reste bloquante avant toute écriture ou publication de production.

## Centralisation des secrets et du déploiement — 30 décembre 2026

Le déploiement de production ThreadLens est géré par le workflow `ThreadLens — production via EcoleOS` dans le dépôt EcoleOS. Il utilise les secrets existants de l'environnement GitHub `production` d'EcoleOS, sans recopier de valeur secrète dans le dépôt ThreadLens.

Le jeton Cloudflare partagé a été mis à jour pour conserver ses droits Workers et ajouter `Account D1 Edit`. Le workflow utilise ce même jeton pour exécuter les migrations D1 de `threadlens-prod` puis publier le Worker. Le secret `CLOUDFLARE_D1_PROD_API_TOKEN` n'est plus nécessaire pour la production ThreadLens.

La permission D1 est compte-entière et couvre aussi `threadlens-staging` dans le compte Cloudflare partagé. La commande de migration reste explicitement ciblée sur `threadlens-prod`. Pour éviter toute opération involontaire, la migration n'est exécutée qu'après saisie exacte de `DEPLOY_THREADLENS_PRODUCTION` dans le workflow EcoleOS.

Le workflow ThreadLens de push reste limité au staging et à l'APK staging. Il conserve ses réglages de staging ; la centralisation décrite ici concerne uniquement la production.
