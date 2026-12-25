# TaperTou, équilibrage

Pour le développeur : ce qu'on cherche, où sont les chiffres, ce qu'ils donnent, et quoi remesurer quand on y touche.

## Ce qu'on cherche

- **De grosses bagarres.** Six à quinze troupes debout par joueur, une vingtaine de marionnettes en scène, des pointes à 50 ou plus.
- **Une avance se voit, mais ne finit pas la partie.** Les bases sont coriaces au début (usure), se rebiffent deux fois (sursaut), et
  le camp mal en point touche plus d'or (coup de pouce). Une partie qui dure se décide toute seule (mort subite).
- **À prix égal, valeur égale.** Une troupe se paie ce qu'elle vaut au milieu d'une armée ordinaire. Les races se valent, chacune à sa
  façon : les Humains par l'or, les Reptiliens par l'endurance, les Machines par le blindage, les Morts-vivants par le nombre.
- **L'IA joue comme nous.** Les niveaux changent son attention et ses oublis. Seul Brutal triche : 25 % d'or en plus.

## Les chiffres clés

| Règle | Valeur | Où |
|---|---|---|
| Population par joueur | 40 seul, 30 à deux, 24 à trois | `constants.ts` |
| Départ des troupes | en bande de 5 par joueur, + 1 par âge, au plus tard après 16 s | `constants.ts` |
| Or par seconde, sans mine, de l'âge 1 à 6 | 13, 21, 37, 63, 104, 95 | `data/ages.ts` |
| Changer d'âge (XP / or) | 1300 / 400, 3000 / 950, 6200 / 2000, 11 500 / 4000, 20 500 / 8000 | `data/ages.ts` |
| Mine | un niveau se rembourse en 50 s au début, 110 s à la fin | `constants.ts` |
| Prime d'élimination | 25 % du prix de la troupe abattue | `constants.ts` |
| Usure | dégâts aux bases × 0,4 au coup d'envoi, × 7,5 à la mort subite | `constants.ts` |
| Mort subite | 10,5 min (Rapide), 22 (Normal), 50 (Épique) | `PACE` |
| Sursaut | à 60 % puis 30 % de PV | `constants.ts` |
| Coup de pouce | jusqu'à + 80 % d'or, selon l'écart de santé des bases | `constants.ts` |

| Race (`data/templates.ts`) | PV | Dégâts | Blindage | Vitesse | Prix |
|---|---|---|---|---|---|
| Humains | 0,965 | 0,965 | 1 | 1 | 1 |
| Reptiliens | 1,125 | 1,035 | 1,1 | 1,06 | 1,05 |
| Machines | 1,195 | 1,08 | 2,2 | 0,86 | 1,2 |
| Morts-vivants | 0,92 | 0,96 | 0,75 | 0,98 | 0,8 |

`RACE_FIT` (`data/races.ts`) corrige de quelques pour cent les PV et les dégâts en rythme Rapide ou Épique et dans quatre défis. Sans lui,
les Morts-vivants gagnaient 69 % des parties rapides et 28 % des épiques, et les Machines 89 % des Ruées vers l'or.

**Pour se repérer** : 1 % de PV et de dégâts en plus pour une race, c'est environ 5 points de victoire en plus. 25 % d'or en plus valent un
niveau d'IA. Un âge d'avance, à or égal, vaut 10 % de troupes en plus.

## Ce que ça donne (24/12/2026)

Parties entre IA, moitié-moitié des côtés. 1 contre 1 : 288 parties à chacun des niveaux Normal, Difficile et Brutal.

| | Parties | Durée médiane | Humains | Reptiliens | Machines | Morts-vivants |
|---|---|---|---|---|---|---|
| Rythme normal, les trois niveaux confondus | 864 | 17,7 min | 48 % | 50 % | 49 % | 53 % |
| Rapide | 144 | 12,0 min | 56 % | 39 % | 51 % | 54 % |
| Épique | 144 | 28,9 min | 53 % | 46 % | 46 % | 56 % |
| 2 contre 2 et 3 contre 3 | 95 | 16,2 min | 52 % | 55 % | 41 % | 52 % |
| Départ aux âges 2 à 6 | 120 | 14,5 min | 38 % | 52 % | 57 % | 53 % |

En 1 contre 1, les trois niveaux confondus, chaque duel de races reste entre 40 et 60 %, chaque caractère d'IA entre 46 et 54 %. Une partie
sur dix dure moins de 12 minutes, une sur dix plus de 24, une sur quatre finit en mort subite. Record moyen : 48 marionnettes en scène
(84 en équipe, 162 au plus).

| Joueurs scriptés, 32 parties par case | Facile | Normal | Difficile | Brutal |
|---|---|---|---|---|
| Enfant (un clic toutes les 3 s, au hasard) | 56 % | 22 % | 6 % | 0 % |
| Débutant | 100 % | 78 % | 6 % | 0 % |
| Moyen | 100 % | 63 % | 16 % | 0 % |
| Bon | 100 % | 97 % | 50 % | 3 % |

- **Un niveau d'écart écrase tout** : il gagne 24 fois sur 24 à un contre un, et 20 à 24 fois sur 24 seul contre deux.
- **Stratégies abusives** : quinze idées poussées à fond contre Normal (rush, tortue, une seule troupe…), 29 parties chacune. Aucune ne fait
  mieux que « moyen » (60 %). La meilleure, « que des géants », gagne une fois sur deux ; onze ne gagnent jamais.
- **Défis, un par un** (45 à 60 parties) : de 10 min (Sans filet) à 22 min (À mains nues). Les races y gagnent entre 33 et 70 % des parties,
  sauf dans « Bloqués dans le temps » à l'Antiquité, où les Reptiliens gagnent huit fois sur dix.
- **Survie**, vague médiane (7 parties par case), à un, deux et trois joueurs : enfant 12, 16, 16 ; débutant 16, 16, 25 ; moyen 18, 22, 26 ;
  bon 18, 26, 26. Compter 16 à 40 minutes.
- **Campagne**, seul, 16 parties par case : débutant, moyen et bon gagnent presque toujours (88 à 100 %). Un enfant bute sur la mission 9,
  « Un comte à régler » (0 fois sur 16), et gagne la 5, la 6 et la 11 plus d'une fois sur deux. À plusieurs, le point dur est
  « Traversée de mamie » : les bons joueurs y gagnent 15 fois sur 16 à deux, 11 fois sur 16 à trois.

**Ce qui reste imparfait.** Entre deux IA de niveau Normal, quatre parties sur dix vont en mort subite, et six ou sept sur dix en rythme
Rapide. Les moyennes du tableau cachent un écart selon le niveau, parce que toutes les races ne tirent pas autant de leurs pouvoirs : entre
IA de niveau Normal, les Humains gagnent 63 % de leurs parties et les Reptiliens 38 % (295 parties chacun) ; en Brutal, 42 % et 57 %
(223 chacun) ; en Difficile, tout le monde est entre 47 et 54 %. La visée des pouvoirs (`power.miss`, dans `ai/profiles.ts`) y est pour une
part : trois réglages plus justes, essayés en Normal, donnent en moyenne 58 % et 44 % (288 parties chacun), mais il faudrait alors
réétalonner ce niveau. Enfin, un joueur scripté n'est pas un humain : ces tableaux comparent des réglages, ils ne prédisent pas une soirée.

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
