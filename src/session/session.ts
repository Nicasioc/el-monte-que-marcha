import type { Move, PlayerView } from '../rules/index.ts';

/** A game as the screen knows it, wherever it is actually running. */
export interface Session {
  /** Whether the players take turns on this screen, so each hand has to be hidden from the next one. */
  readonly shared: boolean;
  /** What the player who is looking can see. */
  view(): PlayerView;
  /** Plays for the player who is looking. Rejects with `InvalidMove`, changing nothing, if the move is not legal. */
  play(move: Move): Promise<void>;
  /** Starts another game with the same people. It is there only where they are not all on this phone. */
  again?(): void;
  /** Calls the listener with the new view after every change. Returns how to stop listening. */
  onChange(listener: (view: PlayerView) => void): () => void;
}
