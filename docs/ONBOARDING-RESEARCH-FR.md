# Recherche UX et psychologie de l’onboarding — ThreadLens

**Date de synthèse : 28 décembre 2026**

## Question de départ

Comment aider une nouvelle personne à comprendre ThreadLens, lui faire éprouver sa valeur dès la première session et préserver sa confiance, sans lui imposer un tunnel de bienvenue ?

ThreadLens a un travail central : conserver un contenu trouvé sur le web, garder le contexte personnel qui lui donne de la valeur, puis le retrouver. L’activation ne devrait donc pas être définie par le fait de terminer un diaporama ou de choisir une catégorie, mais par une première sauvegarde réellement effectuée.

## Matériel étudié

### Vidéos et analyses de parcours

1. **Mobbin — “I Studied 1,460 Onboarding Flows. Here's What I Found”**, 15 avril 2026. Analyse de 1 460 parcours dans 986 applications et sites. Les chapitres couvrent la démonstration du résultat, l’humanisation, la personnalisation, les paywalls, la perception de longueur, l’aide contextuelle et le bon moment pour poser une question.  
   https://www.youtube.com/watch?v=Qsq-Sj_rojU

2. **DesignerUp / Elizabeth Alli — “Onboarding Best Practices: Lessons from 200+ App Flows”**. Présentation vidéo de parcours réels (Notion, Acorns, VSCO, Photoroom) et d’un cadre fondé sur le résultat attendu, la stratégie produit, la personnalisation, la divulgation progressive et l’engagement émotionnel.  
   https://triplesession.com/session/onboarding-best-practices-200-apps-van7kmptdy4

3. **Joseph Lee / Supademo — “The $4M SaaS Onboarding Playbook: Every Screen, Step & Metric”**, 1 septembre 2026. Retour de fondateur fondé sur l’analyse annoncée de plus de 20 000 inscriptions. Il traite de l’activation comportementale, de la segmentation par intention, de la personnalisation du premier tableau de bord, des parcours d’aide et de la réactivation. Sa conclusion utile : ne poser que les questions dont les réponses changent réellement l’expérience.  
   https://www.youtube.com/watch?v=V0VN2VVF3Us  
   Article compagnon : https://supademo.com/blog/saas-onboarding-playbook

4. **Nielsen Norman Group — “Self-Determination Theory: Users Want Autonomy, Relatedness, and Competency”**, vidéo de 4 minutes, 28 janvier 2022. Rappelle trois besoins motivationnels à respecter dans l’expérience : autonomie, compétence et lien social.  
   https://www.nngroup.com/videos/self-determination-theory-autonomy-relatedness-competency/

5. **Lyssna / Ramli John — “How to improve onboarding with a first click test”**. Démonstration vidéo d’un test de premier clic pour repérer ce que les personnes comprennent, où elles hésitent et si elles savent quelle action entreprendre.  
   https://www.lyssna.com/videos/how-to-improve-onboarding-first-click-test/

### Articles, études de cas et références complémentaires

- **Nielsen Norman Group — Mobile-App Onboarding: An Analysis of Components and Techniques**. Décrit les coûts d’interaction, la surcharge de mémoire et les limites des tutoriels en cartes. Recommande d’éviter les parcours pédagogiques séparés quand l’interface peut être rendue compréhensible directement. Déconseille aussi la personnalisation décorative au premier lancement.  
  https://www.nngroup.com/articles/mobile-app-onboarding/

- **Nielsen Norman Group — Onboarding Tutorials vs. Contextual Help**. Préconise une aide progressive, contextuelle et placée au moment où une personne en a besoin, sans lui demander de mémoriser des instructions à l’avance.  
  https://www.nngroup.com/articles/onboarding-tutorials/

- **Growth.Design — “One Simple Psychology Framework To Improve Your Onboarding” (cas Blinkist)**. Illustre les risques d’une demande de données prématurée, le besoin de relier l’expérience au but réel de la personne et l’intérêt de retarder les fonctions complexes.  
  https://growth.design/case-studies/blinkist-user-onboarding

- **Appcues — User Onboarding: The complete guide to activating and retaining users**, 6 juillet 2026. Définit l’onboarding comme le chemin vers une première expérience significative, et recommande de définir une activation comportementale, d’étudier les abandons et de mesurer les actions qui prédisent la rétention.  
  https://www.appcues.com/blog/user-onboarding

- **Toptal — First Impressions: A Guide to Onboarding UX**. Souligne les risques des formulaires initiaux trop personnels, l’importance de pouvoir ignorer les guides, l’accessibilité clavier et la réduction de la longueur des instructions.  
  https://www.toptal.com/designers/product-design/guide-to-onboarding-ux

**Limite de consultation :** les lecteurs YouTube ne rendaient pas les vidéos intégrales accessibles dans cette session ; l’analyse des vidéos s’appuie sur les descriptions publiques, chapitres, pages compagnons et contenus textuels associés. L’accès direct à TikTok a été bloqué par ses règles robots.txt. Je n’attribue donc aucun constat à une vidéo TikTok que je n’ai pas pu consulter.

## Modèle psychologique retenu

L’onboarding doit accompagner quatre changements chez la personne :

1. **Compréhension :** « Je comprends à quoi sert cet outil dans ma vie. » La promesse doit parler du problème vécu — perdre une bonne trouvaille — et non d’une liste de fonctionnalités.
2. **Capacité :** « Je sais quoi faire maintenant. » Une seule action principale et un chemin immédiatement visible vers le vrai formulaire réduisent l’ambiguïté.
3. **Autonomie :** « Je peux commencer, ou explorer sans être puni. » La capture est proposée, jamais imposée ; l’accès à la bibliothèque reste visible.
4. **Confiance :** « Je sais ce qui arrive à mes informations. » La clé privée et la possibilité de retrouver son espace sont expliquées avec des mots simples, sans promesse de confidentialité qui dépasserait le fonctionnement réel.

La compétence naît d’un geste réussi, pas d’un tutoriel terminé. La motivation doit venir du contrôle et de l’utilité perçue, pas d’une fausse urgence, de culpabilisation ou d’un paywall prématuré.

## Décisions appliquées à ThreadLens

- Supprimer le questionnaire d’usage en cinq choix : ses réponses ne modifiaient pas concrètement l’interface ni le parcours. C’était une demande de décision sans bénéfice immédiat démontré.
- Supprimer le parcours pédagogique en deux écrans : les explications « capture / contexte / recherche » peuvent être apprises au fil de l’usage.
- Ouvrir sur une promesse concrète : retrouver les bonnes trouvailles, avec leur contexte.
- Montrer un exemple visuel de ressource enregistrée, sans le faire passer pour une vraie donnée de la personne.
- Placer un champ de lien facultatif dans l’accueil. L’action principale ouvre le véritable formulaire d’enregistrement et transmet le lien déjà collé ; elle n’enregistre pas de donnée fictive.
- Offrir une entrée secondaire directe dans la bibliothèque, sans sanction ni étape obligatoire.
- Signaler avant l’usage que l’espace est préparé automatiquement et que sa clé d’accès se trouve dans Paramètres.
- Conserver les détails, tags, collections, réglages et fonctionnalités avancées dans le produit, après la première action.
- Reporter toute proposition commerciale après l’expérience de valeur ; ne pas ajouter de paywall dans l’accueil.

## Mesure et validation à prévoir

La métrique d’activation pertinente est **la première sauvegarde réelle réussie**. Des mesures secondaires utiles seraient le délai entre l’arrivée et cette sauvegarde, le taux d’ouverture puis de soumission du formulaire, les erreurs de validation, le retour lors d’une session ultérieure et la proportion de personnes qui explorent sans sauvegarder.

Aucune hausse de conversion ou de rétention n’est revendiquée sur la base d’un changement visuel. Il faudra comparer les cohortes avant/après et, idéalement, réaliser des tests de premier clic et des observations qualitatives. Les captures de tests automatisés valident la géométrie et le fonctionnement ; elles ne remplacent pas des essais avec de vraies personnes.

## Références de conception éthique

- Pas de questions personnelles ou de préférences sans effet réel sur le produit.
- Pas de faux compte à rebours, de culpabilisation, de choix précoché payant ou de difficulté artificielle à ignorer une étape.
- Pas de demande de permission ou de données avant d’en expliquer la nécessité.
- Possibilité de revenir à l’aide au moment où elle devient pertinente.
- Respect du clavier, du focus visible, des tailles tactiles, du mouvement réduit et des petits écrans.
