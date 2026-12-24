import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * La simulation tourne en parallèle chez chaque joueur : le moindre appel qui dépend de la machine, de l'heure
 * ou de la langue désynchronise la partie. Ce test lit tout src/sim et refuse ces appels.
 */

const ROOT = fileURLToPath(new URL('../../src/sim/', import.meta.url));
const FILES = (readdirSync(ROOT, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts')).sort();

/** Remplace commentaires et textes par du vide, en gardant les retours à la ligne pour les numéros. */
function bare(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, (m) => m.replace(/[^\n]/g, ' '));
}
const SOURCES = FILES.map((file) => ({ file: file.replaceAll('\\', '/'), raw: readFileSync(ROOT + file, 'utf8') })).map((f) => ({ ...f, code: bare(f.raw) }));

function find(pattern: RegExp, keep: (m: RegExpExecArray, code: string) => boolean = () => true): string[] {
  const out: string[] = [];
  for (const { file, code } of SOURCES) {
    for (const m of code.matchAll(pattern)) {
      if (keep(m, code)) out.push(`${file}:${code.slice(0, m.index).split('\n').length} ${m[0].trim()}`);
    }
  }
  return out;
}

describe('pureté de la simulation', () => {
  it('lit bien tous les fichiers', () => {
    for (const f of ['step.ts', 'fight.ts', 'ai/index.ts', 'modes/survival.ts', 'data/techs.ts']) expect(SOURCES.map((s) => s.file)).toContain(f);
  });

  it('n’utilise de Math que ce qui donne le même résultat partout', () => {
    const exact = new Set(['sqrt', 'floor', 'ceil', 'round', 'abs', 'min', 'max', 'imul', 'trunc', 'sign']);
    expect(find(/\bMath\s*\.\s*(\w+)/g, (m) => !exact.has(m[1]!))).toEqual([]);
    expect(find(/\bMath\s*\[|=\s*Math\s*[;,)]/g)).toEqual([]);
    expect(find(/\*\*/g)).toEqual([]); // a ** b, c'est Math.pow
  });

  it('ignore l’heure, la langue, la machine et tout ce qui est asynchrone', () => {
    expect(find(/\b(Date|performance|crypto|Intl|localeCompare|toLocale\w*|process|window|document|navigator|localStorage|globalThis)\b(?!\s*:)/g)).toEqual([]);
    expect(find(/\b(setTimeout|setInterval|setImmediate|requestAnimationFrame|queueMicrotask|Promise|async|await|WeakRef)\b/g)).toEqual([]);
  });

  it('ne dépend d’aucun autre module du jeu', () => {
    const foreign = SOURCES.flatMap(({ file, raw }) => {
      const up = '../'.repeat(file.split('/').length - 1);
      return [...raw.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]!).filter((path) => !path.startsWith('.') || path.startsWith(`${up}../`)).map((path) => `${file} -> ${path}`);
    });
    expect(foreign).toEqual([]);
  });

  /*
   * Une variable de module survit à un rechargement d'état : c'est la désynchronisation assurée après une
   * reconnexion. Seule exception, une mémoire de calcul pur, et le commentaire juste au-dessus doit le dire.
   */
  it('ne garde aucune variable de module : tout ce qui sert au tick suivant vit dans l’état', () => {
    const hidden = SOURCES.flatMap(({ file, raw, code }) => [...code.matchAll(/^(?:export\s+)?(?:let|var)\s+\w+/gm)]
      .filter((m) => !/\bpure?s?\b/i.test(raw.slice(0, m.index).split('\n').slice(-4).join('\n')))
      .map((m) => `${file} ${m[0]}`));
    expect(hidden).toEqual([]);
  });

  it('ne parcourt ni objet par for...in, ni Map ou Set durables, dont l’ordre dépend de l’historique', () => {
    expect(find(/\bfor\s*\(\s*(?:const|let)\s+\w+\s+in\b/g)).toEqual([]);
    const loops: string[] = [];
    // Durables : déclarés au niveau du module, ou rangés dans un objet partagé (Ctx.byId).
    const names = new Set(SOURCES.flatMap(({ code }) => [
      ...[...code.matchAll(/^(?:export\s+)?const\s+(\w+)[^=\n]*=\s*new\s+(?:Map|Set)\b/gm)].map((m) => `(?<!\\.)${m[1]}`),
      ...[...code.matchAll(/(\w+)\s*:\s*(?:new\s+)?(?:Map|Set)\s*[<(]/g)].map((m) => `\\w+\\.${m[1]}`),
    ]));
    expect([...names]).toContain('\\w+\\.byId');
    for (const { file, code } of SOURCES) {
      for (const name of names) {
        const walk = new RegExp(`\\bof\\s+${name}\\b|${name}\\s*\\.\\s*(?:forEach|values|keys|entries)\\b|\\.\\.\\.\\s*${name}\\b`, 'g');
        for (const m of code.matchAll(walk)) loops.push(`${file}:${code.slice(0, m.index).split('\n').length} ${m[0]}`);
      }
    }
    expect(loops).toEqual([]);
  });

  /*
   * Le tri de JavaScript est stable, donc reproductible. Dans le cœur on exige quand même un départage explicite :
   * l'ordre d'arrivée dans une liste dépend de qui a joué en premier, et avantagerait un camp.
   */
  it('départage les égalités quand il trie, et ne trie jamais avec un booléen', () => {
    const vague: string[] = [];
    for (const { file, code } of SOURCES) {
      for (const m of code.matchAll(/\.(?:sort|toSorted)\(/g)) {
        let depth = 1;
        let end = m.index + m[0].length;
        for (; depth > 0; end++) depth += code[end] === '(' ? 1 : code[end] === ')' ? -1 : 0;
        const by = code.slice(m.index + m[0].length, end - 1).trim();
        const numbers = /^\((\w+), (\w+)\) => (?:\1 - \2|\2 - \1)$/.test(by);
        const total = by === '' || numbers || (by.includes('||') && /\bid\b/.test(by));
        const boolean = /=>[^?]*[<>](?!=?\s*0)[^?]*$/.test(by);
        if (boolean || (!total && !file.includes('/'))) vague.push(`${file}:${code.slice(0, m.index).split('\n').length} sort(${by})`);
      }
    }
    expect(vague).toEqual([]);
  });
});
