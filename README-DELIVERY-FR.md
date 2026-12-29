# ThreadLens — état de livraison et lancement (29 décembre 2026)

## État du sprint

- Landing Web : ajoutée dans la branche de lancement et fusionnée sur main.
- Backend : Worker Cloudflare avec D1 ; migration 0003 appliquée et vérifiée sur staging uniquement.
- Paiement : checkout SasPay Web, vérification serveur du statut, montant et devise ; accès de 30 jours avec renouvellement manuel.
- Android : aucun bouton ni lien de paiement SasPay ; l'application consulte les droits associés à l'espace.
- Tests Web : tests serveur/Worker, UI, TypeScript et build PWA réussis.
- Parcours Playwright : réussite sur 360×800 et 390×844 avec checkout simulé.
- APK Debug staging : compilé, vérifié et publié comme artefact.

## Incident du workflow push du 29 décembre

Le run `52533672315` a échoué après 17 secondes à l'étape de migration D1 production avec l'erreur Cloudflare 7403. Les tests et le build étaient verts. L'APK a été ignoré parce qu'il dépendait du job de déploiement production.

Correctif prévu dans le workflow :
- les pushes main déploient staging uniquement, lancent les tests mobiles et compilent l'APK staging ;
- la production est déplacée dans un workflow manuel, protégé par la confirmation exacte `DEPLOY_THREADLENS_PRODUCTION` ;
- les migrations de production exigent un jeton dédié `CLOUDFLARE_D1_PROD_API_TOKEN`, distinct du jeton Worker.

## État de production

- La base `threadlens-prod` contient les tables historiques `workspaces` et `library_records`.
- La table `d1_migrations` et les tables SasPay n'ont pas été créées dans la base production au moment du diagnostic.
- Aucune migration ni publication Worker production n'a été effectuée pendant le diagnostic.
- Le déploiement production reste volontairement manuel ; il nécessite les secrets appropriés et une autorisation explicite.

## Conditions de Go-Live

1. Comprendre la portée : Cloudflare ne propose pas de D1 Edit par base individuelle. Le secret `CLOUDFLARE_D1_PROD_API_TOKEN` doit utiliser `Account D1 Edit`, donc couvre `threadlens-prod` et `threadlens-staging` dans le compte actuel ; le workflow est limité fonctionnellement à la migration `threadlens-prod`.
2. Vérifier `CLOUDFLARE_API_TOKEN` pour le déploiement Worker/routes.
3. Compléter les mentions légales de l'éditeur et la procédure de remboursement.
4. Configurer le secret Worker SasPay sandbox, effectuer un vrai checkout sandbox et rapprocher la transaction.
5. Faire relire les conditions et la politique de confidentialité avant activation commerciale.
6. Pour le déploiement production, lancer le workflow manuel en saisissant exactement `DEPLOY_THREADLENS_PRODUCTION`.

Aucun paiement live ni déploiement production n'est lancé automatiquement par un push.
