/** Doublures des modules que d'autres écrivent en ce moment. Utilisées par la page d'essai tant que les vrais manquent. */
import { Assets, Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { art, assetUrl, POSE, unitSheet, type Frame } from '../src/app/assets';
import { baseCenter } from '../src/sim/index';
import type { UnitView } from '../src/render/contracts';
import type { Parts } from '../src/render/world/parts';

const tex = new Map<string, Texture>();
const load = async (file: string): Promise<void> => {
  if (!tex.has(file)) tex.set(file, await Assets.load<Texture>(assetUrl(file)));
};
const cut = (file: string, f: Frame, cloth = false): Texture => {
  const base = tex.get(file) ?? Texture.EMPTY;
  const r = cloth && f.length > 6 ? new Rectangle(f[6], f[7], f[8], f[9]) : new Rectangle(f[0], f[1], f[2], f[3]);
  return base === Texture.EMPTY ? base : new Texture({ source: base.source, frame: r });
};

/** Image à une pose, avec sa couche de tissu teintée. */
class Doll extends Container {
  private base = new Sprite();
  private cloth = new Sprite();
  constructor(private file: string, private k: number, color: string) {
    super();
    this.cloth.tint = color;
    this.addChild(this.base, this.cloth);
  }
  show(f: Frame): void {
    this.base.texture = cut(this.file, f);
    this.cloth.texture = f.length > 6 ? cut(this.file, f, true) : Texture.EMPTY;
    this.base.scale.set(1 / this.k);
    this.cloth.scale.set(2 / this.k);
    this.base.position.set(-f[4] / this.k, -f[5] / this.k);
    this.cloth.position.copyFrom(this.base.position);
  }
}

export const standIns: Parts = {
  createUnitFactory: () => ({
    async preload(def) {
      const sheet = unitSheet(def.id);
      if (sheet) await load(sheet.file).catch(() => {});
    },
    create(def, color): UnitView {
      const sheet = unitSheet(def.id);
      const root = new Container();
      const doll = new Doll(sheet?.file ?? '', sheet?.k ?? 1, color);
      root.addChild(doll);
      let pose = -1;
      let t = 0;
      let bend = 0;
      let act = 'walk';
      let z = 0;
      let dying = 0;
      let done: (() => void) | null = null;
      const show = (p: number): void => {
        if (p !== pose && sheet && tex.has(sheet.file)) doll.show(sheet.frames[(pose = p)]!);
      };
      return {
        root, height: sheet?.h ?? 120,
        sync(u) {
          act = u.act;
          z = u.z;
          doll.scale.x = u.face;
        },
        animate(dt, speed) {
          t += dt * Math.max(0.2, speed / 60);
          bend *= Math.exp(-8 * dt);
          doll.skew.x = bend;
          doll.y = -z;
          if (dying > 0) {
            show(POSE.ko);
            dying -= dt;
            root.alpha = Math.min(1, dying * 2);
            if (dying <= 0) done?.();
            return;
          }
          if (sheet && !tex.has(sheet.file)) void load(sheet.file).catch(() => {});
          show(act === 'windup' ? POSE.windup : act === 'recover' ? POSE.strike : act === 'cast' ? POSE.cast : act === 'stun' ? POSE.hurt : speed > 8 ? 1 + (Math.floor(t * 3) % 3) : POSE.idle);
        },
        flinch(dir, force) {
          bend = dir * force * 0.35;
        },
        hitstop() {},
        die(_o, cb) {
          dying = 1.6;
          done = cb;
        },
        muzzle: () => ({ x: sheet?.muzzle[0] ?? 40, y: -(sheet?.muzzle[1] ?? 60) }),
        destroy() {
          root.destroy({ children: true });
        },
      };
    },
    portrait: async () => '',
  }),
  createFxLayer: () => ({ back: new Container(), front: new Container(), onEvents() {}, update() {}, setSettings() {}, clear() {} }),
  createBaseView(_r, config, player) {
    const p = config.players[player]!;
    const back = new Container();
    const name = [`base_${p.race}_${p.age ?? config.startAge}`, `base_${p.race}_1`, 'base_humans_1'].find((n) => art(n));
    const entry = name ? art(name) : null;
    const ready = entry ? load(entry.file).then(() => {
      const d = new Doll(entry.file, entry.k ?? 1, '#22b8ff');
      d.show(entry.frames![0]!);
      d.scale.x = p.team === 0 ? 1 : -1;
      d.position.set(baseCenter(config, p), 12);
      back.addChild(d);
    }) : Promise.resolve();
    return { back, front: new Container(), ready, sync() {}, animate() {}, muzzle: () => ({ x: 0, z: 200 }), hit: () => null, destroy: () => back.destroy({ children: true }) };
  },
  createOutpostView: () => {
    const root = new Container();
    return { root, sync() {}, animate() {}, destroy: () => root.destroy() };
  },
};
