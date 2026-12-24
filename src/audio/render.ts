import { rngOf } from './dsp/core';
import { type Finished, finish } from './dsp/shaping';
import { renderStem } from './music/arrange';
import type { ThemeId } from './music/score';
import { THEMES } from './music/themes';
import { SOUNDS, type SoundId } from './sfx/catalog';

/** Travaux de synthèse, identiques dans le Worker, dans la page (secours) et dans les outils Node. */
export type Job = { k: 'sound'; id: SoundId; variant: number } | { k: 'stem'; theme: ThemeId; index: number };

export function renderSound(id: SoundId, variant: number): Finished {
  const s = SOUNDS[id];
  return finish(s.make(rngOf(`${id}#${variant}`), variant), s.loud);
}

/** Exécute un travail par petites étapes : la page peut reprendre la main à chaque `yield`. */
export function* runJob(job: Job): Generator<void, Finished> {
  if (job.k === 'sound') return renderSound(job.id, job.variant);
  const theme = THEMES[job.theme];
  return { channels: yield* renderStem(theme, theme.stems[job.index]!, `${job.theme}.${job.index}`), apex: 0 };
}

export function runToEnd(job: Job): Finished {
  const g = runJob(job);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}
