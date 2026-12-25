# TaperTou, direction artistique

## L'idée : un théâtre de marionnettes en carton

Le champ de bataille est une **scène de théâtre de papier**. Les personnages sont des marionnettes découpées, articulées
par des attaches parisiennes, posées devant des décors en carton. Tout ce qui se passe à l'écran doit pouvoir être
fabriqué avec du papier, des ciseaux, de la colle, de la ficelle et du scotch.

| Dans le jeu | Sur la scène |
|---|---|
| Début de partie | le rideau s'ouvre, les projecteurs s'allument |
| Une troupe sort de la base | elle se déplie du sol comme un livre animé, avec un petit rebond |
| Marche | la marionnette sautille et se balance sur sa baguette |
| Demi-tour | elle pivote comme une feuille (largeur qui passe par zéro) |
| Coup reçu | le carton plie, des confettis s'envolent |
| Mort | pliée, déchirée en deux, roulée en boule ou brûlée sur les bords, selon l'arme |
| Sang (désactivable) | confettis et serpentins rouges |
| Explosion | étoiles de papier empilées, puis volutes de coton |
| Laser, énergie | rubans d'aluminium et papier brillant |
| Changement d'âge | la base se replie et une autre se déplie, une affiche du nouvel âge traverse la scène |
| Fin de partie | le rideau tombe, « FIN » |

L'élément mémorable, et un seul : **l'interface de bataille encaisse avec ta base**. Plus la base est abîmée, plus les
étiquettes se déchirent, se décollent et se couvrent de scotch. Tout le reste est sobre et lisible.

## Les images

Générées en 2K par `tools/art`, empaquetées par `tools/art/pack.py` dans `public/assets`. Accès par `src/app/assets.ts`.

- **Personnages** : 10 poses (voir `POSE`), marge de papier blanc cassé autour de la silhouette, ancre entre les pieds.
- **Couleur d'équipe** : une seconde couche « tissu » en gris, à teinter avec la couleur du joueur et à superposer exactement.
- Ne jamais recolorer, flouter ou détourer autrement : on anime en déplaçant, pliant, étirant et inclinant le papier.
- Les ombres au sol sont des ellipses nettes, sombres et transparentes. Les lumières sont des projecteurs de scène.

## L'interface

| Écran | Objet |
|---|---|
| Menu principal | l'**affiche du spectacle**, avec un titre énorme et les vedettes |
| Salon | l'**affiche de catch** : deux camps face à face, noms en gros |
| Bataille | des **étiquettes cartonnées** punaisées au bord de la scène |
| Technologies | un **patron de couture** : pièces reliées par du fil |
| Fin de partie | le **rideau** et le programme du spectacle avec les statistiques |

Une étiquette (`Case` du kit) est un papier découpé à la main : couleur franche, marge blanc cassé, grain, ombre portée courte
et nette. Accessoires autorisés, avec parcimonie : scotch, punaise, attache parisienne, trombone (planche `ui_bits`).

## Couleurs

| Nom | Hex | Usage |
|---|---|---|
| Encre | `#1A1126` | textes, carton sombre |
| Récitatif | `#FFCF33` | information, or, sélection |
| Bulle | `#FBFAF4` | papier clair, marge des découpes |
| Baffe | `#F2471F` | actions, danger, équipe droite |
| Lagon | `#17A3B8` | information, équipe gauche |
| Néon | `#7A3FF2` | technologie, énergie, futur |

## Typographie

- **Protest Strike** : titres et noms propres.
- **Bangers** : bruits dans l'image, et rien d'autre.
- **Barlow Semi Condensed** (500, 600, 700) : tout le reste, chiffres compris.

## Lisibilité d'abord

- L'équipe se reconnaît à la couleur du tissu, de la barre de vie et du liseré collé derrière la figure, l'âge à la silhouette, le rôle à la taille.
- Les décors sont plus pâles et plus calmes que les personnages. Aucun effet ne cache une barre de vie plus d'une demi-seconde.
- Texte d'interface : 15 px minimum à 1080p, contraste AA.
- Chaque information donnée par une couleur l'est aussi par une forme ou une icône.
- `prefers-reduced-motion` et les réglages de secousse, de sang et d'onomatopées sont respectés partout.

## Textes

Phrases courtes, verbes actifs, casse normale. Un bouton dit ce qu'il fait (« Lancer la partie », pas « Valider »).
L'humour vit dans les noms, les répliques et les phrases d'ambiance ; les règles, les erreurs et les réglages restent clairs.
