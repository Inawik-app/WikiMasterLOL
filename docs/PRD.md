# Produit

## Problème

Wikimaster est amusant mais porte sur Wikipédia. Yanis et ses amis veulent le même plaisir de collection sur un univers qu'ils connaissent par cœur : League of Legends.

## Utilisateurs

Yanis et quelques amis joueurs de LoL. Ils veulent ouvrir des boosters, tomber sur une carte rare, et comparer leurs collections.

## Proposition

Ouvre des boosters de cartes League of Legends et complète ta collection avant tes amis.

## Périmètre de la version en cours (V1)

| Fonctionnalité | L'utilisateur peut… | Terminé quand… |
|---|---|---|
| Catalogue | — | `npm run cards` produit un JSON avec champions, skins, compétences, sorts d'invocateur, runes, objets, récits, vidéos, cartes d'univers, e-sport, Teamfight Tactics, monstres, cartes, modes, musiques et personnalités, chacune avec une rareté et une image ; deux cartes ne portent jamais le même nom (les homonymes reçoivent une étiquette : « Annie - TFT Set 3 », « Bastion - Runeterra ») |
| Compte | se connecter | la collection est retrouvée depuis un autre appareil |
| Booster | ouvrir un booster sur la page « Boosters » et retourner ses cartes une à une ; une carte retournée s'ouvre en grand d'un clic | les cartes tirées apparaissent dans sa collection ; la limite d'ouverture est respectée côté serveur |
| Source des cartes | chaque carte indique son jeu ou sa source (League of Legends, Univers de Runeterra, Legends of Runeterra, Teamfight Tactics, E-sport, Communauté) ; le catalogue se filtre par source puis par type | la source se déduit du type (`TYPE_SOURCE` dans `src/lib/card.ts`) |
| Cartes « Invocateurs » | clin d’œil : les comptes League des joueurs du groupe sont des cartes transcendantes (icône de profil sur l’illustration de leur fond de profil ou de leur champion le plus maîtrisé) | liste tenue à la main dans `ACCOUNTS` (`scripts/handmade.ts`), à mettre à jour puis `npm run cards` |
| Dons | depuis la page Amis, donner à un ami autant de cartes que voulu (celles qu'il n'a pas) et de l'essence ; la carte quitte la collection du donneur avec son rang et ses chromas ; un don ne se reprend pas ; le receveur voit à sa prochaine visite une fenêtre « Tu as reçu un cadeau » : le donneur, l’essence, et les cartes étalées comme sur l’établi d’un booster ; un bouton la ferme | tout passe ou rien (fonction `give`) |
| Annonces Discord | un message dans le salon du groupe quand un joueur est le premier à trouver une carte secrète, et à chaque don (une carte recherchée n’a que l’annonce de son avis) | webhook (`DISCORD_WEBHOOK_URL`), pas de bot à héberger |
| Rang du joueur | un écusson dans la barre du haut, de Fer à Challenger selon le nombre de cartes possédées (un rang tous les 728 cartes, Challenger à 75 % du catalogue ; chaque rang sauf Challenger a quatre divisions de 182 cartes, de IV à I comme dans League of Legends, l’écusson s’éclaire un peu plus à chaque division ; `src/lib/level.ts`), avec une jauge vers le rang suivant ; l'écusson gagne une pièce à chaque rang | visible aussi dans la liste d'amis et le récapitulatif |
| Récapitulatif hebdomadaire | chaque dimanche, un message Discord, un bloc court par joueur, du plus au moins chanceux : la chance de sa semaine en un seul nombre (faire aussi bien ou mieux avec autant de boosters ; chaque carte pèse sa valeur en essence, `src/lib/luck.ts`), ses cartes tirées par rareté (une icône chacune), sa plus belle nouvelle carte, l’essence gagnée, sa compensation, son rang ; en tête le plus généreux et le nombre de découvertes ; un encadré à part pour chaque god pack | tâche planifiée Vercel (`vercel.json`) vers `/api/recap`, protégée par `CRON_SECRET` |
| Compensation hebdomadaire | avec le récapitulatif, de l’essence pour tout le monde : de 200 pour le plus chanceux à 1 000 pour le moins chanceux ; 200 à qui a ouvert moins de cinq boosters | versée une seule fois par semaine (`weekly_bonuses`), montants dans `weeklyBonus` (`src/lib/luck.ts`) |
| Autres annonces Discord | récompense du sceau récupérée ; skin « héros de guerre » monté au rang Diamant ou plus ; god pack ouvert (ses cinq cartes, la plus rare en grand) ; arrivée du boss de la semaine ; boss battu, avec le classement des dégâts | — |
| Probabilités affichées | un « ? » à côté du texte de la forge ouvre la table des chances par rareté (cartes 1 à 4, dernière carte, god pack) | les nombres viennent de `src/lib/booster.ts`, ceux du tirage |
| Historique des boosters | en bas de la page Boosters, les boosters ouverts ces deux derniers mois, du plus récent au plus ancien : date, les cinq cartes, celles de légendaire et plus mises en avant | lu dans `draws` (purgée au-delà de huit semaines) |
| Ordre des pages | Boosters en accueil (`/`), puis Boss, Collection, Albums, Catalogue et Amis | — |
| Boss de la semaine | page « Boss » : tout le groupe use le même boss en ouvrant des boosters ; ses cartes se lancent toutes seules à l’arrivée sur la page ; un trophée par joueur qui l’a touché | règles ci-dessous ; dégâts et trophées calculés côté serveur |
| Albums | page « Albums » : les cartes groupées en six familles, quatre sceaux par album, et en accueil les albums à quelques cartes d’un sceau | règles ci-dessous ; la progression et les gains sont calculés côté serveur |
| Avis de recherche | jusqu’à trois cartes recherchées par joueur, vues par ses amis dans l’onglet « Avis de recherche » de la page Albums | règles ci-dessous |
| Catalogue | parcourir toutes les cartes, filtrer celles que le groupe a découvertes, acheter avec l'essence | une carte secrète non trouvée reste une silhouette |
| Collection | page à part : uniquement les cartes qu'il possède, mêmes filtres ; tri par rareté (par défaut), dernières obtenues ou ordre alphabétique ; cartes favorites (étoile, filtre) | le compteur « x sur total » est juste |
| Amis | page « Amis » : ajouter un joueur du jeu (immédiat, réciproque, sans demande), le retirer, ouvrir sa collection | la collection d'un ami affiche ses cartes en lecture seule |

## Hors périmètre

- Combats entre joueurs, decks, statistiques de cartes. Seule exception, le boss de la semaine : aucune décision de combat, ouvrir un booster suffit.
- Échanges de cartes entre joueurs.
- Achats, monnaie réelle, publicité.
- Ouverture au public, inscription libre.
- Application mobile native.

## Parcours principal

Connexion → un booster est disponible → ouverture, révélation des cartes une à une → les nouvelles cartes rejoignent la collection → consultation de la collection et de celle des amis.

## Modèle économique

Gratuit, privé.

## Contraintes

- Paliers gratuits uniquement : Vercel Hobby, Supabase Free (500 Mo de base, projet mis en pause après 7 jours sans activité).
- Contenu et images propriété de Riot Games : usage privé entre amis, pas de diffusion publique.
- Interface en français, utilisable sur téléphone et ordinateur.

## Mesure du succès

Les amis reviennent ouvrir leurs boosters sans qu'on le leur rappelle.

## Questions ouvertes

- Chromas et rangs : décidés le 2026-10-13, voir « Chromas et rangs ».
- À DÉCIDER : quelles familles de cartes ajouter pour se rapprocher de 10 000 (le catalogue en compte 8 729 ; emotes, icônes et balises sont exclus). Pistes restantes : optimisations et petites légendes de Teamfight Tactics.
- À DÉCIDER : nom du jeu.

## Règles de rareté (décidées le 2026-10-12)

Huit paliers, du plus courant au plus rare : commun, peu commun, rare, épique, légendaire, mythique, ultime, transcendant. Objectif : une pyramide, chaque palier compte moins de cartes que le précédent. Les noms de paliers de Riot ne sont pas repris tels quels. Les règles sont codées à un seul endroit, `scripts/build-cards.ts`, qui affiche la répartition à chaque génération.

- **Skins** : addition de trois critères, le total donne le palier.
  - Palier Riot : Épique +1, Légendaire +3, Mythique +4.
  - Difficulté d'obtention : héritage +1, rare +2, limité +3.
  - Ancienneté : 2016-2020 +1, 2011-2015 +2, avant 2011 +3. Plus c'est récent, moins c'est rare.
  - Mythique est réservé aux skins mythiques de Riot et aux skins qu'on ne peut plus obtenir ; les autres plafonnent à légendaire.
  - Les skins Ultimes de Riot sont ultimes ; Exalté et Transcendant sont transcendants.
  - Une courte liste de skins mythiques dans la communauté (Alistar noir, Kayle d'argent, skins PAX…) est fixée à la main en ultime.
- **Champions** : commun, peu commun ou rare selon le taux de sélection. Les 15 % les plus joués sont rares, les 35 % suivants peu communs. Taux actuel seulement : aucune source gratuite ne donne la moyenne depuis la sortie.
- **Compétences de champion** : communes, l'ultime (R) peu commun.
- **Sorts d'invocateur** : épiques, Saut éclair transcendant.
- **Runes** : peu communes, les runes clés rares.
- **Objets** : selon leur prix en or (moins de 1 000 commun, moins de 2 800 peu commun, au-delà rare).
- **Régions** : légendaires.
- **Récits du site Universe** : selon leur longueur (moins de 1 500 mots rare, moins de 5 000 épique, au-delà légendaire). Chaque carte renvoie vers le texte complet.
- **Vidéos du site Universe** : cinématiques légendaires, courts animés et clips épiques, le reste (écrans de connexion, coulisses) rare.
- **Bandes dessinées** : légendaires.
- **Cartes de valeur** : la carte la plus emblématique d'une famille est transcendante, pour donner un but à la collection : T1, Faker, le Mondial, la Faille de l'invocateur, le Baron Nashor, le Saut éclair, les hymnes à plus de 400 millions de vues.
- **Équipes e-sport** : selon le niveau. T1, l'équipe la plus titrée, transcendante ; les autres champions du monde ultimes ; équipes des ligues majeures (LCK, LPL, LEC, LCS, LCP, CBLOL, LTA) épiques ; ligues régionales reconnues (LFL, Prime League, LJL…) rares ; le reste peu commun. La liste des champions du monde est tenue à la main.
- **Joueurs e-sport** : ceux que l'API de lolesports liste dans un effectif avec une vraie photo. Rareté selon la ligue (majeure rare, régionale reconnue peu commune, autre commune). Des listes tenues à la main passent au-dessus, sauf dans les plus petites ligues où un pseudo célèbre est le plus souvent un homonyme : Faker transcendant, les plus grands (Chovy, Caps, Ruler…) ultimes, les vedettes mythiques. Les légendes qui ne sont plus dans un effectif (Uzi, Deft, Bengi…) ont une carte à emblème, ultime ou mythique.
- **Compétitions** : le Mondial transcendant ; MSI, First Stand et Esports World Cup mythiques ; ligues majeures légendaires ; les autres rares.
- **Teamfight Tactics** : unités selon leur coût en or (1 et 2 communes, 3 peu communes, 4 rares, 5 épiques, 6 légendaires) ; traits et objets peu communs ; composants communs.
- **Hymnes des Worlds** : selon le nombre de vues YouTube lu à la génération (400 millions et plus transcendant, 300 millions ultime, 100 millions légendaire, 30 millions épique, en dessous rare).
- **Personnalités** : cofondateurs de Riot Games ultimes ; concepteurs historiques et figures les plus connues légendaires ; les autres épiques. Rareté fixée à la main.
- **Créateurs** (streamers, vidéastes, chaînes) : cartes à emblème, rareté fixée à la main selon la notoriété (légendaire, épique ou rare).
- **Monstres** : Baron Nashor transcendant, autres objectifs majeurs légendaires, dragons élémentaires rares, camps de la jungle peu communs ; les monstres retirés du jeu sont épiques, Vilemaw mythique.
- **Cartes et modes de jeu** : Faille de l'invocateur transcendante, autres cartes légendaires, modes rares à épiques ; ce qui a été retiré du jeu est mythique (Forêt torturée, Brèche de cristal, Dominion).
- **Voies** : épiques. **Serveurs** : peu communs.
- **Legends of Runeterra** (personnages, lieux, sorts, objets ; tout sauf les cartes de champion) : jetons et communs → commun, rare → peu commun, épique → épique pour un personnage ou un lieu, rare pour un sort.

## Boosters (décidé le 2026-10-12)

Tout est réglé dans `src/lib/booster.ts`.

- **Rythme** : un booster par heure, huit en réserve au plus. Un nouveau joueur commence avec la réserve pleine.
- **Contenu** : cinq cartes différentes. Les quatre premières suivent la table ci-dessous ; la dernière est au moins rare.
- **God pack** : un booster sur cinq mille contient une carte de chaque rareté à partir d'épique (épique, légendaire, mythique, ultime, transcendant).
- **Doublons** : une carte déjà possédée n'entre pas en double dans la collection, elle est convertie en essence.

| Rareté | Cartes 1 à 4 | Dernière carte | Essence du doublon |
|---|---|---|---|
| Commun | 55 % | — | 5 |
| Peu commun | 30 % | — | 10 |
| Rare | 11 % | 78 % | 25 |
| Épique | 3,2 % | 18 % | 60 |
| Légendaire | 0,65 % | 3,3 % | 150 |
| Mythique | 0,12 % | 0,55 % | 400 |
| Ultime | 0,025 % | 0,12 % | 1 200 |
| Transcendant | 0,005 % | 0,03 % | 4 000 |

Objectif d'équilibre : environ un an pour avoir la plupart des cartes en jouant chaque jour, les paliers hauts restant un accomplissement. Une simulation d'un an (une visite par jour, 8 boosters) donne 76 % du catalogue, 38 % des légendaires, 11 % des mythiques, avant toute dépense d'essence.

## Essence, secret et sceau de forge (décidé le 2026-10-13)

Tout est réglé dans `src/lib/forge.ts`.

- **Essence, deux étages.** En dessous de légendaire, on achète la carte exacte depuis le catalogue. À partir de légendaire, on forge une carte au hasard dans la rareté choisie, toujours une que l'on n'a pas.

| Rareté | Mode | Prix |
|---|---|---|
| Commun | achat direct | 30 |
| Peu commun | achat direct | 60 |
| Rare | achat direct | 150 |
| Épique | achat direct | 400 |
| Légendaire | forge au hasard | 1 500 |
| Mythique | forge au hasard | 5 000 |
| Ultime | forge au hasard | 20 000 |
| Transcendant | forge au hasard | 60 000 |

- **Secret.** Les cartes en dessous de légendaire sont toujours visibles, éteintes tant qu'on ne les possède pas. À partir de légendaire, une carte reste une silhouette mystère jusqu'à ce qu'un joueur du groupe la trouve ; elle est alors révélée à tous, avec le nom de celui qui l'a découverte. Les cartes secrètes non découvertes ne sont jamais envoyées au navigateur.
- **Sceau de forge.** Un point par jour où l'on ouvre au moins un booster (jour compté à l'heure de Paris). La jauge ne se vide jamais. Sur chaque cycle de 28 jours : une carte mythique au jour 14, une ultime au jour 21, une transcendante au jour 28, toujours une carte que le joueur n'a pas. S'il les a toutes, il reçoit le prix de forge en essence.

## Albums et avis de recherche (décidé le 2026-12-29)

Réglé dans `src/lib/albums.ts`.

- **Familles** : champions (le champion, ses skins, ses compétences, les récits et vidéos qui ne parlent que de lui), univers de skins (`src/data/skin-lines.json`), régions, sets de TFT, équipes e-sport, thèmes. Les thèmes sont des albums larges qui reçoivent toute carte sans autre album (objets, runes, champs de bataille, récits, musiques, compétitions, équipes et joueurs du monde, communauté) : chaque carte du jeu a donc un album, et peut être recherchée même secrète. « Légendes de la Faille » réunit les cartes des joueurs du groupe. Un album a au moins cinq cartes ; une carte peut être dans plusieurs albums.
- **Sceaux** : Bronze à 25 %, Argent à 50 %, Or à 75 %, Maître à 100 %. L’essence dépend de la taille de l’album : 1, 3, 6 et 20 essences par carte de l’album (Maître Yi, 27 cartes : 30, 80, 160, 540). Simulé : environ deux tiers de ce que rapportent les doublons.
- Un sceau gagné le reste, même si une carte est donnée ensuite. Ceux déjà atteints au lancement sont affichés mais pas payés ; même règle pour les thèmes, ajoutés ensuite.
- **Cartes cachées** : l’album dit combien de cartes restent secrètes et pourquoi. La réserve d’essence du joueur est affichée sur la page et dans chaque album.
- **À portée de main** : les dix albums à cinq cartes ou moins d’un sceau qui paient le mieux par carte, sur deux rangées de cinq ; deux par famille passent avant les autres.
- **Avis de recherche** : trois cartes au plus, que quelqu’un du groupe les ait déjà trouvées ou non. Une carte secrète que personne n’a trouvée (légendaire ou plus) se demande depuis son album, sans que son nom soit révélé : l’avis ne montre que sa rareté et l’album ; il montre la carte dès qu’elle est découverte. Celui qui ouvre une nouvelle carte recherchée par un ami en est prévenu à la fin du booster. L’avis disparaît tout seul quand la carte arrive, avec une annonce Discord.
- **Doublon recherché** : en ouvrant un booster, un doublon qu’un ami recherche peut lui être donné ; le joueur garde sa carte mais rend ce que le doublon lui avait apporté (essence, rang ou chroma). Depuis le panneau des avis, c’est sa propre carte qu’il donne.

## Boss de la semaine (décidé le 2026-12-29)

Réglé dans `src/lib/boss.ts`.

- **Calendrier** : un boss du lundi (minuit, heure de Paris) au récapitulatif du dimanche. Quatre se relaient : Nagakabouros, Yéti ancien, Vilemaw, Atakhan. Celui qui s’enfuit revient à son tour, avec des points de vie neufs.
- **Dégâts** : selon la rareté de la carte, doublons compris : 5, 10, 15, 25, 60, 150, 350 et 1 000 de commun à transcendant (`DAMAGE`), triplés si le boss y est faible. Un booster moyen inflige environ 55 dégâts. Il est faible face à une région : ses cartes et celles de ses champions. Les dégâts comptent dès l’ouverture du booster ; la page ne fait que les rejouer.
- **Points de vie** : 78 % de ce que le groupe inflige en une semaine, mesuré sur les quatre dernières, sans compter la chance : à partir de légendaire, une carte n’y pèse pas plus qu’une épique. Un gros tirage est donc un bonus contre le boss, jamais une condition pour le battre. Un boss réveillé en cours de semaine en a moins. Mesuré sur les tirages de novembre et décembre 2026 : battu chaque semaine, doré une semaine sur trois.
- **Trophée** : pour chaque joueur qui l’a touché, doré s’il tombe avant samedi, d’acier sinon. Ni essence ni carte : il ne compte pas dans le total du catalogue et ne facilite pas la collection.
- **Chaque boss perd ses points de vie à sa façon** : tentacules tranchés, glace brisée sur un trésor, toiles déchirées, feux éteints.
- **À l’arrivée sur la page** : d’abord les dégâts des amis depuis la dernière visite, puis ses propres cartes, sans clic. Seize boosters prennent une seconde de plus qu’un seul.
- Un point dans le menu et une ligne à la fin d’un booster disent que le booster a touché le boss. Les textes disent toujours que les dégâts sont déjà infligés et que le joueur garde ses cartes : la page ne se présente jamais comme une action à faire. Le récapitulatif dit si le boss est tombé ou s’est enfui.

## Chromas et rangs (décidé le 2026-10-13)

Réglé dans `src/lib/upgrades.ts`. Un doublon ne donne plus toujours de l’essence :

- **Skin avec chromas** : chaque doublon débloque au hasard un chroma que le joueur n’a pas encore, et le porte aussitôt, jusqu’à les avoir tous (le choix manuel a été retiré le 2026-12-29). Le chroma porté colore le cadre de la carte et teinte son illustration ; on peut en changer ou revenir à l’original à tout moment.
- **Repérer les chromas** : un rond dans le coin des skins à chromas (aux couleurs du chroma porté) ; filtre « Skins à chromas » dans la collection ; sur l’établi, un doublon qui débloque un chroma affiche seulement « Nouveau chroma débloqué » ; cliquer la carte permet d’en changer.
- **Aperçu et confirmation** : cliquer une pastille montre le chroma sur la carte sans rien changer ; un bouton dit ensuite ce que fait la confirmation (porter, acheter avec son prix, revenir à l’original) ; « Annuler » rend l’apparence actuelle.
- **Achat d’un chroma** : un chroma verrouillé s’achète aussi en essence, sans attendre un doublon. Prix selon la rareté du skin (`CHROMA_PRICE` dans `src/lib/forge.ts`) : 100, 150, 250, 400, 800, 1 500, 3 000, 6 000 de commun à transcendant.
- **Skin « héros de guerre »** : chaque doublon monte la carte d’un rang, de Fer à Challenger (dix rangs, le premier exemplaire est Fer). Le cadre prend le métal du rang ; à partir d’Émeraude un reflet parcourt la carte, à partir de Maître le cadre pulse, Challenger est irisé. Un skin héros de guerre monte en rang et ne débloque pas de chromas.
- Une fois tous les chromas ou le rang Challenger atteints, et pour toutes les autres cartes, le doublon redevient de l’essence.
