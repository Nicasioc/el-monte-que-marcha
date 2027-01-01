export type Team = 'native' | 'exotic';
export const TEAMS: readonly Team[] = ['native', 'exotic'];

export type TreeCard = { id: string; type: 'tree'; team: Team; value: number };
export type ActionCard = { id: string; type: 'water' | 'pest' | 'transplant' | 'fire' };
export type Card = TreeCard | ActionCard;
/** Optional: ends the game as soon as someone draws it. It never reaches a hand. */
export type WinterCard = { id: 'winter'; type: 'winter' };

/** `frost` swaps the trees in every hand; `winter` ends the game. */
export type Weather = 'sun' | 'rain' | 'drought' | 'heat' | 'wind' | 'mud' | 'frost' | 'winter';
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
  waterings: number;
  pests: number;
  burnt: boolean;
};

export type Player = { name: string; team: Team; hand: Card[] };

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
  | { type: 'hand-swap'; player: number }
  | { type: 'winter'; player: number }
  | { type: 'weather'; weather: Weather }
  | { type: 'end' };

/** Full state, secrets included. Plain JSON, so it can be saved or sent. */
export type Game = {
  phase: 'play' | 'end';
  players: Player[];
  turn: number;
  deck: (Card | WinterCard)[];
  /** Whether each player only gets trees of their team, with the teams in plain sight. Missing in older saves. */
  ownTrees?: boolean;
  /** Whether the Winter card is in play. */
  winter: boolean;
  /** Optional: the weather deck. */
  weather: WeatherState | null;
  board: Tree[];
  events: GameEvent[];
  result: Result | null;
  rng: number;
};

/** The variants. They cannot be combined. */
export type GameOptions = { ownTrees?: boolean; winter?: boolean; weather?: boolean };

export type Move =
  | { type: 'tree'; card: string; x: number; y: number }
  | { type: 'water' | 'pest'; card: string; tree: string }
  /** `other` is the neighbour that burns with wind. */
  | { type: 'fire'; card: string; tree: string; other?: string }
  | { type: 'transplant'; card: string; a: string; b: string }
  /** Only legal when no card in hand can be played. */
  | { type: 'discard'; card: string };

/** What one player can see: no other hands and no deck order. Other teams, only at the end or with `ownTrees`. */
export type PlayerView = {
  me: number;
  phase: Game['phase'];
  turn: number;
  myTeam: Team;
  myHand: Card[];
  players: { name: string; cards: number; team: Team | null }[];
  cardsInDeck: number;
  ownTrees: boolean;
  winter: boolean;
  weather: { card: Weather | null; cardsInDeck: number; turnsLeft: number } | null;
  board: Tree[];
  events: GameEvent[];
  result: Result | null;
};
