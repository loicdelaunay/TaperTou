import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { lobby, profile, settings } from '../../src/app/store';
import { MENUS } from '../../src/i18n/menus';
import { lobbyBlocker, lobbyToConfig } from '../../src/net/lobby';
import { MISSIONS, createMatch } from '../../src/sim/index';
import { actions } from '../../src/ui/menus/actions';
import { ME, actLocal, enterSalon, openLobby, prepareMission, seatOf, startLocal, startMission, watch } from '../../src/ui/menus/local';
import { across, beside, canMove, move, raceOf, row, salon } from '../../src/ui/menus/salon';
import { clock, trn } from '../../src/ui/menus/text';
import { newer } from '../../src/ui/menus/versions';

const kinds = (): string => lobby.value!.slots.map((s) => s.kind[0]).join('');

describe('salon sur ce PC', () => {
  beforeEach(() => {
    profile.value = { ...profile.value, name: 'Zoé', color: 2, title: 'critic' };
    openLobby('skirmish');
    actLocal({ k: 'options', options: { teamSize: 1 } });
    if (seatOf(lobby.value!, ME) < 0) watch(false);
    if (seatOf(lobby.value!, ME) !== 0) actLocal({ k: 'swap', a: seatOf(lobby.value!, ME), b: 0 });
  });

  it('propose tout de suite une partie jouable', () => {
    expect(lobbyBlocker(lobby.value!)).toBeNull();
    expect(lobby.value!.slots[0]).toMatchObject({ clientId: ME, name: 'Zoé', title: 'critic', color: 2 });
    expect(lobby.value!.slots[3]!.kind).toBe('ai');
  });
  it('remplit les nouvelles places avec des IA quand les équipes grandissent', () => {
    actLocal({ k: 'options', options: { teamSize: 3 } });
    expect(kinds()).toBe('haaaaa');
    expect(new Set(lobby.value!.slots.map((s) => s.color)).size).toBe(6);
  });
  it('ne donne jamais deux fois le même nom d’IA, même après des changements de couleur', () => {
    actLocal({ k: 'options', options: { teamSize: 3 } });
    for (let color = 0; color < 12; color++) {
      for (const slot of [1, 2, 3, 4, 5]) {
        actLocal({ k: 'ai', slot, color: (color + slot * 5) % 12 });
        actLocal({ k: 'slotKind', slot, kind: 'closed' });
        actLocal({ k: 'slotKind', slot, kind: 'ai' });
      }
      expect(new Set(lobby.value!.slots.map((s) => s.name)).size, lobby.value!.slots.map((s) => s.name).join()).toBe(6);
    }
  });
  it('garde le joueur à l’écran quand les équipes rétrécissent', () => {
    actLocal({ k: 'options', options: { teamSize: 3 } });
    actLocal({ k: 'swap', a: 0, b: 5 });
    actLocal({ k: 'options', options: { teamSize: 1 } });
    expect(seatOf(lobby.value!, ME)).toBe(3);
  });
  it('laisse regarder une partie entre IA, puis reprendre sa place', () => {
    actLocal({ k: 'race', race: 'machines' });
    watch(true);
    expect(seatOf(lobby.value!, ME)).toBe(-1);
    expect(lobby.value!.slots[0]).toMatchObject({ kind: 'ai', race: 'machines' });
    let me = 9;
    actions.startMatch = (_, who) => void (me = who);
    startLocal();
    expect(me).toBe(-1);
    watch(false);
    expect(seatOf(lobby.value!, ME)).toBe(0);
    startLocal();
    expect(me).toBe(0);
  });
  it('retrouve ses réglages en revenant', () => {
    actLocal({ k: 'options', options: { map: 'tundra', pace: 'epic' } });
    openLobby('survival');
    expect(lobby.value!.mode).toBe('survival');
    openLobby('skirmish');
    expect(lobby.value).toMatchObject({ mode: 'skirmish', map: 'tundra', pace: 'epic' });
  });
  it('ouvre bien une escarmouche après une mission : le salon de la mission ne reste pas', () => {
    actions.startMatch = () => {};
    startMission('humans_1');
    expect(lobby.value!.mode).toBe('campaign');
    enterSalon('skirmish');
    expect(lobby.value).toMatchObject({ mode: 'skirmish', missionId: null });
    prepareMission('humans_2');
    enterSalon('mission');
    expect(lobby.value).toMatchObject({ mode: 'campaign', missionId: 'humans_2' });
  });
  it('suit le nom, le titre et la couleur changés dans le profil entre deux visites', () => {
    actLocal({ k: 'options', options: { map: 'jungle' } });
    profile.value = { ...profile.value, name: 'Léa', title: 'social', color: 7 };
    enterSalon('skirmish');
    expect(lobby.value!.slots[0]).toMatchObject({ clientId: ME, name: 'Léa', title: 'social', color: 7 });
    expect(lobby.value!.map).toBe('jungle');
  });
  it('reprend la couleur choisie dans le profil, même si une IA la portait', () => {
    actLocal({ k: 'options', options: { teamSize: 3 } });
    const worn = lobby.value!.slots[4]!.color;
    profile.value = { ...profile.value, color: worn };
    openLobby('skirmish');
    expect(lobby.value!.slots[0]!.color).toBe(worn);
    expect(new Set(lobby.value!.slots.map((s) => s.color)).size).toBe(6);
  });
  it('survie : trois places à gauche, seul au départ', () => {
    openLobby('survival');
    const s = salon()!;
    expect(row(s.l, true)).toEqual([]);
    expect(row(s.l, false).map((q) => q.id)).toEqual([2, 1, 0]);
    expect(lobbyToConfig(s.l, 1).config.players).toHaveLength(1);
  });
  it('lance chaque mission de la campagne avec une configuration que la simulation accepte', () => {
    for (const m of MISSIONS) {
      let players = 0;
      actions.startMatch = (config, me) => {
        expect(config).toMatchObject({ mode: 'campaign', missionId: m.id });
        expect(me).toBe(0);
        players = createMatch(config).players.length;
      };
      startMission(m.id);
      expect(players, m.id).toBeGreaterThan(1);
    }
  });
});

describe('placement des bases', () => {
  beforeEach(() => {
    openLobby('skirmish');
    actLocal({ k: 'options', options: { teamSize: 3 } });
  });
  it('range les bases comme sur le terrain, celle de devant près du centre', () => {
    const { l } = salon()!;
    expect([...row(l, false), ...row(l, true)].map((s) => s.id)).toEqual([2, 1, 0, 3, 4, 5]);
  });
  it('sait qui est à côté et en face', () => {
    expect([beside(0, -1), beside(0, 1), beside(2, 1), beside(3, -1), beside(5, -1)]).toEqual([-1, 1, -1, -1, 4]);
    expect([across(0), across(2), across(4)]).toEqual([3, 5, 1]);
  });
  it('échange deux places pour l’hôte, et rien hors du terrain', () => {
    const s = salon()!;
    const [a, b] = [s.l.slots[0]!.name, s.l.slots[4]!.name];
    move(s, 0, 4);
    expect([lobby.value!.slots[4]!.name, lobby.value!.slots[0]!.name]).toEqual([a, b]);
    actLocal({ k: 'options', options: { teamSize: 1 } });
    expect(canMove(salon()!, 3, 1)).toBe(false);
  });
  it('ne laisse un invité déplacer que lui-même, vers une place libre', () => {
    const { l } = salon()!;
    const slots = structuredClone(l.slots);
    Object.assign(slots[0]!, { kind: 'human', clientId: 'autre' });
    Object.assign(slots[1]!, { kind: 'human', clientId: 'ami' });
    Object.assign(slots[4]!, { kind: 'ai', clientId: null });
    Object.assign(slots[2]!, { kind: 'closed' });
    const guest = { ...salon()!, l: { ...l, slots }, me: 'ami', host: false };
    expect(canMove(guest, 1, 4)).toBe(true);
    expect(canMove(guest, 1, 0)).toBe(false);
    expect(canMove(guest, 1, 2)).toBe(false);
    expect(canMove(guest, 3, 4)).toBe(false);
  });
});

describe('peuple affiché', () => {
  it('est celui de l’histoire pour la base de devant en campagne, et le choix de chacun sinon', () => {
    openLobby('campaign', 'machines_2');
    actLocal({ k: 'race', race: 'undead' });
    actLocal({ k: 'slotKind', slot: 1, kind: 'ai' });
    actLocal({ k: 'ai', slot: 1, race: 'reptiles' });
    const { l } = salon()!;
    expect([raceOf(l, l.slots[0]!), raceOf(l, l.slots[1]!)]).toEqual(['machines', 'reptiles']);
    const { players } = createMatch(lobbyToConfig(l, 3).config);
    expect(players.filter((p) => p.team === 0).map((p) => p.race)).toEqual(['machines', 'reptiles']);
    openLobby('skirmish');
    actLocal({ k: 'race', race: 'undead' });
    const s = salon()!.l;
    expect(raceOf(s, s.slots.find((q) => q.clientId === ME)!)).toBe('undead');
  });
});

describe('textes', () => {
  it('existent dans les deux langues, avec les mêmes paramètres et sans espace qui traîne', () => {
    for (const [key, { fr, en }] of Object.entries(MENUS)) {
      const params = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
      expect(params(en), key).toEqual(params(fr));
      for (const s of [fr, en]) {
        expect(s, key).toBe(s.trim());
        expect(s.length, key).toBeGreaterThan(0);
        expect(s, key).not.toMatch(/ {2}|TODO/);
      }
    }
  });
  it('n’annonce pas au générique une licence que le projet n’a pas', () => {
    const { license } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { license: string };
    if (license === 'UNLICENSED') for (const text of Object.values(MENUS['credits.game'])) expect(text).not.toMatch(/licen[cs]e/i);
  });
  it('accorde au pluriel', () => {
    settings.value = { ...settings.value, lang: 'fr' };
    expect(trn('lan.players', 1, { max: 6 })).toBe('1 joueur sur 6');
    expect(trn('lan.players', 3, { max: 6 })).toBe('3 joueurs sur 6');
    settings.value = { ...settings.value, lang: 'en' };
    expect(trn('lan.players', 0, { max: 6 })).toBe('0 players of 6');
    settings.value = { ...settings.value, lang: 'fr' };
  });
  it('écrit les durées', () => {
    expect(clock(872)).toBe('14\u00a0min\u00a032');
    expect(clock(65)).toBe('1\u00a0min\u00a005');
    expect(clock(9)).toBe('9\u00a0s');
  });
});

describe('versions', () => {
  it('compare les numéros, pas les textes', () => {
    expect(newer('0.10.0', '0.9.2')).toBe(true);
    expect(newer('0.9.2', '0.10.0')).toBe(false);
    expect(newer('1.0.0', '1.0.0')).toBe(false);
  });
});
