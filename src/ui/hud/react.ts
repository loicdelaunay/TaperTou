import { TECH_BY_ID, TICK_RATE, check, currentWave, getUnit, missionObjectives, type AgeId, type PlayerState, type SimEvent, type SimState } from '../../sim/index';
import { nameOf } from './foes';
import { int, name, say } from './format';
import type { HudModel } from './model';
import { warm } from './pictures';

/** Traduit les événements de la partie en annonces, avis et secousses. Renvoie true s'il faut relire l'état tout de suite. */

/** Alerte « ta base est attaquée » : temps minimal entre deux, en ms ; calme après lequel une attaque est nouvelle ; part de PV qui relance l'alerte. */
const ALERT_EVERY = 15_000;
const QUIET_MS = 20_000;
const WORSE = 0.12;
/** Lever du rideau, en ticks : les garnisons déjà en place prennent leur avant-poste. La carte le montre, inutile de le crier trois fois. */
const OPENING = 12 * TICK_RATE;

export function react(hud: HudModel, s: SimState, events: readonly SimEvent[]): boolean {
  const { me } = hud;
  const mine = s.players[me];
  const who = (id: number): string => nameOf(s.players[id]);
  const friend = (id: number): boolean => s.players[id]?.team === hud.side;
  let wake = false;
  let hurt = 0;
  for (const e of events) {
    switch (e.k) {
      case 'hit':
        // Une base qui s'effrite toute seule n'est pas attaquée : ni alerte, ni secousse à chaque seconde.
        if (e.dstKind >= 2 && e.dst === me && mine && e.by !== 'crumble') hurt += (e.dmg / mine.base.maxHp) * (e.dstKind === 3 ? 1 : 0.4);
        continue;
      case 'death': {
        const { role } = getUnit(e.def);
        if (e.killer < 0 || (role !== 'champion' && role !== 'giant' && e.level < 4)) continue;
        hud.feats.value = [...hud.feats.value.slice(-3), { id: hud.newId(), killer: e.killer, victim: e.owner, def: e.def, stars: e.level, until: hud.now + 7000 }];
        continue;
      }
      case 'spawn': entrance(hud, s, e.unit, e.owner, e.x); continue;
      case 'evolve':
        wake = true;
        if (e.player === me || (me < 0 && e.player === hud.follow.value)) {
          if (e.player === me) hud.mend();
          hud.announce({ k: 'era', player: e.player, age: e.age }, 70, 'era');
        } else {
          hud.note({
            key: `era${e.player}`, tone: friend(e.player) ? 'info' : 'bad', player: e.player, icon: 'xp',
            text: say('hud.note.evolved', { name: who(e.player), age: say(`hud.age.at.${e.age}`) }), go: hud.homeX(e.player),
          });
        }
        break;
      case 'research':
        wake = true;
        if (e.done && e.player === me) {
          const t = TECH_BY_ID[e.tech]!;
          hud.note({ key: 'tech', tone: 'tech', icon: t.icon, text: say('hud.note.techDone', { tech: name(t.name) }), sub: name(t.desc) });
        }
        break;
      case 'outpost':
        wake = true;
        if (e.team === -1 || (e.team !== hud.side && s.tick < OPENING)) break;
        hud.note({
          key: `outpost${e.index}`, tone: e.team === hud.side ? 'good' : 'bad', icon: 'flag', go: e.x,
          text: say(e.team === hud.side ? 'hud.note.outpostWon' : 'hud.note.outpostLost'),
          ...(e.team === hud.side ? { sub: say(hud.player.mods.goldPassive > 0 ? 'hud.note.outpostWonSub' : 'hud.note.outpostGuardSub') } : {}),
        });
        break;
      case 'wallDown':
        wake = true;
        if (e.player === me) hud.note({ key: 'wall', tone: 'bad', icon: 'wall', text: say('hud.note.wallDown'), go: e.x });
        break;
      case 'rally': {
        wake = true;
        const own = e.player === me;
        const sub = own ? 'hud.note.rallyMineSub' : me >= 0 && !friend(e.player) ? 'hud.note.rallyFoeSub' : 'hud.note.rallySub';
        hud.note({
          key: `rally${e.player}`, tone: friend(e.player) ? 'good' : 'bad', player: e.player, icon: 'fist', go: hud.homeX(e.player), ttl: 7000,
          text: own ? say('hud.note.rallyMine') : say('hud.note.rally', { name: who(e.player) }), sub: say(sub),
        });
        break;
      }
      case 'baseDown':
        wake = true;
        hud.announce({ k: 'fallen', player: e.player }, 95, `fallen${e.player}`);
        if (e.player === me) {
          hud.stopAim();
          hud.socket.value = null;
          hud.followSomeone();
        }
        break;
      case 'gold':
        if (e.player !== me) continue;
        if (e.why === 'gift') hud.note({ key: 'gift', tone: 'good', icon: 'coins', text: say(s.campaign ? 'hud.note.bonus' : 'hud.note.gift', { n: int(e.amount) }) });
        else if (e.why === 'wave') hud.note({ key: 'wavePaid', tone: 'good', icon: 'coins', text: say('hud.note.wavePaid', { n: int(e.amount) }) });
        wake = true;
        break;
      case 'build':
        if (e.player === me) wake = true;
        break;
      case 'evolveStart': {
        // Le changement de décor dure quelques secondes : juste assez pour préparer les images du prochain âge.
        const p = s.players[e.player]!;
        if (e.player === me || me < 0) warm(hud.view, p.race, Math.min(5, p.age + 1) as AgeId, hud.color(e.player));
        wake = true;
        break;
      }
      case 'wave': {
        wake = true;
        const w = currentWave(s);
        if (w && !e.boss) hud.announce({ k: 'wave', n: e.n, title: w.theme, line: w.hint }, 50);
        break;
      }
      case 'objective':
        wake = true;
        if (e.status !== 'active') {
          // Une étape remplie quitte aussitôt la liste : c'est ici qu'on lit laquelle.
          const goal = missionObjectives(s).find((o) => o.id === e.id);
          hud.note({
            key: `obj${e.id}`, tone: e.status === 'done' ? 'good' : 'bad', icon: e.status === 'done' ? 'check' : 'cross',
            text: say(e.status === 'done' ? 'hud.note.objectiveDone' : 'hud.note.objectiveFailed'), ...(goal ? { sub: name(goal.text) } : {}), ttl: 4500,
          });
        }
        break;
      case 'dialog':
        // En survie, seul le boss parle : sa pique va sur son affiche.
        if (s.survival) hud.announce({ k: 'star', def: e.portrait, player: s.players.find((p) => p.base.portal)?.id ?? 0, boss: true, line: e.text }, 85, 'boss');
        else hud.hear({ portrait: e.portrait, name: e.name, text: e.text }, s.campaign?.vars.end !== undefined);
        break;
      case 'ping':
        hud.markers.value = [...hud.markers.value.filter((m) => m.player !== e.player), { id: hud.newId(), player: e.player, kind: e.kind, x: e.x, until: hud.now + 5000 }];
        if (e.player !== me && friend(e.player)) {
          hud.note({ key: `ping${e.player}`, tone: 'info', player: e.player, icon: PING_ICON[e.kind], text: say(`hud.ping.said.${e.kind}`, { name: who(e.player) }), go: e.x });
        }
        break;
      case 'emote':
        hud.bubbles.value = [...hud.bubbles.value.filter((b) => b.player !== e.player), { player: e.player, emote: e.id, until: hud.now + 3500 }];
        break;
      case 'controller':
        wake = true;
        if (e.player !== me && e.controller.kind !== 'horde') {
          hud.note({ key: `ctrl${e.player}`, tone: 'info', player: e.player, icon: e.controller.kind === 'ai' ? 'ai' : 'human', text: say(e.controller.kind === 'ai' ? 'hud.note.replaced' : 'hud.note.returned', { name: who(e.player) }) });
        }
        break;
      case 'suddenDeath':
        wake = true;
        hud.announce({ k: 'sudden' }, 90);
        break;
      case 'deny':
        // Refus tardif (deux clics trop rapides, partie en réseau) : la simulation a le dernier mot.
        if (e.player === me) hud.refuse(say(`hud.deny.${e.reason}`));
        break;
      case 'end':
        wake = true;
        hud.stopAim();
        hud.panel.value = null;
        hud.socket.value = null;
        break;
      default:
        continue;
    }
  }
  if (hurt > 0 && mine) underAttack(hud, mine, hurt);
  if (mine?.alive) wake = readyToEvolve(hud, s) || wake;
  return wake;
}

export const PING_ICON = { attack: 'attack', defend: 'defend', gold: 'gold', look: 'spectate' } as const;

/** Entrées de champions et de boss. Une vedette n'a droit à l'affiche que la première fois. */
function entrance(hud: HudModel, s: SimState, id: number, owner: number, x: number): void {
  const u = s.units.find((q) => q.id === id);
  if (!u) return;
  const def = getUnit(u.def);
  const foe = s.players[owner]?.team !== hud.side;
  if (u.boss || def.role === 'champion') {
    if (u.boss && s.survival) return; // déjà annoncé avec la vague
    const star = u.boss ? id : -1 - owner;
    if (hud.memo.seenStars.has(star)) {
      hud.note({ key: `star${owner}`, tone: foe ? 'bad' : 'info', def: def.id, player: owner, text: say('hud.note.starBack', { name: name(def.name) }), go: x });
      return;
    }
    hud.memo.seenStars.add(star);
    hud.announce({ k: 'star', def: def.id, player: owner, boss: !!u.boss, line: def.flavor }, u.boss ? 80 : foe ? 55 : 45, `star${star}`);
  } else if (def.role === 'giant' && foe && hud.me >= 0) {
    hud.note({ key: `giant${owner}`, tone: 'bad', def: def.id, player: owner, text: say('hud.note.giant', { name: name(def.name) }), go: x });
  }
}

/** Un siège dure : on prévient quand il commence, puis seulement s'il tourne mal. */
function underAttack(hud: HudModel, { base }: PlayerState, share: number): void {
  const { memo } = hud;
  const { gate } = base;
  hud.jolt(share);
  const health = base.hp / base.maxHp;
  if (hud.sees(gate)) {
    memo.alertHp = health;
    return;
  }
  const news = hud.now - memo.hitAt > QUIET_MS || health < memo.alertHp - WORSE;
  // Une base réparée par un changement d'âge repart de plus haut.
  memo.alertHp = Math.max(memo.alertHp, health);
  memo.hitAt = hud.now;
  if (!news || hud.now - memo.alertAt < ALERT_EVERY) return;
  memo.alertAt = hud.now;
  memo.alertHp = health;
  hud.note({ key: 'attack', tone: 'bad', icon: 'crit', text: say('hud.note.attacked'), sub: say('hud.note.attackedSub'), go: gate, ttl: 7000 });
  hud.audio.ui('ping');
}

/** Prévient une seule fois que l'âge suivant est à portée de bourse. */
function readyToEvolve(hud: HudModel, s: SimState): boolean {
  const ready = check(s, s.players[hud.me]!, { k: 'evolve' }) === null;
  if (ready === hud.memo.evolveReady) return false;
  hud.memo.evolveReady = ready;
  if (ready) hud.audio.ui('evolveReady');
  return true;
}
