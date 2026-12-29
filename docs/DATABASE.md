# Base de données

Un seul projet Supabase sert au développement et au jeu réel (décidé le 2026-10-12). Schéma : fichiers de `supabase/migrations/`, à appliquer dans l'ordre.

## Moteur et accès

Postgres chez Supabase, palier gratuit (500 Mo, mise en pause après 7 jours sans activité). Client `@supabase/supabase-js`, pas d'ORM. Migrations SQL dans `supabase/migrations/`.

## Modèle

- `profiles` — un par joueur (`id` = `auth.users.id`, pseudo, avatar). Créé par un déclencheur à la première connexion, à partir du nom et de l'avatar Discord.
- `profiles` porte aussi la réserve de boosters (`booster_anchor` : les boosters se comptent à partir de cet instant, un par heure, huit au plus) et l'essence.
- `profiles` porte enfin le sceau de forge : `seal_days` (jours joués), `seal_last_day` (dernier jour compté, heure de Paris), `seal_claimed_day` (dernier palier récupéré).
- `claim_seal` et `spend_essence` — fonctions qui récupèrent une récompense du sceau et qui paient une carte en essence, chacune en une transaction. Seul le serveur peut les appeler.
- `discoverers` — le premier joueur à avoir obtenu chaque carte, rempli par un déclencheur à chaque nouvelle ligne de `collection` ; un don déplace la carte sans toucher à son découvreur.
- `discoveries` — vue sur `discoverers` avec le pseudo : sert à révéler les cartes secrètes au groupe et à afficher « découverte par ».
- `open_booster` — fonction qui ouvre un booster en une seule transaction : elle retire un booster de la réserve, ajoute les cartes, convertit les doublons en essence. Seul le serveur peut l'appeler.
- `friendships` — une amitié = deux lignes `(user_id, friend_id)`, une dans chaque sens, écrites et supprimées ensemble par le serveur. Pas de demande à accepter.
- `give` — fonction qui donne des cartes et de l'essence à un ami en une transaction : la ligne de `collection` change de propriétaire. Seul le serveur peut l'appeler.
- `draws` — chaque carte sortie d’un booster, doublons compris (cinq lignes par booster), pour comparer la semaine d’un joueur aux probabilités ; purgée au-delà de huit semaines. `gifts` — chaque don, avec ses cartes (`card_ids`) et si le receveur l’a vu (`seen`). Écrites par le serveur, lues par le récapitulatif.
- `essence_gains` — l'essence gagnée en jouant (doublons d'un booster, sceau payé en essence), écrite par `open_booster` et `claim_seal`, pour le récapitulatif ; purgée au-delà de huit semaines. Les dons sont dans `gifts`.
- `weekly_bonuses` — la compensation d'essence versée chaque dimanche, une ligne par (semaine, joueur) : `grant_weekly_bonus` ne paie jamais deux fois la même semaine. Seul le serveur peut l'appeler.
- `album_seals` — les sceaux d'album gagnés, une ligne par (joueur, album, sceau) avec l'essence versée. `record_album_seals` les écrit et les paie en une transaction, jamais deux fois. `profiles.albums_ready` passe à vrai quand les sceaux déjà atteints au lancement ont été notés sans être payés ; la ligne `themes-ready` dit la même chose pour les albums « Thèmes », ajoutés après. Les albums eux-mêmes ne sont pas en base (`src/lib/albums.ts`).
- `wanted` — les avis de recherche (`pin_wanted` en limite le nombre). Un déclencheur sur `collection` remplit `found_at` dès que la carte arrive, par n'importe quel chemin ; le serveur l'annonce puis supprime la ligne.
- `bosses` — un boss par semaine (`week` = le lundi) et ses points de vie. `boss_hits` — une ligne par booster ouvert contre lui, avec ses cartes, les dégâts et si le joueur les a vues partir (`seen`) ; purgée au-delà de huit semaines. `trophies` — un par (semaine, joueur), doré ou non. `hit_boss` porte le coup et distribue les trophées en une transaction : deux boosters ouverts ensemble frappent l'un après l'autre.
- `duplicate_offers` — un doublon tiré qu'un ami recherche, avec ce qu'il a rapporté. `give_duplicate` le donne et reprend ce gain, en une transaction.
- `collection` — une ligne par (joueur, carte). La colonne `copies` reste à 1 : les doublons deviennent de l'essence. `favorite` marque les cartes favorites du joueur ; `first_obtained_at` sert au tri « dernières obtenues ». `card_id` est l'identifiant de la carte dans `src/data/cards.json` : pas de table `cards`, donc pas de clé étrangère dessus.

Supabase renvoie au plus 1 000 lignes par requête : le serveur lit les collections page par page (`readAll` dans `src/app/actions.ts`).

Améliorations d’une carte, sur sa ligne de `collection` : `copies` est le rang d’un skin « héros de guerre » (1 = Fer, 10 = Challenger) ; `chromas` les chromas débloqués, `chroma` celui qui est porté, `chroma_picks` ceux gagnés par un doublon et pas encore tirés au hasard (le serveur les dépense aussitôt, `spendPicks` dans `src/app/actions.ts`). `open_booster` (version à cinq arguments) applique ces règles, `unlock_chroma` dépense un choix, `buy_chroma` paie un chroma en essence.

`rate_limits` compte les actions serveur d’un joueur par minute (fonction `rate_limit`).

## Règles

- Toute clé étrangère est indexée.
- Les contraintes (unicité de `(user_id, card_id)`, non nul, compteur ≥ 1) sont dans la base.
- Pas de requête dans une boucle : l'écriture d'un booster est un seul `upsert` groupé. Exception : `spendPicks`, une requête par chroma gagné (un ou deux par booster au plus en pratique).
- Requêtes paramétrées uniquement (le client Supabase le fait).
- Tables et colonnes en `snake_case`, tables au pluriel sauf `collection`.
- Suppression définitive ; supprimer un compte supprime sa collection en cascade.

## Migrations

Un fichier SQL numéroté par changement, appliqué à la main dans l'éditeur SQL de Supabase par Yanis. Une migration appliquée ne se modifie plus.

## Accès par ligne

RLS activée sur toutes les tables. Lecture : un joueur connecté ne lit que ses propres lignes (profil, collection, amitiés). Tout ce qui concerne les autres joueurs passe par le serveur. Écriture : aucune depuis le client ; seul le serveur écrit, avec la clé de service. Détail dans `SECURITY.md`.

## Données personnelles

| Donnée | Pourquoi | Durée de conservation | Suppression |
|---|---|---|---|
| Identifiant et adresse e-mail Discord (gardés par Supabase Auth) | se connecter | tant que le compte existe | suppression du compte dans Supabase |
| Pseudo et avatar Discord | les afficher aux autres joueurs | idem | idem |

## Sauvegardes

Aucune sur le palier gratuit. Risque accepté : perdre des collections de cartes entre amis.

## Données de test

Pas de base locale ni de jeu de données : on teste sur le projet unique, avec son propre compte Discord.
