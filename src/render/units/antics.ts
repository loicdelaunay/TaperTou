import { POSE } from '../../app/assets';
import type { Stance } from './puppeteer';
import { clamp, overshoot, ramp } from './random';
import type { Traits } from './traits';

/** Facéties : ce que font les marionnettes quand personne ne leur tape dessus. Une seule à la fois, et jamais en plein combat. */
export type Antic = 'look' | 'hops' | 'yawn' | 'sneeze' | 'twirl' | 'doze' | 'practice' | 'cough' | 'loop' | 'sigh';

const LENGTH: Record<Antic, number> = { look: 2, hops: 0.95, yawn: 2, sneeze: 1.9, twirl: 0.75, doze: 3.6, practice: 1, cough: 1.5, loop: 1.1, sigh: 2.2 };

export function anticsFor(tr: Traits): readonly Antic[] {
  if (tr.gait === 'roll') return tr.engine ? ['cough'] : ['look'];
  if (tr.gait === 'float') return ['loop', 'look'];
  if (tr.heft > 0.6) return tr.mech ? ['cough'] : ['sigh', 'doze'];
  if (tr.wide) return ['look', 'hops', 'sigh'];
  if (tr.gait === 'slither') return ['look', 'yawn', 'doze'];
  if (tr.mech) return ['look', 'twirl', 'practice', 'cough'];
  return ['look', 'hops', 'yawn', 'sneeze', 'twirl', 'doze', 'practice'];
}

/** Joue une facétie de l'instant `before` à l'instant t, par-dessus la posture. Renvoie true quand elle est finie. */
export function playAntic(a: Antic, before: number, t: number, o: Stance, h: number, body: { jerk(wob: number, squash: number): void }): boolean {
  const len = LENGTH[a];
  const at = (when: number): boolean => before < when && t >= when;
  switch (a) {
    case 'look':
      // Elle regarde derrière elle, d'un coup de feuille, puis se retourne.
      o.turn += Math.PI * (ramp(t, 0, 0.22) - ramp(t, 1.45, 1.67));
      o.curl += 0.6 * (Math.sin(Math.PI * clamp(t / 0.22)) - Math.sin(Math.PI * clamp((t - 1.45) / 0.22)));
      o.lean += 0.08 * ramp(t, 0.3, 0.5) * (1 - ramp(t, 1.3, 1.45));
      break;
    case 'hops': {
      const u = (t / len) * 2;
      o.y += Math.abs(Math.sin(u * Math.PI)) * h * 0.1;
      o.sy += (Math.abs(Math.sin(u * Math.PI)) - 0.35) * 0.08;
      if (at(len * 0.5) || at(len - 0.02)) body.jerk(0, -1.6);
      break;
    }
    case 'yawn': {
      const s = ramp(t, 0.25, 0.75) * (1 - ramp(t, 1.45, 1.7));
      o.sy += 0.1 * s - 0.05 * ramp(t, 0, 0.25) * (1 - s);
      o.sx -= 0.05 * s;
      o.bow -= 0.4 * s;
      o.x += Math.sin(t * 60) * 0.004 * h * s;
      if (s > 0.35) o.frame = POSE.cast;
      break;
    }
    case 'sneeze': {
      // A... a... atchoum !
      const back = 0.33 * (ramp(t, 0.1, 0.3) + ramp(t, 0.45, 0.62) + ramp(t, 0.78, 1));
      const done = ramp(t, 1.08, 1.13);
      const after = 1 - ramp(t, 1.25, len);
      o.lean += (-0.26 * back * (1 - done) + 0.3 * done * after);
      o.bend += (-0.4 * back * (1 - done) + 0.55 * done * after);
      o.bow += (-0.4 * back * (1 - done) + 0.5 * done * after);
      o.x -= 0.09 * h * done * after;
      if (t > 0.62 && t < 1.08) o.frame = POSE.hurt;
      if (at(1.1)) body.jerk(5, -3);
      break;
    }
    case 'twirl': {
      const u = clamp(t / 0.6);
      o.turn += Math.PI * 2 * (u * u * (3 - 2 * u));
      o.y += Math.sin(Math.PI * u) * h * 0.12;
      if (at(0.6)) body.jerk(0, -2);
      break;
    }
    case 'doze': {
      // La feuille se ramollit, pique du nez... et se redresse en sursaut.
      const nod = 0.12 * Math.max(0, Math.sin(t * 3.2)) * ramp(t, 0.6, 1.6);
      const down = ramp(t, 0.2, 2.6) * (1 - ramp(t, 2.86, 2.93));
      o.bend += (0.75 + nod) * down;
      o.lean += 0.1 * down;
      o.bow += 0.75 * down;
      o.sy -= 0.03 * down;
      if (at(2.92)) body.jerk(-7, 4);
      if (t > 2.92) o.y += Math.sin(Math.PI * clamp((t - 2.92) / 0.24)) * h * 0.08;
      break;
    }
    case 'practice': {
      const ready = ramp(t, 0, 0.2) * (1 - ramp(t, 0.42, 0.47));
      const go = ramp(t, 0.42, 0.47) * (1 - ramp(t, 0.62, 0.9));
      o.lean += -0.14 * ready + 0.13 * go;
      o.x += (-0.04 * ready + 0.1 * go) * h;
      o.sx += 0.08 * go;
      if (t > 0.06 && t < 0.44) o.frame = POSE.windup;
      else if (t >= 0.44 && t < 0.72) o.frame = POSE.strike;
      break;
    }
    case 'cough':
      // Le moteur tousse trois fois.
      for (const [k, when] of [0.1, 0.45, 0.95].entries()) {
        const u = clamp((t - when) / 0.18);
        o.y += Math.sin(Math.PI * u) * h * 0.022 * (1 + k * 0.4);
        o.rot += Math.sin(Math.PI * u) * 0.025 * (k % 2 ? 1 : -1);
        if (at(when)) body.jerk(0, -1.4 - k * 0.6);
      }
      break;
    case 'loop': {
      const u = overshoot(clamp(t / 0.95), 1.1);
      o.rot += Math.PI * 2 * u;
      o.py = 0.5;
      o.y += Math.sin(Math.PI * clamp(t / 0.95)) * h * 0.3;
      break;
    }
    case 'sigh': {
      const s = ramp(t, 0.1, 0.7) * (1 - ramp(t, 0.85, 1));
      const drop = ramp(t, 0.85, 1.05) * (1 - ramp(t, 1.5, len));
      o.sy += 0.045 * s - 0.07 * drop;
      o.sx += 0.035 * drop;
      o.bow += -0.14 * s + 0.2 * drop;
      break;
    }
  }
  return t >= len;
}
