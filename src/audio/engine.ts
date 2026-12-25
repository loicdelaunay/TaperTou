import type { AgeId, SimEvent, SimState } from '../sim/types';
import { insist } from '../app/assets';
import type { Settings } from '../app/contracts';
import { Bank } from './bank';
import type { AudioEngine, MusicScene, UiSound } from './contracts';
import { Director } from './director';
import { SR } from './dsp/core';
import { Forge } from './forge';
import { Mixer } from './mixer';
import type { Fetcher } from './music/manifest';
import { MusicPlayer } from './music/player';

export interface AudioOptions {
  /** Contexte imposé (tests hors ligne). Par défaut, un AudioContext créé au premier geste du joueur. */
  context?: BaseAudioContext;
  /** Dossier des musiques, avec la barre finale. */
  musicBase?: string;
  /** false : synthèse dans la page, sans Worker. */
  worker?: boolean;
  fetch?: Fetcher;
}

/** Assemble la banque, la table de mixage, le chef d'orchestre et la musique. */
export class GameAudio implements AudioEngine {
  private readonly forge: Forge;
  private readonly bank: Bank;
  private ctx: BaseAudioContext | null = null;
  private mixer: Mixer | null = null;
  private director: Director | null = null;
  private player: MusicPlayer | null = null;
  private settings: Pick<Settings, 'master' | 'music' | 'sfx' | 'voices' | 'gore'> = { master: 0.8, music: 0.6, sfx: 0.9, voices: true, gore: 2 };
  private scene: MusicScene = { k: 'silence' };
  /** L'application a-t-elle déjà donné une intensité ? Sinon on suit celle des combats entendus. */
  private told = false;
  /** Page cachée : les coups d'une partie qui continue ne doivent pas s'entasser, pour éclater tous à la fois au retour. */
  private hushed = false;

  constructor(private readonly options: AudioOptions = {}) {
    this.forge = new Forge(options.worker ?? true);
    this.bank = new Bank(this.forge);
    this.bank.start();
    if (options.context) this.wire(options.context);
  }

  async unlock(): Promise<void> {
    if (!this.ctx) this.wire(new AudioContext({ sampleRate: SR, latencyHint: 'interactive' }));
    const c = this.ctx;
    if (c instanceof AudioContext && c.state !== 'running') await c.resume();
  }

  hush(on: boolean): void {
    this.hushed = on;
    if (this.ctx instanceof AudioContext) void (on ? this.ctx.suspend() : this.ctx.resume()).catch(() => {});
  }

  private wire(ctx: BaseAudioContext): void {
    this.ctx = ctx;
    this.mixer = new Mixer(ctx);
    this.director = new Director(this.bank, this.mixer);
    this.player = new MusicPlayer(ctx, this.mixer.music, this.forge, this.options.musicBase ?? 'assets/music/', this.options.fetch ?? ((url) => insist(() => fetch(url))));
    this.apply();
    this.player.play(this.scene);
  }

  setSettings(s: Settings): void {
    this.settings = s;
    this.apply();
  }

  private apply(): void {
    this.mixer?.setVolumes(this.settings.master, this.settings.music, this.settings.sfx);
    if (!this.director) return;
    this.director.voices = this.settings.voices;
    this.director.gore = this.settings.gore;
  }

  ui(id: UiSound): void {
    this.director?.ui(id);
  }

  onTick(state: SimState, events: readonly SimEvent[], me: number, camX: number, span: number): void {
    const d = this.director;
    if (!d || this.hushed) return;
    d.onTick(state, events, me, camX, span);
    for (const e of events) {
      // L'âge suivant se prépare pendant la transformation : sa musique est prête quand elle s'achève
      if (e.k === 'evolveStart' && e.player === me) void this.player?.prepare({ k: 'battle', age: Math.min(5, state.players[me]!.age + 1) as AgeId });
    }
    if (!this.told) this.player?.intensity(d.heat);
  }

  music(scene: MusicScene): void {
    if (scene.k !== 'battle' && scene.k !== 'boss') this.told = false;
    this.scene = scene;
    this.player?.play(scene);
  }

  intensity(x: number): void {
    this.told = true;
    this.player?.intensity(x);
  }

  update(dtMs: number): void {
    this.player?.update(dtMs);
  }

  slowmo(factor: number, ms: number): void {
    this.mixer?.slowmo(factor, ms / 1000);
  }

  /** Travaux de synthèse encore en attente (outils et tests). */
  get pending(): number {
    return this.forge.pending;
  }

  dispose(): void {
    this.forge.close();
    if (this.ctx instanceof AudioContext) void this.ctx.close();
  }
}
