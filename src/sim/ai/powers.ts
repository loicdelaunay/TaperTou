import type { PowerDef, Unit, UnitDef } from '../types';
import { TICK_RATE } from '../constants';
import { defOf, touchable } from '../ctx';
import { AGES } from '../data/ages';
import { POWERS } from '../data/powers';
import { dirOf } from '../layout';
import { powerReady } from '../queries';
import { rand } from '../rng';
import { act, forgets, type Mind, timeLeft } from './mind';
import { profileOf } from './value';

/** Une cible possible : où elle sera à l'impact, et ce qu'on gagne à la toucher (en fantassins). */
interface Mark {
  x: number;
  v: number;
}
interface Aim {
  x: number;
  score: number;
}

/** Fenêtre de largeur `span` qui ramasse le plus de valeur. */
function bestWindow(marks: Mark[], span: number): Aim | null {
  marks.sort((a, b) => a.x - b.x);
  let best: Aim | null = null;
  let sum = 0;
  let from = 0;
  for (let to = 0; to < marks.length; to++) {
    sum += marks[to]!.v;
    while (marks[to]!.x - marks[from]!.x > span) sum -= marks[from++]!.v;
    if (!best || sum > best.score) best = { x: (marks[from]!.x + marks[to]!.x) / 2, score: sum };
  }
  return best;
}

/** Valeur minimale d'une cible, en fantassins : on ne vide pas le ciel sur deux paysans. */
const WORTHY = 4;

/** Utilise les pouvoirs prêts, là où ils comptent. Un seul par réflexion : inutile de tout vider sur le même groupe. */
export function usePowers(m: Mind): void {
  const { p, v, s, talent } = m;
  for (const slot of [2, 1, 0] as const) {
    if (powerReady(p, slot)) {
      delete v[`idle${slot}`];
      continue;
    }
    const since = (v[`idle${slot}`] ??= s.tick);
    // L'exigence baisse avec l'attente : mieux vaut un coup correct maintenant qu'un coup parfait jamais.
    const waited = (s.tick - since) / TICK_RATE - talent.power.nap;
    if (waited < 0) continue;
    const calm = 1.35 - 0.7 * Math.min(1, waited / talent.power.patience);
    const need = WORTHY * talent.power.need * calm * (m.sc.danger > 1 ? 0.65 : 1);
    const def = POWERS[p.race][slot];
    let aim = aimAt(m, def);
    if ((!aim || aim.score < need) && def.kind === 'strike' && m.sc.target && timeLeft(m) <= 0) {
      // Mort subite : les murs fondent. Faute de troupes à viser, le ciel tombe sur la base, juste derrière la porte.
      const { base, team } = m.sc.target;
      aim = { x: base.gate - dirOf(team) * 100, score: need };
    }
    if (!aim || aim.score < need || forgets(m)) continue;
    const x = aim.x + (rand(s) - 0.5) * 2 * talent.power.miss;
    if (act(m, { k: 'power', slot, x: Math.round(x) })) {
      delete v[`idle${slot}`];
      return;
    }
  }
}

/** Position prévue dans `t` secondes. Une unité au combat ne bouge plus ; les autres s'arrêtent au contact. */
function ahead(m: Mind, u: Unit, t: number, line: number): number {
  if (u.act !== 'walk' && u.act !== 'spawn') return u.x;
  const dir = u.team === 0 ? 1 : -1;
  const x = u.x + dir * u.stats.speed * TICK_RATE * t * (u.tk === 0 ? 1 : 0.4) * m.talent.power.lead;
  return dir > 0 ? Math.min(x, Math.max(u.x, line)) : Math.max(x, Math.min(u.x, line));
}

function aimAt(m: Mind, d: PowerDef): Aim | null {
  const { s, p, c, sc } = m;
  const dmgMul = AGES[p.age]!.dmgMul;
  const worth = (u: Unit, def: UnitDef): number => profileOf(def, s.players[u.owner]!.age, sc.meleeOnly).cost / m.gold;

  const foes = (t: number, value: (u: Unit, def: UnitDef) => number): Mark[] => {
    const list: Mark[] = [];
    for (const u of c.sorted) {
      if (u.team === p.team || u.hp <= 0 || (!touchable(u) && u.act !== 'spawn')) continue;
      const def = defOf(u);
      const v = value(u, def) * worth(u, def);
      if (v > 0.02) list.push({ x: ahead(m, u, t, sc.line), v });
    }
    return list;
  };
  /** Part des PV d'une unité emportée par `dmg` dégâts d'âge 0. */
  const bite = (u: Unit, dmg: number): number => Math.min(1, (0.85 * dmg * dmgMul) / (u.hp + u.shield));

  switch (d.kind) {
    case 'strike': {
      const aim = bestWindow(foes(d.delay + 0.9, (u) => bite(u, 190)), d.radius * 1.7);
      // Inutile de bombarder ce qu'un allié est déjà en train de bombarder.
      if (aim && s.scheduled.some((e) => e.team === p.team && e.k === 'strike' && Math.abs(e.x - aim.x) < d.radius)) aim.score *= 0.3;
      return aim;
    }
    case 'swamp':
      return bestWindow(foes(d.delay + 1, (u, def) => 0.15 + (def.tags.includes('mech') ? 0 : bite(u, def.tags.includes('undead') ? 30 : 60))), d.radius * 1.7);
    case 'stampede':
      return bestWindow(foes(d.delay + 1, (u) => bite(u, 90)), d.radius * 1.9);
    case 'emp': {
      const marks = foes(d.delay, (_u, def) => (def.tags.includes('mech') ? 0.8 : 0.32) * (def.role === 'giant' ? 0.3 : def.role === 'champion' ? 0.45 : 1));
      // Nos propres machines au combat accélèrent : autant les prendre dans la zone.
      if (marks.length > 0) for (const u of c.sorted) if (u.team === p.team && u.tk === 1 && defOf(u).tags.includes('mech')) marks.push({ x: u.x, v: 0.25 });
      return bestWindow(marks, d.radius * 1.8);
    }
    case 'reap': {
      const ripe = (u: Unit, def: UnitDef): boolean => u.hp / u.maxHp < 0.35 && def.role !== 'giant' && def.role !== 'champion';
      return bestWindow(foes(d.delay, (u, def) => (ripe(u, def) ? 1 : 0.8 * bite(u, 46))), d.radius * 1.8);
    }
    case 'supply': {
      const marks: Mark[] = [];
      let fight = false;
      for (const u of c.sorted) {
        if (u.team !== p.team || u.hp <= 0) continue;
        const busy = u.tk === 1;
        fight ||= busy;
        marks.push({ x: u.x, v: (Math.min(0.35, 1 - u.hp / u.maxHp) * 1.7 + (busy ? 0.12 : 0)) * worth(u, defOf(u)) });
      }
      return fight ? bestWindow(marks, d.radius * 1.8) : null;
    }
    case 'raise': {
      const aim = bestWindow(s.corpses.map((q) => ({ x: q.x, v: 0.85 })), d.radius * 1.9);
      // Des renforts sans personne à taper disparaissent pour rien.
      if (!aim || !c.sorted.some((u) => u.team !== p.team && Math.abs(u.x - aim.x) < 700)) return null;
      return { x: aim.x, score: Math.min(8, aim.score) };
    }
    case 'drop':
      // Dans le dos : sur les tireurs quand il y en a, sinon au contact.
      return bestWindow(foes(d.delay, (u, def) => (u.tk === 1 || sc.danger > 0.8 ? (def.role === 'ranged' || def.role === 'special' ? 1.6 : 0.8) : 0.3)), 380);
    case 'colossus':
      return bestWindow(foes(d.delay, (u, def) => Math.max(0.5, bite(u, 95)) * (def.role === 'giant' || def.role === 'champion' ? 0.5 : 1)), 420);
  }
}
