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

### Production : exécution manuelle avec confirmation exacte

**Limite de permissions Cloudflare :** les permissions API D1 sont accordées au niveau du compte Cloudflare, pas au niveau d'un identifiant D1 individuel. Dans le compte actuel, la liste D1 ne contient que `threadlens-prod` et `threadlens-staging`. Un jeton `Account D1 Edit` pourra donc agir sur les deux bases. Le workflow ci-dessous cible explicitement `threadlens-prod`, mais cela ne restreint pas le pouvoir du jeton lui-même.

Le workflow `.github/workflows/deploy-threadlens-production.yml` n'est déclenché que par `workflow_dispatch`. Il exige la saisie exacte de :

```text
DEPLOY_THREADLENS_PRODUCTION
```

Avant exécution, ajouter deux secrets GitHub :

- `CLOUDFLARE_API_TOKEN` : jeton utilisé pour publier Worker + routes. Droits requis : Workers Admin au niveau du compte, Workers Routes Write sur la zone `scholasync.com`, Zone Read sur cette zone.
- `CLOUDFLARE_D1_PROD_API_TOKEN` : jeton distinct avec `Account D1 Edit` sur le compte Cloudflare `d7fdb76575ab4fbc507cfd4d0e7859e9`. **Cloudflare ne permet pas de limiter ce droit à une base D1 individuelle** : il couvre les deux bases D1 de ce compte (`threadlens-prod` et `threadlens-staging`). Le workflow n'utilise ce jeton que dans la commande ciblée `wrangler d1 migrations apply threadlens-prod`.

Le jeton D1 séparé évite d'élargir le jeton de déploiement Worker, mais sa portée reste le service D1 de tout le compte (actuellement les bases `threadlens-prod` et `threadlens-staging`). Il ne s'agit pas d'une isolation de permission au niveau base. Pour une isolation stricte, la base de production doit être déplacée dans un compte Cloudflare dédié, ou les migrations doivent passer par un service d'administration isolé déjà lié uniquement à cette base. La valeur des secrets n'est jamais stockée dans le dépôt.

## Migration initiale de production

La base de production contient déjà les tables créées par l'installation historique. Le workflow manuel applique les migrations versionnées :
- `0001_initial.sql` utilise `CREATE TABLE/INDEX IF NOT EXISTS` pour conserver les tables existantes ;
- `0002_google_play_subscriptions.sql` ajoute le marqueur de migration legacy et la table historique des abonnements ;
- `0003_saspay_billing.sql` ajoute `workspace_entitlements` et `workspace_payments`.

La première application initialise également le registre `d1_migrations`. Ne pas exécuter ces migrations manuellement en parallèle du workflow. Le workflow attend le succès des migrations avant tout déploiement du Worker.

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
