import { describe, expect, it } from 'vitest';
import {
  COLORS, TITLES, colorOpen, favouriteRace, featOf, levelCost, levelInfo, levelOf, matchXp, missionOpen, newTitles, rewardColor, settleMatch, titleProgress, titleText, xpLines, xpStops,
  type Feat,
} from '../../src/app/profile';
import { DEFAULT_PROFILE } from '../../src/app/store';
import type { Profile } from '../../src/app/contracts';
import { MISSIONS, PLAYER_COLORS, createMatch, step, type MatchConfig, type PlayerSetup, type SimState } from '../../src/sim/index';

const fresh = (p: Partial<Profile> = {}): Profile => ({ ...structuredClone(DEFAULT_PROFILE), name: 'Test', ...p });
const human: PlayerSetup['controller'] = { kind: 'human' };
const seat = (team: 0 | 1, controller: PlayerSetup['controller'], slot = 0): PlayerSetup => ({ name: `J${team}${slot}`, title: '', team, slot, race: team === 0 ? 'humans' : 'undead', color: team * 3 + slot, controller });
const match = (config: Partial<MatchConfig> = {}): SimState =>
  createMatch({
    mode: 'skirmish', seed: 5, pace: 'normal', map: 'canyon', mutators: [], startAge: 0, maxAge: 5, missionId: null,
    players: [seat(0, human), seat(1, { kind: 'ai', difficulty: 'normal', personality: 'balanced' })], ...config,
  });
/** Partie terminée après `minutes`, avec ces chiffres pour le joueur 0. */
function done(minutes: number, winner: 0 | 1 | -1, stats: Partial<SimState['players'][0]['stats']> = {}, config: Partial<MatchConfig> = {}): SimState {
  const s = match(config);
  s.endTick = Math.round(minutes * 1200);
  // La mêlée continue derrière le rideau qui tombe : cela ne compte pas.
  s.tick = s.endTick + 120;
  s.winner = winner;
  Object.assign(s.players[0]!.stats, stats);
  return s;
}
const feat = (f: Partial<Feat> = {}): Feat => ({
  mode: 'skirmish', race: 'humans', won: true, minutes: 12, kills: 80, losses: 60, crits: 40, ricochets: 90, parries: 10, powers: 8, ages: 3, gold: 200, spent: 9000,
  base: 0.7, best: { kills: 9, level: 3 }, waves: 0, stars: 0, mutators: 0, challenge: 1, brutes: 0, humans: 1, ...f,
});

describe('niveaux', () => {
  it('commence au niveau 1 et monte exactement au seuil', () => {
    expect(levelInfo(0)).toEqual({ level: 1, into: 0, need: levelCost(1) });
    expect(levelOf(levelCost(1) - 1)).toBe(1);
    expect(levelInfo(levelCost(1))).toEqual({ level: 2, into: 0, need: levelCost(2) });
  });
  it('ne redescend jamais quand on gagne de l’XP', () => {
    let last = 1;
    for (let xp = 0; xp < 60000; xp += 37) {
      const { level, into, need } = levelInfo(xp);
      expect(level).toBeGreaterThanOrEqual(last);
      expect(into).toBeGreaterThanOrEqual(0);
      expect(into).toBeLessThan(need);
      last = level;
    }
    expect(last).toBeGreaterThan(25);
  });
  it('remplit la jauge sans jamais la faire reculer, niveau par niveau', () => {
    const top = levelCost(1);
    expect(xpStops(10, 90)).toEqual([10, 90]);
    expect(xpStops(10, 10)).toEqual([10]);
    expect(xpStops(top - 20, top + 30)).toEqual([top - 20, top - 1, top, top + 30]);
    expect(xpStops(top - 20, top)).toEqual([top - 20, top - 1, top]);
    const long = xpStops(0, 3000);
    for (let i = 1; i < long.length; i++) {
      const [a, b] = [levelInfo(long[i - 1]!), levelInfo(long[i]!)];
      // Soit la jauge avance dans son niveau, soit elle vient de se remplir et repart de zéro au suivant.
      if (b.level === a.level) expect(b.into).toBeGreaterThan(a.into);
      else expect([b.level, b.into, a.into]).toEqual([a.level + 1, 0, a.need - 1]);
    }
    expect(long.at(-1)).toBe(3000);
  });
  it('supporte une valeur abîmée', () => expect(levelInfo(-50).level).toBe(1));
});

describe('XP d’une partie', () => {
  it('ne rapporte rien au spectateur, ni à qui abandonne une partie en cours', () => {
    const s = done(10, 0);
    expect(featOf(s, -1)).toBeNull();
    s.winner = null;
    expect(featOf(s, 0)).toBeNull();
    expect(matchXp(null)).toBe(0);
  });
  it('compte comme perdue la partie quittée après la chute de sa base', () => {
    const s = done(10, 0);
    s.winner = null;
    s.players[0]!.alive = false;
    expect(featOf(s, 0)?.won).toBe(false);
  });
  it('s’arrête au coup final, pas à la chute du rideau', () => expect(featOf(done(5.95, 0), 0)!.minutes).toBeCloseTo(5.95));
  it('garde les vagues repoussées à qui quitte la survie avant de tomber', () => {
    const s = done(9, -1, { kills: 60 }, { mode: 'survival', players: [seat(0, human)] });
    s.winner = null;
    expect(featOf(s, 0)).toBeNull();
    s.survival!.cleared = 6;
    expect(featOf(s, 0)).toMatchObject({ won: null, waves: 6 });
    expect(settleMatch(fresh(), s, 0).profile.stats.bestWave).toBe(6);
  });
  it('ignore les parties d’une minute : pas de ferme à XP', () => expect(xpLines(feat({ minutes: 0.9 }))).toEqual([]));
  it('récompense la victoire selon la difficulté, sans mépriser la défaite', () => {
    const lost = matchXp(feat({ won: false }));
    const easy = matchXp(feat({ challenge: 0.6 }));
    const brutal = matchXp(feat({ challenge: 1.6 }));
    expect(lost).toBeGreaterThan(80);
    expect(easy).toBeGreaterThan(lost);
    expect(brutal).toBeGreaterThan(easy);
    // Une partie ne fait jamais gagner trois niveaux d'un coup.
    expect(brutal).toBeLessThan(levelCost(1) + levelCost(2));
  });
  it('plafonne le temps de jeu', () => expect(matchXp(feat({ minutes: 300 }))).toBe(matchXp(feat({ minutes: 30 }))));
  it('mesure le défi d’après le camp d’en face', () => {
    const players = [seat(0, human), seat(1, { kind: 'ai', difficulty: 'brutal', personality: 'rusher' }), seat(1, { kind: 'ai', difficulty: 'easy', personality: 'turtle' }, 1)];
    const f = featOf(done(10, 0, {}, { players }), 0)!;
    expect(f.challenge).toBeCloseTo(1.1);
    expect(f.brutes).toBe(1);
  });
  it('paie la survie à la vague', () => {
    const s = done(20, -1, { kills: 300 }, { mode: 'survival', players: [seat(0, human)] });
    s.survival!.cleared = 11;
    const f = featOf(s, 0)!;
    expect(f.won).toBeNull();
    expect(xpLines(f).find((l) => l.why === 'waves')?.xp).toBe(160);
    expect(xpLines(f).some((l) => l.why === 'win')).toBe(false);
  });
});

describe('titres', () => {
  it('a des identifiants uniques, transportables en réseau, et une seule sorte de condition', () => {
    expect(new Set(TITLES.map((t) => t.id)).size).toBe(TITLES.length);
    expect(TITLES.length).toBeGreaterThanOrEqual(30);
    for (const t of TITLES) {
      expect(t.id.length).toBeLessThanOrEqual(40);
      expect(Number(!!t.goal) + Number(!!t.feat), t.id).toBe(1);
      for (const text of [t.name, t.how]) for (const s of [text.fr, text.en]) expect(s.trim().length, t.id).toBeGreaterThan(2);
    }
  });
  it('ne donne que le titre de départ à un nouveau joueur', () => {
    expect(newTitles(fresh({ unlockedTitles: [] }), null)).toEqual(['rookie']);
    expect(newTitles(fresh(), null)).toEqual([]);
  });
  it('ne récompense pas un abandon immédiat', () => {
    expect(newTitles(fresh(), feat({ won: false, minutes: 0.2 }))).toEqual([]);
    expect(newTitles(fresh(), feat({ won: false }))).toEqual(['goodSport']);
  });
  it('affiche tel quel un titre inconnu', () => expect(titleText('titre-du-futur').fr).toBe('titre-du-futur'));
  it('peut tous se gagner, chacun par sa condition', () => {
    const rich = fresh({
      xp: 1e6, unlockedTitles: [],
      stats: { games: 999, wins: 999, kills: 1e5, losses: 1e5, ages: 999, crits: 1e5, ricochets: 1e5, bestWave: 99, byRace: Object.fromEntries(['humans', 'reptiles', 'machines', 'undead'].map((r) => [r, { games: 99, wins: 99 }])) },
      missions: Object.fromEntries(MISSIONS.map((m) => [m.id, 3])),
    });
    const got = new Set([
      ...newTitles(rich, null),
      ...newTitles(rich, feat({ won: false, gold: 12_000 })),
      ...newTitles(rich, feat({ brutes: 1, minutes: 5, base: 1, powers: 0, mutators: 5, humans: 2, parries: 50, best: { kills: 40, level: 5 } })),
      ...newTitles(rich, feat({ base: 0.05, minutes: 40, powers: 42 })),
    ]);
    expect(TITLES.filter((t) => !got.has(t.id)).map((t) => t.id)).toEqual([]);
  });
  it('les trente-six chandelles valent bien toute la campagne', () => {
    expect(titleProgress(TITLES.find((t) => t.id === 'candles')!, fresh())!.to).toBe(MISSIONS.length * 3);
  });
  it('ne montre jamais une progression au-delà du but', () => {
    const p = fresh({ stats: { ...DEFAULT_PROFILE.stats, wins: 80 } });
    for (const t of TITLES) {
      const g = titleProgress(t, p);
      if (g) expect(g.done).toBeLessThanOrEqual(g.to);
    }
  });
});

describe('couleurs', () => {
  it('nomme chaque couleur et en offre assez pour une partie à six', () => {
    expect(COLORS).toHaveLength(PLAYER_COLORS.length);
    expect(COLORS.filter((c) => c.level === 1)).toHaveLength(6);
  });
  it('s’ouvre avec les niveaux', () => {
    const late = COLORS.findIndex((c) => c.level > 1);
    expect(colorOpen(late, COLORS[late]!.level - 1)).toBe(false);
    expect(colorOpen(late, COLORS[late]!.level)).toBe(true);
    expect(colorOpen(99, 99)).toBe(false);
  });
});

describe('fin de partie', () => {
  it('range une victoire sans toucher au profil d’origine', () => {
    const before = fresh();
    const s = done(12, 0, { kills: 90, losses: 40, crits: 30, ricochets: 12, ageAt: [0, 4000, 9000, -1, -1, -1] });
    const { profile, result } = settleMatch(before, s, 0);
    expect(before.stats.games).toBe(0);
    expect(profile.stats).toMatchObject({ games: 1, wins: 1, kills: 90, losses: 40, crits: 30, ricochets: 12, ages: 2, byRace: { humans: { games: 1, wins: 1 } } });
    expect(profile.xp).toBe(result.xp);
    expect(result).toMatchObject({ won: true, levelBefore: 1, levelAfter: levelOf(result.xp) });
    expect(profile.unlockedTitles).toContain('firstWin');
    expect(result.unlocked).toContain('firstWin');
    expect(settleMatch(profile, s, 0).result.unlocked).not.toContain('firstWin');
  });
  it('annonce une défaite et une égalité pour ce qu’elles sont', () => {
    expect(settleMatch(fresh(), done(12, 1), 0).result.won).toBe(false);
    expect(settleMatch(fresh(), done(12, -1), 0).result.won).toBeNull();
  });
  it('laisse le spectateur intact', () => {
    const before = fresh();
    const { profile, result } = settleMatch(before, done(12, 0), -1);
    expect(profile).toEqual(before);
    expect(result).toMatchObject({ won: null, xp: 0, unlocked: [] });
  });
  it('débloque les couleurs des niveaux franchis', () => {
    const first = COLORS.findIndex((c) => c.level > 1 && c.level === Math.min(...COLORS.filter((q) => q.level > 1).map((q) => q.level)));
    let xp = 0;
    for (let n = 1; n < COLORS[first]!.level; n++) xp += levelCost(n);
    const { result } = settleMatch(fresh({ xp: xp - 1 }), done(12, 0), 0);
    expect(result.unlocked.map(rewardColor)).toContain(first);
  });
  it('garde le record de survie sans fausser le taux de victoire', () => {
    const s = done(20, -1, {}, { mode: 'survival', players: [seat(0, human)] });
    s.survival!.cleared = 8;
    const best = settleMatch(fresh(), s, 0).profile;
    expect(best.stats).toMatchObject({ games: 1, wins: 0, bestWave: 8, byRace: {} });
    s.survival!.cleared = 3;
    expect(settleMatch(best, s, 0).profile.stats.bestWave).toBe(8);
  });
  it('garde la meilleure note de chaque mission et clôt l’initiation', () => {
    const s = done(6, 0, {}, { mode: 'campaign', missionId: 'humans_1', players: [seat(0, human)] });
    const once = settleMatch(fresh({ missions: { humans_1: 3 } }), s, 0).profile;
    expect(once.missions.humans_1).toBe(3);
    const first = settleMatch(fresh(), s, 0).profile;
    expect(first.missions.humans_1).toBeGreaterThanOrEqual(1);
    expect(first.tutorialDone).toBe(true);
    s.winner = 1;
    expect(settleMatch(fresh(), s, 0).profile.missions).toEqual({});
  });
  it('accepte une vraie partie jouée jusqu’au bout', () => {
    const ai = (difficulty: 'hard' | 'easy'): PlayerSetup['controller'] => ({ kind: 'ai', difficulty, personality: 'balanced' });
    const s = match({ pace: 'fast', mutators: ['glassCannons'], players: [seat(0, ai('hard')), seat(1, ai('easy'))] });
    while (s.winner === null && s.tick < 40000) step(s, []);
    expect(s.winner).not.toBeNull();
    const { profile, result } = settleMatch(fresh(), s, 0);
    expect(Number.isInteger(profile.xp)).toBe(true);
    expect(result.xp).toBeGreaterThan(0);
    expect(JSON.parse(JSON.stringify(profile))).toEqual(profile);
  });
});

describe('peuple favori', () => {
  it('est le plus joué, et les Humains pour commencer', () => {
    expect(favouriteRace(fresh())).toBe('humans');
    const byRace = { undead: { games: 4, wins: 0 }, reptiles: { games: 2, wins: 2 } };
    expect(favouriteRace(fresh({ stats: { ...DEFAULT_PROFILE.stats, byRace } }))).toBe('undead');
  });
});

describe('campagne', () => {
  const route = [...MISSIONS].sort((a, b) => a.order - b.order).map((m) => m.id);
  it('ouvre les étapes une par une', () => {
    const p = fresh();
    expect(route.filter((id) => missionOpen(p, route, id))).toEqual([route[0]]);
    p.missions[route[0]!] = 1;
    expect(route.filter((id) => missionOpen(p, route, id))).toEqual(route.slice(0, 2));
  });
  it('laisse rejouer une mission réussie chez un ami, même hors de l’ordre', () => {
    const p = fresh({ missions: { [route[6]!]: 2 } });
    expect(missionOpen(p, route, route[6]!)).toBe(true);
    expect(missionOpen(p, route, route[7]!)).toBe(true);
    expect(missionOpen(p, route, route[3]!)).toBe(false);
    expect(missionOpen(p, route, 'inconnue')).toBe(false);
  });
});
