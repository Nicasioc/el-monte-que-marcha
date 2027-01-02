import type { Move, PlayerView } from '../rules/index.ts';

/**
 * What a phone and the server tell each other. Raise it when the messages or the rules change: a phone with another
 * number is asked to reload, because its rules would not be the ones of the server.
 */
export const VERSION = 2;

/** The first message of every connection. `count` is there only from whoever makes the game. */
export type Hello = { type: 'enter'; version: number; code: string; key: string; name: string; count?: 2 | 4 };
export type Request =
  | Hello
  /** `at` is the moment the player saw, so a move sent twice is played once. */
  | { type: 'play'; move: Move; at: string }
  | { type: 'again' }
  /** Someone is looking at the phone, which may have missed something while the room was quiet. */
  | { type: 'look' };

export type Refusal = 'missing' | 'full' | 'busy' | 'version' | 'illegal';
export type Reply =
  | { type: 'waiting'; names: string[]; count: number }
  | { type: 'view'; view: PlayerView; at: string }
  | { type: 'refused'; reason: Refusal };

/** Codes and keys are random and long enough that nobody can guess them. */
export const isSecret = (s: unknown): s is string => typeof s === 'string' && /^[a-z0-9]{16}$/.test(s);
export const newSecret = (): string => {
  const letters = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(crypto.getRandomValues(new Uint32Array(16)), (n) => letters[n % letters.length]).join('');
};
