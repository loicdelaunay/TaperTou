import { SR } from './dsp/core';
import type { Forge } from './forge';
import { SOUNDS, SOUND_IDS, type SoundId } from './sfx/catalog';

/** Une variante prête à jouer. `apex` = instant le plus fort, en secondes. */
export interface Take {
  buffer: AudioBuffer;
  apex: number;
}

interface Shelf {
  takes: Take[];
  last: number;
}

/** Préparés dès le lancement : l'interface et le cœur du combat, communs à toutes les parties. */
const CORE = /^(ui|mat|atk|hit)\.|^(boom|slam|death|burst|shield)\b|^(crit|ricochet|parry|dodge|splat)$/;
/** Les pouvoirs portent aussi le préfixe hit. ; ils dépendent des races présentes, donc ils attendent. */
const POWER = /^hit\.(strike|supply|drop|swamp|stampede|emp|colossus|raise|reap)\b/;

/** Banque de bruitages, remplie peu à peu. Un son demandé avant d'être prêt passe devant les autres. */
export class Bank {
  private shelves = new Map<SoundId, Shelf>();

  constructor(private readonly forge: Forge) {}

  start(): void {
    this.prepare(SOUND_IDS.filter((id) => CORE.test(id) && !POWER.test(id)));
  }

  prepare(ids: readonly SoundId[]): void {
    for (const id of ids) {
      if (this.shelves.has(id) || !(id in SOUNDS)) continue;
      const shelf: Shelf = { takes: [], last: -1 };
      this.shelves.set(id, shelf);
      for (let variant = 0; variant < SOUNDS[id].n; variant++) {
        this.forge.add({ k: 'sound', id, variant }, (r) => {
          const buffer = new AudioBuffer({ length: r.channels[0]!.length, numberOfChannels: r.channels.length, sampleRate: SR });
          r.channels.forEach((c, i) => buffer.copyToChannel(c, i));
          shelf.takes.push({ buffer, apex: r.apex });
        });
      }
    }
  }

  /** Une variante au hasard, jamais deux fois de suite la même. null si rien n'est encore prêt. */
  pick(id: SoundId): Take | null {
    const shelf = this.shelves.get(id);
    if (!shelf || shelf.takes.length === 0) {
      this.prepare([id]);
      this.forge.hurry((j) => j.k === 'sound' && j.id === id);
      return null;
    }
    const n = shelf.takes.length;
    let i = Math.floor(Math.random() * n);
    if (n > 1 && i === shelf.last) i = (i + 1 + Math.floor(Math.random() * (n - 1))) % n;
    shelf.last = i;
    return shelf.takes[i]!;
  }
}
