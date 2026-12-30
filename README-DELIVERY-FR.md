# ThreadLens — état de livraison et lancement (29 décembre 2026)

## État du sprint

- Landing Web : ajoutée dans la branche de lancement et fusionnée sur main.
- Backend : Worker Cloudflare avec D1 ; migration 0003 appliquée et vérifiée sur staging uniquement.
- Paiement : checkout SasPay Web, vérification serveur du statut, montant et devise ; accès de 30 jours avec renouvellement manuel.
- Android : aucun bouton ni lien de paiement SasPay ; l'application consulte les droits associés à l'espace.
- Tests Web : tests serveur/Worker, UI, TypeScript et build PWA réussis.
- Parcours Playwright : réussite sur 360×800 et 390×844 avec checkout simulé.
- APK Debug staging : compilé, vérifié et publié comme artefact.

## Historique de l'incident de déploiement — 29 et 30 décembre 2026

Le premier pipeline push avait tenté une migration D1 production et reçu l'erreur Cloudflare 7403, car le jeton Worker seul ne disposait pas des droits D1. Les workflows ont ensuite été séparés : les pushes ne publient que le staging, et la production exige une confirmation manuelle.

**Correction désormais intégrée :** ThreadLens ne possède plus de workflow de production autonome ni de secret D1 spécifique à configurer dans son dépôt. Le déploiement de production est centralisé dans EcoleOS et réutilise le jeton de l'environnement GitHub `production` d'EcoleOS, qui doit avoir les droits Workers et `Account D1 Edit`. Les anciennes instructions demandant `CLOUDFLARE_D1_PROD_API_TOKEN` dans ThreadLens sont obsolètes.

