# Fiche Google Play — ThreadLens 0.2.6

Éléments de préparation. Ce document ne signifie pas que la fiche a été créée ni que l'application a été soumise.

## Identité

- **Nom de l'application :** ThreadLens
- **Identifiant Android proposé :** `com.scholasync.threadlens` — à confirmer dans Play Console avant le premier téléversement. Aucun historique de publication ni accès à la console n'était présent dans l'archive.
- **Version visible :** 0.2.6
- **Code de version proposé :** 26 — il doit être strictement supérieur au dernier code déjà téléversé, information à vérifier dans Play Console. Le script accepte `THREADLENS_VERSION_CODE` pour l'augmenter.
- **Catégorie suggérée :** Productivité.
- **Contact support :** `contact@scholasync.com`.
- **Accès à l'application :** aucune connexion ni compte requis dans cette version. Ouvrir l'application, accéder à Bibliothèque, puis ajouter un lien ou utiliser le menu Android Partager.
- **Annonces :** Non, d'après le code livré : aucune publicité ou SDK publicitaire n'est intégré. Confirmer à nouveau sur le bundle final.

## Description courte proposée

> Enregistre tes liens, notes et collections dans une bibliothèque locale.

## Description longue proposée

> ThreadLens rassemble les liens que tu souhaites garder dans une bibliothèque personnelle, organisée selon tes besoins.
>
> **Garde les ressources qui comptent**
> - Ajoute un lien depuis le formulaire ou le menu Partager d'Android.
> - Retrouve les liens enregistrés dans ta bibliothèque.
> - Ajoute tes propres notes, tags et raisons de conserver un contenu.
> - Classe tes ressources dans des collections et relie des contenus entre eux.
> - Surligne et conserve des passages utiles lorsque tu consultes une fiche.
> - Recherche dans ta bibliothèque et retrouve tes contenus enregistrés.
> - Exporte une sauvegarde complète JSON ou un tableau CSV ; restaure ensuite une sauvegarde JSON.
>
> **Une bibliothèque personnelle, stockée localement**
> Les contenus enregistrés, notes, tags, collections, relations et préférences sont conservés sur l'appareil. Ils ne sont pas synchronisés dans un compte cloud. Les éléments déjà enregistrés restent consultables sans connexion Internet.
>
> **À propos des métadonnées**
> Lorsqu'une URL valide est saisie, ThreadLens tente automatiquement de récupérer ses informations publiques. L'URL complète et la plateforme sont transmises par HTTPS au serveur ThreadLens, qui interroge la page publique ou un service public de métadonnées. La disponibilité dépend du site source. Les notes et la bibliothèque personnelle ne sont pas transmises.
>
> ThreadLens ne nécessite pas de compte et cette version ne contient pas de publicité ni de suivi analytique tiers.

## Éléments graphiques

- Icône : `play-assets/threadlens-icon-512.png` — PNG RGBA 512 × 512, inférieur à 1 Mo.
- Bannière : `play-assets/threadlens-feature-graphic-1024x500.png` — PNG RGB 1024 × 500, sans canal alpha.
- Captures d'écran : **non fournies**. Les captures doivent être prises sur une version installée et réellement testée, sur au moins un téléphone Android. Ne pas utiliser la bannière comme capture d'écran de l'application.

## Déclarations à effectuer dans Play Console

- **Classification du contenu :** remplir le questionnaire IARC dans la console. Aucune classification n'est présumée ici.
- **Public cible :** choisir selon l'usage et les utilisateurs réellement visés ; ne pas déclarer les enfants comme public cible sans décision explicite et vérification des règles applicables.
- **Accès à l'application :** toutes les fonctions sont accessibles sans identifiants ; indiquer « aucune information d'accès requise ».
- **Annonces :** déclarer « Non » uniquement après vérification du bundle final et de ses dépendances.
- **Politique de confidentialité :** `https://threadlens.scholasync.com/privacy` — URL publique HTTPS à vérifier après le déploiement réel.
- **Support :** `https://threadlens.scholasync.com/support` — URL publique HTTPS à vérifier après le déploiement réel ; contact `contact@scholasync.com`.
- **Data safety :** utiliser `DATA-SAFETY-DRAFT.md` comme grille de vérification, pas comme déclaration certifiée. Les données techniques du CDN/hébergeur doivent être confirmées.

## Exigence de cible Android

Depuis le 31 août 2026, les nouvelles applications et mises à jour non-Wear OS/TV/Automotive/XR doivent cibler Android 16 / API 36 minimum. Le projet est préparé en compileSdk/targetSdk 37 (Android 17) avec Capacitor 9. Vérifier à nouveau le niveau requis dans Play Console au moment du téléversement.

## Tests fermés

Si le compte est un compte personnel créé après le 13 novembre 2023, Google peut exiger un test fermé avec au moins 12 testeurs inscrits en continu pendant 14 jours avant la demande d'accès à la production. Vérifier le statut exact du compte dans Play Console ; cette obligation n'est pas universelle.

## Play App Signing et clé d'envoi

Activer Play App Signing au moment de la configuration de la fiche. La clé d'envoi doit être créée et conservée hors du dépôt, avec une copie de sauvegarde chiffrée et séparée. Aucun keystore n'a été trouvé dans l'archive fournie ; aucune clé n'a été générée, modifiée ou remplacée. Si une clé existe déjà ailleurs, ne pas en créer une autre avant d'avoir vérifié son alias et son empreinte.

Les paramètres de signature se transmettent au processus Gradle par ces variables d'environnement, sans les inscrire dans Git :

```text
THREADLENS_KEYSTORE_PATH
THREADLENS_KEYSTORE_PASSWORD
THREADLENS_KEY_ALIAS
THREADLENS_KEY_PASSWORD
THREADLENS_VERSION_CODE
```

Les quatre premières variables sont obligatoires pour `assembleRelease` et `bundleRelease`. Le build debug et la synchronisation Android Studio restent possibles sans clé. Le script refuse explicitement un build Release sans signature.
