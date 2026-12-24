import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalSession } from '../../src/app/local-session';
import type { AudioEngine } from '../../src/audio/contracts';
import type { BattleRenderer } from '../../src/render/contracts';
import { getMission, type MatchConfig, type ObjectiveView } from '../../src/sim/index';
import { HudModel } from '../../src/ui/hud/model';
import { progressText } from '../../src/ui/hud/story';
import { createMatch, duel, headless } from './hud-harness';

/* Une vraie mission, une vraie interface, et une horloge qu'on avance à la main. */
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.useFakeTimers({ toFake: ['performance', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

interface Heard { text: string; from: number; to: number }

function open(missionId: string): { hud: HudModel; session: LocalSession; heard: Heard[]; play: (seconds: number, until?: () => boolean) => Promise<void> } {
  const config: MatchConfig = {
    mode: 'campaign', seed: 7, pace: 'normal', map: 'canyon', mutators: [], startAge: 0, maxAge: 5, missionId,
    players: [{ name: 'Moi', title: '', team: 0, slot: 0, race: 'humans', color: 0, controller: { kind: 'human' } }],
  };
  const session = new LocalSession(config, 0);
  const view = { camera: { x: 0, span: 1900, moveTo() {} }, setAim() {}, units: { portrait: () => Promise.resolve('') } } as unknown as BattleRenderer;
  const hud = new HudModel(session, view, { ui() {} } as unknown as AudioEngine, () => {}, undefined);
  hud.mount();
  const heard: Heard[] = [];
  const play = async (seconds: number, until = () => false): Promise<void> => {
    for (let t = 0; t < seconds * 20 && !until(); t++) {
      await vi.advanceTimersByTimeAsync(50);
      session.update(performance.now());
      const s = session.state.winner === null ? hud.speech.value : null; // à la fin, l'interface sort de scène
      const last = heard.at(-1);
      if (last && last.to === 0 && last.text !== s?.text.fr) last.to = performance.now();
      if (s && (!last || last.to > 0) && last?.text !== s.text.fr) heard.push({ text: s.text.fr, from: performance.now(), to: 0 });
    }
  };
  return { hud, session, heard, play };
}

describe('répliques de campagne', () => {
  it('laissent d\'abord passer le titre de la mission', async () => {
    const { hud, heard, play } = open('humans_2');
    let covered = false;
    await play(20, () => (covered ||= hud.show.value?.k === 'mission' && hud.speech.value !== null, false));
    expect(covered).toBe(false);
    expect(heard.slice(0, 3).map((h) => h.text)).toEqual(getMission('humans_2').triggers.find((t) => t.id === 'intro')!.do.flatMap((a) => (a.a === 'say' ? a.lines.map((l) => l.text.fr) : [])));
    for (const h of heard.slice(0, 3)) expect(h.to - h.from, h.text).toBeGreaterThan(2700);
  });

  it('gardent la cadence de l\'histoire : le mot de la fin se lit avant la chute du rideau', async () => {
    const { session, heard, play } = open('undead_3');
    await play(16);
    // Les trois camps d'en face abandonnent coup sur coup : les répliques en cours de route se bousculent.
    for (const player of [1, 2, 3]) {
      session.system({ player, cmd: { k: 'surrender' } });
      await play(0.5);
    }
    await play(60, () => session.state.winner !== null);
    await play(0.1);
    expect(session.state.winner).toBe(0);
    const outro = getMission('undead_3').outro.win.map((l) => l.text.fr);
    expect(heard.slice(-outro.length).map((h) => h.text)).toEqual(outro);
    for (const h of heard.slice(-outro.length)) expect(h.to - h.from, h.text).toBeGreaterThan(2700);
  });

  it('attendent derrière le patron des technologies, qui se referme quand tout est joué', async () => {
    const { hud, session, play } = open('undead_3');
    await play(7);
    const line = hud.speech.value!.text.fr;
    hud.open('tech');
    await play(20);
    expect(hud.speech.value?.text.fr).toBe(line);
    for (const player of [1, 2, 3]) session.system({ player, cmd: { k: 'surrender' } });
    await play(3);
    expect(hud.panel.value).toBeNull();
    expect(hud.speech.value?.text.fr).toBe(getMission('undead_3').outro.win[0]!.text.fr);
  });
});

describe('avancement des objectifs', () => {
  const at = (show: ObjectiveView['show'], progress: number, target: number, final = false): string =>
    progressText({ id: 'x', status: 'active', main: true, text: { fr: '', en: '' }, secondsLeft: null, show, progress, target }, final).replaceAll('\u00a0', ' ');

  it('monte jusqu\'à 100 %, même quand la simulation s\'arrête un peu avant', () => {
    expect(at('percent', 0, 94)).toBe('0 %');
    expect(at('percent', 47, 94)).toBe('50 %');
    expect(at('percent', 94, 94)).toBe('100 %');
    expect(at('percent', 87, 100)).toBe('87 %');
  });
  it('montre le seuil à tenir, pas un pourcentage trompeur', () => {
    expect(at('percent', 60, 60, true)).toBe('60 / 60 %');
    expect(at('percent', 45, 60, true)).toBe('45 / 60 %');
    expect(at('count', 563, 800, true)).toBe('563 / 800');
  });
  it('compte les durées en minutes', () => expect(at('time', 38, 210)).toBe('0:38 / 3:30'));
});

describe('camp du joueur', () => {
  it('ne parle d\'alliés que s\'il en reste un debout', () => {
    expect(headless().hud.allied).toBe(false);
    const { hud, state } = headless(createMatch(duel({}, ['humans', 'undead'], 2)));
    expect(hud.allied).toBe(true);
    state.players[1]!.alive = false;
    expect(hud.allied).toBe(false); // les deux d'en face ne comptent pas
  });
});
