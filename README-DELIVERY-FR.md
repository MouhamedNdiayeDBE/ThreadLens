# ThreadLens — état de livraison et lancement (29 décembre 2026)

## État du sprint de lancement

- Landing Web : ajoutée dans la branche feat/threadlens-subscription-tiers. La racine présente le produit, les tarifs et des appels à l'action ; le visiteur n'obtient un espace privé qu'après avoir choisi « Commencer gratuitement ».
- Backend : Worker Cloudflare avec D1. La migration 0003_saspay_billing.sql a été appliquée à threadlens-staging uniquement.
- Paiement : checkout hébergé SasPay implémenté côté serveur, contrôle session + transaction + montant + devise et attribution 30 jours. Le renouvellement est manuel.
- Android : plus de plugin Google Play Billing et aucun lien d'achat SasPay. Les espaces déjà payés via le Web restent consultables dans l'app.
- Tests : tests unitaires Worker SasPay ajoutés ; parcours Playwright prévu avec une simulation de page fournisseur, sans transaction monétaire réelle.

## État qui n'est pas encore validé

- Aucun compte marchand ou clé API SasPay n'a été fourni/configuré dans cette session. Les boutons réels restent donc désactivés tant que SASPAY_API_KEY n'est pas défini sur le Worker concerné.
- La clé sandbox doit être configurée sur threadlens-staging, puis un vrai checkout sandbox doit être exécuté et rapproché dans le tableau de bord SasPay.
- La clé live ne doit être configurée qu'après validation KYC/marchand SasPay, vérification des mentions légales de l'éditeur, du processus de remboursement et de la politique de traitement des données.
- Le webhook SasPay n'est pas branché dans cette première version ; le retour du navigateur et l'action de vérification déclenchent la confirmation serveur. Un webhook signé est recommandé avant montée en charge.
- La politique de paiement et les conditions contiennent encore des champs d'identité juridique à compléter avant commercialisation.
- Le dernier test Android émulateur signalé le 28 décembre a échoué parce que l'émulateur GitHub runner n'a pas démarré (emulator-5554 not found) ; cela ne démontre pas une panne de l'application, mais il reste un test sur appareil réel à faire.

## Séparation des environnements

- Worker de production : threadlens, D1 threadlens-prod, mode SasPay live.
- Worker de staging : threadlens-staging, D1 threadlens-staging, mode SasPay sandbox.
- La migration 0003_saspay_billing.sql a été appliquée et inscrite dans d1_migrations de staging. Aucune modification de D1 production n'a été effectuée dans ce sprint.
- Les clés SasPay ne sont jamais stockées dans Git ; elles doivent être ajoutées comme secrets Worker Cloudflare.

## Conditions Go-Live

1. Fournir et configurer une clé SasPay sandbox ; vérifier un paiement test et les états success/fail/pending.
2. Exécuter le parcours complet : landing → onboarding → première sauvegarde → formule → checkout hébergé → retour → vérification server-to-server → Plus/Pro actif → expiration et renouvellement manuel.
3. Configurer le token GitHub D1 staging pour que les migrations restent automatisées et vérifier tous les jobs de la CI.
4. Compléter les mentions légales et la politique de remboursement avec les informations réelles de l'éditeur et les obligations de la juridiction applicable.
5. Configurer la clé SasPay live uniquement après KYC marchand accepté et accord explicite de mise en production.

Conclusion : la base technique de lancement est construite sur la branche de travail ; le paiement n'est pas encore ouvert en réel. Aucun paiement live ni déploiement de production n'a été effectué.
