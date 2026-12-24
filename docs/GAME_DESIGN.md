# TaperTou, document de design

Deux camps, un seul couloir, et des troupes qui se tapent dessus toutes seules. Chaque joueur fait
évoluer sa base de la préhistoire au futur, achète des troupes, choisit ses technologies et ses
défenses. Il ne donne **jamais** d'ordre à une unité.

## Décisions du joueur (interrogatoire du 24/12/2026)

| Sujet | Décision |
|---|---|
| Plateforme | Windows, Linux (dont Steam Deck) et Mac. Le jeu propose la mise à jour au lancement ; on peut refuser. Sur Mac, elle se télécharge à la main, faute de certificat Apple. |
| Production | Un clic = une unité, ajoutée à une file. Aucune répétition automatique. |
| Bases | Une par joueur, alignées. Base détruite = joueur éliminé, il devient spectateur. |
| Durée | 15 à 20 minutes en rythme normal ; rapide et épique au choix de l'hôte. |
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
| Profil | Niveau, statistiques, titres et couleurs. Aucun avantage en combat. |
| Priorité | **Le ressenti des combats** : impacts, animations, sons, lisibilité, équilibrage. |

## Le champ de bataille

Un couloir horizontal, avec un peu de profondeur (`LANE_DEPTH`) pour que les troupes se répartissent.
À gauche l'équipe 0, à droite l'équipe 1. Au centre, l'avant-poste : tenu, il rapporte de l'or à toute
l'équipe et tire sur les intrus. Les renforts courent tant qu'ils sont derrière la première base alliée.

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
- **Machines, « Les Rouages »** : lentes, chères, très blindées, immunisées au poison, explosent en mourant.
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

## Le ton

Celui d'une BD d'humour qui aime la bagarre : noms à jeux de mots, une phrase drôle par unité, répliques
courtes, onomatopées. Jamais vulgaire, jamais méchant avec de vraies personnes, de vrais peuples ou de
vraies religions. Pas de référence à des marques, à des œuvres ou à des personnages existants.
L'anglais n'est pas une traduction mot à mot : on y refait la blague.

## Les modes

- **Escarmouche** : 1v1, 2v2, 3v3, IA dans les places vides. Mort subite après 22 minutes (normal).
- **Survie** : 1 à 3 joueurs contre des vagues, un boss toutes les 5 vagues, préparation entre deux vagues.
- **Défis** : mutateurs cumulables dans le salon.
- **Campagne** : 12 missions, 3 par race, objectifs variés, dialogues, un boss final par race. Seul ou en coop.
- **IA contre IA** : on regarde, on accélère, on apprend.
