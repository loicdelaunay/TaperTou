import { getUnit, type AgeId, type MatchConfig, type SimState } from '../../sim/index';
import type { UnitViewFactory } from '../contracts';
import { rosterOf } from './roster';

/**
 * Distribution des rôles : quelles marionnettes préparer, et quand. Au chargement, les troupes du premier âge ; ensuite,
 * celles de l'âge suivant dès qu'un joueur commence à évoluer. Tout charger d'avance prendrait plus d'un gigaoctet.
 */
export class Casting {
  /** Âge le plus avancé dont les troupes sont prêtes ou en route, par joueur. */
  private ages: AgeId[] = [];
  private config: MatchConfig | null = null;

  constructor(private readonly factory: UnitViewFactory, private readonly colorOf: (player: number) => string) {}

  /** Une image qui manque n'arrête rien : la marionnette s'affichera avec ce qu'elle trouvera. */
  private ready(def: string, player: number): Promise<void> {
    return this.factory.preload(getUnit(def), this.colorOf(player)).catch(() => {});
  }

  async open(config: MatchConfig, progress: (p: number) => void): Promise<void> {
    this.config = config;
    this.ages = config.players.map((p) => p.age ?? config.startAge);
    const roles = config.players.flatMap((p, player) => rosterOf(p.race, this.ages[player]!).map((d) => ({ id: d.id, player })));
    let done = 0;
    await Promise.all(roles.map(async ({ id, player }) => {
      await this.ready(id, player);
      progress(++done / roles.length);
    }));
  }

  /** Le joueur aura besoin des troupes de cet âge : on les prépare en arrière-plan. */
  expect(player: number, age: AgeId): void {
    const race = this.config?.players[player]?.race;
    if (!race || (this.ages[player] ?? 5) >= age) return;
    this.ages[player] = age;
    for (const d of rosterOf(race, age)) void this.ready(d.id, player);
  }

  /** Attend tout ce qui est en jeu dans une partie déjà commencée. */
  async catchUp(state: SimState): Promise<void> {
    const roles = new Map<string, number>();
    for (const p of state.players) {
      this.ages[p.id] = Math.max(p.age, this.ages[p.id] ?? 0) as AgeId;
      for (const d of rosterOf(p.race, p.age)) roles.set(d.id, p.id);
      for (const q of p.queue) roles.set(q.def, p.id);
    }
    for (const u of state.units) roles.set(u.def, u.owner);
    await Promise.all([...roles].map(([id, player]) => this.ready(id, player)));
  }
}
