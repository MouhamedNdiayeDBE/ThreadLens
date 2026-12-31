# ThreadLens — Supabase Auth et comptes

ThreadLens utilise un projet Supabase **dédié** pour les comptes (Auth) et les profils. Le projet Supabase EcoleOS partagé ne doit pas être réutilisé : il possède déjà ses propres profils et rôles scolaires.

## Architecture pendant la migration

- Supabase Auth gère inscription, connexion, récupération de mot de passe et sessions.
- `public.threadlens_accounts` conserve uniquement le profil ThreadLens et les préférences d'onboarding, protégé par RLS.
- Cloudflare D1 garde temporairement la bibliothèque et la facturation SasPay/Google Play. Chaque espace D1 est lié à un seul `auth.users.id` vérifié ; aucun lien ou note de bibliothèque ne transite vers le profil Supabase.
- Les bibliothèques D1 existantes sont rattachées au compte lors de la première connexion sur l'appareil où leur ancienne clé est encore présente. Les anciennes clés restent utilisables comme procédure de récupération manuelle.

## Création du projet Supabase

Créer un projet indépendant nommé `ThreadLens` dans la région `eu-west-3` (Paris). Ne pas utiliser le projet `Ecole OS` ni `ScholaSync-Staging`.

Récupérer :
- Project URL ;
- Publishable key (format `sb_publishable_...`).

Ne jamais mettre une clé `service_role` ou une secret key dans le navigateur, `VITE_*`, Git ou Wrangler.

## Appliquer le schéma

Appliquer `supabase/migrations/20261231112000_threadlens_accounts.sql` au projet dédié. Cette migration :
- crée seulement `public.threadlens_accounts` ;
- active et force RLS ;
- n'accorde aucun accès à `anon` ;
- accorde explicitement SELECT/INSERT/UPDATE à `authenticated` ;
- limite chaque opération au `auth.uid()` courant.

Vérifier ensuite :
1. qu'un utilisateur authentifié peut lire et modifier sa propre ligne ;
2. qu'un autre utilisateur ne peut ni la lire ni la modifier ;
3. qu'un utilisateur anonyme ne peut pas appeler la table via la Data API.

## Supabase Auth

Dans Authentication → URL Configuration, ajouter :
- Site URL : `https://threadlens.scholasync.com`
- Redirect URL : `https://threadlens.scholasync.com/**`
- En local : `http://localhost:5173/**`

Conserver la confirmation e-mail activée. Configurer un SMTP fiable avant la production ; ne pas désactiver la confirmation pour simplifier l'inscription. Les utilisateurs voient un écran de confirmation avant d'accéder à leur bibliothèque.

## Variables à configurer

Client Vite (valeurs publiques, configurées dans les variables d’environnement des builds web et Android) :
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Cloudflare Worker (les mêmes valeurs publiques, nécessaires à la validation serveur du JWT) :
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`

Configurer les variables Vite et les deux secrets Worker dans chaque environnement ThreadLens correspondant. Le Worker valide chaque JWT auprès de Supabase Auth avant d'ouvrir un espace D1. Il n'utilise jamais de service-role key.

Pour l'environnement Cloudflare : `npx wrangler@4 secret put SUPABASE_URL` puis `npx wrangler@4 secret put SUPABASE_PUBLISHABLE_KEY` (ajouter `--env staging` pour le staging). Les deux valeurs doivent correspondre au même projet dédié.

## Parcours des anciennes bibliothèques

À la première connexion sur l'appareil historique, ThreadLens associe automatiquement l'ancien espace au compte Supabase. La ligne D1 est ensuite accessible sur les autres appareils avec le JWT Supabase. Si l'ancien appareil n'est plus disponible, l'utilisateur peut saisir son ancienne clé de bibliothèque dans Paramètres. Le rattachement est refusé si l'espace appartient déjà à un autre compte.

## Paywall

Les abonnements payants restent vérifiés côté Worker auprès de SasPay et stockés dans D1 pendant cette phase. Le navigateur n'active jamais une formule à partir du seul retour de la page de paiement. Le paywall réutilise le flux de checkout existant et préremplit les coordonnées depuis le compte connecté.


## Limites de migration volontairement conservatrices

Cette première phase met Supabase au centre de l'identité (Auth) et du profil ThreadLens (Postgres/RLS). Les enregistrements de bibliothèque et les droits SasPay restent dans D1 pendant le rattachement des anciens espaces : cela évite une copie destructive ou une modification de la facturation avant que l'authentification ne soit configurée et vérifiée. Le Worker fait le lien entre l'identité Supabase vérifiée et l'espace D1, avec un index unique et un refus de rattachement si un autre compte en est déjà propriétaire. La migration complète du contenu D1 vers Postgres devra être un chantier séparé, avec comparaison des volumes et vérification de parité avant toute bascule.
