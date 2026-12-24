import { describe, expect, it } from 'vitest';
import {
  AGES, AGGRO, CHAMPIONS, RACE_IDS, SHOP_ROLES, UNITS, createMatch, spawnUnit, step, unitFor,
  type AgeId, type LText, type RaceId, type SimState, type SkillId, type SkillParams, type SkillSpec, type UnitDef, type WeaponDef,
} from '../../src/sim/index';
import { unit } from '../../src/sim/data/templates';

/*
 * Garde-fous des quatre rosters. Chaque test rassemble toutes les anomalies avant d'échouer : une seule
 * exécution donne la liste complète des fiches à corriger.
 */

const ages = AGES.map((a) => a.id);
const TROOPS = SHOP_ROLES.filter((r) => r !== 'champion');
const roster = Object.values(UNITS).filter((d) => RACE_IDS.includes(d.race));
const bought = roster.filter((d) => d.role !== 'summon');
const summons = roster.filter((d) => d.role === 'summon');

const skillsOf = (d: UnitDef): SkillSpec[] => [...d.skills, ...(d.technique ? [d.technique] : [])];
const weaponsOf = (d: UnitDef): WeaponDef[] => (d.melee ? [d.weapon, d.melee] : [d.weapon]);
const words = (s: string): number => s.trim().split(/\s+/).length;

/** Applique `check` à chaque fiche et rend la liste « id : problème ». */
function flaws(list: readonly UnitDef[], check: (d: UnitDef, say: (what: string) => void) => void): string[] {
  const out: string[] = [];
  for (const d of list) check(d, (what) => out.push(`${d.id} : ${what}`));
  return out;
}

/* ───────────────────────── Composition ───────────────────────── */

describe('rosters : composition', () => {
  it('chaque race a ses 36 troupes et son champion, sous l’identifiant attendu', () => {
    for (const race of RACE_IDS) {
      for (const age of ages) {
        for (const role of TROOPS) {
          expect(UNITS[`${race}_${age}_${role}`], `${race}_${age}_${role}`).toMatchObject({ race, age, role });
        }
      }
      expect(CHAMPIONS[race]).toMatchObject({ id: `${race}_champion`, race, role: 'champion', age: 0 });
      expect(bought.filter((d) => d.race === race)).toHaveLength(37);
    }
  });

  it('les invocations sont gratuites et préfixées par leur race', () => {
    expect(flaws(summons, (d, say) => {
      if (!d.id.startsWith(`${d.race}_`)) say('identifiant sans préfixe de race');
      if (d.cost !== 0 || d.pop !== 0) say('une invocation ne coûte rien et ne prend pas de place');
    })).toEqual([]);
  });

  it('les compétences d’invocation et de relève désignent une invocation de la même race', () => {
    expect(flaws(roster, (d, say) => {
      for (const k of skillsOf(d)) {
        if (k.id !== 'summon' && k.id !== 'raise') continue;
        const called = UNITS[k.unit];
        if (!called) say(`${k.id} appelle « ${k.unit} », qui n'existe pas`);
        else if (called.role !== 'summon' || called.race !== d.race) say(`${k.id} appelle ${k.unit}, qui n'est pas une invocation de sa race`);
      }
    })).toEqual([]);
  });

  it('une ou deux compétences par troupe, deux par géant, trois par champion, et une technique pour tous', () => {
    expect(flaws(bought, (d, say) => {
      const [min, max] = d.role === 'champion' ? [3, 3] : d.role === 'giant' ? [2, 2] : [1, 2];
      if (d.skills.length < min || d.skills.length > max) say(`${d.skills.length} compétence(s) au lieu de ${min} à ${max}`);
      if (!d.technique) say('pas de technique de vétéran');
      const ids = skillsOf(d).map((k) => k.id);
      if (new Set(ids).size !== ids.length) say(`compétence en double (${ids.join(', ')})`);
    })).toEqual([]);
  });

  it('au moins trois types de dégâts et trois types d’armure par race et par âge', () => {
    const poor: string[] = [];
    for (const race of RACE_IDS) {
      for (const age of ages) {
        const six = TROOPS.map((role) => unitFor(race, age, role));
        const damage = new Set(six.map((d) => d.weapon.type));
        const armor = new Set(six.map((d) => d.armorType));
        if (damage.size < 3) poor.push(`${race} âge ${age} : dégâts ${[...damage].join(', ')}`);
        if (armor.size < 3) poor.push(`${race} âge ${age} : armures ${[...armor].join(', ')}`);
      }
    }
    expect(poor).toEqual([]);
  });

  it('les troupes de siège font vraiment mal aux murs, les soignants sont signalés comme soutien', () => {
    expect(flaws(roster, (d, say) => {
      if (d.tags.includes('siege') && (d.weapon.structMul ?? 1) < 1.5 && !d.skills.some((k) => k.id === 'siege')) say('siège sans bonus contre les structures');
      if (d.role === 'special' && d.skills.some((k) => k.id === 'heal' || k.id === 'repair') && !d.tags.includes('support')) say('soigne sans l\'étiquette support');
    })).toEqual([]);
  });
});

/* ───────────────────────── Textes et images ───────────────────────── */

const NAME_MAX = 26;
const FLAVOR_MAX = 90;
const SKILL_NAME_MAX = 32;

describe('rosters : textes', () => {
  const lines = (d: UnitDef): { what: string; text: LText; max: number }[] => [
    { what: 'nom', text: d.name, max: NAME_MAX },
    { what: 'phrase', text: d.flavor, max: FLAVOR_MAX },
    ...skillsOf(d).flatMap((k) => (k.name ? [{ what: `compétence ${k.id}`, text: k.name, max: SKILL_NAME_MAX }] : [])),
  ];

  it('tout est écrit dans les deux langues et tient dans l’interface', () => {
    expect(flaws(roster, (d, say) => {
      for (const { what, text, max } of lines(d)) {
        for (const lang of ['fr', 'en'] as const) {
          const t = text[lang];
          if (!t || t !== t.trim()) say(`${what} (${lang}) vide ou mal rogné`);
          if (t.length > max) say(`${what} (${lang}) de ${t.length} caractères, ${max} au plus : ${t}`);
        }
      }
      if (d.flavor.fr === d.flavor.en) say('phrase non traduite');
    })).toEqual([]);
  });

  it('aucun nom ni aucune phrase en double, dans chaque langue', () => {
    for (const lang of ['fr', 'en'] as const) {
      for (const key of ['name', 'flavor'] as const) {
        const seen = new Map<string, string>();
        expect(flaws(roster, (d, say) => {
          const t = d[key][lang].toLowerCase();
          if (seen.has(t)) say(`« ${d[key][lang]} » déjà pris par ${seen.get(t)}`);
          seen.set(t, d.id);
        })).toEqual([]);
      }
    }
  });

  it('les compétences des champions ont toutes un nom', () => {
    expect(flaws(Object.values(CHAMPIONS), (d, say) => {
      for (const k of skillsOf(d)) if (!k.name) say(`${k.id} sans nom`);
    })).toEqual([]);
  });

  it('la ponctuation suit l’usage de chaque langue', () => {
    expect(flaws(roster, (d, say) => {
      for (const { what, text } of lines(d)) {
        // Français : une espace devant les signes doubles et dans les guillemets.
        if (/[^\s!?][!?;:»]|«\S/.test(text.fr) || text.fr.includes('"')) say(`${what} : ponctuation française « ${text.fr} »`);
        if (/\s[!?;:,.]|[«»]/.test(text.en)) say(`${what} : ponctuation anglaise « ${text.en} »`);
      }
    })).toEqual([]);
  });

  it('chaque description d’image est assez précise et porte la couleur de l’équipe', () => {
    const seen = new Set<string>();
    expect(flaws(roster, (d, say) => {
      const { prompt } = d.look;
      const n = words(prompt);
      if (n < 25 || n > 80) say(`description de ${n} mots, il en faut 25 à 80`);
      if (!prompt.includes('team-colored')) say('description sans élément « team-colored »');
      if (seen.has(prompt)) say('description déjà utilisée');
      seen.add(prompt);
    })).toEqual([]);
  });

  it('la taille à l’écran annonce le rôle', () => {
    const SIZE: Record<string, [number, number]> = {
      melee: [0.8, 1.25], ranged: [0.8, 1.25], special: [0.8, 1.25], fast: [0.8, 1.6], heavy: [1.15, 1.6], giant: [2.2, 3.2], champion: [1.4, 1.7], summon: [0.5, 2],
    };
    expect(flaws(roster, (d, say) => {
      const [min, max] = SIZE[d.role]!;
      if (d.look.scale < min || d.look.scale > max) say(`échelle ${d.look.scale} hors de ${min} à ${max}`);
    })).toEqual([]);
  });
});

/* ───────────────────────── Armes et compétences ───────────────────────── */

type Bounds = [min: number, max: number];
type NumberKeys<T> = { [P in keyof T]-?: T[P] extends number | undefined ? P : never }[keyof T];

/** Valeurs plausibles de chaque paramètre. Le type oblige à compléter la table quand une compétence apparaît. */
const LIMITS: { [K in SkillId]: { [P in NumberKeys<SkillParams[K]>]-?: Bounds } } = {
  charge: { cd: [5, 14], min: [40, 120], max: [160, 280], speed: [240, 700], dmg: [0.8, 4], stun: [0, 1.2], knock: [0, 320] },
  bash: { cd: [5, 12], dmg: [0.8, 3], stun: [0.3, 1.8] },
  cleave: { cd: [5, 14], dmg: [0.5, 2.5], radius: [50, 160] },
  leap: { cd: [5, 14], min: [40, 120], max: [160, 280], dmg: [0.5, 2.5], radius: [30, 140], stun: [0, 1.2] },
  volley: { cd: [6, 16], count: [2, 16], dmg: [0.2, 1.2] },
  aimed: { cd: [8, 18], dmg: [0.8, 2.5], pen: [0, 2] },
  grenade: { cd: [7, 18], range: [180, 500], dmg: [0.1, 2.5], radius: [30, 150], dur: [0.2, 6], p: [0.03, 1] },
  heal: { cd: [5, 14], range: [150, 320], amount: [0.03, 0.25], count: [1, 6] },
  repair: { cd: [5, 14], range: [150, 340], amount: [0.03, 0.25] },
  warcry: { cd: [9, 20], radius: [120, 280], dmg: [0.05, 0.35], haste: [0, 0.35], dur: [3, 8] },
  taunt: { cd: [7, 16], radius: [100, 260], dur: [1.5, 5], armor: [0, 5] },
  stomp: { cd: [7, 15], radius: [80, 200], dmg: [0.3, 1.5], stun: [0.2, 1.5], knock: [0, 320] },
  flame: { cd: [6, 14], range: [70, 180], dmg: [0.2, 2.5], dur: [1, 5] },
  net: { cd: [6, 14], range: [120, 320], dur: [0.5, 3] },
  summon: { cd: [8, 24], count: [1, 4], max: [1, 8], life: [4, 30] },
  barrier: { cd: [8, 18], radius: [120, 280], amount: [0.03, 0.25], dur: [2, 8] },
  emp: { cd: [8, 18], range: [180, 360], radius: [60, 140], stun: [0.5, 3], dmg: [0, 1.5] },
  smoke: { cd: [8, 18], radius: [90, 280], dodge: [0.1, 0.5], dur: [2, 6] },
  execute: { cd: [5, 14], threshold: [0.15, 0.4] },
  drain: { cd: [5, 14], range: [100, 300], dmg: [0.5, 3], heal: [0.2, 1.5] },
  raise: { cd: [8, 18], radius: [120, 320], count: [1, 5], life: [6, 30] },
  cloud: { cd: [7, 18], range: [100, 640], radius: [50, 140], dps: [0.04, 0.8], dur: [2, 8] },
  barrage: { cd: [9, 20], range: [200, 640], count: [3, 12], dmg: [0.08, 0.8], radius: [30, 110] },
  blink: { cd: [5, 14], range: [150, 280], dmg: [0.8, 2.5] },
  mark: { cd: [6, 16], range: [120, 520], amp: [0.08, 0.4], dur: [2, 8] },
  overcharge: { cd: [8, 20], haste: [0.1, 0.8], dmg: [0, 0.6], dur: [2, 8], self: [0, 0.15] },
  parry: { chance: [0.05, 0.3], counter: [0, 1.5] },
  dodge: { chance: [0.05, 0.3] },
  regen: { rate: [0.001, 0.02] },
  thorns: { ratio: [0.05, 0.4] },
  lifesteal: { ratio: [0.05, 0.5] },
  venom: { dps: [0.03, 0.4], dur: [2, 8] },
  ignite: { dps: [0.03, 0.4], dur: [2, 8] },
  bleed: { dps: [0.03, 0.4], dur: [2, 8] },
  sunder: { armor: [0.1, 0.8], dur: [2, 8] },
  rage: { dmg: [0.1, 1], haste: [0, 0.8] },
  deathblast: { radius: [50, 180], dmg: [0.05, 0.8] },
  reanimate: { chance: [0.1, 0.7], hp: [0.2, 0.8] },
  formation: { armor: [0.05, 0.4], max: [2, 6] },
  aura: { radius: [100, 260], dmg: [0, 0.2], armor: [0, 0.6], haste: [0, 0.2], regen: [0, 0.02] },
  siege: { mul: [1.2, 3] },
  hunter: { mul: [1.1, 2] },
  trample: { dmg: [0.02, 0.8], knock: [0, 160] },
  dread: { radius: [60, 260], weak: [0.05, 0.25] },
  frenzy: { haste: [0.1, 0.8], dur: [2, 8] },
  shell: { ricochet: [0, 0.3], reduce: [0, 0.5] },
  laststand: { hp: [0.1, 0.6] },
};

/** Voisins pris dans une zone de ce rayon au milieu d'une mêlée. */
const crowd = (r: number): number => Math.min(3, Math.max(0, (r - 10) / 28));
/** Dégâts par seconde, critiques compris, en comptant au rabais les cibles touchées en plus par une zone, un souffle ou un tir perforant. */
function dps(d: UnitDef): number {
  const w = d.weapon;
  const extra = w.kind === 'cone' ? 1.6 : crowd(w.splash ?? 0) * (w.kind === 'lob' ? 1 : 0.6) + 0.5 * (w.pierce ?? 0);
  return ((w.dmg * (w.burst ?? 1)) / w.cooldown) * (1 + d.crit * (d.critMult - 1)) * (1 + 0.45 * extra);
}
/** La même fiche sans aucun ajustement : le gabarit de son rôle, à son âge et pour sa race. */
const template = (d: UnitDef): UnitDef => unit({ id: d.id, race: d.race, age: d.age, role: d.role, name: d.name, flavor: d.flavor, look: d.look });

describe('rosters : armes et compétences', () => {
  it('les armes sont cohérentes', () => {
    expect(flaws(roster, (d, say) => {
      for (const w of weaponsOf(d)) {
        const burst = ((w.burst ?? 1) - 1) * (w.burstDelay ?? 0.1);
        if (!(w.dmg > 0) || !(w.pen >= 0) || !(w.range > 0)) say(`${w.fx} : dégâts, pénétration ou portée invalides`);
        if (w.windup >= w.cooldown) say(`${w.fx} : le geste (${w.windup} s) dure plus que la recharge (${w.cooldown} s)`);
        if (w.windup + burst >= w.cooldown) say(`${w.fx} : la rafale déborde sur l'attaque suivante`);
        if ((w.kind === 'projectile' || w.kind === 'lob') && !(w.projSpeed! > 0)) say(`${w.fx} : projectile sans vitesse`);
        if ((w.minRange ?? 0) >= w.range) say(`${w.fx} : portée minimale au-delà de la portée`);
      }
      if (d.weapon.kind === 'melee' && d.weapon.range > 90) say(`corps à corps à ${d.weapon.range} px`);
    })).toEqual([]);
  });

  it('la portée des tireurs grandit avec les âges', () => {
    for (const race of RACE_IDS) {
      const range = (age: AgeId): number => unitFor(race, age, 'ranged').weapon.range;
      expect(range(0), race).toBeGreaterThanOrEqual(270);
      expect(range(0), race).toBeLessThanOrEqual(330);
      expect(range(5), race).toBeGreaterThanOrEqual(420);
      expect(range(5), race).toBeLessThanOrEqual(520);
      for (const age of ages) expect(range(age), `${race} âge ${age}`).toBeGreaterThanOrEqual(range(0));
    }
  });

  it('tous les paramètres de compétence restent dans des bornes plausibles', () => {
    expect(flaws(roster, (d, say) => {
      for (const k of skillsOf(d)) {
        const limits = LIMITS[k.id] as Record<string, Bounds>;
        for (const [p, v] of Object.entries(k)) {
          if (typeof v !== 'number') continue;
          const [min, max] = limits[p]!;
          if (!(v >= min && v <= max)) say(`${k.id}.${p} = ${v}, attendu entre ${min} et ${max}`);
        }
      }
    })).toEqual([]);
  });

  it('chaque compétence peut se déclencher', () => {
    expect(flaws(roster, (d, say) => {
      // Une unité ne voit pas plus loin que ça : une charge réservée au-delà ne partirait jamais.
      const sight = Math.max(AGGRO, d.weapon.range + 40);
      const all = skillsOf(d);
      for (const k of all) {
        if ((k.id === 'charge' || k.id === 'leap') && (k.min >= sight || k.max < k.min + 60)) say(`${k.id} : fenêtre de ${k.min} à ${k.max} px inutilisable`);
        // Un tir visé ou une salve partent de l'arme principale : il faut qu'elle tire.
        if ((k.id === 'volley' || k.id === 'aimed') && (d.weapon.kind === 'melee' || d.weapon.kind === 'cone')) say(`${k.id} sans arme à distance`);
        // Le cri de guerre attend que son propre bonus soit retombé, or une aura l'entretient sans fin.
        if (k.id === 'warcry' && all.some((q) => q.id === 'aura' && q.dmg)) say('cri de guerre étouffé par sa propre aura');
      }
    })).toEqual([]);
  });

  // Les fiches sont réglées au combat (tools/balance/roster.ts) : une troupe aux compétences modestes a plus de muscles, et l'inverse.
  it('le budget de puissance reste dans l’ordre de grandeur du gabarit', () => {
    expect(flaws(bought, (d, say) => {
      const t = template(d);
      const ratio = (d.hp * dps(d)) / (t.hp * dps(t));
      if (ratio < 0.25 || ratio > 3) say(`PV x dégâts à ${ratio.toFixed(2)} fois le gabarit`);
      const price = d.cost / t.cost;
      if (price < 0.75 || price > 1.3) say(`prix à ${price.toFixed(2)} fois le gabarit`);
    })).toEqual([]);
  });
});

/* ───────────────────────── Sur le terrain ───────────────────────── */

const SQUAD = { melee: 7, ranged: 5, heavy: 2, fast: 3, special: 2, giant: 1 } as const;
/** Distance au milieu du terrain : assez de marche pour arriver compétences prêtes, comme en partie. */
const MARCH = 760;
const BRAWL_TICKS = 55 * 20;

/** Deux armées complètes de vétérans face à face, sans économie ni renforts. */
function battlefield(left: RaceId, right: RaceId, age: AgeId): SimState {
  const s = createMatch({
    mode: 'skirmish', seed: 7 + age, pace: 'normal', map: 'canyon', mutators: [], startAge: age, maxAge: 5, missionId: null,
    players: [left, right].map((race, i) => ({ name: race, title: '', team: i as 0 | 1, slot: 0, race, color: i, controller: { kind: 'human' as const } })),
  });
  s.outposts = [];
  for (const p of s.players) {
    const dir = p.team === 0 ? -1 : 1;
    const enlist = (id: string, back: number): void => void spawnUnit(s, p, id, { x: s.width / 2 + dir * (MARCH + back), level: 3, act: 'walk' });
    for (const role of TROOPS) {
      for (let i = 0; i < SQUAD[role]; i++) enlist(unitFor(p.race, age, role).id, (role === 'ranged' || role === 'special' ? 130 : 0) + i * 14);
    }
    enlist(CHAMPIONS[p.race].id, 40);
  }
  return s;
}

describe('rosters : sur le terrain', () => {
  for (const race of RACE_IDS) {
    it(`${race} : tout le monde se bat, et chaque compétence active sert`, () => {
      const idle: string[] = [];
      for (const age of ages) {
        const used = new Set<string>();
        for (const foe of RACE_IDS) {
          const s = battlefield(race, foe, age);
          const who = new Map<number, string>();
          for (let t = 0; t < BRAWL_TICKS; t++) {
            for (const u of s.units) if (u.team === 0) who.set(u.id, u.def);
            for (const e of step(s)) if (e.k === 'skill' && who.has(e.unit)) used.add(`${who.get(e.unit)} ${e.skill}`);
            if (t % 100 === 0) for (const u of s.units) expect(Number.isFinite(u.hp + u.x + u.y + u.shield), `${u.def} : état corrompu`).toBe(true);
            if (!s.units.some((u) => u.team === 0) || !s.units.some((u) => u.team === 1)) break;
          }
        }
        for (const d of [...TROOPS.map((role) => unitFor(race, age, role)), CHAMPIONS[race]]) {
          for (const k of skillsOf(d)) if ('cd' in k && !used.has(`${d.id} ${k.id}`)) idle.push(`${d.id} n'utilise jamais ${k.id} (âge ${age})`);
        }
      }
      expect(idle).toEqual([]);
    });
  }
});
