import type { Container, Renderer } from 'pixi.js';
import type { Settings } from '../../app/contracts';
import type { SimEvent, SimState } from '../../sim/index';
import type { FxHost, FxLayer } from '../contracts';
import { ofWave } from '../rally';
import { Beams } from './beams';
import { Blasts } from './blasts';
import { TickClock } from './clock';
import { Fx } from './context';
import { Impacts } from './impacts';
import { Moments } from './moments';
import { Powers } from './powers';
import { openSheets } from './sheets';
import { Shots } from './shots';
import { Skills } from './skills';
import { Statuses, Zones } from './statuses';

/**
 * Couche d'effets : traduit les événements de la simulation en papier. Chaque famille d'effets a son module ; tous
 * partagent la même réserve de morceaux (bits.ts) et le même contexte (context.ts).
 */
class Layer implements FxLayer {
  readonly back: Container;
  readonly front: Container;
  readonly signs: Container;
  readonly ready: Promise<void>;
  private readonly c: Fx;
  private readonly clock = new TickClock();
  private readonly shots: Shots;
  private readonly impacts: Impacts;
  private readonly blasts: Blasts;
  private readonly beams: Beams;
  private readonly skills: Skills;
  private readonly statuses: Statuses;
  private readonly zones: Zones;
  private readonly powers: Powers;
  private readonly moments: Moments;
  /** Sursaut d'une base pendant ce tick : son explosion et ses coups sont mis en scène d'un bloc. */
  private wave: Extract<SimEvent, { k: 'rally' }> | null = null;
  private loaded = false;

  constructor(renderer: Renderer, settings: Settings) {
    const c = (this.c = new Fx(renderer, settings));
    this.back = c.bits.back;
    this.front = c.bits.front;
    this.signs = c.bits.signs;
    this.shots = new Shots(c);
    this.impacts = new Impacts(c, this.shots);
    this.blasts = new Blasts(c, this.shots, this.impacts);
    this.beams = new Beams(c, this.shots);
    this.skills = new Skills(c, this.shots, this.impacts, this.beams);
    this.statuses = new Statuses(c, this.impacts);
    this.zones = new Zones(c, this.impacts);
    this.powers = new Powers({ c, shots: this.shots, impacts: this.impacts, blasts: this.blasts, beams: this.beams, skills: this.skills });
    this.moments = new Moments(c);
    this.ready = openSheets().then((s) => {
      c.sheets = s;
      c.bits.strip = s.piece.strip;
      // Envoyées tout de suite à la carte graphique : sinon la première explosion ferait sauter une image.
      for (const source of s.sources) renderer.texture?.initSource(source);
      this.loaded = true;
    });
  }

  onEvents(state: SimState, events: readonly SimEvent[], view: FxHost): void {
    if (!this.loaded) return;
    this.clock.beat();
    this.c.sync(state, view);
    this.shots.begin(state);
    this.wave = null;
    for (const e of events) this.play(e);
    this.statuses.sync(state);
    this.zones.sync(state);
    this.shots.finish();
    this.c.prune();
  }

  private play(e: SimEvent): void {
    switch (e.k) {
      case 'hit':
        // Une base qui s'effrite perd ses morceaux elle-même (bases/view.ts) : personne ne l'a frappée.
        if (e.by === 'crumble') return;
        return this.wave && ofWave(e, this.wave) ? this.moments.swept(e, this.wave) : this.impacts.hit(e);
      case 'ricochet': return this.shots.ricochet(e);
      case 'dodge': return this.impacts.dodge(e);
      case 'parry': return this.impacts.parry(e);
      case 'shot': return this.shots.launch(e);
      case 'beam': return this.beams.beam(e);
      case 'blast': return this.wave?.x === e.x && this.wave.r === e.r ? undefined : this.blasts.blast(e);
      case 'death': return this.impacts.death(e);
      case 'rise': return this.skills.rise(e);
      case 'save': return this.moments.save(e);
      case 'level': return this.impacts.level(e);
      case 'skill': return this.skills.play(e);
      case 'heal': return this.skills.heal(e);
      case 'effect': return this.statuses.announce(e);
      case 'gold': return this.moments.gold(e);
      case 'spawn': return this.moments.spawn(e);
      case 'evolve': return this.moments.evolve(e);
      case 'build': return this.moments.build(e);
      case 'trap': return this.moments.trap(e);
      case 'wallDown': return this.moments.wallDown(e);
      case 'rally':
        this.wave = e;
        return this.moments.rally(e);
      case 'baseDown': return this.moments.baseDown(e);
      case 'power': return this.powers.announce(e);
      case 'powerHit': return this.powers.hit(e);
      case 'outpost': return this.moments.outpost(e);
      case 'wave': return this.moments.wave(e);
      case 'waveClear': return this.moments.waveClear();
      case 'suddenDeath': return this.moments.suddenDeath();
      case 'end': return this.moments.end(e);
      case 'ping': return this.moments.ping(e);
      default:
        // Le reste (recherche, ordres refusés, dialogues, réactions) appartient à l'interface.
    }
  }

  update(dt: number, alpha?: number): void {
    const { c } = this;
    const a = this.clock.advance(dt, alpha);
    if (!this.loaded || !c.state) return;
    c.now = c.state.tick + a;
    c.update(dt);
    this.shots.update(dt, a);
    this.statuses.update(dt);
    this.zones.update(dt);
    this.skills.update(dt);
    this.powers.update(dt);
    this.moments.update(dt);
    c.bits.update(dt, c.locate);
  }

  setSettings(s: Settings): void {
    this.c.configure(s);
  }

  clear(): void {
    this.shots.clear();
    this.statuses.clear();
    this.zones.clear();
    this.skills.clear();
    this.powers.clear();
    this.c.clear();
    // En dernier : les pancartes rendent leurs images, plus personne ne doit les afficher.
    this.moments.clear();
    this.clock.reset();
  }
}

export const createFxLayer = (renderer: Renderer, settings: Settings): FxLayer => new Layer(renderer, settings);
