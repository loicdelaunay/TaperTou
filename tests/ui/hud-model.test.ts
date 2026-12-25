import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ring, tearsOf } from '../../src/ui/hud/cut';
import { rename } from '../../src/ui/hud/shop';
import { createMatch, duel, headless, spawnUnit, type SimEvent } from './hud-harness';

// Pas de navigateur ici : les animations sont réputées coupées.
beforeAll(() => vi.stubGlobal('matchMedia', () => ({ matches: true })));

const hitOnBase = (dst: number, dmg: number): SimEvent => ({ k: 'hit', x: 0, y: 0, z: 0, src: 1, dst, dstKind: 3, dmg, type: 'blunt', fx: 'club', crit: false, lethal: false, dir: 1, eff: 0 });

describe('annonces', () => {
  it('réserve la grande affiche à son propre changement d\'âge', () => {
    const { hud, emit } = headless();
    emit({ k: 'evolve', player: 1, age: 1 });
    expect(hud.billboard.tick(0)).toBeNull();
    expect(hud.notes.value.map((n) => n.key)).toEqual(['era1']);
    emit({ k: 'evolve', player: 0, age: 1 });
    expect(hud.billboard.tick(0)).toMatchObject({ k: 'era', player: 0, age: 1 });
  });

  it('présente un champion une seule fois en grand', () => {
    const { hud, state, emit } = headless();
    const enter = (): void => {
      const u = spawnUnit(state, state.players[1]!, 'undead_champion');
      emit({ k: 'spawn', unit: u.id, def: u.def, owner: 1, x: u.x, y: u.y });
    };
    enter();
    expect(hud.billboard.tick(0)).toMatchObject({ k: 'star', def: 'undead_champion', boss: false });
    hud.billboard.skip(0);
    expect(hud.billboard.tick(0)).toBeNull();
    enter();
    expect(hud.billboard.tick(5000)).toBeNull();
    expect(hud.notes.value.at(-1)!.key).toBe('star1');
  });

  it('prévient d\'une attaque hors champ, sans insister', () => {
    const { hud, camera, emit } = headless();
    emit(hitOnBase(0, 50));
    expect(hud.notes.value).toHaveLength(0); // la base est à l'écran : ça se voit
    camera.x += 4000;
    hud.now = 1000;
    emit(hitOnBase(0, 50));
    expect(hud.notes.value.map((n) => n.key)).toEqual(['attack']);
    const { id } = hud.notes.value[0]!;
    emit(hitOnBase(0, 50));
    expect(hud.notes.value[0]!.id).toBe(id);
    emit(hitOnBase(1, 50));
    expect(hud.notes.value).toHaveLength(1);
  });

  it('ne rabâche pas pendant un long siège, sauf s\'il tourne mal', () => {
    const { hud, state, camera, emit, sounds } = headless();
    camera.x += 4000;
    const { base } = state.players[0]!;
    const siege = (seconds: number): number => {
      const before = sounds.length;
      for (let i = 0; i < seconds; i++) {
        hud.now += 1000;
        emit(hitOnBase(0, 50));
      }
      return sounds.length - before;
    };
    expect(siege(60)).toBe(1);
    base.hp = base.maxHp * 0.8;
    expect(siege(60)).toBe(1);
    // Après un vrai répit, c'est une nouvelle attaque.
    hud.now += 30_000;
    expect(siege(10)).toBe(1);
  });

  it('dit les répliques une par une, et passe à la suivante d\'un clic', () => {
    const { hud, emit } = headless();
    const line = (fr: string): SimEvent => ({ k: 'dialog', portrait: 'humans_champion', name: { fr: 'Jeanne', en: 'Joan' }, text: { fr, en: fr } });
    emit(line('un'), line('deux'));
    expect(hud.speech.value!.text.fr).toBe('un');
    hud.nextSpeech();
    expect(hud.speech.value!.text.fr).toBe('deux');
    hud.nextSpeech();
    expect(hud.speech.value).toBeNull();
  });

  it('annonce une seule fois la chute d\'un champ de force, et laisse aller voir la base entre-temps', () => {
    const { hud, state, camera } = headless();
    const foe = state.players[1]!;
    foe.base.portal = { line: 1900, field: true };
    hud.refresh();
    expect(hud.notes.value).toHaveLength(0);
    hud.watch(1);
    expect(camera.x).toBe(hud.homeX(1));
    delete foe.base.portal;
    hud.refresh();
    hud.refresh();
    expect(hud.notes.value.map((n) => [n.key, n.tone, n.go])).toEqual([['field', 'good', hud.homeX(1)]]);
    // Un vrai portail, lui, n'est pas une base : on ne peut pas le suivre.
    foe.base.portal = { line: 1900 };
    camera.x = 0;
    hud.watch(1);
    expect(camera.x).toBe(0);
  });

  it('ne répète pas sans arrêt qu\'une armée est au complet', () => {
    const { hud } = headless();
    const told = (): number => hud.notes.value.length;
    hud.crowded();
    expect(told()).toBe(1);
    hud.dismiss(hud.notes.value[0]!.id);
    hud.now = 20_000;
    hud.crowded();
    expect(told()).toBe(0);
    hud.now = 200_000;
    hud.crowded();
    expect(told()).toBe(1);
  });

  it('ne garde jamais plus de quatre avis', () => {
    const { hud } = headless();
    for (let i = 0; i < 9; i++) hud.note({ key: `n${i}`, tone: 'info', text: `${i}` });
    expect(hud.notes.value).toHaveLength(4);
    expect(hud.notes.value.at(-1)!.text).toBe('8');
  });
});

describe('ordres', () => {
  it('n\'envoie que ce que la simulation acceptera, et ne touche jamais à l\'état', () => {
    const { hud, state, sent, sounds } = headless();
    const before = JSON.stringify(state);
    expect(hud.order({ k: 'train', role: 'melee' }, 'train')).toBe(true);
    expect(sent).toEqual([{ k: 'train', role: 'melee' }]);
    vi.stubGlobal('innerWidth', 1920);
    vi.stubGlobal('innerHeight', 1080);
    expect(hud.order({ k: 'train', role: 'giant' }, 'train')).toBe(false);
    expect(sent).toHaveLength(1);
    expect(sounds).toEqual(['train', 'error']);
    expect(hud.refusal.value!.text).toMatch(/^Il manque/);
    expect(JSON.stringify(state)).toBe(before);
  });

  it('un spectateur regarde sans rien commander', () => {
    const { hud, sent } = headless(createMatch(duel({}, ['humans', 'undead'], 2)), -1);
    expect(hud.acting).toBe(false);
    expect(hud.order({ k: 'train', role: 'melee' })).toBe(false);
    expect(sent).toHaveLength(0);
    hud.follow.value = 3;
    expect(hud.player.id).toBe(3);
  });

  it('éliminé, suit d\'office un allié encore debout', () => {
    const { hud, state, emit } = headless(createMatch(duel({}, ['humans', 'undead'], 2)), 0);
    state.players[0]!.alive = false;
    emit({ k: 'baseDown', player: 0, x: 0, by: 2 });
    expect(hud.acting).toBe(false);
    expect(hud.player.id).toBe(1);
  });

  it('la pause d\'un menu ne lève pas une pause déjà posée', () => {
    const { hud } = headless();
    hud.session.setPaused(true);
    hud.open('menu');
    hud.open('options');
    hud.back();
    expect(hud.panel.value).toBe('menu');
    hud.close();
    expect(hud.session.paused).toBe(true);
  });
});

describe('corde à linge', () => {
  let serial = 0;
  const fresh = (): number => ++serial;
  it('garde la même pince à chaque troupe quand la file avance, s\'allonge ou perd quelqu\'un', () => {
    const a = rename([], ['melee', 'ranged', 'melee', 'heavy'], fresh);
    expect(a.map((q) => q.id)).toEqual([1, 2, 3, 4]);
    const b = rename(a, ['ranged', 'melee', 'heavy', 'fast'], fresh);
    expect(b.map((q) => q.id)).toEqual([2, 3, 4, 5]);
    const c = rename(b, ['ranged', 'heavy', 'fast'], fresh);
    expect(c.map((q) => q.id)).toEqual([2, 4, 5]);
    expect(rename(c, [], fresh)).toEqual([]);
  });
});

describe('usure', () => {
  it('suit les PV de la base du joueur, par crans', () => {
    const { hud, state } = headless();
    expect(hud.wear.value).toBe(0);
    const { base } = state.players[0]!;
    const seen: number[] = [];
    for (const part of [0.95, 0.7, 0.45, 0.2, 0.02]) {
      base.hp = base.maxHp * part;
      hud.refresh();
      seen.push(hud.wear.value);
    }
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen[0]).toBe(0);
    expect(seen.at(-1)).toBe(1);
    state.players[1]!.base.hp = 1;
    base.hp = base.maxHp;
    hud.refresh();
    expect(hud.wear.value).toBe(0);
  });

  it('ouvre de plus en plus de déchirures, toujours les mêmes, sans jamais manger l\'étiquette', () => {
    const tears = tearsOf(12, 104, 122);
    expect(tearsOf(12, 104, 122)).toEqual(tears);
    const open = (d: number): number => tears.filter((t) => d > t.from).length;
    expect(open(0)).toBe(0);
    expect(open(0.5)).toBeGreaterThan(0);
    expect(open(1)).toBe(tears.length);
    for (const d of [0, 0.5, 1]) {
      const pts = ring(12, 104, 122, 5, 0, tears, d, 1);
      for (const [x, y] of pts) {
        expect(Number.isFinite(x + y)).toBe(true);
        expect(x).toBeGreaterThan(-12);
        expect(x).toBeLessThan(116);
        expect(y).toBeGreaterThan(-12);
        expect(y).toBeLessThan(134);
      }
      // Le cœur de l'étiquette, là où se lit le contenu, reste intact.
      const inner = pts.filter(([x, y]) => x > 32 && x < 72 && y > 38 && y < 84);
      expect(inner).toHaveLength(0);
    }
  });
});
