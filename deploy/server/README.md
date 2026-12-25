# Le serveur de jeu en ligne

Il permet de jouer ensemble depuis n'importe où, à l'adresse **loicdelaunay.com/tapertou-server**. Il ouvre des parties, leur donne un code à cinq lettres et relaie les ordres des joueurs. Il ne calcule aucune bataille : chaque joueur calcule la sienne, toujours identique à celle des autres. Une partie lui coûte donc très peu, environ 1 Ko par seconde et par joueur.

## L'installer

En root, sur le serveur, avec Node 20 ou plus récent (`apt install nodejs`). Dans cet ordre :

1. `bash deploy/server/install.sh` pose le programme et son service, qui n'écoute que sur la machine, au port 8790.
2. `bash deploy/web/install.sh` met à jour la recette de nginx, qui relie `/tapertou-server` à ce port.

Pour vérifier : https://loicdelaunay.com/tapertou-server doit afficher `"protocol"` et le nombre de parties en cours.

| Commande | Ce qu'elle fait |
|---|---|
| `bash install.sh --check` | dit ce qui serait fait, sans rien changer |
| `bash install.sh` | installe la dernière version publiée sur GitHub, ou met à jour |
| `bash install.sh --file tapertou-server.mjs` | installe un fichier apporté à la main (`npm run build:server`) |
| `bash install.sh --now` | met à jour même si des joueurs sont en pleine partie, qui s'arrête pour eux |
| `bash install.sh --uninstall` | enlève tout |

Si la nouvelle version ne démarre pas, l'ancienne revient toute seule.

## Quand le mettre à jour

Rarement. Il ne se met **pas** à jour avec le jeu, et n'en a presque jamais besoin : celui qui ouvre une partie lui apprend les recherches, décors et défis de sa version. Il faut le réinstaller seulement quand `PROTOCOL` change dans `src/net/protocol.ts` : un essai échoue alors pour le rappeler, et les notes de version le disent. En attendant, le jeu explique aux joueurs que le serveur n'a pas la même version.

## Ce qui est posé, et où

| Où | Quoi |
|---|---|
| `/opt/tapertou-server/tapertou-server.mjs` | le programme, en un seul fichier |
| `/etc/systemd/system/tapertou-server.service` | son service |

Rien d'autre : ni base de données, ni journal des joueurs. Les noms, les messages et les adresses ne sont écrits nulle part, et tout s'oublie quand la partie ferme.

## Ce qui protège le serveur et les joueurs

- Le service tourne sous un utilisateur prêté par systemd, qui ne possède rien, n'écrit nulle part et ne peut parler qu'à nginx, sur la machine. Il a droit à 400 Mo de mémoire.
- Chaque adresse a droit à 30 connexions, à 8 parties créées puis une par minute, et à 12 codes inconnus puis un toutes les 10 secondes : une partie privée ne se trouve pas en essayant au hasard.
- Chaque message est relu champ par champ. Un joueur qui envoie n'importe quoi est renvoyé, sans gêner les autres.
- Une partie sans personne ferme après 3 minutes, un salon où rien ne se passe après une heure.

Journal : `journalctl -u tapertou-server`.

## Ailleurs que sur loicdelaunay.com

`node tapertou-server.mjs --port 8790` suffit, derrière un serveur web qui apporte le chiffrement et transmet `Upgrade`, `Host` et `X-Real-IP` (le modèle est à la fin de `write_recipe`, dans `deploy/web/install.sh`). Les joueurs donnent ensuite cette adresse dans **Options > Jeu en ligne** du jeu installé. `--origin https://mon-site.fr` autorise en plus une page web servie ailleurs.
