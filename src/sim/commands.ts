import type { CommandEnvelope, Controller, PlayerCommand, PlayerState } from './types';
import type { Ctx } from './ctx';
import { TICK_RATE, WALL_LEVELS, WALL_TIME, sec } from './constants';
import { DIFFICULTIES, PERSONALITIES } from './data/misc';
import { TECH_BY_ID } from './data/techs';
import { baseDown } from './fight';
import { castPower } from './powers';
import {
  check, evolveInfo, isIndex, isKey, mineCost, roleUpgradeCost, shopUnit, techCost, techTicks, trainTicks, trapCost, turretCost,
  turretRefund, turretUpgradeCost, unitCost, wallCost, wallHpAt,
} from './queries';
import { refreshPlayer } from './state';

export function applyCommands(c: Ctx, list: readonly CommandEnvelope[]): void {
  const { players } = c.s;
  for (const e of list) {
    const cmd = e?.cmd;
    if (cmd?.k === 'setController') {
      // Seul l'hôte (player -1) peut changer qui contrôle un joueur.
      if (e.player === -1 && isIndex(cmd.target, players.length)) setController(c, players[cmd.target]!, cmd.controller);
    } else if (isIndex(e?.player, players.length)) execute(c, players[e.player]!, cmd);
  }
}

function setController(c: Ctx, p: PlayerState, to: Controller): void {
  if (to?.kind === 'ai') {
    if (!isKey(DIFFICULTIES, to.difficulty) || !isKey(PERSONALITIES, to.personality)) return;
    p.controller = { kind: 'ai', difficulty: to.difficulty, personality: to.personality };
  } else if (to?.kind === 'human' || to?.kind === 'horde') p.controller = { kind: to.kind };
  else return;
  p.ai = null;
  refreshPlayer(c.s, p);
  c.ev.push({ k: 'controller', player: p.id, controller: p.controller });
}

function pay(p: PlayerState, amount: number): void {
  p.gold -= amount;
  p.stats.goldSpent += amount;
}

/** Exécute une commande après vérification. Renvoie true si elle a été acceptée. */
export function execute(c: Ctx, p: PlayerState, cmd: PlayerCommand): boolean {
  const s = c.s;
  const no = check(s, p, cmd);
  if (no) {
    c.ev.push({ k: 'deny', player: p.id, reason: no });
    return false;
  }
  switch (cmd.k) {
    case 'train': {
      const cost = unitCost(p, cmd.role);
      const total = trainTicks(p, cmd.role);
      pay(p, cost);
      p.queue.push({ role: cmd.role, def: shopUnit(p, cmd.role).id, paid: cost, t: total, total });
      if (cmd.role === 'champion') p.champion.status = 'queued';
      break;
    }
    case 'cancel': {
      const q = p.queue.splice(cmd.index, 1)[0]!;
      p.gold += q.paid;
      p.stats.goldSpent -= q.paid;
      if (q.role === 'champion') p.champion.status = 'ready';
      break;
    }
    case 'evolve': {
      const e = evolveInfo(p)!;
      pay(p, e.gold);
      p.xp -= e.xp;
      p.evolving = { t: e.ticks, total: e.ticks };
      c.ev.push({ k: 'evolveStart', player: p.id });
      break;
    }
    case 'research': {
      const t = TECH_BY_ID[cmd.tech]!;
      const cost = techCost(p, t);
      const total = techTicks(p, t);
      pay(p, cost);
      p.research = { tech: t.id, t: total, total, paid: cost };
      c.ev.push({ k: 'research', player: p.id, tech: t.id, done: false });
      break;
    }
    case 'cancelResearch':
      p.gold += p.research!.paid;
      p.stats.goldSpent -= p.research!.paid;
      p.research = null;
      break;
    case 'upgradeRole':
      pay(p, roleUpgradeCost(p, cmd.role));
      p.roleLevel[cmd.role]++;
      refreshPlayer(s, p);
      c.ev.push({ k: 'build', player: p.id, what: 'role', socket: -1, level: p.roleLevel[cmd.role] });
      break;
    case 'buildTurret': {
      const cost = turretCost(p, cmd.turret);
      pay(p, cost);
      p.base.sockets[cmd.socket] = { type: cmd.turret, age: p.age, cd: TICK_RATE, tid: -1, aim: 0, spent: cost };
      c.ev.push({ k: 'build', player: p.id, what: 'turret', socket: cmd.socket, level: p.age });
      break;
    }
    case 'upgradeTurret': {
      const cost = turretUpgradeCost(p, cmd.socket);
      const t = p.base.sockets[cmd.socket]!;
      pay(p, cost);
      t.age = p.age;
      t.spent += cost;
      t.cd = TICK_RATE;
      c.ev.push({ k: 'build', player: p.id, what: 'turret', socket: cmd.socket, level: p.age });
      break;
    }
    case 'sellTurret': {
      const back = turretRefund(p, cmd.socket);
      p.gold += back;
      p.base.sockets[cmd.socket] = null;
      c.ev.push({ k: 'gold', player: p.id, amount: back, x: p.base.x, y: 65, why: 'sell' });
      c.ev.push({ k: 'build', player: p.id, what: 'sell', socket: cmd.socket, level: 0 });
      break;
    }
    case 'upgradeWall': {
      const w = p.base.wall;
      pay(p, wallCost(p));
      w.level = Math.min(WALL_LEVELS, w.level + 1);
      w.maxHp = wallHpAt(p, w.level);
      // Les premières pierres arrêtent déjà le passage, le reste monte en quelques secondes.
      w.hp = Math.max(w.hp, w.maxHp * 0.1);
      w.work = sec(WALL_TIME);
      c.ev.push({ k: 'build', player: p.id, what: 'wall', socket: -1, level: w.level });
      break;
    }
    case 'upgradeTrap':
      pay(p, trapCost(p));
      p.base.trap.level++;
      p.base.trap.cd = 0;
      c.ev.push({ k: 'build', player: p.id, what: 'trap', socket: -1, level: p.base.trap.level });
      break;
    case 'upgradeMine':
      pay(p, mineCost(p));
      p.mine++;
      c.ev.push({ k: 'build', player: p.id, what: 'mine', socket: -1, level: p.mine });
      break;
    case 'power':
      castPower(c, p, cmd.slot, Math.min(s.width - 60, Math.max(60, cmd.x)));
      break;
    case 'giveGold': {
      const q = s.players[cmd.to]!;
      const amount = Math.floor(cmd.amount);
      p.gold -= amount;
      q.gold += amount;
      c.ev.push({ k: 'gold', player: q.id, amount, x: q.base.x, y: 65, why: 'gift' });
      break;
    }
    case 'ping':
      c.ev.push({ k: 'ping', player: p.id, x: Math.min(s.width, Math.max(0, cmd.x)), kind: cmd.kind });
      break;
    case 'emote':
      c.ev.push({ k: 'emote', player: p.id, id: cmd.id });
      break;
    case 'surrender':
      baseDown(c, p, -1);
      break;
  }
  return true;
}
