import type { EffectKind, SimEvent, SimState, Unit, Zone } from '../../sim/index';
import { LANE_DEPTH } from '../../sim/index';
import { groundY } from '../contracts';
import type { Bit, LayerName } from './bits';
import type { Fx, Track } from './context';
import type { Impacts } from './impacts';
import { between, clamp, lerp, maybe, pick, rnd, wide } from './random';
import { TINT, dust, lay, ring, rise, scraps, sparkle } from './recipes';

/** Effets qui se voient tant qu'ils durent, du plus au moins important. */
const SHOWN = ['stun', 'root', 'burn', 'poison', 'mark', 'invuln', 'fear', 'taunted', 'bleed', 'evade', 'haste', 'might', 'regen'] as const satisfies readonly EffectKind[];
type Shown = (typeof SHOWN)[number];

/** Signes posés sur une troupe. */
interface Aura {
  readonly t: Track;
  readonly on: Set<Shown>;
  /** Accessoires tenus, par effet. */
  readonly props: Map<Shown | 'shield', Bit[]>;
  /** Secondes avant la prochaine petite émission. */
  next: number;
  tick: number;
  turn: number;
}

/** Troupes en feu à partir desquelles chacune brûle plus petit, puis nombre au-delà duquel les flammes sont au plus bas. */
const FEW_FIRES = 5;
const MANY_FIRES = 18;

export class Statuses {
  private readonly auras = new Map<number, Aura>();
  /** Incendie général, 0..1 : quand toute une armée brûle, on doit encore voir l'armée. */
  private blaze = 0;

  constructor(private readonly c: Fx, private readonly impacts: Impacts) {}

  get count(): number {
    return this.auras.size;
  }

  sync(state: SimState): void {
    const { c } = this;
    for (const u of state.units) {
      const t = c.tracks.get(u.id)!;
      this.shield(t, u);
      if (u.fx.length === 0 && !u.wane) continue;
      let a = this.auras.get(u.id);
      if (!a) {
        if (this.auras.size >= c.tier.status || !c.seen(u.x, 400) || !this.worth(u)) continue;
        a = { t, on: new Set(), props: new Map(), next: rnd() * 0.3, tick: 0, turn: rnd() * 6 };
        this.auras.set(u.id, a);
      }
      a.tick = state.tick;
      // Ce que la marionnette porte déjà sur elle n'est pas dessiné deux fois.
      const worn = c.host.unitView(u.id)?.wears;
      for (const k of SHOWN) {
        const has = !worn?.has(k) && u.fx.some((e) => e.k === k);
        if (has === a.on.has(k)) continue;
        if (has) {
          a.on.add(k);
          this.dress(a, k);
        } else {
          a.on.delete(k);
          this.undress(a, k);
        }
      }
      this.dome(a, !worn?.has('shield') && (u.wane ?? 0) > 0 && u.shield > u.maxShield);
    }
    for (const [id, a] of this.auras) {
      if (a.tick === state.tick && (a.on.size > 0 || a.props.size > 0)) continue;
      for (const k of [...a.props.keys()]) this.undress(a, k);
      this.auras.delete(id);
    }
  }

  private worth(u: Unit): boolean {
    return (u.wane ?? 0) > 0 || u.fx.some((e) => (SHOWN as readonly EffectKind[]).includes(e.k));
  }

  /* ───────── Boucliers ───────── */

  /** Un bouclier qui encaisse brille ; vidé d'un coup, il vole en éclats. */
  private shield(t: Track, u: Unit): void {
    const { c } = this;
    const lost = t.shield - u.shield - (u.wane ?? 0) * 1.5;
    const had = t.shield;
    t.shield = u.shield;
    if (lost < u.maxHp * 0.01 || !c.seen(u.x, 60)) return;
    const size = Math.max(t.height, t.def.radius * 2.6) * 1.12;
    const b = c.bits.add('pop', c.sheets.sheet.fx_magic[2]!, u.x, groundY(u.y) - u.z - t.height * 0.5, u.shield > 0 ? 0.16 : 0.1).fit(size);
    b.follow = u.id;
    b.oy = -t.height * 0.5;
    b.alpha = 0.75;
    b.exit = 'fade';
    b.jig = 0.05;
    if (u.shield > 0 || had < u.maxHp * 0.03) return;
    const { x, y } = b;
    for (let i = 0; i < 4 + c.few(6); i++) {
      const a = rnd() * 6.28;
      const s = c.bits.add('pop', c.sheets.piece.shard, x + Math.cos(a) * size * 0.4, y + Math.sin(a) * size * 0.4, 1.4);
      s.tint = pick([0x9fe6f7, 0x5cc3e8, 0xe6fbff]);
      s.vx = Math.cos(a) * between(120, 330);
      s.vy = Math.sin(a) * between(120, 300) - 120;
      s.g = 1100;
      s.drag = 1;
      s.floor = groundY(u.y) + wide(8);
      s.rest = 1.6 * c.tier.stay;
      s.spin = wide(12);
      s.size = between(0.5, 1.1);
    }
    ring(c, x, y, size * 0.4, size * 0.72, 0.2, 0xbdf1ff, { layer: 'pop' });
    c.words.say('crac', x, y - t.height * 0.5 - 20, 1.3, -u.face as 1 | -1);
  }

  /** Bulle tenue pendant un bouclier reçu d'un allié. */
  private dome(a: Aura, on: boolean): void {
    if (on === a.props.has('shield')) return;
    if (!on) {
      this.undress(a, 'shield');
      return;
    }
    const b = this.hold(a, 'shield', 'pop', this.c.sheets.sheet.fx_magic[2]!, Math.max(a.t.height, a.t.def.radius * 2.6) * 1.14, 0, 0.5);
    b.alpha = 0.42;
    b.pop = 0.18;
  }

  /* ───────── Accessoires ───────── */

  /** Accessoire accroché à une troupe ; up = fraction de sa hauteur. */
  private hold(a: Aura, k: Shown | 'shield', layer: LayerName, cell: Bit['cell'], width: number, ox: number, up: number): Bit {
    const { c } = this;
    const u = a.t.unit;
    const b = c.bits.add(layer, cell, u.x, groundY(u.y), 1).fit(width);
    b.owner = this;
    b.follow = a.t.id;
    b.ox = ox;
    b.oy = -a.t.height * up;
    b.pop = 0.14;
    b.jig = 0.05;
    const list = a.props.get(k);
    if (list) list.push(b);
    else a.props.set(k, [b]);
    return b;
  }

  private undress(a: Aura, k: Shown | 'shield'): void {
    for (const b of a.props.get(k) ?? []) b.end(0.12, k === 'shield' || k === 'invuln' ? 'fade' : 'shrink');
    a.props.delete(k);
  }

  private dress(a: Aura, k: Shown): void {
    const { c } = this;
    const { piece, sheet } = c.sheets;
    const h = a.t.height;
    const r = a.t.def.radius;
    const wideness = Math.max(r * 2.4, h * 0.42);
    switch (k) {
      case 'stun':
        for (let i = 0; i < 3; i++) this.hold(a, k, 'pop', piece.star5, clamp(h * 0.17, 17, 34), 0, 1.04).tint = TINT.gold;
        return;
      case 'root': {
        const b = this.hold(a, k, 'pop', piece.net, wideness * 1.5, 0, 0.24);
        b.jig = 0.02;
        return;
      }
      case 'burn': {
        const n = h > 200 ? 3 : 2;
        for (let i = 0; i < n; i++) {
          const b = this.hold(a, k, 'pop', sheet.fx_flames[0]!, clamp(h * 0.24, 24, 60), ((i + 0.5) / n - 0.5) * wideness * 0.95, [0.1, 0.36, 0.22][i]!);
          // Taille commune à toute la série : la planche fait déjà respirer la flamme.
          b.run = [...sheet.fx_flames.slice(i * 3), ...sheet.fx_flames.slice(0, i * 3)];
          b.fps = 9;
          b.loop = true;
        }
        return;
      }
      case 'mark': {
        const b = this.hold(a, k, 'pop', piece.reticle, clamp(h * 0.37, 38, 84), 0, 0.5);
        b.jig = 0.08;
        return;
      }
      case 'taunted': {
        const b = this.hold(a, k, 'pop', sheet.fx_magic[12]!, clamp(h * 0.24, 24, 46), -a.t.unit.face * r * 0.7, 1);
        b.jig = 0.16;
        return;
      }
      case 'invuln': {
        const b = this.hold(a, k, 'pop', piece.ring, Math.max(h, r * 2.4) * 1.16, 0, 0.5);
        b.tint = TINT.gold;
        b.jig = 0.2;
        return;
      }
      default:
    }
  }

  /* ───────── À chaque image ───────── */

  update(dt: number): void {
    const { c } = this;
    let fires = 0;
    for (const a of this.auras.values()) if (a.props.has('burn') && c.seen(a.t.unit.x, 0)) fires++;
    this.blaze += (clamp((fires - FEW_FIRES) / (MANY_FIRES - FEW_FIRES), 0, 1) - this.blaze) * (1 - Math.exp(-9 * dt));
    for (const a of this.auras.values()) {
      const p = c.locate(a.t.id);
      if (!p) continue;
      // La première flamme lèche les pieds et reste ; celles qui couvrent le corps s'éteignent les premières.
      a.props.get('burn')?.forEach((b, i) => (b.sx = b.sy = i === 0 ? lerp(1, 0.66, this.blaze) : Math.max(0, 1 - 1.8 * this.blaze)));
      const stars = a.props.get('stun');
      if (stars) {
        a.turn += dt * 5.2;
        const R = clamp(a.t.def.radius * 0.95, 16, 48);
        stars.forEach((b, i) => {
          const g = a.turn + (i * 6.28) / 3;
          // Une ronde vue de biais : devant, l'étoile est plus grosse.
          b.ox = Math.cos(g) * R;
          b.oy = -a.t.height * 1.03 + Math.sin(g) * R * 0.32;
          b.sx = b.sy = 0.85 + 0.25 * Math.sin(g);
        });
      }
      a.next -= dt;
      if (a.next > 0 || !c.seen(p.x, 40)) continue;
      a.next = 0.24 / Math.max(0.4, c.tier.density * (1 - 0.7 * c.bits.load));
      this.emit(a, p.x, p.y);
    }
  }

  private emit(a: Aura, x: number, floor: number): void {
    const { c } = this;
    const h = a.t.height;
    const w = Math.max(a.t.def.radius, h * 0.2);
    const { piece } = c.sheets;
    if (a.on.has('poison')) this.impacts.bubble(x + wide(w), floor - h * between(0.25, 0.8));
    if (a.on.has('fear')) {
      const side = maybe(0.5) ? 1 : -1;
      const b = c.bits.add('pop', piece.sweat, x + side * w * 0.6, floor - h * 0.92, 0.42);
      b.vx = side * between(60, 130);
      b.vy = -between(60, 130);
      b.g = 640;
      b.rot = side * 0.5;
      b.size = 1.1;
    }
    if (a.on.has('bleed') && c.settings.gore > 0) {
      scraps(c, 1, x + wide(w * 0.5), floor - h * 0.45, floor, { tints: [c.settings.gore === 1 ? TINT.ink : TINT.red], speed: 60, size: 0.6, rest: 4 });
    }
    if (a.on.has('evade')) dust(c, 1, x + wide(w), floor, { tint: 0xd9d6da, size: 0.5, up: 60, spread: 40 });
    if (a.on.has('haste') && a.t.unit.act === 'walk') {
      const b = c.bits.add('behind', piece.strip, x - a.t.unit.face * w * 1.2, floor - h * between(0.2, 0.7), 0.26);
      b.dir = a.t.unit.face;
      b.tint = TINT.gold;
      b.vx = -a.t.unit.face * 60;
      b.out = 0.2;
    }
    if (a.on.has('might') && maybe(0.4)) {
      const b = c.bits.add('behind', piece.up, x + wide(w), floor - h * 0.2, 0.5);
      b.vy = -90;
      b.tint = TINT.red;
      b.size = 0.75;
      b.exit = 'fade';
      b.out = 0.3;
    }
    if (a.on.has('regen') && maybe(0.35)) {
      const b = c.bits.add('pop', piece.plus, x + wide(w), floor - h * between(0.3, 0.7), 0.6);
      b.vy = -60;
      b.size = 0.6;
      b.pop = 0.1;
    }
    if (a.on.has('invuln')) sparkle(c, 1, x, floor - h * 0.5, w, TINT.gold, { size: 0.5 });
  }

  /** Début d'un effet sans accessoire permanent : son icône s'élève au-dessus de la tête. */
  announce(e: Extract<SimEvent, { k: 'effect' }>): void {
    const { c } = this;
    const t = c.tracks.get(e.unit);
    if (!t || !c.seen(t.unit.x, 0) || c.few(3) === 0) return;
    const { piece, sheet } = c.sheets;
    const icon = { slow: 'slow', sunder: 'sunder', guard: 'defend' }[e.effect as string];
    const cell = icon ? c.sheets.icon(icon) : e.effect === 'might' || e.effect === 'weak' ? piece.up : e.effect === 'haste' ? sheet.fx_magic[10]! : null;
    if (!cell) return;
    const b = rise(c, cell, t.unit.x, groundY(t.unit.y) - t.unit.z - t.height - 16, e.effect === 'haste' ? 46 : 30, { up: e.effect === 'weak' ? -20 : 40, life: 0.6 });
    if (e.effect === 'might') b.tint = TINT.red;
    if (e.effect === 'weak') {
      b.tint = TINT.violet;
      b.sy = -1;
    }
  }

  clear(): void {
    this.auras.clear();
    this.blaze = 0;
  }
}

/* ───────── Zones persistantes ───────── */

/** Échelle de la caisse de ravitaillement, la même en l'air et posée. */
export const CRATE = 0.78;

interface ZoneView {
  z: Zone;
  readonly props: Bit[];
  next: number;
  tick: number;
}

export class Zones {
  private readonly views = new Map<number, ZoneView>();

  constructor(private readonly c: Fx, private readonly impacts: Impacts) {}

  get count(): number {
    return this.views.size;
  }

  sync(state: SimState): void {
    for (const z of state.zones) {
      let v = this.views.get(z.id);
      if (!v) {
        v = { z, props: [], next: 0, tick: 0 };
        this.views.set(z.id, v);
        this.build(v);
      }
      v.z = z;
      v.tick = state.tick;
    }
    for (const [id, v] of this.views) {
      if (v.tick === state.tick) continue;
      for (const b of v.props) b.end(0.35, b.layer === 'decal' ? 'fade' : 'shrink');
      this.views.delete(id);
    }
  }

  private prop(v: ZoneView, layer: LayerName, cell: Bit['cell'], x: number, y: number, width: number): Bit {
    const b = this.c.bits.add(layer, cell, x, y, 1).fit(width);
    b.owner = this;
    b.pop = 0.22;
    v.props.push(b);
    return b;
  }

  private build(v: ZoneView): void {
    const { c } = this;
    const { z } = v;
    const { sheet } = c.sheets;
    const floor = groundY(z.y);
    switch (z.kind) {
      case 'swamp':
        // Trois flaques qui se chevauchent : la zone fait 400 px, une seule image serait floue.
        for (const [dx, dy, k] of [[-0.52, -16, 1.05], [0.5, 12, 1.15], [0, 2, 1.3]] as const) this.prop(v, 'decal', sheet.fx_ground[2]!, z.x + dx * z.r, floor + dy, z.r * k).dir = dx > 0 ? -1 : 1;
        for (const b of v.props) lay(b);
        return;
      case 'poison':
        lay(this.prop(v, 'decal', sheet.fx_ground[2]!, z.x, floor, z.r * 2.05));
        for (let i = 0; i < 1 + c.few(2); i++) {
          const b = this.prop(v, i % 2 ? 'air' : 'behind', sheet.fx_magic[5]!, z.x + (i - 1) * z.r * 0.55, floor - 26 - wide(8), z.r * between(0.75, 0.95));
          b.alpha = 0.82;
          b.jig = 0.05;
        }
        return;
      case 'burn': {
        lay(this.prop(v, 'decal', sheet.fx_ground[1]!, z.x, floor, z.r * 2.1));
        const n = clamp(Math.round(z.r / 20), 3, 8);
        for (let i = 0; i < n; i++) {
          const u = ((i + 0.5) / n) * 2 - 1;
          const y = floor + wide(z.r * 0.3) * Math.sqrt(1 - u * u);
          const b = this.prop(v, y < floor ? 'behind' : 'air', sheet.fx_flames[0]!, z.x + u * z.r * 0.86, y + 4, between(32, 46));
          const at = (i * 3) % 8;
          b.run = [...sheet.fx_flames.slice(at), ...sheet.fx_flames.slice(0, at)];
          b.fps = 9;
          b.loop = true;
          b.dir = maybe(0.5) ? 1 : -1;
        }
        return;
      }
      default: {
        lay(this.prop(v, 'mark', sheet.fx_ground[5]!, z.x, floor, z.r * 2)).alpha = 0.9;
        this.prop(v, 'behind', c.sheets.crate, z.x, floor, c.sheets.crate.w * CRATE).pop = 0;
      }
    }
  }

  update(dt: number): void {
    const { c } = this;
    for (const v of this.views.values()) {
      const { z } = v;
      v.next -= dt;
      if (v.next > 0 || !c.seen(z.x, z.r)) continue;
      const a = rnd() * 6.28;
      const d = Math.sqrt(rnd()) * 0.9;
      const x = z.x + Math.cos(a) * d * z.r;
      const y = clamp(groundY(z.y) + Math.sin(a) * d * z.r * 0.36, 6, groundY(LANE_DEPTH));
      v.next = (z.kind === 'swamp' ? 0.07 : 0.16) / Math.max(0.4, c.tier.density * (1 - 0.7 * c.bits.load));
      if (z.kind === 'supply') {
        const b = c.bits.add('air', c.sheets.piece[maybe(0.35) ? 'heart' : 'plus'], x, y - 8, 0.8);
        b.vy = -between(60, 110);
        b.size = between(0.55, 0.85);
        b.pop = 0.12;
        b.out = 0.2;
      } else if (z.kind === 'burn') sparkle(c, 1, x, y - 20, 6, TINT.orange, { up: 90, size: 0.4 });
      else if (z.kind === 'swamp' && maybe(0.5)) {
        // Grosse bulle au ras du sol : elle gonfle, puis éclate.
        const b = c.bits.add(y < groundY(z.y) ? 'behind' : 'air', c.sheets.piece.bubble, x, y, between(0.35, 0.6));
        b.tint = pick([TINT.lime, 0x86b83a, 0xc9e25a]);
        b.size = between(0.6, 1.1);
        b.grow = 1.2;
        b.exit = 'cut';
      } else this.impacts.bubble(x, y, pick([TINT.lime, 0xc9e25a]));
    }
  }

  clear(): void {
    this.views.clear();
  }
}
