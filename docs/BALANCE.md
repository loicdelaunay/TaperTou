# TaperTou, équilibrage

Pour le développeur : ce qu'on cherche, où sont les chiffres, ce qu'ils donnent, et quoi remesurer quand on y touche.

## Ce qu'on cherche

- **On commence petit, on finit en apothéose.** Deux ou trois troupes debout par joueur à la Préhistoire, chacune choisie ; quinze à vingt-cinq
  à l'âge futuriste, avec des pointes à 90 marionnettes en scène.
- **Une avance se voit, mais ne finit pas la partie.** Les bases sont coriaces au début (usure), se rebiffent deux fois (sursaut), et
  le camp mal en point touche plus d'or (coup de pouce). Une partie qui dure se décide toute seule (mort subite).
- **À prix égal, valeur égale.** Une troupe se paie ce qu'elle vaut au milieu d'une armée ordinaire. Les races se valent, chacune à sa
  façon : les Humains par l'or, les Reptiliens par l'endurance, les Machines par le blindage, les Morts-vivants par le nombre.
- **L'IA joue comme nous.** Les niveaux changent son attention et ses oublis. Seul Brutal triche : 25 % d'or en plus.

## Les chiffres clés

| Règle | Valeur | Où |
|---|---|---|
| Population par joueur, de l'âge 1 à 6 | 10, 14, 19, 25, 32, 40 seul ; 10 à 25 à deux ; 10 à 18 à trois ; + 1 par recherche terminée | `POP_CAP`, `TECH_POP` |
| Départ des troupes | en bande de 3 par joueur, + 2 par âge, au plus tard après 16 s | `constants.ts` |
| Or au départ | 150 | `constants.ts` |
| Or par seconde, sans mine, de l'âge 1 à 6 | 6,5, 13, 29, 62, 130, 250 | `data/ages.ts` |
| Changer d'âge (XP / or) | 750 / 300, 1900 / 700, 3900 / 1500, 7200 / 3000, 12 800 / 6000 | `data/ages.ts` |
| Recherche, du palier 1 à 6 | 44, 56, 68, 80, 96, 112 s | `data/techs.ts` |
| Recharge des pouvoirs | 110 s, une centaine, 190 s | `data/powers.ts` |
| Mine | un niveau se rembourse en 100 s au début, 90 s à la fin | `constants.ts` |
| Prime d'élimination | 25 % du prix de la troupe abattue | `constants.ts` |
| Usure | dégâts aux bases × 0,4 au coup d'envoi, × 11 à la mort subite | `constants.ts` |
| Mort subite | 11,5 min (Rapide), 22 (Normal), 50 (Épique) | `PACE` |
| Sursaut | à 60 % puis 30 % de PV | `constants.ts` |
| Coup de pouce | jusqu'à + 80 % d'or, selon l'écart de santé des bases | `constants.ts` |

| Race (`data/templates.ts`) | PV | Dégâts | Blindage | Vitesse | Prix |
|---|---|---|---|---|---|
| Humains | 0,97 | 0,97 | 1 | 1 | 1 |
| Reptiliens | 1,1 | 1,015 | 1,1 | 1,06 | 1,05 |
| Machines | 1,235 | 1,11 | 2,2 | 0,86 | 1,2 |
| Morts-vivants | 0,92 | 0,96 | 0,75 | 0,98 | 0,8 |

`RACE_FIT` (`data/races.ts`) corrige de quelques pour cent les PV et les dégâts en rythme Rapide ou Épique et dans quatre défis.

**Pour se repérer** : 1 % de PV et de dégâts en plus pour une race, c'est environ 5 points de victoire en plus. 25 % d'or en plus valent un
niveau d'IA. Un âge d'avance, à or égal, vaut 10 % de troupes en plus.

## Ce que ça donne (25/12/2026, depuis la 0.1.3)

Parties entre IA, moitié-moitié des côtés. Les races ont encore bougé d'un demi pour cent après ces mesures.

| | Parties | Durée médiane | Mort subite | Âge futuriste | Troupes debout par joueur, âge 1 → 6 |
|---|---|---|---|---|---|
| Normal, IA Normal | 144 | 20,5 min | 28 % | 17 min | 2,8 → 15,5 |
| Normal, IA Difficile | 144 | 19,9 min | 24 % | 16 min | 2,5 → 18,7 |
| Normal, IA Brutal | 144 | 15,2 min | 1 % | 12 min | 3,3 → 24,9 |
| Rapide, IA Difficile | 96 | 12,3 min | 70 % | 9 min | 3,0 → 22,8 |
| Épique, IA Difficile | 64 | 30,9 min | 2 % | 28 min | 2,4 → 18,0 |
| 3 contre 3, IA Difficile | 16 | 19,9 min | 19 % | 15 min | 2,7 → 18,0 |

Races en rythme normal : entre 42 et 56 % en Normal, entre 49 et 53 % en Difficile ; en Brutal, les Machines montent à 67 % et les Humains
tombent à 33 %, avant une correction d'un pour cent en leur sens.

| Joueurs scriptés, 16 parties par case | Facile | Normal | Difficile | Brutal |
|---|---|---|---|---|
| Enfant (un clic toutes les 3 s, au hasard) | 11 | 1 | 1 | 0 |
| Débutant | 16 | 7 | 3 | 0 |
| Moyen | 16 | 8 | 6 | 0 |
| Bon | 16 | 13 | 12 | 0 |

- **Le spam ne paie pas** (`abuse.ts`, contre Normal, 16 parties par idée) : n'acheter que de la mêlée gagne 6 % des parties, que des petites
  troupes 0 %, que des tireurs 0 %. « Moyen », qui varie et investit, en gagne 81 %. Les meilleures monomanies, « que des géants » et
  « champion et soins », plafonnent à 44 %.
- **Survie**, seul, vague médiane : enfant 15, débutant 16, moyen 16, bon 17, en 21 à 24 minutes. Non remesurée à plusieurs.
- **Campagne**, seul (8 parties par case) : débutant et moyen gagnent presque toujours ; le plus dur est la dernière, « La paix royale »
  (débutant 4 fois sur 8). « Traversée de mamie » : 13 fois sur 16 pour un débutant, toujours pour les autres. Un enfant n'a pas été mesuré.

En 0.1.4, les défenseurs se battent dès le pas de la porte et le sursaut sonne une seconde au lieu de deux. Sur 96 parties en Normal et 64 en
Difficile, la durée médiane (20,2 min) et la mort subite (31 et 23 %) n'ont pas bougé ; campagne et survie non plus.

Un joueur scripté n'est pas un humain : ces tableaux comparent des réglages, ils ne prédisent pas une soirée. Les autres défis et les départs
aux âges 2 à 6 n'ont pas été remesurés depuis la 0.1.2.

## Mesurer

```
npx tsx tools/balance/league.ts --difficulty hard --games 288 --ladder 0 --workers 3   # races, caractères, durée, troupes (3 min)
npx tsx tools/balance/league.ts --pace fast --games 144 --ladder 0                     # aussi : --mutators, --age, --size 2, --uneven 24
npx tsx tools/balance/bench.ts duel --games 32            # joueurs scriptés contre chaque niveau d'IA
npx tsx tools/balance/bench.ts campagne --missions machines_3 --players 1
npx tsx tools/balance/bench.ts survie --players 2
npx tsx tools/balance/abuse.ts                            # stratégies abusives
npx tsx tools/balance/roster.ts --races undead --ages 3   # valeur de chaque troupe, à prix égal
```

Change `--seed` pour de nouvelles parties : la même graine rejoue exactement les mêmes. **Avant de croire un chiffre**, compte les parties. Le
taux d'une race se trompe de 6 points après 144 parties, de 4 après 288, de 2 ou 3 après 864, et du double une fois sur vingt. Un taux de
43 % sur 100 parties ne prouve rien.

## Quoi remesurer

| Tu changes… | Relance |
|---|---|
| une fiche ou un gabarit de troupe | `roster.ts` pour ce rôle, puis la ligue |
| une race, une technologie, un pouvoir | la ligue aux trois niveaux, puis les rythmes et les défis de `RACE_FIT` |
| l'IA (`ai/profiles.ts`) | la ligue (ligne « Personnalités ») et `bench.ts duel` |
| l'or, les âges, `PACE` | la ligue aux trois rythmes, les duels, la survie et la campagne |
| usure, sursaut, murs, coup de pouce | la ligue (durée, mort subite, retournements) et `abuse.ts` |
| les vagues ou une mission | `bench.ts survie`, ou `bench.ts campagne --missions …` |
| n'importe quoi | `npx vitest run tests/sim` |
