# ThreadLens — configuration des abonnements Google Play

État : intégration du code prête pour configuration et tests Play ; les achats restent désactivés tant que les secrets et les produits Play ne sont pas configurés.

## Catalogue attendu

Application Android : com.scholasync.threadlens.

| Niveau | Product ID Google Play | Base plan ID | Prix cible | Quotas |
|---|---|---|---:|---|
| Gratuit | — | — | Gratuit | 100 contenus, 3 collections |
| Plus | threadlens_plus | monthly | 1,99 USD / mois | 1 000 contenus, 30 collections |
| Pro | threadlens_pro | monthly | 5,99 USD / mois | 5 000 contenus, 100 collections |

Les prix de 1,99 USD et 5,99 USD sont les références de catalogue. Google Play affiche le prix et la devise réellement applicables à l'utilisateur dans son pays. L'interface utilise ce prix local renvoyé par Google Play avant l'achat.

Les notes, tags, passages, recherche, export JSON/CSV et synchronisation de base restent disponibles avec le plan Gratuit. Un déclassement n'efface aucune donnée : les contenus existants restent accessibles, mais les créations sont refusées tant que les quotas sont dépassés.

## Création dans Play Console

1. Ouvrir la fiche de l'application avec le package com.scholasync.threadlens.
2. Créer un abonnement threadlens_plus, puis son forfait de base récurrent monthly avec une période mensuelle et le prix cible.
3. Créer un abonnement threadlens_pro, puis son forfait de base récurrent monthly.
4. Configurer les prix locaux, les pays/régions réellement desservis et les informations de souscription exigées par Play.
5. Publier les abonnements dans un canal de test interne et ajouter des testeurs de licence avant tout achat réel.

Ne pas modifier les identifiants après création : ils sont utilisés par le client Android et le Worker.

## API Google Play et secrets Cloudflare

Le Worker utilise l'API Google Play Developer purchases.subscriptionsv2.get pour vérifier les jetons d'achat. Il faut :

- activer Google Play Android Developer API dans le projet Google Cloud associé ;
- créer un compte de service dédié ;
- lui accorder dans Play Console les autorisations nécessaires pour lire les achats et abonnements de cette application ;
- générer sa clé JSON et l'ajouter comme secret Cloudflare, jamais dans le dépôt ;
- générer une clé aléatoire de 32 octets pour le chiffrement AES-GCM des jetons.

Secrets requis sur le Worker de production :

    openssl rand -base64 32
    npx wrangler secret put GOOGLE_PLAY_TOKEN_ENCRYPTION_KEY --name threadlens
    npx wrangler secret put GOOGLE_PLAY_SERVICE_ACCOUNT_JSON --name threadlens

La commande OpenSSL affiche la clé AES à utiliser lorsque Wrangler la demande. La commande service account attend le contenu JSON du compte de service. Ne partage jamais ces valeurs dans un ticket, un commit ou une conversation. Répéter la configuration sur l'environnement de staging avec le nom du Worker staging et un compte de service/jeu de test isolé.

Le nom du package est défini par défaut dans le Worker à com.scholasync.threadlens. La variable GOOGLE_PLAY_PACKAGE_NAME peut la remplacer dans un environnement de test, mais ne doit pas être modifiée arbitrairement en production.

## Sécurité mise en œuvre

- Google Play Billing est appelé nativement depuis Android par @capgo/native-purchases.
- Le manifeste généré conserve la permission com.android.vending.BILLING.
- Le client transmet le jeton à l'API ThreadLens uniquement après un achat ou une restauration.
- Le Worker vérifie le package, le Product ID, le base plan mensuel, l'état, l'expiration et l'identifiant d'espace Google obfuscatedExternalAccountId.
- Le jeton est stocké chiffré AES-GCM ; son empreinte SHA-256 unique empêche de l'associer à plusieurs espaces.
- Le statut est revérifié auprès de Google Play lors de l'actualisation de la formule.
- L'achat n'est confirmé côté client qu'après validation serveur ; le client accuse ensuite réception de la transaction auprès de Google Play.
- Le déclassement ne supprime aucune donnée.

## Blocage de disponibilité — Sénégal

Au 24 décembre 2026, la liste officielle de Google Play indique que le Sénégal permet l'inscription développeur, mais pas l'inscription marchand. Un profil marchand sénégalais ne peut donc pas finaliser la vente de ces abonnements avec Google Play Billing. Il faudra une entité et un profil de paiement légalement établis dans un pays où Google autorise l'inscription marchand. Ne pas sélectionner un faux pays ni utiliser une adresse ou un moyen de paiement fictif.

Référence officielle : https://support.google.com/googleplay/android-developer/answer/9306917

## Limite opérationnelle à connaître

La synchronisation du renouvellement, de l'expiration ou de l'annulation est déclenchée lors des vérifications de statut effectuées par l'application. Les notifications temps réel Google Play (RTDN / Pub/Sub) ne sont pas encore branchées ; elles constituent une amélioration recommandée avant de gérer une large base d'abonnés avec des changements de statut devant être répercutés immédiatement.
