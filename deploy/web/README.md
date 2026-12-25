# TaperTou dans le navigateur

Le jeu, réseau local en moins, à l'adresse **https://loicdelaunay.com/tapertou/**. Ce ne sont que des fichiers servis par nginx, et la progression des joueurs reste dans leur navigateur. Les parties en ligne passent par un petit programme à part : voir [deploy/server](../server/README.md).

## Les commandes

`install.sh` se suffit à lui-même : copie-le sur le serveur, où tu veux, et lance-le en root.

| Commande | Ce qu'elle fait |
|---|---|
| `bash install.sh --check` | dit ce qui serait fait, sans rien changer |
| `bash install.sh` | installe la dernière version publiée sur GitHub, ou met à jour |
| `bash install.sh --archive TaperTou-….tar.gz` | installe un paquet apporté à la main |
| `bash install.sh --back` | remet la version précédente |
| `bash install.sh --auto` | installe, puis met à jour tout seul toutes les 30 minutes ; `--auto off` arrête |
| `bash install.sh --uninstall` | enlève tout |

GitHub publie un paquet à chaque version. Pour en fabriquer un soi-même : `npm run build:web`, puis envoie sur le serveur, dans le même dossier, `release/TaperTou-…-web.tar.gz` et `release/latest-web.json`, qui sert à le vérifier.

## Ce qui est posé, et où

| Où | Quoi |
|---|---|
| `/srv/tapertou/releases/0.1.2-1a2b3c4d/` | une version du jeu ; les deux précédentes restent à côté |
| `/srv/tapertou/www/tapertou` | un lien vers la version en ligne : changer de version, c'est changer ce lien |
| `/etc/nginx/snippets/tapertou.conf` | la recette : les règles de nginx pour `/tapertou/`, et pour `/tapertou-server`, l'adresse du serveur de jeu |
| `/etc/nginx/sites-enabled/loicdelaunay.com` | **une seule ligne** de plus, sous celle de MotorCoop |
| `/var/backups/tapertou/` | le fichier du site tel qu'il était avant chaque changement, avec la date |

Avec `--auto` seulement : l'utilisateur système `tapertou`, qui possède `/srv/tapertou` et rien d'autre ; `tapertou-web.service` et `tapertou-web.timer` dans `/etc/systemd/system` ; une copie du script dans `/usr/local/lib/tapertou`. Ce service ne sait changer que les fichiers du jeu : si une version a besoin d'une autre recette, relance `bash install.sh` à la main. Son journal : `journalctl -u tapertou-web`. À savoir avant de s'en servir : tout ce que GitHub publie se retrouve alors en ligne sous le nom du site, sans que personne ne regarde.

## Les autres projets du serveur

Le script essaie la nouvelle configuration de nginx avant de l'écrire, recharge nginx sans jamais le redémarrer, puis vérifie que `/tapertou/` et la page d'accueil répondent. Au moindre ennui, il remet tout comme avant et dit pourquoi. Il refuse de commencer si :

- nginx rejette déjà sa configuration, ou si la page d'accueil répond déjà mal ;
- un autre fichier de nginx a changé sans avoir été rechargé : le mettre en ligne n'est pas à lui de le décider ;
- `/srv/tapertou`, la recette ou l'utilisateur `tapertou` existent déjà et ne viennent pas de lui ;
- il resterait moins de 500 Mo libres pour les autres projets ;
- une autre installation est en cours.

`tests/tools/install-web.sh` rejoue toutes ces situations sur un vrai nginx, à chaque envoi sur GitHub.

## Revenir en arrière

- **La version d'avant** : `bash install.sh --back`. Une deuxième fois, et la nouvelle revient.
- **Une version plus ancienne** : prends son paquet sur la page des publications, puis `--archive`.
- **Tout enlever** : `bash install.sh --uninstall`. Seules restent les copies datées de `/var/backups/tapertou`.
- **À la main**, sans le script, dans cet ordre : efface la ligne `include /etc/nginx/snippets/tapertou.conf;` du fichier du site, lance `nginx -t && systemctl reload nginx`, puis supprime la recette et `/srv/tapertou`. La recette après la ligne : tant que la ligne est là, nginx la réclame.

Une mise à jour ne coupe personne : une page ouverte sur l'ancienne version retrouve ses images et ses musiques, et la nouvelle arrive quand on recharge la page.
