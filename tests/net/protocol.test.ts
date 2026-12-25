import { describe, expect, it } from 'vitest';
import { createLobby } from '../../src/net/lobby';
import { CODE_LENGTH, HASH_EVERY, PROTOCOL } from '../../src/net/protocol';
import { readMessage, WORDS } from '../../src/net/server';
import { MAX_SOCKETS, PLAYER_COLORS, QUEUE_MAX, TICK_RATE, type PlayerCommand } from '../../src/sim/index';
import type { ClientMessage, ServerMessage } from '../../src/net/protocol';

/**
 * Le serveur de jeu en ligne ne se met pas à jour avec le jeu. Il suit les mots de chaque version (Words), mais pas une nouvelle forme de
 * message. Si l'un de ces essais échoue : augmenter PROTOCOL, recopier ici la nouvelle forme, puis réinstaller le serveur de jeu
 * (deploy/server/README.md) en même temps que la publication.
 */
const keys = <T extends string>(all: Record<T, 0>): string => Object.keys(all).sort().join(' ');

describe('forme des messages, connue du serveur de jeu en ligne', () => {
  it('ne change pas sans changer de protocole', () => {
    const shape = {
      protocol: PROTOCOL,
      client: keys<ClientMessage['t']>({ hello: 0, lobby: 0, start: 0, loaded: 0, cmd: 0, hash: 0, snapshot: 0, chat: 0, skipWait: 0, backToLobby: 0, pong: 0, leave: 0 }),
      server: keys<ServerMessage['t']>({
        welcome: 0, reject: 0, lobby: 0, start: 0, go: 0, waiting: 0, frame: 0, pause: 0, resume: 0, needSnapshot: 0, resync: 0, host: 0, chat: 0, latency: 0, ping: 0, closed: 0,
      }),
      commands: keys<PlayerCommand['k']>({
        train: 0, cancel: 0, evolve: 0, research: 0, cancelResearch: 0, upgradeRole: 0, buildTurret: 0, upgradeTurret: 0, sellTurret: 0, upgradeWall: 0, upgradeTrap: 0,
        upgradeMine: 0, power: 0, giveGold: 0, ping: 0, emote: 0, surrender: 0,
      }),
      words: Object.keys(WORDS).sort().join(' '),
      lobby: Object.keys(createLobby('x', { name: '', title: '', color: 0 })).sort().join(' '),
      slot: Object.keys(createLobby('x', { name: '', title: '', color: 0 }).slots[0]!).sort().join(' '),
      numbers: [TICK_RATE, HASH_EVERY, QUEUE_MAX, MAX_SOCKETS, PLAYER_COLORS.length, CODE_LENGTH],
    };
    expect(shape).toMatchInlineSnapshot(`
      {
        "client": "backToLobby chat cmd hash hello leave loaded lobby pong skipWait snapshot start",
        "commands": "buildTurret cancel cancelResearch emote evolve giveGold ping power research sellTurret surrender train upgradeMine upgradeRole upgradeTrap upgradeTurret upgradeWall",
        "lobby": "hostId map maxAge missionId mode mutators name pace slots startAge teamSize",
        "numbers": [
          20,
          40,
          8,
          4,
          12,
          5,
        ],
        "protocol": 2,
        "server": "chat closed frame go host latency lobby needSnapshot pause ping reject resume resync start waiting welcome",
        "slot": "clientId color difficulty id kind name personality race ready title",
        "words": "baseRoles difficulties maps modes mutators paces personalities pings races roles techs turrets",
      }
    `);
  });

  it('les mots de ce jeu tiennent dans une demande', () => {
    expect(JSON.stringify(WORDS).length).toBeLessThan(6000);
    expect(readMessage({ t: 'cmd', cmd: { k: 'research', tech: WORDS.techs[0] } })).not.toBeNull();
  });
});
