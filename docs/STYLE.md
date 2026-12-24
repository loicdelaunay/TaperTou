# TaperTou, direction artistique

## L'idée

Le jeu est une **bande dessinée imprimée trop fort**. Chaque écran est un type de page :

| Écran | Page de BD |
|---|---|
| Menu principal | la **couverture** : titre énorme, champion en pose, prix, numéro (= version), code-barres (= mise à jour) |
| Salon | l'**affiche de catch** : deux camps face à face, « LE CHOC », noms en gros |
| Bataille | la **bande** : les commandes sont des cases séparées par des gouttières inclinées |
| Changement d'âge, champion, boss | la **case choc** : bandeau en travers de l'image, nom géant, phrase drôle |
| Fin de partie | la **pleine page** de fin, avec les statistiques en récitatifs |

L'élément mémorable, et un seul : **l'interface de bataille encaisse avec ta base**. Plus la base est abîmée, plus les
cases se fissurent, se décalent et se couvrent de scotch. Tout le reste est sobre et lisible.

## Couleurs

| Nom | Hex | Usage |
|---|---|---|
| Encre | `#1A1126` | contours, textes, panneaux sombres |
| Récitatif | `#FFCF33` | encadrés d'information, or, sélection |
| Bulle | `#FBFAF4` | dialogues, infobulles, gouttières |
| Baffe | `#F2471F` | actions, danger, équipe droite |
| Lagon | `#17A3B8` | information, équipe gauche |
| Néon | `#7A3FF2` | technologie, énergie, futur |

## Typographie

- **Protest Strike** : titres et noms propres.
- **Bangers** : onomatopées dans l'image, et rien d'autre.
- **Barlow Semi Condensed** (500, 600, 700) : tout le reste, chiffres compris.

## Trait

- Contour extérieur épais (4 à 6 px à 1080p), traits intérieurs fins (1,5 à 2,5 px), épaisseur irrégulière.
- Aplats francs : une couleur de base, une ombre dure, un reflet. Aucun dégradé doux sur les personnages.
- Ombres en hachures et en trames de points. Rayures, éclats, rivets, coutures.
- Têtes, mains, armes et pieds un peu trop grands : la silhouette se lit à 80 px.
- Cases en quadrilatères légèrement irréguliers (`clip-path`), jamais de coins arrondis uniformes ni d'ombre portée floue.
  Une ombre est un décalage d'encre net.

## Lisibilité d'abord

- L'équipe se reconnaît à la couleur du tissu et de la barre de vie, l'âge à la silhouette, le rôle à la taille.
- Aucun effet ne cache une barre de vie plus d'une demi-seconde.
- Texte d'interface : 15 px minimum à 1080p, contraste AA.
- Chaque information donnée par une couleur l'est aussi par une forme ou une icône.
- `prefers-reduced-motion` et les réglages de secousse, de sang et d'onomatopées sont respectés partout.

## Textes

Phrases courtes, verbes actifs, casse normale. Un bouton dit ce qu'il fait (« Lancer la partie », pas « Valider »).
L'humour vit dans les noms, les répliques et les phrases d'ambiance ; les règles, les erreurs et les réglages restent clairs.
