/**
 * Secousse des étiquettes quand la base encaisse. Un siège de vingt troupes frappe sans arrêt : les premiers coups font
 * sursauter, puis on s'habitue, et les petits s'espacent. Sinon, on ne pourrait plus viser un bouton pendant une minute.
 */

/** Temps minimal entre deux secousses, en ms, et ce que l'habitude y ajoute au plus. */
const GAP_MS = 240;
const LULL_MS = 1000;
/** Ce que chaque secousse ajoute à l'habitude (0..1), et temps de calme qui l'efface. */
const HABIT = 0.12;
const FORGET_MS = 10_000;
/** Ampleur maximale, et coup assez gros pour réveiller tout le monde, en px de maquette. */
const MOST = 13;
const STRONG = 6;

/** Ampleur que mérite une part des PV de la base perdue d'un coup. */
const reach = (share: number): number => Math.min(MOST, Math.sqrt(share) * 58);

export class Tremor {
  private hurt = 0;
  private at = -1e9;
  private numb = 0;

  /** Encaisse une part des PV de la base. Renvoie l'ampleur de la secousse, 0 s'il ne faut pas bouger. */
  take(share: number, ms: number): number {
    this.hurt += share;
    const strong = reach(share) >= STRONG;
    const since = ms - this.at;
    if (since < GAP_MS + (strong ? 0 : LULL_MS * this.numb)) return 0;
    const px = reach(this.hurt);
    this.numb = Math.min(1, Math.max(0, this.numb - since / FORGET_MS) + HABIT);
    this.at = ms;
    this.hurt = 0;
    return strong ? px : px * (1 - 0.6 * this.numb);
  }
}
