# TaperTou, document de design

Deux camps, un seul couloir, et des troupes qui se tapent dessus toutes seules. Chaque joueur fait
évoluer sa base de la préhistoire au futur, achète des troupes, choisit ses technologies et ses
défenses. Il ne donne **jamais** d'ordre à une unité.

Ce document dit ce que le jeu veut être. Les chiffres et leur raison sont dans `docs/BALANCE.md`.

## Décisions du joueur (interrogatoire du 24/12/2026)

| Sujet | Décision |
|---|---|
| Plateforme | Windows, Linux (dont Steam Deck) et Mac. Le jeu cherche les mises à jour au lancement, toutes les cinq minutes et à la demande ; on peut refuser. Sur Mac, elle se télécharge à la main, faute de certificat Apple. |
| Production | Un clic = une unité, ajoutée à une file. Aucune répétition automatique. |
| Bases | Une par joueur, alignées. Base détruite = joueur éliminé, il devient spectateur. |
| Durée | Une vingtaine de minutes en rythme normal ; rapide et épique au choix de l'hôte. |
| Or | Revenu régulier, primes d'élimination, mines à améliorer. |
| Évolution | XP de combat, puis paiement en or. 6 âges. |
| Pouvoirs | 3 par race, ciblés à la souris, avec recharge. Le premier change d'aspect à chaque âge. |
| Races | Humains, Reptiliens, Machines, Morts-vivants. |
| Défenses | Socles de tourelles sur la base, mur, piège, et un avant-poste au centre. |
| Technologies | Guerre, Défense, Économie et une branche de race. Paliers 2, 4, 6 : A ou B. |
| Héros | Un champion par race et une unité géante par âge. |
| Combat | 5 types de dégâts contre 5 armures, critiques, parades, esquives. Ricochet = tir perdu. |
| Niveaux | Étoiles de vétéran (1 à 5) gagnées au combat + améliorations payantes par type de troupe. |
| Ton | Humour de BD, gore désactivable. |
| Modes | Escarmouche 1v1 à 3v3 avec IA, survie coop, défis (mutateurs), campagne de 12 missions, IA contre IA. |
| IA | Facile, Normal, Difficile, Brutal. Seul Brutal triche (25 % d'or en plus). |
| Déconnexion | Pause de 60 s au plus, puis une IA prend la place. Le joueur peut revenir. |
| Profil | Niveau, statistiques, titres et couleurs. Aucun avantage en combat. Il est gardé sur l'appareil, ou dans un compte (identifiant et mot de passe, sans e-mail) qui réunit ce qui a été joué sur chaque appareil. |
| Priorité | **Le ressenti des combats** : impacts, animations, sons, lisibilité, équilibrage. |

## Le champ de bataille

Un couloir horizontal, avec un peu de profondeur (`LANE_DEPTH`) pour que les troupes se répartissent.
À gauche l'équipe 0, à droite l'équipe 1. Au centre, l'avant-poste : tenu, il rapporte de l'or à toute
l'équipe et tire sur les intrus. Les renforts courent tant qu'ils sont derrière la première base alliée.

## De grandes bagarres

La partie monte en puissance. Au début, l'or est rare et il n'y a que dix places : chaque troupe se choisit. Chaque âge et chaque
recherche terminée ouvrent des places, les revenus grimpent, et la fin se joue en assauts généraux, à plus de cent marionnettes à trois
contre trois. Les règles qui suivent servent à ce que ces mêlées soient lisibles, et jamais jouées d'avance.

- **Rassemblement.** Les troupes achetées ne partent pas une par une : elles s'attendent devant la porte et s'en vont en
  bande, dès qu'elles sont assez nombreuses ou qu'elles ont assez attendu. Si l'ennemi assiège la porte, elles restent à
  l'abri jusqu'à faire le poids.
- **Murs.** Un mur se bâtit en quelques secondes et arrête déjà le passage dès les premières pierres. Les maçons refusent de
  travailler tant qu'un ennemi est au pied du mur : on se barricade avant l'assaut, pas pendant.
- **Sursaut.** Une base très abîmée se rebiffe, deux fois au plus : une onde de choc part de la porte et projette les
  assiégeants, ses pouvoirs se rechargent et un peu d'or tombe des coffres. Un siège se gagne en trois assauts.
- **Coup de pouce.** Tant que les bases d'une équipe vont plus mal que celles d'en face, ses revenus grimpent. Il disparaît
  dès que les deux camps sont à égalité : il aide à revenir, jamais à gagner.
- **Usure.** En escarmouche, les bases sont coriaces au début et s'abîment de plus en plus facilement avec le temps. Une
  avance prise trop tôt ne finit pas la partie, une partie qui dure finit par se décider.
- **Mort subite.** Si personne n'a gagné, toutes les bases s'effritent d'elles-mêmes, de plus en plus vite, et la plus abîmée
  tombe la première. Attaquer vaut toujours mieux qu'attendre.
- **Rouille.** Une machine ne s'empoisonne pas, elle rouille : le poison lui ronge le blindage.

L'interface dit tout cela là où la question se pose : repères sur les barres de vie, horloge qui s'effiloche, chantier sur
l'étiquette du mur, pansement sur la bourse, et une bulle d'aide la première fois.

## Les rôles

| Rôle | Fonction | Faiblesse |
|---|---|---|
| Mêlée | Ligne de front bon marché | Zones, lourds |
| Tireur | Dégâts à distance ; se bat au corps à corps si on l'approche | Rapides, blindage (ricochets) |
| Lourd | Encaisse, assomme, frappe plusieurs cibles | Lent ; énergie et contondant |
| Rapide | Contourne et charge les tireurs | Perforant, lourds |
| Spécial | Soin, contrôle, invocation, sabotage selon la race | Fragile |
| Géant | Change une bataille, rase les structures | Très cher, brise-blindage |
| Champion | Unique, 3 compétences, revient après sa mort | Long à revenir |

## Les races

- **Humains, « La Coalition »** : économie et recherche, formation serrée. Un plan (enfin, un stylo).
- **Reptiliens, « Les Écailleux »** : régénération, ricochets sur les écailles, poison, dinosaures.
- **Machines, « Les Rouages »** : lentes, chères, très blindées, explosent en mourant. Le poison ne les tue pas, il les rouille.
- **Morts-vivants, « Les Refroidis »** : hordes bon marché, 25 % de chances de se relever, vol de vie.

Chaque race traverse les 6 âges avec sa propre identité :

| Âge | Humains | Reptiliens | Machines | Morts-vivants |
|---|---|---|---|---|
| Préhistoire | tribus, gourdins, loups, mammouth | raptors, crocos, os | golems de pierre et de bois | fossiles animés |
| Antiquité | hoplites, archers, chars, éléphant | gardes du temple, serpents | automates de bronze | momies, scarabées |
| Moyen Âge | chevaliers, arbalètes, trébuchet | chevaliers-lézards, wyvernes à pied | armures mécaniques, horloges | squelettes en armure, liches |
| Poudre | mousquetaires, hussards, canon | pirates des marais, tortues-canons | vapeur, pistons, cuivre | pirates fantômes, peste |
| Moderne | soldats, moto, tank | commandos caïmans, T-rex casqué | drones, chenilles | zombies soldats |
| Futur | exo-armures, railguns, mecha | dinosaures cybernétiques, plasma | IA, drones, colosse | cyber-liches, néons, spectres |

Champions : **Jeanne d'Arme** (humains), **Croc-Monsieur** (reptiliens), **T0RGN0L3** (machines),
**le Comte Goutte** (morts-vivants).

## Les adversaires

Les quatre niveaux suivent les mêmes règles et donnent les mêmes ordres que le joueur. Ils se distinguent par leur attention,
leurs oublis et la justesse de leurs choix.

| Niveau | Comment il joue |
|---|---|
| Facile | Rêvasse, oublie de dépenser la moitié de son or, laisse souffler un adversaire dominé. Un enfant le bat une fois sur deux. |
| Normal | Joue correctement, avec des oublis de débutant. |
| Difficile | S'adapte à l'armée d'en face, gaspille peu, vise bien. |
| Brutal | Joue à peine mieux que Difficile, mais son or en plus vaut un niveau à lui seul. |

Le caractère (Fonceur, Tortue, Radin, Malin) décide où va l'argent et quand l'armée part, à tous les niveaux.

## Le ton

Celui d'une BD d'humour qui aime la bagarre : noms à jeux de mots, une phrase drôle par unité, répliques
courtes, onomatopées. Jamais vulgaire, jamais méchant avec de vraies personnes, de vrais peuples ou de
vraies religions. Pas de référence à des marques, à des œuvres ou à des personnages existants.
L'anglais n'est pas une traduction mot à mot : on y refait la blague.

## Les modes

- **Escarmouche** : 1v1, 2v2, 3v3, IA dans les places vides. Usure des bases, puis mort subite.
- **Survie** : 1 à 3 joueurs contre des vagues, un boss toutes les 5 vagues, préparation entre deux vagues.
- **Défis** : mutateurs cumulables dans le salon.
- **Campagne** : 12 missions, 3 par race, objectifs variés, dialogues, un boss final par race. Seul ou en coop.
- **IA contre IA** : on regarde, on accélère, on apprend.
