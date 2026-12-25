import type { AgeId, MapId, RaceId, SimState } from '../../src/sim/index';
import type { Caption } from './captions';
import { enter, evolve, place, queue, type Actor, type Shot, type View } from './take';

/** Couleurs des camps : bleu à gauche, rouge à droite, comme dans une partie à deux. */
const BLUE = 0;
const RED = 3;
const duel = (left: RaceId, right: RaceId, age?: AgeId, name = 'René Rififi'): Actor[] => [
  { name, race: left, color: BLUE, ...(age !== undefined ? { age } : {}) },
  { name: 'Kevin 3000', race: right, color: RED, ...(age !== undefined ? { age } : {}) },
];

/* ── Caméras ── */

const ease = (t: number): number => t * t * (3 - 2 * t);
/** Travelling d'un cadrage à l'autre, en douceur. */
const travel = (a: View, b: View, seconds: number) => () => (t: number): View => {
  const k = ease(Math.min(1, Math.max(0, t / seconds)));
  return { x: a.x + (b.x - a.x) * k, zoom: a.zoom + (b.zoom - a.zoom) * k };
};
/** Milieu de la ligne de front : entre la troupe la plus avancée de chaque camp. */
function front(s: SimState): number {
  let left = -1;
  let right = s.width + 1;
  for (const u of s.units) {
    if (u.team === 0) left = Math.max(left, u.x);
    else right = Math.min(right, u.x);
  }
  if (left < 0 || right > s.width) return s.width / 2;
  return (left + right) / 2;
}
/** Suit le front avec du retard, en avançant ou en reculant lentement. */
const follow = (from: number, to: number, seconds: number, shift = 0) => () => {
  let x = NaN;
  let last = 0;
  return (t: number, s: SimState): View => {
    const f = front(s) + shift;
    x = Number.isNaN(x) ? f : x + (f - x) * (1 - Math.exp(-1.6 * Math.max(0, t - last)));
    last = t;
    return { x, zoom: from + (to - from) * Math.min(1, t / seconds) };
  };
};

/* ── Troupes ── */

const ROLE = { m: 'melee', r: 'ranged', h: 'heavy', f: 'fast', s: 'special', g: 'giant' } as const;
/** « mmrh » = deux corps à corps, un tireur, un lourd. */
const troop = (race: RaceId, age: AgeId, roles: string): string[] => [...roles].map((c) => `${race}_${age}_${ROLE[c as keyof typeof ROLE]}`);
/** En colonne derrière la première troupe, à `at` px-monde de la porte de leur camp. */
const line = (s: SimState, player: number, defs: string[], at: number, gap = 62, level = 1): void =>
  defs.forEach((d, i) => enter(s, player, d, at - i * gap, { y: 14 + ((i * 47) % 92), level }));

/* ── Musique ── */

/** Un âge toutes les 2,6 s : une mesure ou un peu plus, selon le morceau. */
const AGE = 2.6;
/** Une mesure du morceau principal (145 battements par minute). Les plans se coupent dessus. */
const BAR = (4 * 60) / 145;

const AGES_FR = ['Préhistoire', 'Antiquité', 'Moyen Âge', 'Âge de la poudre', 'Âge moderne', 'Âge futuriste'];

/** Décale tout un plan : les combats se tiennent à l'écart de l'avant-poste central, dont le cercle encombre l'image. */
const ASIDE = -430;

/** Présentation d'une race : son champion charge, ses troupes suivent, l'étiquette dit le reste. */
function race(id: string, map: MapId, who: RaceId, foe: RaceId, age: AgeId, text: string, under: string, tone: Caption['tone']): Shot {
  return {
    id, seconds: BAR * 1.5, before: 2, loud: 0.9,
    match: { map, seed: 21, startAge: age, cast: duel(who, foe) },
    setup: (s) => {
      enter(s, 0, `${who}_champion`, 1010 + ASIDE, { y: 66, level: 3 });
      line(s, 0, troop(who, age, 'mhrfms'), 930 + ASIDE, 62);
      line(s, 1, troop(foe, age, 'mmhrmfr'), 1000 - ASIDE, 70);
    },
    camera: travel({ x: 1790 + ASIDE, zoom: 1.28 }, { x: 1890 + ASIDE, zoom: 1.5 }, BAR * 1.5),
    captions: [{ from: 0.12, to: BAR * 1.5 + 1, text, under, place: 'low', tone, size: 104 }],
    bars: 'never',
  };
}

/** La dernière base s'effondre ; le même instant se filme deux fois, de près puis avec tout le théâtre pour le rideau. */
const fall = (id: string, seconds: number, before: number): Shot => ({
  id, seconds, before,
  match: { map: 'jungle', seed: 14, startAge: 3, cast: duel('humans', 'undead') },
  setup: (s) => {
    line(s, 0, troop('humans', 3, 'mhmrgmrfr'), 2250, 80, 2);
    s.players[1]!.base.hp = s.players[1]!.base.maxHp * 0.2;
  },
  cues: [{ at: 2 - before, run: () => [{ player: 1, cmd: { k: 'surrender' } }] }],
  camera: travel({ x: 3080, zoom: 0.95 }, { x: 3150, zoom: 1.05 }, 4),
  bars: 'never',
});

export const SHOTS: Shot[] = [
  {
    id: 'bosse', seconds: 5.3, before: 0.4, loud: 1.2,
    match: { map: 'canyon', seed: 3, cast: duel('humans', 'humans') },
    setup: (s) => {
      enter(s, 0, 'humans_0_melee', 560, { y: 60 });
      enter(s, 1, 'humans_0_melee', 1690, { y: 62 });
    },
    camera: travel({ x: 1365, zoom: 1.45 }, { x: 1365, zoom: 1.7 }, 5.3),
    bars: 'never',
  },
  {
    id: 'titre', seconds: 3.4,
    match: { cast: duel('humans', 'humans') },
    camera: () => () => ({ x: 1930, zoom: 1 }),
    poster: {},
  },
  {
    id: 'ages', seconds: AGE * 6, before: 0.5, loud: 0.7,
    match: { map: 'canyon', seed: 9, cast: duel('humans', 'undead') },
    cues: Array.from({ length: 6 }, (_, age) => ({
      at: age * AGE,
      run: (s: SimState) => {
        line(s, 0, troop('humans', age as AgeId, 'mhrfms'), 330);
        if (age < 5) evolve(s, 0, AGE);
      },
    })),
    camera: travel({ x: 860, zoom: 0.92 }, { x: 960, zoom: 0.85 }, AGE * 6),
    captions: AGES_FR.map((text, i) => ({ from: i * AGE + (i ? 0.06 : 0.3), to: (i + 1) * AGE, text, place: 'top' as const, tone: i % 2 ? ('recit' as const) : ('bulle' as const) })),
    bars: 'never',
  },
  race('humains', 'tundra', 'humans', 'undead', 2, 'La Coalition', 'On a un plan. Enfin, on a un stylo.', 'recit'),
  race('reptiliens', 'jungle', 'reptiles', 'humans', 3, 'Les Écailleux', 'Sang froid. Bagarre chaude.', 'ok'),
  race('machines', 'scrapyard', 'machines', 'reptiles', 4, 'Les Rouages', 'Pièces détachées : les vôtres.', 'baffe'),
  race('morts', 'necropolis', 'undead', 'machines', 1, 'Les Refroidis', 'Mourir ? Déjà fait, merci.', 'neon'),
  {
    id: 'meteores', seconds: BAR, before: 1.4,
    match: { map: 'canyon', seed: 5, startAge: 0, cast: duel('humans', 'reptiles') },
    setup: (s) => {
      line(s, 0, troop('humans', 0, 'mhmr'), 900 + ASIDE);
      line(s, 1, troop('reptiles', 0, 'mmhrmfmrm'), 1180 - ASIDE, 60);
    },
    cues: [{ at: -0.9, run: () => [{ player: 0, cmd: { k: 'power', slot: 0, x: 2080 + ASIDE } }] }],
    camera: travel({ x: 2020 + ASIDE, zoom: 1.02 }, { x: 2060 + ASIDE, zoom: 1.2 }, BAR),
    bars: 'never',
  },
  {
    id: 'ruee', seconds: BAR, before: 1.4,
    match: { map: 'jungle', seed: 5, startAge: 2, cast: duel('reptiles', 'machines') },
    setup: (s) => {
      line(s, 0, troop('reptiles', 2, 'mhr'), 800 - ASIDE);
      line(s, 1, troop('machines', 2, 'mmhrmfmrh'), 1260 + ASIDE, 64);
    },
    cues: [{ at: -0.7, run: () => [{ player: 0, cmd: { k: 'power', slot: 2, x: 2000 - ASIDE } }] }],
    camera: travel({ x: 1880 - ASIDE, zoom: 0.98 }, { x: 2060 - ASIDE, zoom: 1.12 }, BAR),
    bars: 'never',
  },
  {
    id: 'laser', seconds: BAR, before: 1.4,
    match: { map: 'scrapyard', seed: 5, startAge: 5, cast: duel('machines', 'undead') },
    setup: (s) => {
      line(s, 0, troop('machines', 5, 'mhr'), 820 + ASIDE);
      line(s, 1, troop('undead', 5, 'mmhrmfmrh'), 1240 - ASIDE, 64);
    },
    cues: [{ at: -0.8, run: () => [{ player: 0, cmd: { k: 'power', slot: 0, x: 2030 + ASIDE } }] }],
    camera: travel({ x: 1990 + ASIDE, zoom: 0.98 }, { x: 2030 + ASIDE, zoom: 1.12 }, BAR),
    bars: 'never',
  },
  {
    id: 'recrute', seconds: BAR * 2, before: 2.2,
    match: { map: 'canyon', seed: 31, startAge: 1, cast: duel('humans', 'undead', undefined, 'Toi') },
    setup: (s) => {
      s.players[0]!.gold = 1500;
      line(s, 0, troop('humans', 1, 'mhrmr'), 520, 70);
      line(s, 1, troop('undead', 1, 'mmrhmfrm'), 1900, 66);
      // Commandées juste avant la première image : elles sortent pendant le plan.
      for (const role of ['fast', 'melee', 'heavy', 'melee', 'ranged'] as const) queue(s, 0, role);
    },
    camera: follow(1, 1, 1),
    play: [
      { at: 0.5, to: '.card.melee .card-main', click: true }, { at: 0.75, click: true }, { at: 1.15, to: '.card.ranged .card-main', click: true },
      { at: 1.6, to: '.card.heavy .card-main', click: true }, { at: 2.2, to: '.card.giant .card-main', click: true }, { at: 3.2, to: [1250, 640] },
    ],
    captions: [{ from: 0.1, to: 10, text: 'Tu recrutes.', place: 'side', tone: 'bulle', size: 100 }],
    crop: { x: 0, y: 360, w: 1280 },
  },
  {
    id: 'invente', seconds: BAR * 1.5, before: 3,
    match: { map: 'jungle', seed: 32, startAge: 2, cast: duel('reptiles', 'machines', undefined, 'Toi') },
    setup: (s) => {
      s.players[0]!.gold = 2600;
      s.players[0]!.techs.push('war_1');
      line(s, 0, troop('reptiles', 2, 'mhrmr'), 520, 70);
      line(s, 1, troop('machines', 2, 'mmrhm'), 1900, 66);
    },
    camera: follow(1, 1, 1),
    play: [{ at: 0.25, key: 't' }, { at: 1.35, to: '.piece.open', click: true }, { at: 2.4, to: [1100, 560] }],
    captions: [{ from: 0.1, to: 10, text: 'Tu inventes.', place: 'side', tone: 'bulle', size: 100 }],
    crop: { x: 0, y: 100, w: 1280 },
  },
  {
    id: 'batis', seconds: BAR * 2, before: 4,
    match: { map: 'scrapyard', seed: 34, startAge: 2, cast: duel('humans', 'undead', undefined, 'Toi') },
    setup: (s) => {
      s.players[0]!.gold = 2400;
      line(s, 0, troop('humans', 2, 'mhrmr'), 460, 60);
    },
    // Commandé avant la première image : les maçons finissent sous nos yeux.
    cues: [{ at: -3.4, run: () => [{ player: 0, cmd: { k: 'upgradeWall' } }] }],
    camera: () => () => ({ x: 900, zoom: 1 }),
    play: [
      { at: 0.45, to: '.socket.free:not(.shut)', click: true }, { at: 1.25, to: '.socket-menu .offer', click: true }, { at: 2.5, to: [1180, 760] },
    ],
    captions: [{ from: 0.1, to: 10, text: 'Tu bâtis.', place: 'side', tone: 'bulle', size: 100 }],
    crop: { x: 0, y: 360, w: 1280 },
  },
  {
    id: 'bombarde', seconds: BAR * 2, before: 2.4,
    match: { map: 'tundra', seed: 33, startAge: 4, cast: duel('machines', 'humans', undefined, 'Toi') },
    setup: (s) => {
      s.players[0]!.gold = 900;
      line(s, 0, troop('machines', 4, 'mhrmr'), 420, 70);
      line(s, 1, troop('humans', 4, 'mmrhmfrmmr'), 1960, 58);
    },
    camera: follow(1, 1, 1),
    play: [{ at: 0.45, to: '.power .power-main', click: true }, { at: 1.15, to: [1290, 720], click: true }, { at: 2.8, to: [1560, 560] }],
    captions: [{ from: 0.1, to: 10, text: 'Tu bombardes.', place: 'side', tone: 'bulle', size: 100 }],
    crop: { x: 560, y: 315, w: 1360 },
  },
  {
    // Le sursaut : la base passe sous 60 % de PV, bondit et envoie valser les assiégeants.
    id: 'sursaut', seconds: BAR * 2, before: 1.8, loud: 1.1,
    match: { map: 'tundra', seed: 18, startAge: 2, cast: duel('humans', 'reptiles') },
    setup: (s) => {
      const { base } = s.players[0]!;
      base.hp = base.maxHp * 0.75;
      troop('reptiles', 2, 'mmhmrmfmhrmrms').forEach((d, i) => place(s, 1, d, base.gate + 90 + i * 42, { y: 10 + ((i * 47) % 98), level: 1 + (i % 3) }));
    },
    // Le prochain coup est celui de trop : le sursaut tombe sur un temps fort, quelle que soit la solidité de la base.
    cues: [{ at: 1.55, run: (s) => { s.players[0]!.base.hp = s.players[0]!.base.maxHp * 0.6005; } }],
    camera: travel({ x: 560, zoom: 1.12 }, { x: 640, zoom: 1.0 }, BAR * 1.4),
    captions: [{ from: BAR * 1.05, to: BAR * 2 + 1, text: 'Même ta base cogne.', place: 'low', tone: 'baffe', size: 96 }],
    bars: 'never',
  },
  {
    id: 'geants', seconds: BAR * 2, before: 0.6,
    match: { map: 'necropolis', seed: 14, startAge: 4, cast: duel('reptiles', 'machines') },
    setup: (s) => {
      enter(s, 0, 'reptiles_4_giant', 1010 - ASIDE, { y: 70, level: 3 });
      enter(s, 1, 'machines_4_giant', 960 + ASIDE, { y: 74, level: 3 });
      line(s, 0, troop('reptiles', 4, 'mrhmr'), 800 - ASIDE, 80);
      line(s, 1, troop('machines', 4, 'mrhmr'), 760 + ASIDE, 80);
    },
    camera: travel({ x: 1945 - ASIDE, zoom: 1.02 }, { x: 1945 - ASIDE, zoom: 1.3 }, BAR * 2),
    captions: [{ from: 0.1, to: BAR * 2 + 1, text: '24 géants, 4 champions', place: 'low', tone: 'bulle' }],
    bars: 'never',
  },
  {
    id: 'trois', seconds: BAR * 3.5, before: 2.6, loud: 0.85,
    match: {
      map: 'canyon', seed: 41, startAge: 4,
      cast: (['humans', 'reptiles', 'machines', 'undead', 'machines', 'reptiles'] as const).map((r, i) => ({ name: `Joueur ${i + 1}`, race: r, color: [0, 1, 2, 3, 4, 5][i]! })),
    },
    setup: (s) => {
      const mid = s.width / 2;
      const waves = ['mrhmrf', 'mrsmhr'];
      s.players.forEach((p, i) => {
        const dir = p.team === 0 ? -1 : 1;
        waves.forEach((w, n) => troop(p.race, 4, w).forEach((d, k) => place(s, i, d, mid + dir * (210 + (i % 3) * 38 + n * 330 + k * 46), { y: 8 + ((k * 41 + i * 23 + n * 17) % 104), level: 1 + ((k + i) % 3) })));
      });
      place(s, 1, 'reptiles_4_giant', mid - 420, { y: 92, level: 3 });
      place(s, 4, 'machines_4_giant', mid + 450, { y: 88, level: 3 });
    },
    cues: [
      { at: 0.9, run: (s) => [{ player: 0, cmd: { k: 'power', slot: 0, x: s.width / 2 + 330 } }] },
      { at: 2.3, run: (s) => [{ player: 5, cmd: { k: 'power', slot: 2, x: s.width / 2 - 200 } }] },
    ],
    camera: () => (t, s) => ({ x: s.width / 2 + 20, zoom: 0.78 + 0.2 * ease(Math.min(1, t / (BAR * 3.5))) }),
    captions: [
      { from: 0.1, to: BAR * 1.75, text: 'Jusqu’à 3 contre 3', place: 'top', tone: 'bulle' },
      { from: BAR * 1.75 + 0.05, to: 20, text: 'En réseau local, ou contre l’ordinateur', place: 'top', tone: 'recit', size: 70 },
    ],
    bars: 'never',
  },
  fall('chute', 3.9, 1.5),
  { ...fall('rideau', 2.6, 1.5 + 3.9), whole: true, curtain: { close: 0.02 } },
  {
    id: 'fin', seconds: 5,
    match: { cast: duel('humans', 'humans') },
    camera: () => () => ({ x: 1930, zoom: 1 }),
    poster: { under: 'Dans ton navigateur, ou sur ton PC', note: 'Windows, Linux et Mac, jusqu’à 3 contre 3' },
  },
];

/** Musique du montage : chaque extrait entre sur un temps fort de son morceau, repéré à l'analyse. */
export interface Track { file: string; from: number; shot: string; after?: number; seconds: number; gain?: number; fadeIn?: number; fadeOut?: number }
const AGE_THEMES: [file: string, from: number][] = [['age0', 26.703], ['age1', 79.923], ['age2b', 106.51], ['age3', 9.671], ['age4', 79.505], ['age5', 14.083]];
const span = (from: string, to: string): number => {
  const ids = SHOTS.map((s) => s.id);
  return SHOTS.slice(ids.indexOf(from), ids.indexOf(to)).reduce((sum, s) => sum + s.seconds, 0);
};
export const SCORE: Track[] = [
  { file: 'menu', from: 8.046, shot: 'titre', seconds: 3.4, fadeOut: 0.25 },
  // Un âge, un thème. Le dernier se tait un instant avant la fin, pour que le suivant tombe d'un coup.
  ...AGE_THEMES.map(([file, from], i) => ({ file, from, shot: 'ages', after: i * AGE, seconds: i === 5 ? AGE - 0.32 : AGE + 0.04, fadeOut: i === 5 ? 0.12 : 0.05 })),
  { file: 'age5b', from: 59.083, shot: 'humains', seconds: span('humains', 'chute') + 0.55, fadeOut: 0.06 },
  { file: 'victory', from: 0, shot: 'fin', seconds: 5, fadeIn: 0.01, fadeOut: 1.4 },
];
