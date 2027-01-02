import { createGame, play, viewFor } from '../rules/index.ts';
import type { Dice, Game } from '../rules/index.ts';
import type { Refusal, Reply, Request } from '../session/protocol.ts';

/** A game and who plays it. Seats are given in the order people come in. The key proves who a seat belongs to. */
export type Room = {
  /** Goes up with every change, so an old copy never covers a newer one. */
  change: number;
  count: 2 | 4;
  seats: { key: string; name: string }[];
  /** How many games have been started here. */
  round: number;
  game: Game | null;
};

const momentOf = (round: number, game: Game) => `${round}-${game.events.length}`;

/** The room after a request, the same one if there is nothing to change, or why it cannot be done. */
export function respond(room: Room | null, key: string, request: Request, dice: Dice): Room | Refusal {
  if (!room) {
    if (request.type !== 'enter' || (request.count !== 2 && request.count !== 4)) return 'missing';
    return seat({ change: 0, count: request.count, seats: [], round: 0, game: null }, key, request.name, dice);
  }
  const player = room.seats.findIndex((s) => s.key === key);
  if (request.type === 'enter') {
    if (player >= 0) return room;
    return room.seats.length === room.count ? 'full' : seat(room, key, request.name, dice);
  }
  if (player < 0) return 'missing';
  const { game } = room;
  if (!game || request.type === 'look') return room;
  if (request.type === 'again') return game.phase === 'end' ? deal(room, dice) : room;
  if (request.at !== momentOf(room.round, game)) return room;
  try {
    return { ...room, change: room.change + 1, game: play(game, player, request.move) };
  } catch {
    return 'illegal';
  }
}

function seat(room: Room, key: string, name: unknown, dice: Dice): Room {
  // Invisible characters could turn the text around, and the database does not take some of them.
  const clean = [...(typeof name === 'string' ? name : '').replace(/\p{C}/gu, '').trim()].slice(0, 12).join('') || `Jugador ${room.seats.length + 1}`;
  const next = { ...room, change: room.change + 1, seats: [...room.seats, { key, name: clean }] };
  return next.seats.length === next.count ? deal(next, dice) : next;
}

const deal = (room: Room, dice: Dice): Room => ({
  ...room,
  change: room.change + 1,
  round: room.round + 1,
  game: createGame(room.seats.map((s) => s.name), dice),
});

/** What one player may know of the room. */
export function replyFor(room: Room, key: string): Reply {
  const { game } = room;
  if (!game) return { type: 'waiting', names: room.seats.map((s) => s.name), count: room.count };
  return { type: 'view', view: viewFor(game, room.seats.findIndex((s) => s.key === key)), at: momentOf(room.round, game) };
}
