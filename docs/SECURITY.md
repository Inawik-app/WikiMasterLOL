# Sécurité

Enjeu faible (jeu privé, aucune donnée sensible, aucun paiement). On protège surtout l'équité du jeu et les secrets.

## Ce qu'on protège

1. La clé de service Supabase (elle contourne toutes les règles d'accès).
2. L'intégrité des collections : personne ne s'ajoute de cartes, n'ouvre plus de boosters que permis, ni ne dépense de l'essence qu'il n'a pas.
3. Le secret des cartes rares non découvertes : elles ne figurent dans aucune page envoyée au navigateur.
4. Les identifiants de connexion des amis.

## Authentification

Supabase Auth, session en cookie via `@supabase/ssr`. Décidé le 2026-10-12 :

- Connexion par Discord uniquement. Aucun mot de passe n'est géré par le site.
- Accès ouvert : toute personne qui a le lien du site peut créer un compte et jouer. Aucune liste d'invités ni validation.
- La connexion se termine dans le navigateur (`src/lib/supabase/client.ts`). La lecture de la session côté serveur arrivera avec les boosters.

## Autorisation

| Rôle | Peut lire | Peut modifier |
|---|---|---|
| Visiteur non connecté | le catalogue des cartes, public par nature | rien |
| Joueur connecté | son profil, sa collection, ses amitiés ; via le serveur : la liste des joueurs, la collection de ses amis, les découvreurs des cartes rares | rien directement ; ouvre des boosters, ajoute ou retire un ami, supprime son compte via le serveur |

La collection d'un autre joueur n'est lisible que s'il est ami : vérifié dans la Server Action, et RLS ne laisse lire que ses propres lignes. L'amitié ne demande pas d'accord : c'est dit dans les mentions légales.

Le site est ouvert à tout compte Discord. Mentions légales, confidentialité et règles sont sur `/mentions-legales` ; la suppression du compte s'y fait en un clic (`deleteAccount`). L'adresse de contact vient de `NEXT_PUBLIC_CONTACT_EMAIL`. Les moteurs de recherche sont écartés (`robots` dans `layout.tsx`). En-têtes de sécurité dans `next.config.ts`, sans CSP complète.

Le droit est vérifié dans la Server Action (qui est connecté, a-t-il un booster disponible) et verrouillé par RLS : aucune politique d'écriture pour les clients.

## Secrets

| Secret | Où il vit | Qui y accède |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | variables d'environnement Vercel, `.env.local` en local | serveur uniquement |

`NEXT_PUBLIC_SUPABASE_URL` et la clé publique Supabase sont exposées au navigateur : sans risque tant que RLS est activée sur toutes les tables. `.env*` est ignoré par git. Si un secret fuit : le régénérer dans Supabase, le remplacer dans Vercel.

## Entrées

Seules entrées utilisateur : le pseudo (longueur et caractères validés côté serveur) et l'action « ouvrir un booster » (aucun paramètre venant du client ne décide du contenu).

## Limitation des abus

Albums : le contenu d'un album ne révèle, pour une carte secrète que personne n'a trouvée, que sa rareté et sa place dans l'album. Un avis de recherche sur elle passe par cette place (`setWantedSlot`) : son identifiant ne part jamais au navigateur, ni chez le joueur ni chez ses amis. Les sceaux et leur essence sont calculés par le serveur. Des amis pourraient se prêter les mêmes cartes pour toucher chacun les sceaux d'un album : accepté pour un groupe d'amis.

Boss : le navigateur ne déclare jamais de dégâts, il ne fait que rejouer ceux que le serveur a comptés à l'ouverture du booster. Il peut seulement marquer ses propres coups et victoires comme vus.

Les dons permettent de vider un compte dans un autre : avec une inscription ouverte, quelqu'un peut créer des comptes jetables pour leurs huit boosters de départ et tout donner à son compte principal. Accepté pour un groupe d'amis ; à fermer (liste d'invités, ou don réservé aux comptes anciens) si le jeu s'ouvre.

`/api/recap` n'est pas une page : elle refuse tout appel sans `CRON_SECRET`, que seul Vercel Cron envoie. Elle verse aussi la compensation d'essence, une seule fois par semaine quel que soit le nombre d'appels ; `?preview` renvoie le message sans rien verser ni publier.

`DISCORD_WEBHOOK_URL` est un secret : qui l'a peut écrire dans le salon. Côté serveur uniquement.

Chaque Server Action passe par `session()`, qui compte l’appel en base : 120 actions par minute et par joueur, au-delà l’action est refusée. Politique de sécurité de contenu complète en production (`next.config.ts`), avec `unsafe-inline` pour les scripts faute de nonce.

La limite de boosters est contrôlée côté serveur, dans la même opération que l'écriture, pour qu'un double clic ne donne pas deux boosters. Limites de débit de connexion : celles de Supabase Auth.

## Services tiers

| Service | Données transmises | Vérification des webhooks |
|---|---|---|
| Supabase | identifiant de connexion, pseudo, collection | sans objet |
| Vercel | aucune donnée de joueur stockée | sans objet |
| CDN Riot / CommunityDragon | l'adresse IP du joueur, en chargeant les images | sans objet |

## Journalisation

Rien de spécifique. Ne jamais écrire de clé ni de jeton de session dans un log.

## En cas d'incident

Régénérer les clés Supabase, prévenir les amis sur leur canal habituel.
