# TaperTou, architecture

Electron + TypeScript. Rendu PixiJS 8 (WebGL), interface Preact + signals, son WebAudio, réseau WebSocket + UDP.

```
src/sim/        Simulation déterministe, pure (aucun DOM, aucun réseau)
  data/         Données : âges, races, unités, tourelles, technologies, pouvoirs, missions
  ai/ modes/    IA ; survie et campagne
src/net/        protocole, salon (fonctions pures), serveur relais, client
src/render/     Champ de bataille : moteur, vues d'unités, effets, décors
src/audio/      Bruitages synthétisés et musique
src/ui/         Menus et interface de bataille (Preact)
src/app/        Contrats entre modules, sessions, assemblage
src/i18n/       Textes français et anglais
electron/       Processus principal : fenêtre, serveur local, découverte, mises à jour
deploy/web/     Installation de la version web sur le serveur du site
tools/          Équilibrage, génération d'images et de musique, paquet web, captures d'écran
tests/          vitest
```

## Règles

1. **La simulation est sacrée.** Voir l'en-tête de `src/sim/types.ts`. Pas de `Math.random`, `Date`, `Math.sin/cos/pow/exp`
   dans `src/sim`. Tout l'état est du JSON simple. Une information nécessaire au tick suivant doit vivre dans l'état,
   jamais dans une variable de module (les caches de données pures sont permis).
2. **Une seule source de vérité pour les coûts et les conditions** : `src/sim/queries.ts` (`check`, `unitCost`...). L'interface
   et l'IA l'utilisent, elles ne recalculent rien.
3. **Le rendu, le son et l'interface ne modifient jamais l'état.** Ils lisent `SimState` et consomment les `SimEvent`.
   Pour agir, l'interface envoie des `PlayerCommand` à la session.
4. **Aucun module n'importe l'intérieur d'un autre** : on passe par `src/sim/index.ts`, les `contracts.ts` et les fichiers `index.ts`.
5. Tout texte visible existe en français et en anglais : `LText` dans les données, `src/i18n` pour l'interface.
6. Identifiants en anglais, commentaires courts en français, qui expliquent le pourquoi.

## Boucle

`GameSession.update(now)` avance la simulation à 20 ticks/s et appelle les abonnés `onTick(state, events)`. L'affichage
interpole entre deux ticks avec `alpha`.

## Où tourne le jeu

La même page partout ; `window.tapertou` (`NativeBridge`, dans `src/app/contracts.ts`) dit ce qu'elle a autour d'elle.

| | Pont | Particularités |
|---|---|---|
| Windows, Linux, Mac | `electron/preload.ts`, `platform: 'desktop'` | réseau local, fenêtre |
| Android | `src/app/android.ts` et `android/`, `platform: 'android'` | zone sûre mesurée, partage, pas de réseau local |
| Navigateur | aucun | l'adresse de la page porte le code de la partie en ligne |

**Zone sûre.** Le décor remplit tout l'écran ; ce qui se lit ou se touche reste entre `--sur-t`, `--sur-r`, `--sur-b` et `--sur-l`
(`src/ui/theme.css`). Un élément ancré à un bord se place dans `.hud-play` ou `.m-contenu`, jamais directement au bord de l'écran. En
code : `src/ui/kit/zone.ts`.

## Réseau

Lockstep relayé : l'hôte diffuse chaque tick avec ses commandes, tout le monde simule la même chose. Empreinte de l'état
toutes les 2 s, instantané complet en cas d'écart. Après une coupure, les ordres manqués suffisent si le joueur a encore la
partie en mémoire. Voir `src/net/protocol.ts`.

- **Réseau local** : le relais (`src/net/server.ts`) tourne chez l'hôte (`electron/lan.ts`). Si l'hôte s'en va, tout s'arrête.
- **En ligne** : le même relais tourne sur un serveur (`server/main.ts`), une fois par partie (`src/net/rooms.ts`). Toutes les
  liaisons peuvent tomber, celle de l'hôte aussi ; un autre joueur prend sa suite. Ce serveur se met à jour rarement : il apprend les
  mots du jeu (`Words`) de qui ouvre la partie, et seul un changement de `PROTOCOL` oblige à le réinstaller (`deploy/server`).

## Commandes

| | |
|---|---|
| `npm run dev` | jeu dans le navigateur (sans réseau local) |
| `npm run build:server` | serveur de jeu en ligne, en un seul fichier |
| `npm start` | jeu dans Electron |
| `npm test` / `npm run typecheck` | tests et types |
| `npm run balance` | parties IA contre IA |
| `npm run dist` | installeur Windows |
| `npm run build:web` | version web, dans `release/` |
