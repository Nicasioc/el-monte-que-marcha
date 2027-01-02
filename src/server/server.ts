import { VERSION, isSecret } from '../session/protocol.ts';
import type { Hello, Reply, Request } from '../session/protocol.ts';
import { replyFor, respond } from './room.ts';
import type { Room } from './room.ts';
import type { Store } from './store.ts';

/** Nobody can work out the other hands from their own, as they could by trying every seed. */
const dice = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;
/** Nothing a phone sends is longer. */
const LONGEST = 2000;
/** Messages that can be waiting for their turn. A phone sends one at a time. */
const PENDING = 20;
/** Milliseconds to say who it is. */
const HELLO = 10000;

/** One phone: it takes what the player asks for, checks it, and shows them their part of the room whenever it changes. */
export function attend(socket: WebSocket, store: Store): void {
  let player: Hello | null = null;
  let shown = -1;
  let stop = () => {};
  const send = (reply: Reply) => { if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(reply)); };
  const show = (room: Room) => {
    if (room.change < shown) return;
    shown = room.change;
    send(replyFor(room, player!.key));
  };

  async function handle(request: Request) {
    if (request.type === 'enter') {
      if (player || !isSecret(request.code) || !isSecret(request.key)) return socket.close();
      if (request.version !== VERSION) {
        send({ type: 'refused', reason: 'version' });
        return socket.close();
      }
      player = request;
    }
    if (!player) return socket.close();
    const { code, key } = player;
    for (;;) {
      const room = await store.read(code);
      const after = respond(room, key, request, dice);
      if (typeof after === 'string') {
        send({ type: 'refused', reason: after });
        // The screen of the player goes back to what the game really is.
        return after === 'illegal' ? show(room!) : socket.close();
      }
      if (!room && await store.isFull()) {
        send({ type: 'refused', reason: 'busy' });
        return socket.close();
      }
      if (after !== room && !await store.replace(code, room, after)) continue;
      if (request.type !== 'enter') return after === room ? show(after) : undefined;
      // Listening starts before reading again, so nothing that happens in between is missed.
      if (socket.readyState !== socket.OPEN) return;
      stop = store.listen(code, show);
      return show((await store.read(code))!);
    }
  }

  /** One at a time and in order: a move cannot get ahead of coming in. */
  let last = Promise.resolve();
  let pending = 0;
  const late = setTimeout(() => { if (!player) socket.close(); }, HELLO);
  socket.addEventListener('message', ({ data }) => {
    // Asked often, to find out whether the connection is still alive.
    if (data === 'ping') return socket.send('pong');
    if (typeof data !== 'string' || data.length > LONGEST || ++pending > PENDING) return socket.close();
    last = last.then(() => (socket.readyState === socket.OPEN ? handle(JSON.parse(data) as Request) : undefined)).catch((e) => {
      console.error(e);
      socket.close();
    }).finally(() => { pending--; });
  });
  socket.addEventListener('close', () => {
    clearTimeout(late);
    stop();
  });
  socket.addEventListener('error', () => socket.close());
}
