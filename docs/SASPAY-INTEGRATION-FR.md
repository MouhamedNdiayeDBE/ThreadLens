# ThreadLens — intégration SasPay

**État :** code intégré dans la branche de lancement ; aucun compte marchand ni secret n'a été configuré par ce dépôt.

## Offre et durée

| Formule | Montant de lancement proposé | Durée | Limites |
|---|---:|---:|---|
| Gratuit | 0 XOF | sans expiration | 100 contenus, 3 collections |
| Plus | 1 500 XOF | 30 jours | 1 000 contenus, 30 collections |
| Pro | 4 500 XOF | 30 jours | 5 000 contenus, 100 collections |

Les montants Plus et Pro sont les valeurs de lancement actuellement configurées dans wrangler.toml, pas une tarification validée par un test marchand. Ils peuvent être ajustés par SASPAY_PLUS_AMOUNT_XOF et SASPAY_PRO_AMOUNT_XOF.

SasPay documente un checkout hébergé et des endpoints de statut/vérification de paiement. Cette intégration n'utilise pas de débit récurrent : un paiement confirmé donne 30 jours, puis l'utilisateur renouvelle manuellement. Le site ne doit jamais afficher « renouvellement automatique ».

## Architecture livrée

- GET /api/billing/plans publie le catalogue XOF sans secret.
- POST /api/billing/checkout crée une session hébergée avec SasPay.
- GET /api/billing/status retourne la formule, les quotas et une éventuelle session en attente.
- POST /api/billing/confirm vérifie côté serveur le statut de la session et la transaction, puis rapproche montant, devise et commande D1 avant d'accorder les droits.
- workspace_payments conserve les références, le montant, la devise, le statut et les dates.
- workspace_entitlements conserve la formule active et son expiration.
- Une contrainte D1 interdit plus d'une commande CREATING/PENDING par espace. Les commandes expirées sont marquées avant la création d'une nouvelle session.
- Les appels serveur utilisent la clé SasPay en secret Worker. La clé n'est jamais envoyée dans le navigateur.
- Les URL de paiement retournées sont acceptées uniquement si elles utilisent le domaine HTTPS attendu du mode sandbox/live.

## Configuration Cloudflare

Valeurs déjà présentes dans wrangler.toml :

- Production : SASPAY_MODE=live, Plus=1500, Pro=4500.
- Staging : SASPAY_MODE=sandbox, Plus=1500, Pro=4500.

Secrets à configurer séparément via Wrangler :

    npx wrangler secret put SASPAY_API_KEY --name threadlens-staging --config wrangler.toml
    npx wrangler secret put SASPAY_API_KEY --name threadlens --config wrangler.toml

La seconde commande ne doit être exécutée qu'après acceptation du compte marchand live. Ne jamais ajouter la clé à un fichier versionné, à un build Vite ou au code du navigateur. Lorsque la clé est absente, paymentAvailable=false et les boutons de paiement sont désactivés.

## Tests nécessaires

1. Checkout sandbox ; vérifier que la réponse retourne un checkout_url sur le domaine sandbox.
2. Simuler un paiement réussi ; vérifier session PAID, transaction SUCCESS, XOF et montant exact.
3. Vérifier qu'un montant incorrect, une devise incorrecte ou un statut non réussi ne crée aucun droit.
4. Vérifier annulation, échec, paiement en attente et expiration.
5. Vérifier les doubles clics, les tentatives répétées et la reprise d'une facture en attente.
6. Vérifier qu'un espace ne lit jamais la commande ou les droits d'un autre espace.
7. Vérifier qu'un accès actif expire après 30 jours, revient au plan Gratuit et ne supprime aucun contenu.
8. Exécuter les vrais parcours sandbox avec un compte test autorisé par SasPay ; les tests Playwright actuels simulent le navigateur fournisseur et ne font aucun débit réel.

## Restrictions Web / Android

- SasPay est utilisé uniquement sur le Web.
- L'application Android n'intègre plus de SDK de paiement et n'affiche aucun lien vers un checkout externe ; elle peut consulter les droits obtenus par le compte Web.
- La politique de facturation Google Play doit être recontrôlée avant toute distribution d'une version Android proposant des fonctionnalités numériques payantes depuis l'application.

## Responsabilité du marchand

SasPay se présente comme un fournisseur technique de checkout/API, et non comme le marchand de ThreadLens. L'exploitant de ThreadLens reste responsable de la conformité de l'offre, des informations précontractuelles, du prix, de la fiscalité, des remboursements, de l'assistance, de la protection des données, de la gestion des litiges et de ses obligations réglementaires. Le compte marchand, le KYC et les autorisations de collecte doivent être confirmés directement avec SasPay et les prestataires de paiement concernés.

## Limites et prérequis de Go-Live

- Le compte marchand doit être ouvert et validé par SasPay.
- Les conditions de SasPay et du prestataire final doivent être acceptées par l'éditeur.
- Les mentions légales doivent présenter la personne responsable, son adresse professionnelle, ses coordonnées et les identifiants réglementaires/fiscaux requis.
- La politique de remboursement doit être validée, publiée et appliquée.
- Les traitements de nom/e-mail transmis au checkout doivent être correctement décrits dans la politique de confidentialité.
- Le webhook signé n'est pas encore activé. Avant une montée en charge, il faudra configurer un webhook transaction.success, vérifier la signature HMAC et la fenêtre anti-rejeu, puis traiter l'événement de manière idempotente.
- Ne pas configurer le secret live tant que tous les points ci-dessus ne sont pas validés.
