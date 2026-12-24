import { describe, expect, it } from 'vitest';
import { type Category, RULES, type Rule, VoiceLimiter } from '../../src/audio/voices';

/** Règles simples : tout est permis, sauf ce que le test resserre. */
const rules = (over: Partial<Record<Category, Partial<Rule>>>): Record<Category, Rule> =>
  Object.fromEntries((Object.keys(RULES) as Category[]).map((c) => [c, { max: 99, gap: 0, burst: 99, ...over[c] }])) as Record<Category, Rule>;

describe('répartition des voix', () => {
  it('respecte le maximum de sa famille et ne coupe jamais une voix aussi importante', () => {
    const l = new VoiceLimiter(rules({ hit: { max: 3 } }));
    for (let i = 0; i < 3; i++) expect(l.request('hit', `h${i}`, 10, 0, 1)).not.toBeNull();
    expect(l.request('hit', 'h3', 10, 0.1, 1)).toBeNull();
    expect(l.count('hit')).toBe(3);
    // Une autre famille n'est pas gênée
    expect(l.request('blast', 'b', 1, 0.1, 1)).not.toBeNull();
  });

  it('un son plus important prend la place du moins important, et dit lequel couper', () => {
    const l = new VoiceLimiter(rules({ hit: { max: 2 } }));
    const weak = l.request('hit', 'a', 3, 0, 1)!;
    l.request('hit', 'b', 8, 0, 1);
    const strong = l.request('hit', 'c', 9, 0.1, 1);
    expect(strong?.steal).toBe(weak.id);
    expect(l.count('hit')).toBe(2);
    // Il ne reste que des voix de priorité 8 et 9 : une 5 est refusée
    expect(l.request('hit', 'd', 5, 0.1, 1)).toBeNull();
  });

  it('laisse un son donner son attaque avant de le couper, sauf pour bien plus important', () => {
    const l = new VoiceLimiter(rules({ hit: { max: 1 } }));
    l.request('hit', 'a', 10, 0, 1);
    expect(l.request('hit', 'b', 14, 0.03, 1)).toBeNull();
    expect(l.request('hit', 'c', 40, 0.03, 1)).not.toBeNull();
    expect(l.request('hit', 'd', 44, 0.05, 1)).toBeNull();
    expect(l.request('hit', 'd', 44, 0.12, 1)).not.toBeNull();
  });

  it('une voix terminée libère sa place toute seule', () => {
    const l = new VoiceLimiter(rules({ voice: { max: 1 } }));
    expect(l.request('voice', 'a', 10, 0, 0.5)?.steal).toBeNull();
    expect(l.request('voice', 'b', 10, 0.4, 0.5)).toBeNull();
    expect(l.request('voice', 'b', 10, 0.51, 0.5)?.steal).toBeNull();
    expect(l.count()).toBe(1);
  });

  it('espace deux départs du même son, et l’écart peut être allongé son par son', () => {
    const l = new VoiceLimiter(rules({ shot: { gap: 0.05 } }));
    expect(l.request('shot', 'atk.bullet', 5, 1, 0.1)).not.toBeNull();
    expect(l.request('shot', 'atk.bullet', 5, 1.03, 0.1)).toBeNull();
    expect(l.request('shot', 'atk.arrow', 5, 1.03, 0.1)).not.toBeNull();
    expect(l.request('shot', 'atk.bullet', 5, 1.06, 0.1)).not.toBeNull();
    expect(l.request('shot', 'atk.bullet', 5, 1.2, 0.1, 0.3)).toBeNull();
    expect(l.request('shot', 'atk.bullet', 5, 1.4, 0.1, 0.3)).not.toBeNull();
  });

  it('limite les départs d’un même tick', () => {
    const l = new VoiceLimiter(rules({ swing: { burst: 2 } }));
    const ok = [0, 1, 2, 3].map((i) => l.request('swing', `s${i}`, 5, 2, 0.1) !== null);
    expect(ok).toEqual([true, true, false, false]);
    expect(l.request('swing', 's9', 5, 2.06, 0.1)).not.toBeNull();
  });

  it('un refus ne consomme rien : le même son passe dès qu’il y a de la place', () => {
    const l = new VoiceLimiter(rules({ hit: { max: 1, gap: 0.5 } }));
    l.request('hit', 'a', 10, 0, 0.1);
    expect(l.request('hit', 'b', 1, 0.05, 0.1)).toBeNull();
    expect(l.request('hit', 'b', 1, 0.11, 0.1)).not.toBeNull();
  });

  it('plafonne le total, toutes familles confondues', () => {
    const l = new VoiceLimiter(rules({}), 5);
    for (let i = 0; i < 5; i++) l.request(i % 2 ? 'hit' : 'shot', `k${i}`, 10 + i, 0, 1);
    expect(l.request('misc', 'm', 2, 0, 1)).toBeNull();
    expect(l.request('event', 'e', 90, 0, 1)?.steal).not.toBeNull();
    expect(l.count()).toBe(5);
  });

  it('avec les règles du jeu, une cohue de 400 sons par seconde reste sous les plafonds et laisse passer l’essentiel', () => {
    const l = new VoiceLimiter();
    let crits = 0;
    let heard = 0;
    let cut = 0;
    for (let i = 0; i < 4000; i++) {
      const now = i / 400;
      const star = i % 80 === 0;
      const v = star ? l.request('star', 'crit', 34, now, 0.4) : l.request('hit', `mat.${i % 9}`, 10 + (i % 7), now, 0.25);
      if (v && star) crits++;
      if (v && !star) heard++;
      if (v && v.steal !== null) cut++;
      for (const c of Object.keys(RULES) as Category[]) expect(l.count(c)).toBeLessThanOrEqual(RULES[c].max);
    }
    expect(crits).toBe(50);
    expect(heard).toBeGreaterThan(500);
    // La plupart des sons vont au bout : une mêlée hachée fatigue plus qu'une mêlée dense
    expect(cut).toBeLessThan(heard * 0.6);
  });
});
