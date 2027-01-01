export type Team = 'native' | 'exotic';
export const TEAMS: readonly Team[] = ['native', 'exotic'];

export type TreeCard = { id: string; type: 'tree'; team: Team; value: number };
export type ActionCard = { id: string; type: 'water' | 'pest' | 'transplant' | 'fire' };
export type Card = TreeCard | ActionCard;

/**
 * Rain, drought, heat and mud change what the actions do; spring and frost, the trees that are planted.
 * Hail, dew and regrowth act on the board once, when they come up.
 */
export type Weather = 'rain' | 'drought' | 'heat' | 'mud' | 'spring' | 'frost' | 'hail' | 'dew' | 'regrowth';
export type WeatherState = {
  /** The next card is the last one in the list. */
  deck: Weather[];
  /** The current weather. There is none at the start. */
  card: Weather | null;
  /** Turns until the next weather, counting the current one. */
  turnsLeft: number;
};

/** A planted tree. Its tokens travel with it when transplanted. */
export type Tree = {
  card: TreeCard;
  x: number;
  y: number;
  /** Points added, by water or by the weather. */
  waterings: number;
  /** Points taken, by pests or by the weather. */
  pests: number;
  burnt: boolean;
};

/** Each player draws from a deck of their own. Its last card is the top one. */
export type Player = { name: string; team: Team; hand: Card[]; deck: Card[] };

export type Forest = { team: Team; trees: string[]; points: number };
export type Result = {
  winner: Team | 'tie';
  forests: Record<Team, Forest>;
};

export type GameEvent =
  | { type: 'planted'; player: number; card: string; x: number; y: number }
  | { type: 'water' | 'pest'; player: number; tree: string }
  | { type: 'fire'; player: number; tree: string; other?: string }
  | { type: 'transplant'; player: number; a: string; b: string }
  | { type: 'discarded'; player: number }
  /** `changed` has the trees it touched, as they were before. */
  | { type: 'weather'; weather: Weather; changed: Tree[] }
  | { type: 'end' };

/** Full state, secrets included. Plain JSON, so it can be saved or sent. */
export type Game = {
  phase: 'play' | 'end';
  players: Player[];
  turn: number;
  /**
   * Cards still to be played in this turn, only with 2 players. Games saved by earlier versions do not have it, and go
   * on with one card per turn.
   */
  playsLeft?: number;
  /** Optional: the weather deck. */
  weather: WeatherState | null;
  board: Tree[];
  events: GameEvent[];
  result: Result | null;
  rng: number;
};

/** The variants. */
export type GameOptions = { weather?: boolean };

export type Move =
  | { type: 'tree'; card: string; x: number; y: number }
  | { type: 'water' | 'pest'; card: string; tree: string }
  /** `other` is the neighbour that burns in a drought. */
  | { type: 'fire'; card: string; tree: string; other?: string }
  | { type: 'transplant'; card: string; a: string; b: string }
  /** Only legal when no card in hand can be played. */
  | { type: 'discard'; card: string };

/** What one player can see: no other hands and no deck order. */
export type PlayerView = {
  me: number;
  phase: Game['phase'];
  turn: number;
  myTeam: Team;
  myHand: Card[];
  players: { name: string; cards: number; team: Team }[];
  /** Cards still to be drawn, adding up everyone's decks. */
  cardsInDeck: number;
  /** Cards still to be played in this turn, or null where every turn has one. */
  playsLeft: number | null;
  weather: { card: Weather | null; cardsInDeck: number; turnsLeft: number } | null;
  board: Tree[];
  events: GameEvent[];
  result: Result | null;
};
