import { TICK_RATE, UNITS, type ArmorType, type DamageType, type EffectKind, type LText, type ShopRole, type SkillId, type SkillOf, type SkillSpec } from '../../sim/index';
import { type Lang, dec, pct, secs, times } from './format';

/**
 * Compétences en mots simples, avec leurs vrais nombres : ils viennent de la fiche de l'unité, jamais d'ici.
 * `title` sert quand la fiche ne donne pas de nom propre (traits de race).
 */
interface Entry<K extends SkillId> {
  title: LText;
  fr: (k: SkillOf<K>) => string;
  en: (k: SkillOf<K>) => string;
}

const L = (fr: string, en: string): LText => ({ fr, en });
const F: Lang = 'fr';
const E: Lang = 'en';

/** Ce que fait un effet posé sur un ennemi, pour finir une phrase : « ... et l'étourdit pendant 0,4 s ». */
function curse(l: Lang, k: EffectKind, p: number): string {
  const fr = l === 'fr';
  switch (k) {
    case 'poison': return fr ? 'empoisonne' : 'poisons';
    case 'burn': return fr ? 'enflamme' : 'sets on fire';
    case 'bleed': return fr ? 'fait saigner' : 'makes bleed';
    case 'slow': return fr ? `ralentit de ${pct(p, l)}` : `slows by ${pct(p, l)}`;
    case 'stun': return fr ? 'étourdit' : 'stuns';
    case 'root': return fr ? 'immobilise' : 'roots';
    case 'sunder': return fr ? 'ronge le blindage' : 'eats away armor';
    case 'weak': return fr ? `réduit les dégâts adverses de ${pct(p, l)}` : `cuts enemy damage by ${pct(p, l)}`;
    case 'fear': return fr ? 'fait fuir' : 'scares away';
    case 'mark': return fr ? `augmente les dégâts subis de ${pct(p, l)}` : `raises damage taken by ${pct(p, l)}`;
    default: return fr ? 'gêne' : 'hinders';
  }
}

/** Le poison ne blesse pas une machine : il ronge son blindage. */
const RUST = L('Les machines, elles, rouillent et perdent du blindage.', 'Machines rust instead and lose armor.');

const summoned = (id: string, l: Lang): string => {
  const def = UNITS[id];
  return def ? (l === 'fr' ? `« ${def.name.fr} »` : `"${def.name.en}"`) : id;
};
/** Morceaux de phrase présents seulement si la fiche les prévoit. */
const some = (list: (string | false | undefined)[], and: string): string => {
  const parts = list.filter((x): x is string => !!x);
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} ${and} ${parts.at(-1)}`;
};

export const SKILL_TEXT: { [K in SkillId]: Entry<K> } = {
  /* ── Actives ── */
  charge: {
    title: L('Charge', 'Charge'),
    fr: (k) => `Fonce sur un ennemi éloigné : premier coup à ${times(k.dmg, F)}${k.stun ? `, étourdit ${secs(k.stun, F)}` : ''}.`,
    en: (k) => `Rushes a distant enemy: first hit at ${times(k.dmg, E)}${k.stun ? `, stuns for ${secs(k.stun, E)}` : ''}.`,
  },
  bash: {
    title: L('Coup de massue', 'Bash'),
    fr: (k) => `Gros coup au contact : dégâts ${times(k.dmg, F)}, étourdit ${secs(k.stun, F)}.`,
    en: (k) => `Heavy close-range blow: ${times(k.dmg, E)} damage, stuns for ${secs(k.stun, E)}.`,
  },
  cleave: {
    title: L('Moulinet', 'Cleave'),
    fr: (k) => `Frappe tous les ennemis devant : dégâts ${times(k.dmg, F)}.`,
    en: (k) => `Hits every enemy in front: ${times(k.dmg, E)} damage.`,
  },
  leap: {
    title: L('Bond', 'Leap'),
    fr: (k) => `Bondit et atterrit dans le tas : dégâts ${times(k.dmg, F)} en zone${k.stun ? `, étourdit ${secs(k.stun, F)}` : ''}.`,
    en: (k) => `Leaps and lands on the crowd: ${times(k.dmg, E)} area damage${k.stun ? `, stuns for ${secs(k.stun, E)}` : ''}.`,
  },
  volley: {
    title: L('Rafale', 'Volley'),
    fr: (k) => `${k.count} tirs d'un coup, répartis sur plusieurs cibles : dégâts ${times(k.dmg, F)} chacun.`,
    en: (k) => `${k.count} shots at once, spread over several targets: ${times(k.dmg, E)} damage each.`,
  },
  aimed: {
    title: L('Tir visé', 'Aimed shot'),
    fr: (k) => `Prend le temps de viser : critique garanti, dégâts ${times(k.dmg, F)}, perce bien mieux le blindage.`,
    en: (k) => `Takes time to aim: guaranteed crit, ${times(k.dmg, E)} damage, much better against armor.`,
  },
  grenade: {
    title: L('Lancer', 'Throw'),
    fr: (k) => `Lancer sur un groupe : dégâts ${times(k.dmg, F)} en zone (${DAMAGE_NAME[k.type].fr})${k.effect ? `. ${upper(curse(F, k.effect, k.p ?? 0.2))} pendant ${secs(k.dur ?? 2, F)}` : ''}.`,
    en: (k) => `Thrown at a group: ${times(k.dmg, E)} area damage (${DAMAGE_NAME[k.type].en})${k.effect ? `. ${upper(curse(E, k.effect, k.p ?? 0.2))} for ${secs(k.dur ?? 2, E)}` : ''}.`,
  },
  heal: {
    title: L('Soin', 'Heal'),
    fr: (k) => `Soigne ${k.count > 1 ? `les ${k.count} alliés les plus blessés` : 'l\'allié le plus blessé'} : ${pct(k.amount, F)} de leurs PV. Pas les machines.`,
    en: (k) => `Heals the ${k.count > 1 ? `${k.count} most wounded allies` : 'most wounded ally'} for ${pct(k.amount, E)} of their HP. Not machines.`,
  },
  repair: {
    title: L('Réparation', 'Repair'),
    fr: (k) => `Répare une machine alliée (${pct(k.amount, F)} de ses PV) ou, à défaut, la base et le mur (${pct(k.amount / 10, F)}).`,
    en: (k) => `Repairs an allied machine (${pct(k.amount, E)} HP) or, failing that, the base and wall (${pct(k.amount / 10, E)}).`,
  },
  warcry: {
    title: L('Cri de guerre', 'War cry'),
    fr: (k) => `Motive les alliés proches pendant ${secs(k.dur, F)} : +${pct(k.dmg, F)} de dégâts${k.haste > 0 ? `, +${pct(k.haste, F)} de cadence` : ''}.`,
    en: (k) => `Fires up nearby allies for ${secs(k.dur, E)}: +${pct(k.dmg, E)} damage${k.haste > 0 ? `, +${pct(k.haste, E)} attack speed` : ''}.`,
  },
  taunt: {
    title: L('Provocation', 'Taunt'),
    fr: (k) => `Les ennemis proches ne visent plus que lui pendant ${secs(k.dur, F)}, et son blindage grimpe.`,
    en: (k) => `Nearby enemies attack nobody else for ${secs(k.dur, E)}, and its armor goes way up.`,
  },
  stomp: {
    title: L('Onde de choc', 'Shockwave'),
    fr: (k) => `Frappe le sol tout autour : dégâts ${times(k.dmg, F)}, étourdit ${secs(k.stun, F)} et repousse.`,
    en: (k) => `Pounds the ground all around: ${times(k.dmg, E)} damage, stuns for ${secs(k.stun, E)} and knocks back.`,
  },
  flame: {
    title: L('Souffle de feu', 'Fire breath'),
    fr: (k) => `Crache du feu devant soi : dégâts ${times(k.dmg, F)}, puis brûlure pendant ${secs(k.dur, F)}.`,
    en: (k) => `Breathes fire forward: ${times(k.dmg, E)} damage, then burns for ${secs(k.dur, E)}.`,
  },
  net: {
    title: L('Filet', 'Net'),
    fr: (k) => `Immobilise une cible pendant ${secs(k.dur, F)}.`,
    en: (k) => `Pins a target in place for ${secs(k.dur, E)}.`,
  },
  summon: {
    title: L('Renforts', 'Backup'),
    fr: (k) => `Appelle ${k.count} ${summoned(k.unit, F)} pendant ${secs(k.life, F)} (${k.max} au maximum).`,
    en: (k) => `Calls ${k.count} ${summoned(k.unit, E)} for ${secs(k.life, E)} (${k.max} at most).`,
  },
  barrier: {
    title: L('Bouclier', 'Barrier'),
    fr: (k) => `Protège les alliés proches : bouclier de ${pct(k.amount, F)} de leurs PV pendant ${secs(k.dur, F)}.`,
    en: (k) => `Protects nearby allies: shield worth ${pct(k.amount, E)} of their HP for ${secs(k.dur, E)}.`,
  },
  emp: {
    title: L('Impulsion', 'Pulse'),
    fr: (k) => `Détruit les boucliers et étourdit : ${secs(k.stun, F)} les machines, ${secs(k.stun * 0.4, F)} les autres.${k.dmg > 0 ? ` Dégâts ${times(k.dmg, F)}.` : ''}`,
    en: (k) => `Destroys shields and stuns: ${secs(k.stun, E)} for machines, ${secs(k.stun * 0.4, E)} for others.${k.dmg > 0 ? ` ${times(k.dmg, E)} damage.` : ''}`,
  },
  smoke: {
    title: L('Fumigène', 'Smoke'),
    fr: (k) => `Cache les alliés proches : ${pct(k.dodge, F)} d'esquive en plus pendant ${secs(k.dur, F)}.`,
    en: (k) => `Hides nearby allies: ${pct(k.dodge, E)} more dodge for ${secs(k.dur, E)}.`,
  },
  execute: {
    title: L('Coup de grâce', 'Finisher'),
    fr: (k) => `Achève d'un coup une cible au contact sous ${pct(k.threshold, F)} de PV. Les plus gros prennent ${times(2.5, F)}.`,
    en: (k) => `Instantly finishes a nearby target below ${pct(k.threshold, E)} HP. Big ones take ${times(2.5, E)} instead.`,
  },
  drain: {
    title: L('Aspiration', 'Drain'),
    fr: (k) => `Aspire la vie à distance : dégâts ${times(k.dmg, F)}, dont ${pct(k.heal, F)} le soignent.`,
    en: (k) => `Sucks life from afar: ${times(k.dmg, E)} damage, ${pct(k.heal, E)} of it heals the caster.`,
  },
  raise: {
    title: L('Réveil des morts', 'Raise dead'),
    fr: (k) => `Relève jusqu'à ${k.count} cadavres proches, des deux camps, pendant ${secs(k.life, F)}.`,
    en: (k) => `Raises up to ${k.count} nearby corpses, from both sides, for ${secs(k.life, E)}.`,
  },
  cloud: {
    title: L('Zone', 'Cloud'),
    fr: (k) => `Couvre un groupe ${k.effect === 'burn' ? 'de flammes' : 'd\'un nuage toxique'} pendant ${secs(k.dur, F)} : dégâts ${times(k.dps, F)} par seconde.${k.effect === 'poison' ? ` ${RUST.fr}` : ''}`,
    en: (k) => `Covers a group in ${k.effect === 'burn' ? 'flames' : 'a toxic cloud'} for ${secs(k.dur, E)}: ${times(k.dps, E)} damage per second.${k.effect === 'poison' ? ` ${RUST.en}` : ''}`,
  },
  barrage: {
    title: L('Pilonnage', 'Barrage'),
    fr: (k) => `Pluie de ${k.count} projectiles sur un groupe : dégâts ${times(k.dmg, F)} en zone pour chacun.`,
    en: (k) => `Rains ${k.count} projectiles on a group: ${times(k.dmg, E)} area damage each.`,
  },
  blink: {
    title: L('Dans le dos', 'Backstab'),
    fr: (k) => `Surgit dans le dos d'un ennemi éloigné, un tireur de préférence : critique à ${times(k.dmg, F)}.`,
    en: (k) => `Pops up behind a distant enemy, ideally a shooter: crit at ${times(k.dmg, E)}.`,
  },
  mark: {
    title: L('Cible désignée', 'Marked'),
    fr: (k) => `Désigne une cible : elle subit ${pct(k.amp, F)} de dégâts en plus pendant ${secs(k.dur, F)}.`,
    en: (k) => `Marks a target: it takes ${pct(k.amp, E)} more damage for ${secs(k.dur, E)}.`,
  },
  overcharge: {
    title: L('Surchauffe', 'Overcharge'),
    fr: (k) => `Se surpasse pendant ${secs(k.dur, F)} : ${some([k.haste > 0 && `+${pct(k.haste, F)} de cadence`, k.dmg > 0 && `+${pct(k.dmg, F)} de dégâts`], 'et')}. Y laisse ${pct(k.self, F)} de ses PV.`,
    en: (k) => `Goes all out for ${secs(k.dur, E)}: ${some([k.haste > 0 && `+${pct(k.haste, E)} attack speed`, k.dmg > 0 && `+${pct(k.dmg, E)} damage`], 'and')}. Costs ${pct(k.self, E)} of its HP.`,
  },

  /* ── Passives ── */
  parry: {
    title: L('Parade', 'Parry'),
    fr: (k) => `Bloque ${pct(k.chance, F)} des coups de mêlée${k.counter > 0 ? ` et riposte à ${times(k.counter, F)}` : ''}.`,
    en: (k) => `Blocks ${pct(k.chance, E)} of melee hits${k.counter > 0 ? ` and strikes back at ${times(k.counter, E)}` : ''}.`,
  },
  dodge: {
    title: L('Esquive', 'Dodge'),
    fr: (k) => `Évite ${pct(k.chance, F)} des coups et des tirs. Pas les explosions.`,
    en: (k) => `Avoids ${pct(k.chance, E)} of hits and shots. Not explosions.`,
  },
  regen: {
    title: L('Régénération', 'Regeneration'),
    fr: (k) => `Récupère ${pct(k.rate, F)} de ses PV par seconde, tout le temps.`,
    en: (k) => `Recovers ${pct(k.rate, E)} of its HP per second, all the time.`,
  },
  thorns: {
    title: L('Épines', 'Thorns'),
    fr: (k) => `Renvoie ${pct(k.ratio, F)} des dégâts de mêlée à l'envoyeur.`,
    en: (k) => `Sends ${pct(k.ratio, E)} of melee damage back to the attacker.`,
  },
  lifesteal: {
    title: L('Vol de vie', 'Lifesteal'),
    fr: (k) => `Se soigne de ${pct(k.ratio, F)} des dégâts infligés.`,
    en: (k) => `Heals for ${pct(k.ratio, E)} of the damage dealt.`,
  },
  venom: {
    title: L('Venin', 'Venom'),
    fr: (k) => `Chaque coup empoisonne : ${pct(k.dps, F)} des dégâts en plus par seconde, pendant ${secs(k.dur, F)}. ${RUST.fr}`,
    en: (k) => `Every hit poisons: ${pct(k.dps, E)} extra damage per second for ${secs(k.dur, E)}. ${RUST.en}`,
  },
  ignite: {
    title: L('Coups brûlants', 'Ignite'),
    fr: (k) => `Chaque coup enflamme : ${pct(k.dps, F)} des dégâts en plus par seconde, pendant ${secs(k.dur, F)}.`,
    en: (k) => `Every hit sets on fire: ${pct(k.dps, E)} extra damage per second for ${secs(k.dur, E)}.`,
  },
  bleed: {
    title: L('Coupures', 'Bleed'),
    fr: (k) => `Chaque coup fait saigner : ${pct(k.dps, F)} des dégâts en plus par seconde, pendant ${secs(k.dur, F)}.`,
    en: (k) => `Every hit makes bleed: ${pct(k.dps, E)} extra damage per second for ${secs(k.dur, E)}.`,
  },
  sunder: {
    title: L('Brise-blindage', 'Sunder'),
    fr: (k) => `Chaque coup ronge le blindage de la cible pendant ${secs(k.dur, F)}.`,
    en: (k) => `Every hit eats away the target's armor for ${secs(k.dur, E)}.`,
  },
  rage: {
    title: L('Rage', 'Rage'),
    fr: (k) => `Sous la moitié de ses PV, voit rouge : jusqu'à ${some([k.dmg > 0 && `+${pct(k.dmg, F)} de dégâts`, k.haste > 0 && `+${pct(k.haste, F)} de cadence`], 'et')}.`,
    en: (k) => `Below half HP, sees red: up to ${some([k.dmg > 0 && `+${pct(k.dmg, E)} damage`, k.haste > 0 && `+${pct(k.haste, E)} attack speed`], 'and')}.`,
  },
  deathblast: {
    title: L('Explose en mourant', 'Death blast'),
    fr: (k) => `Explose en mourant : dégâts autour de lui égaux à ${pct(k.dmg, F)} de ses PV.`,
    en: (k) => `Blows up on death: damage around it worth ${pct(k.dmg, E)} of its HP.`,
  },
  reanimate: {
    title: L('Pas tout à fait mort', 'Not quite dead'),
    fr: (k) => `${pct(k.chance, F)} de chances de se relever avec ${pct(k.hp, F)} de ses PV.`,
    en: (k) => `${pct(k.chance, E)} chance to rise again with ${pct(k.hp, E)} of its HP.`,
  },
  formation: {
    title: L('Formation', 'Formation'),
    fr: (k) => `+${pct(k.armor, F)} de blindage par allié de son peuple à ses côtés (${k.max} au maximum).`,
    en: (k) => `+${pct(k.armor, E)} armor per ally of its people nearby (${k.max} at most).`,
  },
  aura: {
    title: L('Présence', 'Aura'),
    fr: (k) => `Les alliés proches gagnent ${some([k.dmg && `+${pct(k.dmg, F)} de dégâts`, k.haste && `+${pct(k.haste, F)} de cadence`, k.armor && `+${pct(k.armor, F)} de blindage`, k.regen && `${pct(k.regen, F)} de PV par seconde`] as (string | undefined)[], 'et')}.`,
    en: (k) => `Nearby allies gain ${some([k.dmg && `+${pct(k.dmg, E)} damage`, k.haste && `+${pct(k.haste, E)} attack speed`, k.armor && `+${pct(k.armor, E)} armor`, k.regen && `${pct(k.regen, E)} HP per second`] as (string | undefined)[], 'and')}.`,
  },
  siege: {
    title: L('Démolition', 'Siege'),
    fr: (k) => `Dégâts ${times(k.mul, F)} contre les murs et les bases.`,
    en: (k) => `${times(k.mul, E)} damage against walls and bases.`,
  },
  hunter: {
    title: L('Chasse aux gros', 'Big game hunter'),
    fr: (k) => `Dégâts ${times(k.mul, F)} contre les lourds, les géants et les champions.`,
    en: (k) => `${times(k.mul, E)} damage against heavies, giants and champions.`,
  },
  trample: {
    title: L('Piétinement', 'Trample'),
    fr: (k) => `Roule sur tout ce qu'il croise : dégâts ${times(k.dmg, F)} et bousculade à chaque passage.`,
    en: (k) => `Runs over whatever is in the way: ${times(k.dmg, E)} damage and a shove each time.`,
  },
  dread: {
    title: L('Sale tête', 'Scary face'),
    fr: (k) => `Les ennemis proches font ${pct(k.weak, F)} de dégâts en moins. Les machines s'en fichent.`,
    en: (k) => `Nearby enemies deal ${pct(k.weak, E)} less damage. Machines do not care.`,
  },
  frenzy: {
    title: L('Frénésie', 'Frenzy'),
    fr: (k) => `Après chaque élimination : +${pct(k.haste, F)} de cadence pendant ${secs(k.dur, F)}.`,
    en: (k) => `After every kill: +${pct(k.haste, E)} attack speed for ${secs(k.dur, E)}.`,
  },
  shell: {
    title: L('Carapace', 'Shell'),
    fr: (k) => `${pct(k.ricochet, F)} de ricochets en plus, et les tirs font ${pct(k.reduce, F)} de dégâts en moins.`,
    en: (k) => `${pct(k.ricochet, E)} more ricochets, and shots deal ${pct(k.reduce, E)} less damage.`,
  },
  laststand: {
    title: L('Dernier souffle', 'Last stand'),
    fr: (k) => `Survit une fois à un coup mortel, avec ${pct(k.hp, F)} de ses PV.`,
    en: (k) => `Survives a killing blow once, with ${pct(k.hp, E)} of its HP.`,
  },
};

const upper = (s: string): string => s[0]!.toUpperCase() + s.slice(1);

export interface SkillInfo {
  title: LText;
  text: LText;
  /** Secondes de recharge, null pour une capacité permanente. */
  cd: number | null;
}

/** Description complète d'une compétence. `cdMul` = réduction de recharge obtenue par les technologies. */
export function describe(k: SkillSpec, cdMul = 1): SkillInfo {
  // L'entrée correspond toujours à k.id ; TypeScript ne sait pas relier les deux unions.
  const e = SKILL_TEXT[k.id] as unknown as Entry<SkillId>;
  return { title: k.name ?? e.title, text: { fr: e.fr(k as never), en: e.en(k as never) }, cd: 'cd' in k ? Math.round(k.cd * cdMul * 10) / 10 : null };
}

/* ───────────────────────── Vocabulaire du combat ───────────────────────── */

export const DAMAGE_NAME: Record<DamageType, LText> = {
  slash: L('tranchant', 'slashing'),
  pierce: L('perforant', 'piercing'),
  blunt: L('contondant', 'blunt'),
  explosive: L('explosif', 'explosive'),
  energy: L('énergie', 'energy'),
};
export const DAMAGE_ICON: Record<DamageType, string> = { slash: 'slash', pierce: 'thrust', blunt: 'blunt', explosive: 'explosive', energy: 'energy' };

/** Au pluriel ou collectif, pour « Efficace contre … ». */
export const ARMOR_NAME: Record<ArmorType, LText> = {
  flesh: L('peau nue', 'bare skin'),
  leather: L('cuir', 'leather'),
  mail: L('mailles', 'mail'),
  plate: L('plaques', 'plate'),
  shield: L('bouclier', 'shield'),
  structure: L('murs et bases', 'walls and bases'),
};
export const ARMOR_ICON: Record<ArmorType, string> = { flesh: 'flesh', leather: 'leather', mail: 'mail', plate: 'plate', shield: 'shield', structure: 'wall' };

export const ROLE_TEXT: Record<ShopRole, { name: LText; good: LText; bad: LText }> = {
  melee: {
    name: L('Mêlée', 'Melee'),
    good: L('Tient la ligne sans ruiner personne.', 'Holds the line on a budget.'),
    bad: L('Craint les attaques de zone et les lourds.', 'Fears area attacks and heavies.'),
  },
  ranged: {
    name: L('Tireur', 'Shooter'),
    good: L('Fait mal de loin, bien à l\'abri derrière les autres.', 'Hurts from afar, safely behind the others.'),
    bad: L('Craint les rapides et le blindage, qui fait ricocher ses tirs.', 'Fears fast units and armor that bounces its shots.'),
  },
  heavy: {
    name: L('Lourd', 'Heavy'),
    good: L('Encaisse, assomme et frappe plusieurs cibles.', 'Soaks up hits, stuns and strikes several targets.'),
    bad: L('Lent. Craint l\'énergie et les coups contondants.', 'Slow. Fears energy and blunt damage.'),
  },
  fast: {
    name: L('Rapide', 'Fast'),
    good: L('File droit sur les tireurs et les spéciaux.', 'Goes straight for shooters and specials.'),
    bad: L('Craint les armes perforantes et les lourds.', 'Fears piercing weapons and heavies.'),
  },
  special: {
    name: L('Spécial', 'Special'),
    good: L('Soigne, gêne ou renforce : vaut surtout par sa compétence.', 'Heals, hinders or boosts: the skill is the point.'),
    bad: L('Fragile. À garder derrière les autres.', 'Fragile. Keep it behind the others.'),
  },
  giant: {
    name: L('Géant', 'Giant'),
    good: L('Change une bataille et rase les bases.', 'Turns a battle around and flattens bases.'),
    bad: L('Hors de prix. Craint les brise-blindage.', 'Costs a fortune. Fears armor breakers.'),
  },
  champion: {
    name: L('Champion', 'Champion'),
    good: L('Unique, trois compétences, garde ses étoiles après sa mort.', 'One of a kind, three skills, keeps its stars after death.'),
    bad: L('Long à revenir quand il tombe.', 'Takes a while to come back.'),
  },
};

/** Cadence lisible : coups par seconde, rafales comprises. */
export const shotsPerSecond = (w: { cooldown: number; burst?: number }, haste: number): number => ((w.burst ?? 1) * haste) / w.cooldown;

/** Vitesse de marche en mots. */
export function speedWord(pxPerTick: number): LText {
  const v = pxPerTick * TICK_RATE;
  if (v < 50) return L('très lente', 'very slow');
  if (v < 66) return L('lente', 'slow');
  if (v < 105) return L('normale', 'normal');
  if (v < 160) return L('rapide', 'fast');
  return L('fulgurante', 'lightning fast');
}
/** Portée en mots, avec un nombre pour comparer : une unité = la largeur d'un homme. */
export const reachWord = (px: number, melee: boolean): LText =>
  melee ? L('au contact', 'close range') : L(`${dec(px / 44, F, 0)} pas`, `${dec(px / 44, E, 0)} paces`);
