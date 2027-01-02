/**
 * The game in small numbers, for bots to play thousands of games in their head. It follows the same rules as
 * `src/rules`, where they are explained; a test plays both side by side and fails if they ever differ.
 */
import { CONFIG, TEAMS, actionPoints } from '../rules/index.ts';
import type { Card, Move, Team, Tree, Weather } from '../rules/index.ts';

/** A random whole number from 0 up to `n`, without reaching it. */
export type Random = (n: number) => number;

export function randomFrom(seed: number): Random {
  let s = seed | 0 || 1;
  return (n) => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) % n;
  };
}

// Cards are numbers: the actions come first and trees are TREE plus their value.
const KINDS = ['water', 'pest', 'transplant', 'fire'] as const;
const [WATER, PEST, TRANSPLANT, FIRE] = [0, 1, 2, 3];
const TREE = 8;
export const cardCode = (c: Card): number => (c.type === 'tree' ? TREE + c.value : KINDS.indexOf(c.type));

// Spots on the table are numbers too. It is wide enough for every tree in a row to either side of the first one.
const WIDTH = 32;
const spotCode = (x: number, y: number) => (y + WIDTH / 2) * WIDTH + x + WIDTH / 2;
const SIDES = [1, WIDTH, -1, -WIDTH];

/** A move in one number: its card, a spot or a tree, and the second tree if there is one. */
const pack = (card: number, a: number, b = NOBODY) => card | (a << 4) | (b << 14);
const NOBODY = 31;
const DISCARD = WIDTH * WIDTH - 1;
export const kindOf = (move: number): number => Math.min(move & 15, TREE);

/** Trees are known by their place in the list of the board. */
export function moveCode(move: Move, hand: Card[], board: Tree[]): number {
  const card = cardCode(hand.find((c) => c.id === move.card)!);
  const tree = (id: string) => board.findIndex((a) => a.card.id === id);
  // The order of a pair makes no difference.
  const pair = (a: number, b: number) => pack(card, Math.min(a, b), Math.max(a, b));
  switch (move.type) {
    case 'tree': return pack(card, spotCode(move.x, move.y));
    case 'water': case 'pest': return pack(card, tree(move.tree));
    case 'fire': return move.other ? pair(tree(move.tree), tree(move.other)) : pack(card, tree(move.tree));
    case 'transplant': return pair(tree(move.a), tree(move.b));
    case 'discard': return pack(card, DISCARD);
  }
}

export type Position = {
  board: Tree[];
  teams: Team[];
  /** In card numbers. The next card of a deck is its last one. */
  hands: number[][];
  decks: number[][];
  turn: number;
  /** Cards still to be played in this turn, or null where every turn has one. */
  playsLeft: number | null;
  weather: { card: Weather | null; deck: Weather[]; turnsLeft: number } | null;
};

export class Model {
  teams: number[];
  hands: number[][];
  decks: number[][];
  turn: number;
  playsLeft: number | null;
  /** Cards nobody has played yet. */
  left: number;
  weather: Weather | null;
  weatherDeck: Weather[];
  /** Zero in a game without weather. */
  weatherLeft: number;

  // One entry per tree. Neighbours are a bit for each tree, and stay put: a transplant swaps what two places hold.
  trees = 0;
  private spot: number[] = [];
  private team: number[] = [];
  private value: number[] = [];
  private tokens: number[] = [];
  private burnt: boolean[] = [];
  private neighbours: number[] = [];
  private table = new Int8Array(WIDTH * WIDTH).fill(-1);
  private checked = new Int32Array(WIDTH * WIDTH);
  private check = 0;

  constructor(p: Position) {
    this.teams = p.teams.map((t) => TEAMS.indexOf(t));
    this.hands = p.hands.map((h) => [...h]);
    this.decks = p.decks.map((d) => [...d]);
    this.turn = p.turn;
    this.playsLeft = p.playsLeft;
    this.left = [...p.hands, ...p.decks].reduce((n, c) => n + c.length, 0);
    this.weather = p.weather?.card ?? null;
    this.weatherDeck = [...(p.weather?.deck ?? [])];
    this.weatherLeft = p.weather?.turnsLeft ?? 0;
    for (const a of p.board) {
      this.plant(spotCode(a.x, a.y), TEAMS.indexOf(a.card.team), a.card.value, a.waterings - a.pests);
      this.burnt[this.trees - 1] = a.burnt;
    }
  }

  private plant(spot: number, team: number, value: number, tokens: number) {
    const i = this.trees++;
    let near = 0;
    for (const side of SIDES) {
      const other = this.table[spot + side]!;
      if (other < 0) continue;
      near |= 1 << other;
      this.neighbours[other]! |= 1 << i;
    }
    this.spot[i] = spot;
    this.team[i] = team;
    this.value[i] = value;
    this.tokens[i] = tokens;
    this.burnt[i] = false;
    this.neighbours[i] = near;
    this.table[spot] = i;
  }

  private uproot() {
    const i = --this.trees;
    for (let near = this.neighbours[i]!; near; near &= near - 1) this.neighbours[31 - Math.clz32(near & -near)]! &= ~(1 << i);
    this.table[this.spot[i]!] = -1;
  }

  /**
   * How far ahead the first team is: 16 for each point of its best forest and 1 for each tree, minus the same for the
   * other one. Its sign says who is winning.
   */
  lead(): number {
    let result = 0;
    for (let team = 0; team < 2; team++) {
      let pending = 0;
      for (let i = 0; i < this.trees; i++) if (this.team[i] === team && !this.burnt[i]) pending |= 1 << i;
      let best = 0;
      while (pending) {
        let reached = pending & -pending;
        pending ^= reached;
        let total = 0;
        while (reached) {
          const i = 31 - Math.clz32(reached & -reached);
          reached &= reached - 1;
          total += 16 * Math.max(0, this.value[i]! + this.tokens[i]!) + 1;
          const more = this.neighbours[i]! & pending;
          pending ^= more;
          reached |= more;
        }
        if (total > best) best = total;
      }
      result += team ? -best : best;
    }
    return result;
  }

  /** Every different move for the player in turn. */
  moves(): number[] {
    const hand = this.hands[this.turn]!;
    const found: number[] = [];
    for (let h = 0; h < hand.length; h++) {
      const card = hand[h]!;
      if (hand.indexOf(card) < h) continue;
      if (card > TREE) this.addSpots(card, found);
      else if (card === TRANSPLANT) {
        if (this.weather !== 'mud') this.addPairs(card, found, false);
      } else if (card === FIRE && this.weather === 'drought') {
        this.addPairs(card, found, true);
      } else {
        for (let a = 0; a < this.trees; a++) if (!this.burnt[a]) found.push(pack(card, a));
      }
    }
    if (found.length === 0) for (const card of new Set(hand)) found.push(pack(card, DISCARD));
    return found;
  }

  private addSpots(card: number, found: number[]) {
    if (this.trees === 0) found.push(pack(card, spotCode(0, 0)));
    this.check++;
    for (let a = 0; a < this.trees; a++) {
      for (const side of SIDES) {
        const s = this.spot[a]! + side;
        if (this.table[s]! >= 0 || this.checked[s] === this.check) continue;
        this.checked[s] = this.check;
        found.push(pack(card, s));
      }
    }
  }

  /** Pairs of neighbours. For a fire in a drought they have to be unburnt, and a tree with none burns alone. */
  private addPairs(card: number, found: number[], burning: boolean) {
    for (let a = 0; a < this.trees; a++) {
      if (burning && this.burnt[a]) continue;
      let alone = true;
      for (let near = this.neighbours[a]!; near; near &= near - 1) {
        const b = 31 - Math.clz32(near & -near);
        if (burning && this.burnt[b]) continue;
        alone = false;
        if (a < b) found.push(pack(card, a, b));
      }
      if (burning && alone) found.push(pack(card, a));
    }
  }

  /** What a move does to the board. With `undo` right after it, the board is as it was. */
  private apply(move: number) {
    const [card, a, b] = [move & 15, (move >> 4) & 1023, move >> 14];
    if (a === DISCARD) return;
    if (card > TREE) this.plant(a, this.teams[this.turn]!, card - TREE, this.weather === 'spring' ? 1 : this.weather === 'frost' ? -1 : 0);
    else if (card === WATER) this.tokens[a]! += this.weather === 'drought' ? 0 : actionPoints('water', this.weather);
    else if (card === PEST) this.tokens[a]! -= actionPoints('pest', this.weather);
    else if (card === TRANSPLANT) this.swap(a, b);
    else {
      this.burnt[a] = true;
      if (b !== NOBODY) this.burnt[b] = true;
    }
  }

  private undo(move: number) {
    const [card, a, b] = [move & 15, (move >> 4) & 1023, move >> 14];
    if (a === DISCARD) return;
    if (card > TREE) this.uproot();
    else if (card === WATER) this.tokens[a]! -= this.weather === 'drought' ? 0 : actionPoints('water', this.weather);
    else if (card === PEST) this.tokens[a]! += actionPoints('pest', this.weather);
    else if (card === TRANSPLANT) this.swap(a, b);
    else {
      this.burnt[a] = false;
      if (b !== NOBODY) this.burnt[b] = false;
    }
  }

  private swap(a: number, b: number) {
    for (const list of [this.team, this.value, this.tokens, this.burnt] as unknown[][]) {
      const held = list[a];
      list[a] = list[b];
      list[b] = held;
    }
  }

  /** The lead a move would leave, without making it. */
  leadAfter(move: number): number {
    this.apply(move);
    const lead = this.lead();
    this.undo(move);
    return lead;
  }

  /** The move that leaves the team of the player in turn furthest ahead right now. */
  greedy(random: Random): number {
    const sign = this.teams[this.turn] === 0 ? 1 : -1;
    let [best, max, ties] = [0, -Infinity, 0];
    for (const move of this.moves()) {
      const lead = sign * this.leadAfter(move);
      if (lead > max) [max, ties] = [lead, 0];
      if (lead === max && random(++ties) === 0) best = move;
    }
    return best;
  }

  /** Makes a move and gets everything ready for the next one. */
  play(move: number) {
    this.apply(move);
    const hand = this.hands[this.turn]!;
    hand.splice(hand.indexOf(move & 15), 1);
    if (--this.left === 0) return;
    if (this.playsLeft !== null) {
      if (--this.playsLeft > 0) return;
      this.playsLeft = Math.min(CONFIG.duel.plays, this.left);
    }
    this.turn = (this.turn + 1) % this.hands.length;
    if (this.weatherLeft > 0 && --this.weatherLeft === 0) this.changeWeather();
    const deck = this.decks[this.turn]!;
    for (let n = this.playsLeft ?? 1; n > 0 && deck.length > 0; n--) this.hands[this.turn]!.push(deck.pop()!);
  }

  private changeWeather() {
    this.weatherLeft = CONFIG.weather.turns;
    const w = this.weather = this.weatherDeck.pop()!;
    for (let i = 0; i < this.trees; i++) {
      if (w === 'regrowth') {
        if (!this.burnt[i]) continue;
        this.burnt[i] = false;
        this.tokens[i] = 1 - this.value[i]!;
      } else if ((w === 'hail' || w === 'dew') && !this.burnt[i] && CONFIG.weather[w].includes(this.value[i]!)) {
        this.tokens[i]! += w === 'dew' ? 1 : -1;
      }
    }
  }
}
