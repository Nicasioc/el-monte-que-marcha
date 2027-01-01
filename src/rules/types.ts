export type Team = 'native' | 'exotic';
export const TEAMS: readonly Team[] = ['native', 'exotic'];

export type TreeCard = { id: string; type: 'tree'; team: Team; value: number };
export type ActionCard = { id: string; type: 'water' | 'pest' | 'transplant' | 'fire' };
export type Card = TreeCard | ActionCard;

/** `frost` swaps the trees in every hand once; `winter` ends the game. */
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
  | { type: 'winter' }
  | { type: 'weather'; weather: Weather }
  | { type: 'end' };

/** Full state, secrets included. Plain JSON, so it can be saved or sent. */
export type Game = {
  phase: 'play' | 'end';
  players: Player[];
  turn: number;
  /** Optional: moves left until the surprise ending. Secret. */
  winterIn: number | null;
  /** Optional: the weather deck. */
  weather: WeatherState | null;
  board: Tree[];
  events: GameEvent[];
  result: Result | null;
  rng: number;
};

/** The variants. With both, Winter only comes as the surprise ending. */
export type GameOptions = { winter?: boolean; weather?: boolean };

export type Move =
  | { type: 'tree'; card: string; x: number; y: number }
  | { type: 'water' | 'pest'; card: string; tree: string }
  /** `other` is the neighbour that burns with wind. */
  | { type: 'fire'; card: string; tree: string; other?: string }
  | { type: 'transplant'; card: string; a: string; b: string }
  /** Only legal when no card in hand can be played. */
  | { type: 'discard'; card: string };

/** What one player can see: no other hands, no deck order and no clue of when Winter comes. */
export type PlayerView = {
  me: number;
  phase: Game['phase'];
  turn: number;
  myTeam: Team;
  myHand: Card[];
  players: { name: string; cards: number; team: Team }[];
  /** Cards still to be drawn, adding up everyone's decks. */
  cardsInDeck: number;
  /** Whether the surprise ending is on. */
  winter: boolean;
  weather: { card: Weather | null; cardsInDeck: number; turnsLeft: number } | null;
  board: Tree[];
  events: GameEvent[];
  result: Result | null;
};
