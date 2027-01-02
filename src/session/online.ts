import { InvalidMove } from '../rules/index.ts';
import type { Move, PlayerView } from '../rules/index.ts';
import { LOCAL, PUBLISHED } from './config.ts';
import { VERSION, newSecret } from './protocol.ts';
import type { Hello, Refusal, Reply, Request } from './protocol.ts';
import type { Session } from './session.ts';
import { slot } from './storage.ts';

/** `npm run dev` plays against the server of this computer. */
const SERVER = import.meta.env?.DEV ? LOCAL : PUBLISHED;

/** The game this phone is in, and the key that proves which seat is its own in any of them. */
type Remembered = { key: string; code: string | null; name: string };
const remembered = slot<Remembered>('online');
export const onlineGame = (): Remembered => remembered.load() ?? { key: newSecret(), code: null, name: '' };
export const rememberOnline = (code: string | null, name = onlineGame().name): void =>
  remembered.save({ ...onlineGame(), code, name });

export type OnlineEvents = {
  /** Not everyone is here yet. */
  onWaiting(names: string[], count: number): void;
  onStart(session: Session): void;
  onRefused(reason: Exclude<Refusal, 'illegal'>): void;
  /** Whether the server can be reached. Short cuts, which are normal, are not told. */
  onConnection(connected: boolean): void;
};

/** Milliseconds between checks that the connection is alive, and how long an answer can take. */
const CHECK = 20000;
const ANSWER = 4000;
/** Milliseconds between telling the server that someone is looking, however much they touch the screen. */
const LOOK = 60000;
/** Milliseconds without a connection before telling the player. */
const PATIENCE = 2500;
const RETRY = { first: 300, longest: 5000 };

/**
 * Plays in a game of the server. The connection is cut every few minutes, and when the phone sleeps, so it comes back by
 * itself: the server sends the game as it is, and a move that did not get there is sent again.
 */
export function playOnline(hello: Omit<Hello, 'type' | 'version'>, events: OnlineEvents, server = SERVER): { close(): void } {
  const listeners = new Set<(view: PlayerView) => void>();
  let socket: WebSocket | null = null;
  let latest: { view: PlayerView; at: string } | null = null;
  let pending: { request: Request & { type: 'play' }; done(): void; fail(e: Error): void } | null = null;
  let closed = false;
  let told = true;
  let delay = RETRY.first;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let answer: ReturnType<typeof setTimeout> | undefined;
  let patience: ReturnType<typeof setTimeout> | undefined;

  const tell = (connected: boolean) => {
    clearTimeout(patience);
    patience = undefined;
    if (told !== connected) events.onConnection(told = connected);
  };
  const send = (request: Request) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(request));
  };

  const session: Session = {
    shared: false,
    view: () => latest!.view,
    play: (move: Move) => new Promise<void>((done, fail) => {
      pending = { request: { type: 'play', move, at: latest!.at }, done, fail };
      send(pending.request);
      check();
    }),
    again: () => send({ type: 'again' }),
    onChange(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };

  function connect() {
    clearTimeout(retry);
    clearTimeout(answer);
    answer = undefined;
    const fresh = new WebSocket(server);
    socket = fresh;
    patience ??= setTimeout(tell, PATIENCE, false);
    fresh.onopen = () => send({ type: 'enter', version: VERSION, ...hello });
    fresh.onmessage = ({ data }) => {
      if (socket !== fresh) return;
      clearTimeout(answer);
      answer = undefined;
      if (data !== 'pong') receive(JSON.parse(data) as Reply);
    };
    fresh.onclose = () => { if (socket === fresh) lost(); };
  }

  function lost() {
    socket = null;
    if (closed) return;
    patience ??= setTimeout(tell, PATIENCE, false);
    retry = setTimeout(connect, delay);
    delay = Math.min(delay * 2, RETRY.longest);
  }

  function receive(reply: Reply) {
    delay = RETRY.first;
    tell(true);
    if (reply.type === 'waiting') events.onWaiting(reply.names, reply.count);
    else if (reply.type === 'refused') {
      if (reply.reason === 'illegal') {
        pending?.fail(new InvalidMove('The server did not take that move.'));
        pending = null;
      } else {
        close();
        events.onRefused(reply.reason);
      }
    } else {
      const first = !latest;
      const news = latest?.at !== reply.at;
      latest = reply;
      if (first) events.onStart(session);
      else if (news) for (const listener of listeners) listener(reply.view);
      if (pending && pending.request.at === reply.at) send(pending.request);
      else if (pending) {
        pending.done();
        pending = null;
      }
    }
  }

  /** A connection can be dead without the phone knowing. */
  function check() {
    if (closed || document.visibilityState === 'hidden') return;
    if (!socket) connect();
    else if (socket.readyState === WebSocket.OPEN && !answer) {
      socket.send('ping');
      const asked = socket;
      answer = setTimeout(() => {
        answer = undefined;
        if (socket !== asked) return;
        lost();
        asked.close();
      }, ANSWER);
    }
  }

  /** The server stops looking for news in a quiet game until somebody is there. */
  let looked = Date.now();
  function look() {
    if (document.visibilityState === 'hidden' || Date.now() - looked < LOOK) return;
    looked = Date.now();
    send({ type: 'look' });
  }

  function close() {
    closed = true;
    [retry, answer, patience].forEach(clearTimeout);
    clearInterval(checking);
    document.removeEventListener('visibilitychange', check);
    document.removeEventListener('visibilitychange', look);
    document.removeEventListener('pointerdown', look);
    window.removeEventListener('online', check);
    socket?.close();
  }

  const checking = setInterval(check, CHECK);
  document.addEventListener('visibilitychange', check);
  document.addEventListener('visibilitychange', look);
  document.addEventListener('pointerdown', look);
  window.addEventListener('online', check);
  connect();
  return { close };
}
