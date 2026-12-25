# TaperTou

**Une grande bagarre de marionnettes en papier, de la préhistoire au futur.**

Deux camps, un seul couloir, et des troupes qui se tapent dessus toutes seules. Toi, tu recrutes, tu fais évoluer ta base, tu choisis tes technologies et tes défenses, et tu regardes voler les confettis. Jamais d'ordre à donner : une fois sorties, tes troupes se débrouillent.

![Une bataille du Moyen Âge dans la nécropole, avec toute l'interface](docs/images/bataille.jpg)

## Jouer dans le navigateur

Rien à installer : **[loicdelaunay.com/tapertou](https://loicdelaunay.com/tapertou/)**, dans un Chrome, Edge, Firefox ou Safari à jour. Tout le jeu y est, parties en ligne comprises ; seul le réseau local demande le jeu installé. Ta progression reste dans ce navigateur, à part de celle du jeu installé.

## Télécharger

Prends la dernière version sur la page des [publications](https://github.com/loicdelaunay/TaperTou/releases/latest).

| Ton ordinateur | Fichier | Premier lancement |
|---|---|---|
| Windows | `TaperTou-Setup-….exe` | Si Windows affiche un avertissement : « Informations complémentaires », puis « Exécuter quand même » |
| Android | [`TaperTou-android.apk`](https://github.com/loicdelaunay/TaperTou/releases/latest/download/TaperTou-android.apk) | Autorise ton navigateur à installer des applis. Voir [android/](android/README.md) |
| Linux, Steam Deck | `….AppImage` | Autorise l'exécution dans les propriétés du fichier |
| Ubuntu, Debian | `….deb` | Ouvre-le avec l'installateur de paquets |
| Mac (Intel et Apple Silicon) | `….dmg` | Réglages Système, « Confidentialité et sécurité », « Ouvrir quand même » |

Le jeu te prévient quand une nouvelle version sort, et tu décides de l'installer ou non. Sur Mac, elle arrive parfois un peu après les autres, et se télécharge à la main.

## Le jeu

- **4 races** : la Coalition (Humains), les Écailleux (Reptiliens), les Rouages (Machines), les Refroidis (Morts-vivants). Chacune a ses troupes, ses pouvoirs, sa branche de technologies et son champion.
- **6 âges** : préhistoire, antiquité, Moyen Âge, poudre, moderne, futur. La base, les troupes et les tourelles changent à chaque fois.
- **157 personnages**, chacun avec sa technique et sa blague.
- **Des combats qui comptent** : 5 types de dégâts contre 5 armures, critiques, parades, esquives, ricochets, vétérans qui montent en grade.
- **63 technologies**, avec des choix qui en interdisent d'autres.
- **Modes** : escarmouche de 1 contre 1 à 3 contre 3 avec des IA, survie coopérative, défis, campagne de 12 missions, et IA contre IA pour le spectacle.

![Le salon](docs/images/salon.jpg)

## Jouer en ligne

1. Choisis **Avec des amis**, puis ouvre une partie.
2. Envoie le lien du bouton **Inviter des amis**, ou dicte le code à cinq lettres. Tes amis entrent depuis le jeu installé ou depuis un navigateur, même sur téléphone.

Tout le monde doit avoir la même version du jeu. Si une connexion tombe, la place attend : une minute en partie, trois au salon.

Pour héberger ton propre serveur de jeu : [deploy/server](deploy/server/README.md).

## Jouer en réseau local

1. Tout le monde est sur le même réseau (même box, ou câble) avec la même version du jeu.
2. L'un de vous choisit **Avec des amis**, puis **Réseau local**, et crée une partie. Elle apparaît toute seule chez les autres.
3. Si elle n'apparaît pas, tapez l'adresse affichée chez celui qui héberge, et vérifiez que TaperTou est autorisé dans son pare-feu.

Si quelqu'un perd sa connexion, la partie l'attend jusqu'à une minute, puis une IA prend sa place jusqu'à son retour.

## Pour les curieux

Electron, TypeScript, PixiJS et Preact. La bataille est une simulation déterministe : en réseau, chaque ordinateur calcule exactement la même partie et n'échange que les ordres des joueurs.

```bash
npm install
npm run dev       # le jeu dans le navigateur, sans réseau local
npm start         # le vrai jeu, dans Electron
npm test          # les tests
npm run balance   # quelques parties IA contre IA
npm run build:web # la version web, dans release/ (demande ffmpeg)
```

| Document | Contenu |
|---|---|
| [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md) | les règles et les choix de départ |
| [docs/BALANCE.md](docs/BALANCE.md) | l'équilibrage : les chiffres, ce qu'ils donnent, comment les remesurer |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | l'organisation du code |
| [docs/STYLE.md](docs/STYLE.md) | la direction artistique |
| [deploy/web/README.md](deploy/web/README.md) | la version web : ce qu'il y a sur le serveur, la mettre à jour, revenir en arrière |

**Sortir une version** : augmenter `version` dans `package.json`, écrire sa section dans `CHANGELOG.md`, pousser sur `main`. GitHub fabrique les versions Windows, Linux, Android et web, les publie, puis y ajoute la version Mac dès qu'il trouve un Mac libre. Sur le site, la nouvelle version se met en ligne avec `deploy/web/install.sh`.

## Crédits

Images et musiques générées avec des modèles de Google (Nano Banana 3 et Lyria), puis découpées et animées par le jeu. Bruitages synthétisés par code. Polices Protest Strike, Bangers et Barlow, sous licence SIL Open Font.
