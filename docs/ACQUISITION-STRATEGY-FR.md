# ThreadLens — stratégie d'acquisition organique et de conversion

**Statut :** playbook opérationnel. Les recommandations ci-dessous définissent la stratégie et les mesures à instrumenter ; elles ne prétendent pas que les événements analytiques sont déjà collectés.

## 1. Positionnement : audience large, problème précis

### Marché adressable

ThreadLens peut parler à plusieurs familles d'utilisateurs qui ont le même comportement :

- **Apprenants et étudiants** : cours, vidéos explicatives, tutoriels, ressources à réviser.
- **Développeurs et créateurs** : documentations, exemples, inspirations, fils techniques.
- **Indépendants et entrepreneurs** : études, conseils, outils, références et ressources métier.
- **Chercheurs, consultants et professionnels** : articles, sources, références à citer ou à retrouver.
- **Curieux et autodidactes** : tout ce qu'ils découvrent et veulent garder.

Ne pas présenter ces catégories comme cinq produits différents. Elles sont cinq portes d'entrée vers le même besoin.

### Périmètre produit — une seule étape du parcours

**Job to be done :** « Quand je trouve une ressource utile en ligne, je veux garder le lien avec la raison de l'avoir enregistré, puis la retrouver au moment où j'en ai besoin. »

ThreadLens se concentre donc sur une étape précise : **capturer → garder le contexte → retrouver**.

Il ne faut pas transformer la promesse en gestionnaire de tâches, plateforme de cours, réseau social, moteur de recherche universel ou outil qui prétend gérer tout le parcours d'apprentissage et de travail.

### Promesse centrale

> Ne perds plus tes bonnes trouvailles : garde le lien, le contexte et retrouve-les quand elles redeviennent utiles.

Les messages par audience doivent changer l'exemple, pas le produit vendu :
- Étudiant : « retrouver la vidéo qui explique enfin le chapitre ».
- Développeur : « retrouver l'exemple de code et la documentation associés ».
- Créateur : « retrouver la référence derrière une idée ».
- Entrepreneur : « retrouver l'outil ou le conseil repéré la semaine dernière ».

## 2. Le vrai Aha Moment

Deux moments complémentaires doivent guider la communication et le produit :

1. **Première activation :** l'utilisateur enregistre réellement une ressource et conserve une note personnelle qui explique pourquoi elle compte.
2. **Preuve de valeur mémorable :** il retrouve ensuite cette même ressource par la recherche, sans devoir fouiller ses onglets, ses messages ou son historique.

Le premier moment doit être accessible gratuitement. Le second est la démonstration la plus forte à filmer : une ressource réelle réapparaît avec son titre, sa source et son contexte.

### Règles onboarding / paywall

- Amener immédiatement vers le premier geste utile : coller un lien ou explorer sa bibliothèque.
- Ne pas imposer un questionnaire, une création de compte par e-mail ou une carte bancaire avant la première sauvegarde.
- Ne jamais placer le paywall avant la première valeur promise.
- Proposer Plus/Pro quand l'utilisateur atteint une limite réelle du plan gratuit ou demande une capacité supérieure. Le message doit montrer la limite rencontrée, le gain débloqué et le prix exact renvoyé par `GET /api/billing/plans`.
- Ne pas inventer de rareté, de compte à rebours ou de gains de productivité non mesurés.
- Préserver le renouvellement manuel de 30 jours : ne jamais annoncer de prélèvement automatique.

Le paywall doit être cohérent avec les quotas réels du catalogue publié. Les prix et quotas ne doivent pas être dupliqués en dur dans les scripts marketing.

## 3. Vidéos organiques — TikTok, Reels et Shorts

### Règles de création

1. **0 à 3 secondes :** aucun nom de marque, aucune présentation de l'application. Partir d'une situation familière et d'un résultat concret.
2. **3 à 15 secondes :** montrer le problème et deux gestes classiques que la personne reconnaît : onglets, messages enregistrés, notes dispersées, historique.
3. **15 à 28 secondes :** révéler ThreadLens comme étape naturelle de la méthode et filmer l'interface réelle : sauvegarde, note, puis résultat de recherche.
4. **28 à 35 secondes :** CTA léger vers la méthode ou le lien en bio. Pas de discours commercial agressif.

Format de référence : vertical 9:16, 25 à 35 secondes, sous 40 secondes. Le produit est le moyen, pas le sujet de l'accroche.

### Angles à tester — même produit, publics différents

| Audience | Problème d'entrée | Résultat à montrer |
|---|---|---|
| Étudiants / apprenants | Une vidéo utile est perdue parmi les contenus vus | La vidéo retrouvée avec la note « à revoir pour ce chapitre » |
| Développeurs | Docs, tutoriels et exemples sont dispersés | Une ressource technique retrouvée par recherche |
| Créateurs | Une inspiration est oubliée après le scroll | La référence et l'idée qui l'accompagne |
| Indépendants / entrepreneurs | Les outils repérés ne sont jamais retrouvés au bon moment | Le lien de l'outil avec son usage noté |
| Autodidactes | Les bonnes ressources s'accumulent sans contexte | Le lien pertinent ressort avec sa raison d'être |

### Scripts prêts à filmer

#### Script A — étudiant / apprenant (environ 32 secondes)

- **0–4 s — Hook, sans marque :** « Tu as déjà retrouvé une vidéo de cours… trois semaines trop tard, après l'examen ? »
- **4–14 s — Contexte :** montrer une recherche manuelle dans l'historique, puis des messages ou onglets enregistrés. « Le problème, ce n'est pas de trouver la vidéo. C'est de se souvenir où tu l'as mise et pourquoi. »
- **14–27 s — Révélation :** ouvrir ThreadLens, ajouter une ressource réelle, écrire « à revoir pour le chapitre X », puis montrer cette même ressource retrouvée via la recherche.
- **27–32 s — CTA :** « Garde tes ressources avec leur contexte. La méthode est dans le lien en bio. »

#### Script B — développeur (environ 33 secondes)

- **0–4 s — Hook, sans marque :** « Tu as déjà perdu l'exemple de code qui t'avait enfin débloqué ? »
- **4–14 s — Contexte :** montrer trois sources différentes : documentation, tutoriel, discussion technique. « Tu gardes le lien quelque part, mais pas toujours la raison pour laquelle il était important. »
- **14–28 s — Révélation :** enregistrer une de ces ressources dans ThreadLens, ajouter une note sur le problème résolu, puis la retrouver par un mot de recherche.
- **28–33 s — CTA :** « Le lien et le contexte au même endroit. Tu peux tester depuis le lien en bio. »

#### Script C — entrepreneur / indépendant (environ 34 secondes)

- **0–4 s — Hook, sans marque :** « Combien d'outils intéressants tu as découverts… et jamais retrouvés au moment de les utiliser ? »
- **4–15 s — Contexte :** montrer l'accumulation d'onglets et de messages enregistrés. « Le vrai coût, c'est de refaire la recherche ou de laisser passer la bonne ressource. »
- **15–28 s — Révélation :** enregistrer une page outil avec une note « à comparer pour le prochain projet », puis retrouver la fiche par recherche.
- **28–34 s — CTA :** « Fais de tes trouvailles une bibliothèque que tu peux vraiment réutiliser. Lien en bio. »

### Checklist avant publication

- [ ] Aucun nom de ThreadLens dans les trois premières secondes.
- [ ] La première phrase parle d'un problème connu, pas d'une fonctionnalité.
- [ ] Le résultat est concret et visible ; aucun chiffre de gain n'est inventé.
- [ ] La vidéo ressemble à un conseil utile plutôt qu'à une publicité.
- [ ] Le produit apparaît après le contexte, comme l'étape qui résout le problème.
- [ ] La démonstration utilise l'interface réelle et une ressource de démonstration maîtrisée, jamais une donnée privée d'utilisateur.
- [ ] Le résultat montré correspond bien à la valeur disponible dans le plan gratuit ou au bénéfice exact du plan présenté.
- [ ] Le CTA conduit à une landing page et un onboarding cohérents avec la vidéo.

## 4. Volume, tests et distribution

- Publier des variations d'angles plutôt que répéter la même publicité produit.
- Pour chaque angle, varier le hook, l'exemple et le type de ressource ; garder la même promesse centrale.
- Comparer les vidéos par audience, hook, vues qualifiées, clics landing et premières sauvegardes, pas uniquement par likes.
- Réutiliser les meilleurs angles en Reels et Shorts avec adaptation du texte à l'écran et du rythme.
- Ne pas lancer de campagnes payantes tant que les étapes du funnel ne sont pas mesurables et que les abandons principaux ne sont pas compris.

Aucun taux de conversion cible ne doit être inventé avant d'avoir une base de référence. Le premier travail est de mesurer les taux réels par source et par cohorte.

## 5. Mesure du funnel avant les publicités

### Événements à instrumenter

| Événement | Définition | Question à laquelle il répond |
|---|---|---|
| `landing_view` | Visite de la landing publique | Le contenu attire-t-il du trafic ? |
| `start_click` | Clic sur « Commencer gratuitement » | La promesse donne-t-elle envie d'essayer ? |
| `onboarding_started` | Affichage du parcours de départ | Le visiteur commence-t-il réellement ? |
| `workspace_ready` | Espace prêt | L'entrée dans l'application fonctionne-t-elle ? |
| `first_save_success` | Première sauvegarde confirmée | L'utilisateur atteint-il la première valeur ? |
| `search_used` | Recherche exécutée | L'utilisateur tente-t-il de retrouver une ressource ? |
| `first_retrieval_success` | Résultat correspondant à une ressource existante ouvert | L'Aha Moment est-il atteint ? |
| `paywall_view` | Affichage du paywall | Quelle limite déclenche l'intention de payer ? |
| `checkout_started` | Checkout hébergé créé | L'utilisateur commence-t-il l'achat ? |
| `payment_confirmed` | Paiement confirmé côté serveur | Le revenu est-il réellement encaissé ? |
| `entitlement_expired` | Droit arrivé à échéance | Le renouvellement manuel est-il nécessaire ? |
| `return_d7` | Retour observé dans les sept jours | L'utilisateur revient-il après l'activation ? |

### Dimensions d'attribution autorisées

Conserver uniquement des valeurs contrôlées : `utm_source`, `utm_medium`, `utm_campaign`, plateforme d'origine et variante de contenu. Normaliser les valeurs et refuser les chaînes arbitraires.

Ne jamais envoyer vers la mesure : URL complète des ressources, titre, extrait, note personnelle, contenu de bibliothèque, clé d'espace, jeton d'accès, e-mail, numéro de téléphone ou paramètres privés d'URL.

### Indicateurs à suivre

- Visite landing → clic de démarrage.
- Démarrage → espace prêt.
- Espace prêt → première sauvegarde.
- Première sauvegarde → première récupération par recherche.
- Première récupération → retour à J+7.
- Paywall affiché → checkout commencé → paiement confirmé.
- Revenu confirmé par campagne et revenu par mille vues, calculés uniquement avec les paiements réellement rapprochés.

Les métriques financières doivent provenir des écritures de facturation et de transactions, jamais des logs échantillonnés de Workers. Les logs/traces Cloudflare ne sont pas un registre de paiement.

### Garde-fous de confidentialité

Aucune instrumentation analytique n'est actuellement déclarée dans le README. Avant d'activer cette mesure, documenter la finalité dans la politique de confidentialité, définir la base légale et la durée de conservation, limiter les accès et permettre l'exercice des droits applicables. Préférer une mesure first-party agrégée, sans tracker publicitaire tiers ni collecte du contenu utilisateur.

**État :** spécification prête ; instrumentation, tableau de bord et rétention restent à développer et à valider avant toute campagne payante.

## 6. Ordre d'exécution

1. Garder la landing centrée sur le problème et une seule preuve visuelle de sauvegarde contextualisée.
2. Valider l'onboarding jusqu'à la première sauvegarde puis tester la récupération par recherche.
3. Produire et publier les trois angles vidéo ci-dessus sans citer la marque dans les hooks.
4. Instrumenter les étapes du funnel avec les garde-fous de confidentialité.
5. Observer les abandons et améliorer l'étape qui perd le plus de monde.
6. Tester le paywall uniquement après une première valeur réelle et au moment d'une limite compréhensible.
7. Envisager les publicités uniquement lorsque les conversions, les paiements et la rétention sont mesurables.

La croissance doit venir d'une audience large, d'un produit focalisé sur la capture avec contexte et la récupération, et d'une acquisition guidée par des données réelles.
