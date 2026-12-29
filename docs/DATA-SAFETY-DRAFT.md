# ThreadLens — préparation de la déclaration Google Play Data safety

**Document de travail uniquement.** Ne pas cocher « aucune donnée collectée » sans vérifier la configuration finale du serveur, du reverse proxy, du CDN et de l'hébergeur.

## Données et flux constatés dans le code livré

| Donnée / flux | Destination | Finalité | Conservation côté ThreadLens constatée | À déclarer / vérifier |
|---|---|---|---|---|
| URL complète saisie par l'utilisateur | `https://threadlens.scholasync.com/api/metadata` | Extraire des métadonnées publiques ; transmission automatique après saisie d'une URL valide (délai d'environ 500 ms) | Traitement en mémoire pendant la requête ; aucune persistance ni cache applicatif durable prévu | Déterminer la catégorie exacte dans le formulaire Data safety (par ex. contenu généré par l'utilisateur / historique de navigation selon l'interprétation Google). Décrire le transfert initié par l'utilisateur et le traitement par des fournisseurs tiers. |
| Nom de plateforme (p. ex. Reddit, YouTube) | API ThreadLens | Adapter l'extraction | Traitement transitoire | À évaluer avec l'URL dans la même déclaration. |
| Adresse IP du client | Reverse proxy et serveur | Acheminer la requête et limiter l'abus (24 POST/minute/IP, compteur en mémoire) | Compteur applicatif en mémoire, fenêtre d'une minute ; aucun journal IP dans le code serveur fourni | Confirmer si Cloudflare/CDN, l'hébergeur, Caddy ou la supervision conserve des journaux IP et pendant combien de temps. La configuration du compte Cloudflare n'a pas été inspectée. |
| Métadonnées publiques renvoyées (titre, description, site, auteur, image, date) | Appareil puis D1 | Afficher et conserver la fiche choisie par l'utilisateur | Conservées dans D1 jusqu'à suppression de l'espace ; copie de travail IndexedDB sur l'appareil | Ces champs sont des données de contenu utilisateur associées à une URL explicitement enregistrée. Vérifier les catégories Google Play exactes applicables. |
| Notes, tags, collections, relations, passages surlignés, préférences, historique de recherche | API ThreadLens puis Cloudflare D1 | Synchronisation, recherche et organisation de la bibliothèque | Persistés dans D1 jusqu'à suppression complète de l'espace ; file hors connexion dans IndexedDB | À déclarer comme données de bibliothèque / contenu généré par l'utilisateur selon les catégories Play. La synchronisation est une fonction principale du service, pas de la publicité. |
| Clé privée de bibliothèque | API ThreadLens via l'en-tête Authorization ; IndexedDB sur l'appareil | Authentifier l'accès à un espace anonyme | Clé en clair conservée uniquement dans IndexedDB de l'appareil ; empreinte SHA-256 dans D1 jusqu'à suppression de l'espace | Ce secret donne accès aux contenus ; ne pas le classer comme mot de passe utilisateur si le questionnaire Play ne propose pas ce modèle. Aucun e-mail, nom ou numéro de téléphone n'est demandé. |\n| Profil minimal d'espace (date de création, choix d'onboarding, intérêt pour Plus) | API ThreadLens et Cloudflare D1 | Mémoriser le parcours et éviter de répéter les propositions | Jusqu'à suppression complète de l'espace | Données associées à un espace anonyme ; vérifier la classification exacte au moment du formulaire. |\n| Image d'aperçu | Hébergeur de l'image, chargement direct depuis le navigateur/WebView quand l'aperçu est affiché | Afficher l'image publique | Pas de copie image persistante côté serveur ThreadLens ; cache navigateur possible | L'hébergeur image reçoit les données réseau habituelles, dont l'IP. Le `referrerPolicy` des éléments image est `no-referrer`. |
| Fichier d'export | Emplacement choisi par l'utilisateur / feuille de partage Android | Sauvegarde JSON ou CSV | Fichier créé dans le cache privé Android puis partagé ; l'utilisateur choisit l'application ou le stockage de destination | Si l'utilisateur le partage avec un service tiers, ce transfert est déclenché par lui. |

## Services tiers contactés

- Le serveur ThreadLens récupère une page publique et peut appeler l'endpoint oEmbed public d'une plateforme lorsque le connecteur l'utilise.
- Le navigateur/WebView peut charger directement les URL d'images publiques renvoyées par les métadonnées.
- Aucun service d'analytics, de publicité ou de profilage n'est ajouté dans le code examiné. L'accès à la bibliothèque ne demande pas d'e-mail ; il repose sur une clé privée aléatoire.

Les plateformes source et fournisseurs réseau appliquent leurs propres règles et journaux. L'application n'en contrôle pas la conservation.

## Proposition de réponses à contrôler dans Play Console

1. **Annonces :** « Non » selon le code actuellement audité ; confirmer après examen du manifeste Gradle fusionné et des bibliothèques du bundle final.
2. **Données envoyées hors de l'appareil :** l’URL et la plateforme sont envoyées à l’API pour les métadonnées ; la bibliothèque (contenus enregistrés, notes, tags, collections, relations, préférences et historique) est synchronisée vers Cloudflare D1. La clé privée est transmise dans l’en-tête Authorization ; seule son empreinte SHA-256 est conservée dans D1. Les données réseau techniques nécessaires à l’acheminement sont aussi traitées. Ne pas répondre « aucune donnée transmise ».
3. **Traitement éphémère :** l’URL est utilisée en mémoire pour produire la réponse. L’adresse IP est conservée dans un compteur anti-abus en mémoire avec une fenêtre d’une minute. Ne pas marquer automatiquement ces flux comme éphémères : confirmer qu’ils ne sont pas journalisés ou conservés par le proxy, le CDN et l’hébergeur, et que la fenêtre IP est réellement nécessaire à la requête. Si l’exemption éphémère ne s’applique pas, la donnée correspondante doit être déclarée sur la fiche publique selon les catégories Play appropriées.
4. **Catégorie de l’URL :** Google décrit « Web browsing history » comme les informations relatives aux sites visités. ThreadLens traite un lien expressément choisi pour être enregistré, qui n’est pas nécessairement un historique de navigation. Vérifier l’option « Other user-generated content » et les définitions Play au moment du dépôt ; ne pas sélectionner une catégorie par simple approximation.
5. **Partage et prestataires :** différencier le serveur ThreadLens, la page publique demandée, les endpoints oEmbed, l’hébergeur d’image et les prestataires d’infrastructure. Vérifier dans le formulaire si chaque transfert relève d’un prestataire de service et quelles exemptions Google s’appliquent. Ne pas déclarer « aucun partage » sans cette vérification.
6. **Chiffrement en transit :** l’application vise l’API publique en HTTPS ; Caddy fournit le TLS et Android désactive le trafic HTTP en clair. Ce point ne sera validé qu’après installation réelle et test externe du certificat, de la négociation TLS et des redirections HTTP.
7. **Suppression :** « Supprimer toutes mes données » efface les enregistrements D1 de la bibliothèque et le profil de l’espace, supprime la clé locale puis crée un nouvel espace vide. Les fichiers exportés et les données conservées par les sites source ne sont pas supprimés.

## Référence Google à appliquer au questionnaire

Google définit la collecte comme la transmission de données hors de l’appareil. Les données transmises puis uniquement utilisées en mémoire pour répondre en temps réel peuvent être « traitées de façon éphémère » ; Google précise néanmoins qu’elles doivent être prises en compte dans les réponses du formulaire, même si elles ne sont pas affichées dans la section Data safety publique lorsqu’elles satisfont sa définition. Cette distinction ne permet donc pas d’affirmer simplement « aucune donnée transmise ».

## Contrôles obligatoires avant de soumettre

- Confirmer la politique Cloudflare (journaux HTTP, rétention, IP, en-têtes Authorization et paramètres d'URL), les conditions D1 et le rôle du proxy.
- Confirmer que les logs Caddy restent désactivés et que Node ne consigne jamais URL, query string ou IP.
- Confirmer qu'aucun APM, analytics, crash reporter ou SDK ajouté à la version finale ne change cette déclaration.
- Relire les types de données Google Play exacts disponibles au jour du dépôt ; classer l'URL avec prudence.
- Comparer la déclaration aux requêtes réseau réellement observées sur un APK final.


## Paiements SasPay sur le Web — flux à déclarer et valider

| Donnée / flux | Destination | Finalité | Conservation ThreadLens | Contrôle à réaliser |
|---|---|---|---|---|
| Nom et e-mail saisis au checkout | API SasPay via Worker ThreadLens | Créer la session de paiement hébergée | Non stockés dans les tables ThreadLens dans cette version ; SasPay et les prestataires traitent ces données selon leurs propres conditions | Vérifier la notice SasPay et les finalités/retentions du prestataire de paiement choisi. |
| Montant, devise, formule, référence de commande, session et transaction SasPay | Cloudflare D1, table workspace_payments | Rapprocher la commande, vérifier le montant/statut et fournir l'assistance | Jusqu'à suppression de l'espace ; les références de transaction et le statut restent conservés avec la commande | Classer comme informations liées à l'achat/paiement selon les catégories réellement proposées par le formulaire. |
| Formule, dates et statut d'accès | Cloudflare D1, table workspace_entitlements | Appliquer le quota et l'expiration de 30 jours | Jusqu'à suppression de l'espace | Décrire comme statut d'accès payant, sans prétendre à un paiement récurrent. |
| Clé API SasPay | Secret du Worker Cloudflare | Authentifier les appels serveur à SasPay | Secret géré dans Cloudflare, jamais en base D1 ni côté navigateur | Ne jamais inscrire la valeur dans le dépôt ou les logs. |

- Les paiements et moyens de paiement sont saisis et traités par SasPay et les prestataires sélectionnés ; ThreadLens ne reçoit pas de numéro de carte ni de code Mobile Money.
- Un retour navigateur n'active pas une formule : le Worker vérifie la session de checkout et la transaction auprès de SasPay, puis compare montant et devise à la commande.
- Un paiement confirmé ouvre 30 jours d'accès ; le renouvellement est manuel et aucun prélèvement automatique n'est déclenché.
- L'application Android ne propose pas de paiement SasPay ni de lien de contournement. Les accès acquis sur le Web restent consultables dans l'app.
- Ne finaliser la déclaration Data safety qu'après tests sandbox/live, observation des flux réseau et vérification des données réellement reçues par SasPay et le prestataire.
