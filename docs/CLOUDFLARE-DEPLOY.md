# Déploiement ThreadLens sur Cloudflare Workers

Le domaine de production configuré est https://threadlens.scholasync.com.
Le site est livré par Workers Static Assets et le Worker expose l'API bibliothèque, les métadonnées et les endpoints de facturation SasPay.

## Ressources ciblées

- Worker de production : threadlens.
- Worker de staging : threadlens-staging.
- D1 production : threadlens-prod.
- D1 staging : threadlens-staging.
- Domaine Web : threadlens.scholasync.com.
- Limitation API : METADATA_LIMITER, 30 appels par minute et par clé IP.

## Secrets GitHub et Cloudflare

Créer ces secrets GitHub :

- CLOUDFLARE_API_TOKEN : déploiement Worker et migrations production. Droits requis : Workers Admin au compte, Workers Routes Write et Zone Read sur scholasync.com, D1:Edit sur threadlens-prod.
- CLOUDFLARE_D1_STAGING_API_TOKEN : D1:Edit limité à threadlens-staging. Ce jeton sert uniquement aux migrations de staging.
- Les secrets SasPay ne doivent pas être stockés dans GitHub ni dans le dépôt ; ils sont configurés directement comme secrets du Worker Cloudflare.

Ne jamais placer un jeton Cloudflare ou SasPay dans un fichier versionné.

L'identifiant de compte Cloudflare utilisé par les workflows est d7fdb76575ab4fbc507cfd4d0e7859e9.

## Configuration SasPay

Les variables publiques déjà déclarées dans wrangler.toml sont :

- Production : SASPAY_MODE=live, SASPAY_PLUS_AMOUNT_XOF=1500, SASPAY_PRO_AMOUNT_XOF=4500.
- Staging : SASPAY_MODE=sandbox, SASPAY_PLUS_AMOUNT_XOF=1500, SASPAY_PRO_AMOUNT_XOF=4500.

La clé est un secret Worker, séparé entre environnements :

- SASPAY_API_KEY sur threadlens-staging : clé sandbox.
- SASPAY_API_KEY sur threadlens : clé live, seulement après vérification KYC/marchand SasPay.

Commandes à exécuter avec Wrangler authentifié :

    npx wrangler secret put SASPAY_API_KEY --name threadlens-staging --config wrangler.toml
    npx wrangler secret put SASPAY_API_KEY --name threadlens --config wrangler.toml

Ne pas exécuter la seconde commande avant validation du compte marchand live. Si la clé est absente, paymentAvailable reste false et les boutons du checkout Web sont désactivés.

## Ordre des workflows

Le workflow de production :

1. installe les dépendances et exécute tests, TypeScript et build ;
2. applique les migrations D1 en attente sur threadlens-prod ;
3. déploie le Worker et les assets ;
4. vérifie HTTPS, healthz, les pages publiques, les conditions et le catalogue XOF ;
5. compile l'APK Android après succès du déploiement.

Le workflow staging :

1. installe les dépendances et construit la PWA ;
2. applique les migrations D1 lorsque CLOUDFLARE_D1_STAGING_API_TOKEN est configuré ;
3. déploie uniquement threadlens-staging ;
4. vérifie healthz, metadata et le catalogue de prix ;
5. lance le parcours Playwright mobile et compile l'APK Debug.

La migration 0003 a été appliquée manuellement à la base threadlens-staging le 29 décembre 2026 et inscrite dans d1_migrations. Le workflow ne modifie pas la base de production depuis cette branche.

## Limites du checkout

SasPay est appelé côté serveur ; le secret marchand ne passe jamais dans le navigateur. Le serveur crée une session hébergée, puis vérifie le statut de cette session et l'identifiant de transaction auprès de SasPay. Il contrôle aussi le montant et la devise avant d'activer l'accès.

Un paiement confirmé ouvre 30 jours d'accès ; le renouvellement est manuel, sans prélèvement récurrent. Le webhook signé SasPay n'est pas encore intégré ; la vérification est déclenchée au retour du navigateur ou par l'action de vérification dans les paramètres.

Le marchand reste responsable de ses conditions de vente, remboursements, fiscalité, assistance, informations d'identité et obligations réglementaires. Le code ne valide pas à lui seul le statut juridique ou KYC du compte SasPay.
