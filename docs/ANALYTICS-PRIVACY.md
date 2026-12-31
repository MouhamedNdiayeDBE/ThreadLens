# ThreadLens — métriques d’usage privées

## Ce qui est mesuré

La mesure est **désactivée par défaut**. Elle ne démarre qu’après activation explicite dans Paramètres → Confidentialité.

- **Espaces bruts** : nombre d’espaces de bibliothèque présents dans D1.
- **Identités anonymes d’installation** : UUID aléatoire conservé dans IndexedDB sur un appareil / navigateur ; le serveur ne conserve que son SHA-256.
- **Utilisateur activé (indicateur produit)** : identité d’installation liée à au moins un espace dont l’onboarding est terminé et qui a sauvegardé au moins un contenu. Le nombre d’espaces activés est affiché séparément.
- **Utilisateur actif** : identité d’installation ayant effectué au moins une requête authentifiée ThreadLens dans les dernières 24 heures, 7 jours ou 30 jours. Les pages publiques et requêtes de métadonnées ne comptent pas.
- **Client payant** : le compteur présenté est celui des espaces payants uniques disposant d’un droit actif confirmé (entitlement SasPay ou abonnement Google Play actif). Une intention, un checkout en attente ou un paiement non vérifié ne compte pas.

## Limite d’identité

Une installation anonyme n’est **pas une personne vérifiée**. Les navigateurs, appareils réinitialisés et installations différentes d’une même personne peuvent produire plusieurs identités. À l’inverse, plusieurs personnes partageant un appareil peuvent être regroupées. ThreadLens ne revendique donc pas de décompte exact de personnes tant qu’il n’existe pas d’identité volontaire et commune (par exemple un compte ou une passkey). Le tableau de bord affiche cette limite au lieu de transformer une approximation en vérité.

## Données conservées

ThreadLens ne collecte pas dans cette mesure :
- adresse e-mail, nom, numéro de téléphone ou adresse IP ;
- URL enregistrée, titre, note, tag, recherche ou contenu de bibliothèque ;
- empreinte du navigateur, caractéristiques de l’appareil ou identifiant publicitaire.

Le serveur reçoit un UUID aléatoire de première partie uniquement après consentement, le hache avec SHA-256 et conserve les heures de première / dernière activité et des agrégats quotidiens par installation et espace. Les lignes d’activité et les identités inactives deviennent éligibles à la purge après 400 jours ; elles sont supprimées lors de la prochaine exécution du nettoyage opportuniste du Worker, déclenché au plus une fois toutes les 24 heures lors d’une activité consentante ou de l’ouverture du tableau de bord privé. La suppression du consentement depuis l’application supprime les associations et l’historique de mesure de cette installation sur le serveur, sans toucher à la bibliothèque ni aux paiements.

## Activer / désactiver

- Activation : Paramètres → Confidentialité → « Partager des statistiques d’usage anonymes ».
- Désactivation : décocher le même réglage. L’application arrête immédiatement d’envoyer l’identifiant sur cet appareil. Elle demande ensuite au serveur d’effacer les associations et l’historique de mesure ; si l’appareil est hors ligne, l’identifiant est conservé localement uniquement pour réessayer cette suppression au retour de la connexion.
- Effacer les données du navigateur / désinstaller l’application crée une nouvelle identité lors d’un futur consentement ; cela ne remplace pas la désactivation dans Paramètres. Une demande de suppression encore en attente ne peut être terminée qu’à partir de l’installation qui détient l’identifiant.

## Accès au tableau de bord privé

Le tableau de bord est servi à l’adresse https://threadlens.scholasync.com/#/internal/metrics. Il ne figure dans aucune navigation publique et n’est pas indexé.

Créer un secret fort localement puis l’enregistrer dans le Worker de production (ne jamais le mettre dans Git, dans wrangler.toml, dans une variable VITE_* ou dans le navigateur) :

Linux / macOS / WSL :
```bash
openssl rand -hex 32 | npx wrangler@4 secret put THREADLENS_ANALYTICS_ADMIN_TOKEN --config wrangler.toml
```

PowerShell :
```powershell
$token = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLower()
$token | npx wrangler@4 secret put THREADLENS_ANALYTICS_ADMIN_TOKEN --config wrangler.toml
```

Saisir le même jeton dans le tableau de bord. Il reste uniquement en mémoire dans l’onglet et n’est jamais enregistré dans localStorage ou IndexedDB. L’endpoint retourne 404 tant que le secret n’est pas configuré, et 401 pour tout jeton incorrect. Il n’existe aucune route publique permettant de lire ces statistiques.

## Déploiement

La migration 0004_privacy_safe_analytics.sql doit être appliquée par le workflow de production centralisé EcoleOS, après revue et CI verte. Le Worker doit être publié ensuite. Le secret THREADLENS_ANALYTICS_ADMIN_TOKEN est indépendant des secrets de déploiement et doit être posé une fois dans l’environnement du Worker de production. Le nettoyage de rétention est déclenché au maximum une fois toutes les 24 heures par le Worker, lors d’une activité consentante ou de l’ouverture du tableau de bord ; aucun cron Worker supplémentaire n’est créé.
