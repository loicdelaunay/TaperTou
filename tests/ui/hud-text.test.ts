import { afterEach, describe, expect, it } from 'vitest';
import { settings } from '../../src/app/store';
import { HUD, foeName } from '../../src/i18n/hud';
import {
  ARMOR_TYPES_FOR_TEST, MISSIONS, RACES, RACE_IDS, SHOP_ROLES, TECHS, TURRET_TYPES, UNITS, check, createMatch, unitCost,
  type DamageType, type DenyReason, type PlayerCommand, type SkillId, type SkillSpec,
} from './hud-harness';
import { countdown, int, pct, priceOf, secs, whyNot } from '../../src/ui/hud/format';
import { ARMOR_NAME, DAMAGE_NAME, ROLE_TEXT, SKILL_TEXT, describe as describeSkill } from '../../src/ui/hud/skills';
import { duel } from './hud-harness';

const speak = (lang: 'fr' | 'en'): void => {
  settings.value = { ...settings.value, lang };
};
afterEach(() => speak('fr'));

/** Toutes les compétences réellement utilisées dans le jeu, traits de race compris. */
const used: { from: string; k: SkillSpec }[] = [
  ...Object.values(UNITS).flatMap((u) => [...u.skills, ...(u.technique ? [u.technique] : [])].map((k) => ({ from: u.id, k }))),
  ...RACE_IDS.flatMap((r) => RACES[r].traits.map((k) => ({ from: r, k }))),
];

describe('fiches de compétences', () => {
  it('décrit chaque compétence du jeu, avec de vrais nombres, en français et en anglais', () => {
    for (const { from, k } of used) {
      const d = describeSkill(k);
      for (const text of [d.text.fr, d.text.en]) {
        const where = `${from} ${k.id} : ${text}`;
        expect(text, where).not.toMatch(/undefined|NaN|null|\[object|{|}|  /);
        expect(text, where).toMatch(/\.$/);
        expect(text.length, where).toBeLessThan(175);
        expect(text, where).not.toMatch(/ [.,]/);
      }
      expect(d.title.fr.length).toBeGreaterThan(2);
      expect(d.title.en.length).toBeGreaterThan(2);
    }
  });

  it('couvre aussi celles que personne n\'utilise encore', () => {
    const ids = new Set<SkillId>(used.map((u) => u.k.id));
    expect(Object.keys(SKILL_TEXT).length).toBeGreaterThanOrEqual(46);
    for (const id of ids) expect(SKILL_TEXT[id]).toBeDefined();
  });

  it('affiche la recharge raccourcie par les technologies', () => {
    const k: SkillSpec = { id: 'bash', cd: 10, dmg: 1.3, stun: 0.7 };
    expect(describeSkill(k).cd).toBe(10);
    expect(describeSkill(k, 0.8).cd).toBe(8);
    expect(describeSkill({ id: 'dodge', chance: 0.1 }).cd).toBeNull();
  });

  it('nomme tous les dégâts, toutes les armures et tous les rôles', () => {
    for (const t of ['slash', 'pierce', 'blunt', 'explosive', 'energy'] satisfies DamageType[]) expect(DAMAGE_NAME[t].fr && DAMAGE_NAME[t].en).toBeTruthy();
    for (const a of ARMOR_TYPES_FOR_TEST) expect(ARMOR_NAME[a].fr && ARMOR_NAME[a].en).toBeTruthy();
    for (const r of SHOP_ROLES) expect(ROLE_TEXT[r].good.fr && ROLE_TEXT[r].bad.en).toBeTruthy();
  });
});

describe('dictionnaire', () => {
  const entries = Object.entries(HUD) as [string, { fr: string; en: string }][];
  const holes = (s: string): string[] => [...s.matchAll(/{(\w+)}/g)].map((m) => m[1]!).sort();

  it('a chaque texte dans les deux langues, avec les mêmes paramètres', () => {
    for (const [key, { fr, en }] of entries) {
      expect(fr.trim(), key).toBe(fr);
      expect(en.trim(), key).toBe(en);
      expect(fr && en, key).toBeTruthy();
      expect(holes(fr), key).toEqual(holes(en));
    }
  });

  it('respecte la typographie française : espace avant les signes doubles, aucune avant en anglais', () => {
    for (const [key, { fr, en }] of entries) {
      expect(fr, key).not.toMatch(/[^\s\u00a0][!?;](?!\w)|\w:(?!\w)|\d%/);
      expect(en, key).not.toMatch(/ [!?;:%]/);
      expect(fr, key).not.toMatch(/"/);
    }
  });
});

describe('noms des adversaires', () => {
  it('se lisent dans les deux langues, dans toutes les missions et en survie', () => {
    const horde = createMatch({ ...duel(), mode: 'survival', players: duel().players.slice(0, 1) }).players.at(-1)!;
    const names = new Set([horde.name, ...MISSIONS.flatMap((m) => m.foes.map((f) => f.name))]);
    expect(names.size).toBeGreaterThan(8);
    for (const n of names) {
      expect(foeName(n, 'fr').length, n).toBeGreaterThan(3);
      // Kiki signe pareil partout ; les autres noms sont des jeux de mots, à refaire en anglais.
      if (n !== 'Kiki & Co') expect(foeName(n, 'en'), n).not.toBe(n);
    }
    // Un joueur ou une IA d'escarmouche garde le sien.
    expect(foeName('Zoé', 'en')).toBe('Zoé');
  });
});

describe('nombres et phrases', () => {
  it('n\'annonce jamais plus d\'or qu\'il n\'y en a', () => {
    expect(int(99.96, 'fr')).toBe('99');
    expect(int(1234.9, 'en')).toBe('1,234');
    expect(int(1234, 'fr')).toMatch(/^1\s234$/);
  });
  it('écrit pourcentages et durées comme dans la langue', () => {
    expect(pct(0.15, 'fr')).toBe('15\u00a0%');
    expect(pct(0.15, 'en')).toBe('15%');
    expect(pct(0.005, 'fr')).toBe('0,5\u00a0%');
    expect(secs(0.7, 'fr')).toBe('0,7\u00a0s');
    expect(countdown(1)).toBe('1\u00a0s');
    expect(countdown(0)).toBe('0\u00a0s');
  });
});

describe('refus', () => {
  const orders: PlayerCommand[] = [
    ...SHOP_ROLES.map((role) => ({ k: 'train', role }) as const), { k: 'evolve' }, { k: 'upgradeRole', role: 'melee' }, { k: 'upgradeWall' }, { k: 'upgradeTrap' }, { k: 'upgradeMine' },
    ...TURRET_TYPES.map((turret) => ({ k: 'buildTurret', socket: 0, turret }) as const), { k: 'upgradeTurret', socket: 0 }, { k: 'power', slot: 1, x: 100 },
    ...TECHS.slice(0, 6).map((t) => ({ k: 'research', tech: t.id }) as const),
  ];
  const reasons: DenyReason[] = ['gold', 'pop', 'queue', 'age', 'xp', 'max', 'cooldown', 'busy', 'locked', 'dead', 'mutator', 'invalid'];

  it('a une phrase pour chaque ordre et chaque raison, dans les deux langues', () => {
    const s = createMatch(duel());
    for (const lang of ['fr', 'en'] as const) {
      speak(lang);
      for (const cmd of orders) {
        for (const why of reasons) {
          const text = whyNot(s, s.players[0]!, cmd, why);
          expect(text.length, `${cmd.k} ${why}`).toBeGreaterThan(8);
          expect(text, `${cmd.k} ${why}`).not.toMatch(/hud\.|{|undefined|NaN/);
        }
      }
    }
  });

  it('dit combien il manque et quand ce sera bon', () => {
    const s = createMatch(duel());
    const p = s.players[0]!;
    p.gold = unitCost(p, 'giant') - 30;
    const cmd: PlayerCommand = { k: 'train', role: 'giant' };
    expect(check(s, p, cmd)).toBe('gold');
    expect(whyNot(s, p, cmd, 'gold')).toMatch(/^Il manque 30\sor, soit \d\ss d’attente$/);
    p.champion = { ...p.champion, status: 'dead', t: 23 * 20 };
    expect(whyNot(s, p, { k: 'train', role: 'champion' }, 'cooldown')).toBe('Le champion revient dans 23\u00a0s');
  });

  it('dit qu\'une pièce est fermée même quand une autre recherche tourne', () => {
    const s = createMatch(duel());
    const p = s.players[0]!;
    const [first, other, later] = [1, 1, 2].map((tier, i) => TECHS.find((t) => !t.race && t.tier === tier && t.branch === (i === 1 ? 'economy' : 'war'))!);
    p.research = { tech: first!.id, t: 100, total: 300, paid: 0 };
    const why = (t: typeof first): string => {
      const cmd: PlayerCommand = { k: 'research', tech: t!.id };
      const no = check(s, p, cmd);
      expect(no).toBe('busy');
      return whyNot(s, p, cmd, no!);
    };
    expect(why(other)).toBe('Une recherche est déjà en cours');
    expect(why(later)).toBe('Apprends d’abord la pièce précédente');
  });

  it('affiche exactement le prix que la simulation fera payer', () => {
    const s = createMatch(duel());
    const p = s.players[0]!;
    for (const cmd of orders) {
      const price = priceOf(p, cmd);
      if (price === 0) continue;
      p.gold = price;
      expect(check(s, p, cmd), cmd.k).not.toBe('gold');
      p.gold = price - 1;
      const no = check(s, p, cmd);
      if (no !== 'age' && no !== 'max' && no !== 'xp' && no !== 'locked' && no !== 'invalid') expect(no, cmd.k).toBe('gold');
    }
  });
});
