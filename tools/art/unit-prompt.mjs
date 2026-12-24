import { CLEAN, PUPPET, TEAM } from './style.mjs';

const WALK = {
  biped:
    '(2) walk cycle, right leg stretched forward; (3) walk cycle, legs passing under the body, body slightly higher; (4) walk cycle, left leg stretched forward',
  rider:
    '(2) galloping, legs of the mount stretched wide; (3) gallop, legs gathered under the body, body higher; (4) gallop, the other legs stretched',
  beast:
    '(2) walk cycle, right legs forward; (3) walk cycle, legs passing under the body, body slightly higher; (4) walk cycle, left legs forward',
  serpent: '(2) slithering forward, body wave one way; (3) slithering, body higher; (4) slithering forward, body wave the other way',
  vehicle: '(2) rolling forward, tilted slightly back; (3) rolling over a bump, slightly higher; (4) rolling forward, tilted slightly forward',
  hover: '(2) gliding forward, leaning; (3) floating slightly higher; (4) gliding forward, leaning differently',
};

export function unitPrompt(u) {
  const far = u.weapon.kind !== 'melee' && u.weapon.kind !== 'cone';
  const attack = far
    ? '(6) taking aim toward the right with the weapon, tense; (7) the exact moment of firing or throwing toward the right, strong recoil, body thrown back a little; (8) close combat blow toward the right with whatever is at hand, very dynamic'
    : '(6) attack wind-up, weapon pulled far back, body coiled; (7) attack strike at full extension toward the right, extremely dynamic; (8) follow-up blow from the other side, a different angle';
  return `Sprite sheet for a 2D side-view fighting game: ONE single character drawn 10 times on a strict invisible grid of 5 columns and 2 rows of equal cells.
Character: ${u.look.prompt}
The character always faces RIGHT, with the same size, outfit, colors and proportions in all 10 cells. In every cell the character is centered, the feet stand on the same baseline close to the bottom of the cell, and there is empty space all around: nothing touches or crosses a neighbouring cell.
Top row, left to right: (1) idle fighting stance; ${WALK[u.look.rig] ?? WALK.biped}; (5) special move: shouting or casting with a big theatrical gesture.
Bottom row, left to right: ${attack}; (9) hit reaction, body bent backwards, face in pain; (10) knocked out, lying flat on the ground.
${PUPPET} Hair, face, clothes, armor plates and weapon are separate stacked layers of colored paper.
${TEAM}
${CLEAN}`;
}
