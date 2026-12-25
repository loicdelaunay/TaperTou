# L'appli Android

Le jeu complet dans un APK, sans navigateur autour : plein écran, hors ligne si l'on veut, et mise à jour depuis GitHub. Android 8 ou plus récent.

## L'installer

1. Sur le téléphone, ouvre https://github.com/loicdelaunay/TaperTou/releases/latest/download/TaperTou-android.apk
2. Ouvre le fichier reçu. La première fois, Android demande d'autoriser ton navigateur à installer des applis.
3. Si Google Play Protect prévient que l'appli est inconnue, choisis « Installer quand même » : elle ne vient pas du Play Store.

Ensuite, le jeu propose lui-même chaque nouvelle version : il la cherche au lancement, puis toutes les cinq minutes. À la première mise à jour, Android demande une fois d'autoriser TaperTou à installer des applis.

## Ce qu'il y a dedans

| Fichier | Rôle |
|---|---|
| `MainActivity.java` | l'écran unique : plein écran, zone sûre, vie de la page |
| `Pages.java` | sert les fichiers du jeu depuis l'APK |
| `Updates.java` | cherche, télécharge, vérifie et installe une nouvelle version |
| `Bridge.java` | ce que la page peut demander à l'appli ; l'autre moitié est dans `src/app/android.ts` |

Aucune bibliothèque, pas de Gradle : `tools/android/build.mjs` appelle directement les outils du SDK.

**La zone sûre.** L'appli mesure où est la caméra et de combien les coins sont arrondis, puis l'envoie à la page, à chaque rotation ou pliage. Dans la page, tout ce qui se lit ou se touche reste entre les marges `--sur-t`, `--sur-r`, `--sur-b` et `--sur-l` (`src/ui/theme.css`) ; le décor, lui, va jusqu'aux bords. Pour voir une page avec les marges d'un téléphone : `npm run dev`, puis `/dev/hud.html?bords=12,14,12,44` (haut, droite, bas, gauche).

## La fabriquer

- `npm run build:android` fait une version d'essai dans `release/`. Il faut Java 17 et le SDK Android.
- « [android] » dans le message d'un commit la fait essayer sur un émulateur : démarrage, caméra, pliage, partie en ligne, mise à jour.
- La vraie est faite par `release.yml`, à chaque publication, et signée avec le secret `ANDROID_KEY`.

## La clé de signature

Android n'accepte une mise à jour que si elle est signée avec **la même clé** que l'appli installée. Cette clé est dans le secret `ANDROID_KEY` du dépôt (Settings > Secrets and variables > Actions), et nulle part dans les fichiers. `certificat.txt` en contient l'empreinte, publique : la fabrication refuse toute autre clé.

- **Garde une copie de la clé** hors de GitHub, par exemple dans un gestionnaire de mots de passe : GitHub ne montre plus un secret une fois enregistré.
- **Ne la donne à personne** : elle permettrait de fabriquer une fausse mise à jour de TaperTou.
- Perdue, il faudrait en créer une autre, et chaque joueur devrait désinstaller le jeu avant d'installer la suivante.

Sans ce secret, une publication sort sans appli Android, avec un avertissement dans GitHub Actions.
