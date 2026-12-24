/** Outils communs aux essais de l'interface de bataille : une petite partie et des doublures muettes. */
import type { GameSession, SessionNotice } from '../../src/app/contracts';
import type { AudioEngine, UiSound } from '../../src/audio/contracts';
import type { BattleRenderer } from '../../src/render/contracts';
import { createMatch, type ArmorType, type MatchConfig, type RaceId, type SimEvent, type SimState } from '../../src/sim/index';
import { HudModel } from '../../src/ui/hud/model';

export * from '../../src/sim/index';
export const ARMOR_TYPES_FOR_TEST: readonly ArmorType[] = ['flesh', 'leather', 'mail', 'plate', 'shield', 'structure'];

export function duel(over: Partial<MatchConfig> = {}, races: readonly [RaceId, RaceId] = ['humans', 'undead'], size = 1): MatchConfig {
  return {
    mode: 'skirmish', seed: 3, pace: 'normal', map: 'canyon', mutators: [], startAge: 0, maxAge: 5, missionId: null,
    players: Array.from({ length: size * 2 }, (_, i) => ({
      name: `J${i}`, title: '', team: i < size ? 0 : 1, slot: i % size, race: races[i < size ? 0 : 1], color: i, controller: { kind: 'human' },
    })),
    ...over,
  };
}

/** Interface sans écran : on lui envoie des événements et on regarde ce qu'elle en retient. */
export function headless(state: SimState = createMatch(duel()), me = 0): {
  hud: HudModel; state: SimState; sounds: UiSound[]; camera: { x: number; span: number }; emit(...events: SimEvent[]): void; notice(n: SessionNotice): void; sent: unknown[];
} {
  const ticks: ((s: SimState, e: readonly SimEvent[]) => void)[] = [];
  const notices: ((n: SessionNotice) => void)[] = [];
  const sent: unknown[] = [];
  const session = {
    kind: 'local', config: state.config, me, state, alpha: 0, paused: false, speed: 1,
    onTick: (cb: (typeof ticks)[number]) => (ticks.push(cb), () => {}), onNotice: (cb: (typeof notices)[number]) => (notices.push(cb), () => {}),
    send: (c: unknown) => sent.push(c), setPaused(p: boolean) { (session as { paused: boolean }).paused = p; },
    update() {}, chat() {}, setSpeed() {}, skipWait() {}, leave() {},
  } as unknown as GameSession;
  const camera = { x: state.players[Math.max(0, me)]!.base.gate, zoom: 1, span: 1900, moveTo(x: number) { camera.x = x; }, pan() {}, zoomBy() {} };
  const view = { camera, setAim() {}, units: { portrait: () => Promise.resolve('') } } as unknown as BattleRenderer;
  const sounds: UiSound[] = [];
  const audio = { ui: (id: UiSound) => sounds.push(id) } as unknown as AudioEngine;
  const hud = new HudModel(session, view, audio, () => {}, undefined);
  session.onTick((s, e) => (hud as unknown as { onTick(s: SimState, e: readonly SimEvent[]): void }).onTick(s, e));
  session.onNotice((n) => (hud as unknown as { onNotice(n: SessionNotice): void }).onNotice(n));
  return { hud, state, sounds, camera, sent, emit: (...events) => ticks.forEach((f) => f(state, events)), notice: (n) => notices.forEach((f) => f(n)) };
}
