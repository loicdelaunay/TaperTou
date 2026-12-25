import {
  AGES, check, DAMAGE_TABLE, evolveInfo, getUnit, mineMax, RACES, shopUnit, unitCost,
  type PlayerCommand, type PlayerState, type ShopRole, type SimState, type TurretType, type Unit,
} from '../../src/sim/index';

/**
 * Joueurs scriptés : ils passent par les mêmes commandes qu'un humain, au rythme de ses clics, avec ses habitudes et ses
 * oublis. Ils servent à étalonner les niveaux d'IA, la survie et la campagne.
 */
export type BotName = 'enfant' | 'débutant' | 'moyen' | 'bon';
type Dice = () => number;

export interface Bot {
  /** Ticks entre deux clics. */
  every: number;
  play: (s: SimState, p: PlayerState, roll: Dice) => PlayerCommand | null;
}

const can = (s: SimState, p: PlayerState, cmd: PlayerCommand): boolean => check(s, p, cmd) === null;
const pick = <T>(list: readonly T[], roll: Dice): T | undefined => list[Math.floor(roll() * list.length)];
const foesOf = (s: SimState, p: PlayerState): Unit[] => s.units.filter((u) => u.team !== p.team && u.hp > 0 && u.act !== 'spawn');
/** Prix d'un fantassin de l'âge. */
const one = (p: PlayerState): number => 50 * AGES[p.age]!.costMul;

/** Achète le premier rôle possible d'une liste. */
const train = (s: SimState, p: PlayerState, roles: readonly ShopRole[]): PlayerCommand | null => {
  for (const role of roles) if (can(s, p, { k: 'train', role })) return { k: 'train', role };
  return null;
};
/** Lance un pouvoir prêt sur le plus gros paquet d'ennemis, s'il réunit au moins `group` troupes ; `miss` = erreur de visée en px. */
function strike(s: SimState, p: PlayerState, group: number, miss: number, roll: Dice): PlayerCommand | null {
  const xs = foesOf(s, p).map((u) => u.x);
  let best = { n: 0, x: 0 };
  for (const x of xs) {
    const near = xs.filter((q) => Math.abs(q - x) < 170);
    if (near.length > best.n) best = { n: near.length, x: near.reduce((a, b) => a + b, 0) / near.length };
  }
  if (best.n < group) return null;
  for (const slot of [2, 1, 0] as const) {
    const cmd: PlayerCommand = { k: 'power', slot, x: best.x + (roll() - 0.5) * 2 * miss };
    if (can(s, p, cmd)) return cmd;
  }
  return null;
}
/** Construit une tourelle sur un socle libre, sinon met à jour la plus vieille. */
function fortify(s: SimState, p: PlayerState, types: readonly TurretType[], roll: Dice): PlayerCommand | null {
  const socket = p.base.sockets.findIndex((t) => !t);
  if (socket >= 0) {
    const cmd: PlayerCommand = { k: 'buildTurret', socket, turret: pick(types, roll)! };
    return can(s, p, cmd) ? cmd : null;
  }
  for (let i = 0; i < p.base.sockets.length; i++) if (can(s, p, { k: 'upgradeTurret', socket: i })) return { k: 'upgradeTurret', socket: i };
  return null;
}
function research(s: SimState, p: PlayerState, order: readonly string[]): PlayerCommand | null {
  for (const id of order) if (can(s, p, { k: 'research', tech: id })) return { k: 'research', tech: id };
  return null;
}
const dig = (s: SimState, p: PlayerState): PlayerCommand | null => (can(s, p, { k: 'upgradeMine' }) ? { k: 'upgradeMine' } : null);
/** L'expérience est là et rien n'interdit l'âge suivant (certaines missions, si) : il ne manque que l'or. */
export const nearlyAged = (s: SimState, p: PlayerState): boolean => {
  const e = evolveInfo(p);
  return e !== null && e.next <= s.config.maxAge && !p.evolving && p.xp >= e.xp;
};

/** Troupes qui répondent le mieux à ce qu'on voit en face, comme un joueur qui lit les fiches. */
function answers(s: SimState, p: PlayerState): ShopRole[] {
  const foes = foesOf(s, p).map((u) => getUnit(u.def));
  const pop = foes.reduce((n, d) => n + d.pop, 0) || 1;
  const share = (ok: (d: (typeof foes)[number]) => boolean): number => foes.filter(ok).reduce((n, d) => n + d.pop, 0) / pop;
  const score = (role: ShopRole): number => {
    const d = shopUnit(p, role);
    let n = foes.reduce((sum, f) => sum + DAMAGE_TABLE[d.weapon.type][f.armorType] * f.pop, 0) / pop || 1;
    if (role === 'fast') n += share((f) => f.role === 'ranged' || f.role === 'special') - 0.35;
    if (role === 'heavy') n += 0.6 * share((f) => f.role === 'melee' || f.role === 'fast') - 0.2;
    if (role === 'ranged') n += 0.7 * share((f) => f.role === 'heavy' || f.role === 'giant') - 0.1;
    return n;
  };
  return (['melee', 'ranged', 'heavy', 'fast', 'special'] as const).toSorted((a, b) => score(b) - score(a));
}

const PLANS = ['war_1', 'economy_1', '$_1', 'war_2A', 'economy_2B', '$_2A', 'war_3', '$_3', 'economy_3', 'war_4A', '$_4B', 'war_5', '$_5', 'economy_4A', 'war_6B', '$_6B', 'economy_5', 'defense_1', 'defense_2A', 'defense_3'];
const plan = (p: PlayerState): string[] => PLANS.map((id) => id.replace('$', RACES[p.race].id));

export const BOTS: Record<BotName, Bot> = {
  // Une troupe au hasard toutes les trois secondes, la plus grosse quand il peut ; il évolue quand il remarque que ça brille.
  enfant: {
    every: 60,
    play: (s, p, roll) => {
      if (can(s, p, { k: 'evolve' }) && roll() < 0.4) return { k: 'evolve' };
      if (roll() < 0.1) return dig(s, p);
      if (roll() < 0.05) return fortify(s, p, ['gunner', 'mortar'], roll);
      if (roll() < 0.15) return strike(s, p, 2, 160, roll);
      if (roll() < 0.12) return train(s, p, ['giant', 'champion']);
      return train(s, p, [pick(['melee', 'ranged', 'heavy', 'fast', 'special'] as const, roll)!]);
    },
  },
  // Mines un peu, troupes variées, évolue dès que possible, oublie la moitié du reste.
  débutant: {
    every: 32,
    play: (s, p, roll) => {
      if (can(s, p, { k: 'evolve' })) return { k: 'evolve' };
      if (nearlyAged(s, p) && roll() < 0.7) return null;
      if (roll() < 0.18) return dig(s, p);
      if (roll() < 0.05) return fortify(s, p, ['gunner', 'mortar'], roll);
      if (roll() < 0.05) return research(s, p, plan(p));
      if (roll() < 0.3) {
        const cmd = strike(s, p, 3, 90, roll);
        if (cmd) return cmd;
      }
      return train(s, p, [pick(['melee', 'melee', 'ranged', 'ranged', 'heavy', 'fast', 'special', 'champion'] as const, roll)!]);
    },
  },
  // Mines tôt, armée équilibrée, pouvoirs sur les groupes, un peu de tout le reste.
  moyen: {
    every: 20,
    play: (s, p, roll) => {
      if (can(s, p, { k: 'evolve' })) return { k: 'evolve' };
      const pressed = foesOf(s, p).filter((u) => Math.abs(u.x - p.base.gate) < 700).length >= 3;
      const cmd = roll() < 0.6 ? strike(s, p, pressed ? 3 : 4, 50, roll) : null;
      if (cmd) return cmd;
      if (nearlyAged(s, p) && !pressed) return null;
      if (!pressed && p.mine < mineMax(p) && roll() < 0.35) return dig(s, p);
      if (roll() < 0.08) return fortify(s, p, ['gunner', 'mortar', 'breaker'], roll);
      if (roll() < 0.1) return research(s, p, plan(p));
      if (p.champion.status === 'ready' && !pressed && p.gold > one(p) * 5 && roll() < 0.6) return train(s, p, ['champion']);
      return train(s, p, [pick(['melee', 'melee', 'melee', 'ranged', 'ranged', 'heavy', 'fast', 'special'] as const, roll)!]);
    },
  },
  // Lit les fiches, contre ce qu'il voit, ne laisse rien dormir.
  bon: {
    every: 12,
    play: (s, p, roll) => {
      if (can(s, p, { k: 'evolve' })) return { k: 'evolve' };
      const pressed = foesOf(s, p).filter((u) => Math.abs(u.x - p.base.gate) < 800).length >= 4;
      const cmd = strike(s, p, pressed ? 4 : 5, 25, roll);
      if (cmd) return cmd;
      if (nearlyAged(s, p) && !pressed) return null;
      const army = s.units.filter((u) => u.owner === p.id).length;
      if (!pressed && p.mine < mineMax(p) && army >= 2 && roll() < 0.5) return dig(s, p);
      if (roll() < 0.08) return fortify(s, p, ['gunner', 'mortar', 'breaker'], roll);
      if (roll() < 0.12) return research(s, p, plan(p));
      if (roll() < 0.04) {
        const role = pick(['melee', 'ranged'] as const, roll)!;
        if (can(s, p, { k: 'upgradeRole', role })) return { k: 'upgradeRole', role };
      }
      if (p.champion.status === 'ready' && !pressed && army >= 5) return p.gold > unitCost(p, 'champion') ? train(s, p, ['champion']) : roll() < 0.5 ? null : train(s, p, ['melee']);
      const best = answers(s, p);
      // Toujours une ligne de front, puis les deux meilleures réponses.
      return train(s, p, [pick(['melee', 'melee', 'ranged', best[0]!, best[0]!, best[1]!] as const, roll)!]);
    },
  },
};
export const BOT_NAMES = Object.keys(BOTS) as BotName[];

/** Hasard d'un joueur scripté, à part de celui de la partie. */
export function botDice(seed: number): Dice {
  let x = (Math.imul(seed + 7, 2654435761) >>> 0) || 1;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return (x >>> 8) / 16777216;
  };
}
