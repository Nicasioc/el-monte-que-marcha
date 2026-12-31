export type Team = 'native' | 'exotic';
export const TEAMS: readonly Team[] = ['native', 'exotic'];

export type TreeCard = { id: string; type: 'tree'; team: Team; value: number };
export type ActionCard = { id: string; type: 'water' | 'pest' | 'transplant' };
export type FireCard = { id: string; type: 'fire' };
export type HandCard = TreeCard | ActionCard;
export type Card = HandCard | FireCard;

/** A planted tree. Its tokens travel with it when transplanted. */
export type Tree = {
  card: TreeCard;
  x: number;
  y: number;
  waterings: number;
  pests: number;
  burnt: boolean;
};

export type Player = { name: string; team: Team; hand: HandCard[] };

/** Trees tied for the highest value, among which someone chooses what burns. */
export type FireOptions = Partial<Record<Team, string[]>>;

export type Forest = { team: Team; trees: string[]; points: number };
export type Result = {
  winner: Team | 'tie';
  forests: Record<Team, Forest>;
};

export type GameEvent =
  | { type: 'planted'; player: number; card: string; x: number; y: number }
  | { type: 'water' | 'pest'; player: number; tree: string }
  | { type: 'transplant'; player: number; a: string; b: string }
  | { type: 'fire'; player: number; burntTrees: string[] }
  | { type: 'discarded'; player: number }
  | { type: 'hand-swap'; player: number }
  | { type: 'end' };

/** Full state, secrets included. Plain JSON, so it can be saved or sent. */
export type Game = {
  phase: 'play' | 'choose-fire' | 'end';
  players: Player[];
  turn: number;
  deck: Card[];
  board: Tree[];
  fireOptions: FireOptions | null;
  events: GameEvent[];
  result: Result | null;
  rng: number;
};

export type Move =
  | { type: 'tree'; card: string; x: number; y: number }
  | { type: 'water' | 'pest'; card: string; tree: string }
  | { type: 'transplant'; card: string; a: string; b: string }
  /** Only legal when no card in hand can be played. */
  | { type: 'discard'; card: string }
  | { type: 'fire'; trees: string[] };

/** What one player can see: no other hands, no other teams, no deck order. */
export type PlayerView = {
  me: number;
  phase: Game['phase'];
  turn: number;
  myTeam: Team;
  myHand: HandCard[];
  players: { name: string; cards: number; team: Team | null }[];
  cardsInDeck: number;
  board: Tree[];
  fireOptions: FireOptions | null;
  events: GameEvent[];
  result: Result | null;
};
