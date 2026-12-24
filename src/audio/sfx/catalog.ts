import type { RaceId, WeaponFx } from '../../sim/types';
import type { UiSound } from '../contracts';
import { ATTACKS } from './attacks';
import { CRIES, type Cry } from './cries';
import { HITS } from './hits';
import { MATERIALS, type Material } from './materials';
import { MOMENTS, type MomentId } from './moments';
import { POWER_SOUNDS, type PowerSound } from './powers';
import { SKILLS } from './skills';
import type { Recipe } from './types';
import { UI } from './ui';
import { WORLD, type WorldId } from './world';

export type SkillSound = keyof typeof SKILLS;
/** Nom d'un bruitage : `atk.sword` (élan ou tir), `hit.sword` (impact de l'arme), `mat.plate` (réponse de la cible)... */
export type SoundId =
  | `ui.${UiSound}` | `atk.${WeaponFx}` | `hit.${WeaponFx}` | `mat.${Material}` | `skill.${SkillSound}` | `cry.${RaceId}.${Cry}`
  | MomentId | WorldId | PowerSound;

const prefixed = (prefix: string, table: Readonly<Record<string, Recipe>>): [string, Recipe][] => Object.entries(table).map(([k, v]) => [`${prefix}.${k}`, v]);

/** Tous les bruitages, dans l'ordre où on les prépare : l'interface, le cœur du combat, puis le reste. */
export const SOUNDS = Object.fromEntries([
  ...prefixed('ui', UI),
  ...prefixed('mat', MATERIALS),
  ...prefixed('atk', ATTACKS),
  ...prefixed('hit', HITS),
  ...Object.entries(MOMENTS),
  ...Object.entries(CRIES).flatMap(([race, table]) => prefixed(`cry.${race}`, table)),
  ...Object.entries(WORLD),
  ...prefixed('skill', SKILLS),
  ...Object.entries(POWER_SOUNDS),
]) as Readonly<Record<SoundId, Recipe>>;

export const SOUND_IDS = Object.keys(SOUNDS) as readonly SoundId[];
