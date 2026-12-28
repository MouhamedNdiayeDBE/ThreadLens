# visuel-app — Référentiel ThreadLens

Veille constituée le 28 décembre 2026. Ce document formalise les choix de design, UX et SEO pour ThreadLens. Il doit être enrichi après chaque audit vidéo et après observation des utilisateurs.

## Direction visuelle

ThreadLens doit évoquer une bibliothèque personnelle numérique : calme, précise, mémorable et soignée. Les liens, notes et collections restent au centre ; les cartes, bordures et effets ne doivent pas voler l'attention.

- Préserver le logo officiel (télescope blanc à deux pieds inclinés) et la police Inter locale.
- Palette : indigo nuit `#17162F`, violet `#5B3BC4`, lavande `#C9B5FF`, fond clair `#F6F5FA`, surface blanche, texte `#211B32`.
- Une seule couleur d'accent dominante ; la couleur signale une action, un état ou une sélection.
- Icônes SVG cohérentes ; éviter les emojis décoratifs, les packs d'icônes mélangés et les images stock génériques.
- Espacement sur base 4/8 px (4, 8, 12, 16, 24, 32, 40). Rayons : 8 px petit, 12 px contrôle, 16 px carte, 24–26 px grand conteneur.
- Boutons/contrôles tactiles : cible d'au moins 44 px. Ombres faibles, bordures discrètes, titres compacts, alignements optiques.
- Transitions d'état sobres (~140–180 ms) ; respecter `prefers-reduced-motion`.
- Mode sombre : surface et bordure différenciées ; lavande claire avec texte sombre sur les boutons pour conserver le contraste.

## UX — Onboarding

Objectif : faire parvenir l'utilisateur à sa première bibliothèque sans compte e-mail ni tutoriel interminable.

1. Une seule question de personnalisation : apprendre, veille, projets, inspiration ou usage mixte.
2. Montrer l'usage : capturer un lien, garder le contexte, retrouver.
3. Expliquer la clé privée et la synchronisation honnêtement ; la clé donne accès à la bibliothèque et doit rester secrète.
4. Entrée immédiate dans la bibliothèque.

Règles : afficher une prévisualisation issue du vrai langage visuel, garder des textes courts, ne pas imposer de mauvais choix, conserver les choix déjà persistés, gérer proprement les erreurs et ne pas montrer un paywall avant que l'utilisateur ait pu constater la valeur.

## UX — Paywall

Le paywall vend de la capacité supplémentaire, pas une punition.

- Préférer une proposition différée après un premier signal de valeur plutôt qu'un mur bloquant au lancement.
- Montrer les quotas et bénéfices concrets, pas des promesses vagues.
- Prix réellement localisés affichés par Google Play avant achat ; ne pas confondre prix cible USD et prix local.
- Aucun bouton d'achat actif tant que Google Play et la validation serveur ne sont pas prêts.
- Pas de checkout Web de contournement, faux compte à rebours, témoignage fabriqué ou essai fictif.
- Expliquer qu'un déclassement ne supprime pas les contenus : seules les nouvelles créations au-delà du quota sont bloquées.
- Garder une fermeture/option « pas maintenant » et éviter les relances répétitives.
- Évaluer conversion, rétention, annulations, remboursements et tickets support ensemble.

Catalogue actuel de la branche d'abonnement : Gratuit 100 contenus / 3 collections ; Plus 1 000 / 30 à 1,99 $US/mois ; Pro 5 000 / 100 à 5,99 $US/mois. Ce sont des prix cibles du code, pas une garantie de prix local ni la preuve que les offres sont activées.

## SEO

- Titre descriptif et unique ; description naturelle adaptée à chaque page.
- Canonical sur l'URL publique réelle ; Open Graph et Twitter Card pour le partage.
- Schema.org `SoftwareApplication` limité aux faits vérifiables : nom, catégorie Productivité, plateformes Web/Android, langue et disponibilité gratuite. Ne pas inventer avis, notes, téléchargements ou offres payantes actives.
- Sitemap limité aux pages publiques utiles (accueil, confidentialité, support). Ne pas traiter les routes internes hashées comme pages indépendantes.
- Robots.txt laisse passer les ressources de rendu et évite de faire crawler les endpoints API ; il ne remplace pas un contrôle d'accès.
- Le SEO a besoin de contenu public utile en texte, pas uniquement de métadonnées. Vérifier ensuite le rendu avec Search Console ; aucune balise ne garantit un classement.

## Checklist de revue

- [ ] Tester 360×800 et 390×844, tablette portrait/paysage, bureau 1280 px+.
- [ ] Vérifier les thèmes clair, sombre et coloré.
- [ ] Aucun débordement horizontal ; navigation et CTA mobile non masqués.
- [ ] Focus clavier visible, contraste correct, zones tactiles généreuses.
- [ ] États vides, chargement, erreurs et synchronisation compréhensibles.
- [ ] Mouvement réduit pris en compte.
- [ ] Aucun contenu utilisateur exposé au sitemap ou aux moteurs.
- [ ] Aucun achat simulé ou activé sans vérification réelle.

## Vidéos et ressources à revoir

Dates de publication indiquées par les pages consultées au 28 décembre 2026.

| Ressource | Publication | À retenir |
|---|---|---|
| UX studio — [The Tiny UX Design Rule Behind the Top 1% of SaaS](https://prism.designed.org/videos/the-tiny-ux-design-rule-behind-the-top-1-of-saas) | 29 oct. 2026 | Réduire l'effort mental et garder des patterns cohérents. |
| Matcha Design — [Designing Fintech & SaaS Interfaces That Feel Effortless](https://prism.designed.org/videos/designing-fintech-saas-interfaces-that-feel-effortless) | 5 oct. 2026 | Divulgation progressive, hiérarchie, valeurs par défaut, parcours tolérants. |
| Orizon Design — [8 UI Designs That Make Everything Else Look OUTDATED](https://www.youtube.com/watch?v=Pi7uv5PW8Is) | 21 sept. 2026 | Observer les compositions SaaS/mobile sans copier les écrans. |
| UXPeak — [This UI/UX Redesign Will Teach You More Than 100 Tutorials Combined](https://www.youtube.com/watch?v=GGg61sdEjeI) | 27 août 2026 | Hiérarchie, espace, typo, prix et CTA mobile. |
| App Masters — [We've Tested 100s of Paywalls. Here's What Actually Converts](https://www.youtube.com/watch?v=vZXn_BSi5AE) | 18 août 2026 | Soft/hard paywall, timing, prix et tests ; mesurer aussi les effets négatifs. |
| Olly Rosewell — [How to design a SaaS UI that looks expensive](https://www.youtube.com/watch?v=9d5fRVDkzRI) | 1 août 2026 | Retenue, une couleur d'accent, icônes unifiées et pages moins encombrées. |
| Rok Bozic — [Build a $100m iOS Mobile App Onboarding Flow](https://www.youtube.com/watch?v=efGUJtPzSZA) | 20 mars 2026 | Analyser les parcours d'apps existantes sans copier leurs tactiques aveuglément. |
| NN/g — [Top 10 UX Videos of 2026](https://www.nngroup.com/articles/top-videos-2026/) | 25 déc. 2026 | Veille récente sur principes visuels, onglets et design orienté résultats. |

Références de base : [Google SEO Starter Guide](https://developers.google.com/search/docs/fundamentals/seo-starter-guide) et [SoftwareApplication structured data](https://developers.google.com/search/docs/appearance/structured-data/software-app).

## Journal ThreadLens

- Le parcours garde les valeurs de personnalisation déjà stockées : `études`, `veille`, `projets`, `inspiration`, `personnel`.
- Le paywall reste différé et refermable ; il ne change pas la logique de quotas ou d'achats Google Play.
- La branche de travail est `feat/threadlens-experience-polish`, empilée sur `feat/threadlens-subscription-tiers`.
