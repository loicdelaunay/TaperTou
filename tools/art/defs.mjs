/** Écrit les informations d'unités utiles à pack.py. Usage : tsx tools/art/defs.mjs > defs.json */
import { ROSTER } from './roster.mjs';

console.log(JSON.stringify(Object.fromEntries(ROSTER.map((u) => [u.id, { id: u.id, scale: u.look.scale, rig: u.look.rig, role: u.role }]))));
