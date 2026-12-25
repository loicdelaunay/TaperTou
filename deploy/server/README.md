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
| `bash install.sh --uninstall` | enlève le programme et son service ; les comptes des joueurs restent |

Si la nouvelle version ne démarre pas, l'ancienne revient toute seule.

## Quand le mettre à jour

Sur loicdelaunay.com, une tâche du serveur (`tapertou-server-maj.timer`) cherche chaque minute une nouvelle version et l'installe quand personne ne joue. Elle utilise sa propre copie de ce script, `/usr/local/lib/tapertou-server/install.sh` : **si `install.sh` change ici, il faut remplacer cette copie à la main.**

Ailleurs, il ne se met pas à jour tout seul, et n'en a presque jamais besoin : celui qui ouvre une partie lui apprend les recherches, décors et défis de sa version. Il faut le réinstaller seulement quand `PROTOCOL` change dans `src/net/protocol.ts` : un essai échoue alors pour le rappeler, et les notes de version le disent. En attendant, le jeu explique aux joueurs que le serveur n'a pas la même version.

## Ce qui est posé, et où

| Où | Quoi |
|---|---|
| `/opt/tapertou-server/tapertou-server.mjs` | le programme, en un seul fichier |
| `/etc/systemd/system/tapertou-server.service` | son service |
| `/var/lib/private/tapertou-server/` | les comptes des joueurs, un fichier par compte |

Des parties, rien n'est écrit : ni nom, ni message, ni adresse. Tout s'oublie quand la partie ferme.

## Les comptes des joueurs

Un joueur peut créer un compte pour retrouver sa progression sur tous ses appareils. Son fichier contient son identifiant, son nom de scène, sa progression, et le jour de sa dernière visite sur chaque appareil. Aucune adresse e-mail n'est demandée. Le mot de passe est haché avec scrypt, le code de secours et les laissez-passer avec SHA-256 : personne ne peut les relire, pas même en ouvrant le fichier. Le joueur efface son compte lui-même, depuis son profil.

- **À sauvegarder :** ajoute `/var/lib/private/tapertou-server` à la sauvegarde du serveur. C'est le seul endroit où ces comptes existent. Après une restauration, rends les fichiers au propriétaire du dossier : `chown -R --reference=/var/lib/private/tapertou-server /var/lib/private/tapertou-server`. Ce que les appareils ont de plus récent revient tout seul.
- **Un joueur a perdu son mot de passe et son code de secours :** personne ne peut les lui rendre. Sur un appareil où sa progression est encore là, il choisit « Se déconnecter », puis « Partir en gardant une copie ici », et crée un nouveau compte : elle y est versée.
- **Sans dossier**, par exemple avec un service installé avant les comptes, le serveur fait jouer comme avant et répond qu'il ne garde pas de comptes. Son état affiche alors `"accounts":false`.
- Un compte créé puis jamais utilisé est effacé au bout de 30 jours.
- Il accepte 20 000 comptes de 12 Ko au plus (`ACCOUNT_LIMITS`, dans `server/accounts.ts`).

## Ce qui protège le serveur et les joueurs

- Le service tourne sous un utilisateur prêté par systemd, qui n'écrit que les comptes et ne peut parler qu'à nginx, sur la machine. Il a droit à 400 Mo de mémoire.
- Chaque adresse a droit à 30 connexions, à 8 parties créées puis une par minute, et à 12 codes inconnus puis un toutes les 10 secondes : une partie privée ne se trouve pas en essayant au hasard.
- Chaque adresse a droit à 12 mots de passe essayés puis un toutes les 20 secondes, et à 5 comptes créés puis un toutes les 20 minutes. Chaque compte supporte 40 connexions ratées, puis une toutes les 2 minutes ; au-delà, chaque adresse garde trois essais, et le code de secours marche toujours : harceler un compte n'enferme pas son joueur dehors.
- Chaque message est relu champ par champ. Un joueur qui envoie n'importe quoi est renvoyé, sans gêner les autres.
- Une partie sans personne ferme après 3 minutes, un salon où rien ne se passe après une heure.

Journal : `journalctl -u tapertou-server`.

## Ailleurs que sur loicdelaunay.com

`node tapertou-server.mjs --port 8790 --data /chemin/des/comptes` suffit, derrière un serveur web qui apporte le chiffrement et transmet `Upgrade`, `Host` et `X-Real-IP` (le modèle est à la fin de `write_recipe`, dans `deploy/web/install.sh`). Les joueurs donnent ensuite cette adresse dans **Options > Jeu en ligne** du jeu installé. `--origin https://mon-site.fr` autorise en plus une page web servie ailleurs.
