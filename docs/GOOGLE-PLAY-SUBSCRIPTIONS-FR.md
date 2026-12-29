# ThreadLens — retrait de l'ancien paiement Google Play

**Statut : retiré de la version de travail du 29 décembre 2026.**

L'intégration Google Play Billing initialement préparée dans cette branche n'est plus utilisée pour les formules Plus et Pro. Le client Android ne contient plus le plugin d'achat natif et n'affiche aucun bouton ni lien de paiement externe. Il sert à consulter une bibliothèque existante, y compris lorsqu'un accès payant a été activé sur le site Web.

Les paiements SasPay sont réservés au site Web. Cette séparation évite de rediriger depuis une application Google Play vers un système de paiement externe pour l'achat de fonctionnalités numériques, hors programme Google explicitement autorisé.

La migration 0002_google_play_subscriptions.sql peut rester dans une base déjà provisionnée afin de conserver l'historique des migrations. La table workspace_subscriptions qu'elle crée est désormais inutilisée. Les droits SasPay utilisent workspace_entitlements et les commandes workspace_payments, créés par 0003_saspay_billing.sql.

Ne pas créer les produits threadlens_plus / threadlens_pro dans Play Console pour ce flux. Toute nouvelle décision de revenir à Google Play Billing doit faire l'objet d'un audit de pays, de règles Play, de configuration marchande et de tests séparés.
