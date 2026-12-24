/**
 * Génère la bande-son. Usage : GCP_PROJECT=... GCP_TOKEN_FILE=... node tools/art/music.mjs <dossier> [id...]
 * Un même motif de quatre notes revient dans chaque âge ; les versions « b » sont les versions de combat.
 */
import { existsSync, writeFileSync } from 'node:fs';
import { music, pool, spent } from './vertex.mjs';

const RULES = `Instrumental only, absolutely no vocals, no lyrics, no spoken words. Original composition for a video game battle, designed to loop: starts immediately on the beat with no intro silence, keeps a steady tempo from start to end, no fade-out, ends ready to repeat. Clear memorable recurring four-note rising heroic motif in D minor. Playful, slightly comic attitude, big punchy drums, clean professional mix.`;
export const TRACKS = {
  menu: `Main theme of a loud comic book brawl game. Dirty swaggering blues-rock slide guitar riff, stomping kick and handclaps, harmonica stabs, fuzzy bass, junkyard percussion, desert western attitude with electronic punch, 104 BPM.`,
  lobby: `Waiting room groove before a wrestling match. Relaxed funky bass, wah guitar, bongos, vinyl crackle, cheeky organ, building tension, 96 BPM.`,
  age0: `Prehistoric age, calm exploration version. Tribal hand drums, log drums, bone percussion, throat-like low didgeridoo drones, bird bone flute, sparse and mysterious, 92 BPM.`,
  age0b: `Prehistoric age, furious battle version. Thunderous tribal war drums, stomps, rattling bones, didgeridoo growls, aggressive bone flute riffs, 128 BPM.`,
  age1: `Ancient age, calm version. Lyre, double aulos reed pipes, frame drums, finger cymbals, bronze gongs, sunlit marble and dust, 96 BPM.`,
  age1b: `Ancient age, furious battle version. War horns, pounding frame drums and large bronze gongs, frantic lyre and reed pipes, marching legions, 130 BPM.`,
  age2: `Medieval age, calm version. Lute, recorder, hurdy-gurdy drone, tabor drum, tavern warmth with a sly smile, 100 BPM.`,
  age2b: `Medieval age, furious battle version. Bagpipes, hurdy-gurdy, heavy war drums, church bells, galloping rhythm, medieval folk metal energy, 134 BPM.`,
  age3: `Gunpowder age, calm version. Baroque harpsichord, pizzicato strings, fife, military snare rolls, pirate accordion, 102 BPM.`,
  age3b: `Gunpowder age, furious battle version. Full baroque strings in fast staccato, brass fanfares, cannon-like bass drums, military snare, swashbuckling, 138 BPM.`,
  age4: `Modern age, calm version. Muted palm-chugged electric guitar, tense bass, military percussion, spy-movie brass, radio noises, 108 BPM.`,
  age4b: `Modern age, furious battle version. Heavy distorted metal guitars, double kick drums, air raid siren synth, slamming industrial percussion, 142 BPM.`,
  age5: `Future age, calm version. Analog synth arpeggios, deep pulsing bass, gated reverb snare, neon night, synthwave, 110 BPM.`,
  age5b: `Future age, furious battle version. Aggressive synthwave and electro, distorted reese bass, fast arpeggios, hard hitting drums, laser-like leads, 146 BPM.`,
  boss: `Giant boss arrives. Doom-heavy down-tuned guitars, huge taiko drums, dark brass, menacing choir-like synth pads without words, comic grandeur, 120 BPM.`,
  victory: `Victory celebration. Triumphant dirty rock band with brass section, cowbell, handclaps, party in a junkyard, 120 BPM.`,
  defeat: `Comic defeat. Sad lonely slide guitar, limping drum beat, out of tune saloon piano, ironic and tender, 78 BPM.`,
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const [dir, ...only] = process.argv.slice(2);
  const ids = (only.length ? only : Object.keys(TRACKS)).filter((id) => !existsSync(`${dir}/${id}.mp3`));
  const r = await pool(ids, 4, async (id) => {
    const a = await music({ id, prompt: `${TRACKS[id]} ${RULES}` });
    writeFileSync(`${dir}/${id}.mp3`, a.data);
    console.log('ok', id, (a.data.length / 1e6).toFixed(1), 'Mo', a.mime);
  });
  for (const o of r.out) if (o.error) console.log('ERREUR', o.item, o.error.slice(0, 200));
  console.log('dépensé', spent().toFixed(2), '$');
}
