import { getRelaySockets, joinRoom } from 'trystero';
import type { JsonValue, Room as Peers } from 'trystero';

/** Public relays introduce the phones to each other. Set it to use other ones, as the automatic checks do. */
const RELAYS: string | undefined = import.meta.env.VITE_RELAYS;
const APP = 'el-monte-que-marcha';
/** Milliseconds a phone has to answer after this one wakes up before it is taken for gone. */
const ANSWER = 3000;

export type RoomEvents<T> = {
  /** Someone can be talked to. It comes again, maybe with another id, when they come back. */
  onJoin(id: string): void;
  onLeave(id: string): void;
  onMessage(message: T, from: string): void;
  /** The phones found each other, but the network between them does not let them connect. */
  onBlocked(): void;
};

/** The phones that opened the same link, connected straight to each other. */
export type Room<T> = {
  send(message: T, to?: string): void;
  /** Whether any of the services that introduce the phones answers. */
  reachable(): boolean;
  /** Whether the connection with someone goes inside one network, or null when it is not known. */
  sameNetwork(id: string): Promise<boolean | null>;
  close(): void;
};

/** A code nobody can guess. Having it is what lets someone in, and it encrypts the introduction. */
export const newCode = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => (n % 36).toString(36)).join('');

export function openRoom<T extends JsonValue>(code: string, events: RoomEvents<T>): Room<T> {
  let peers: Peers;
  let send: (message: T, to?: string) => void;
  let closed = false;
  const here = new Set<string>();

  const left = (id: string) => { if (here.delete(id)) events.onLeave(id); };

  function enter() {
    const room = joinRoom({
      appId: APP,
      password: code,
      ...(RELAYS && { relayConfig: { urls: RELAYS.split(',') } }),
    }, code);
    peers = room;
    const current = () => peers === room && !closed;
    const action = room.makeAction<JsonValue>('message');
    send = (message, to) => { action.send(message, to ? { target: to } : {}).catch(() => { /* they left: onLeave tells */ }); };
    action.onMessage((message, { peerId }) => { if (current()) events.onMessage(message as T, peerId); });
    room.onPeerJoin(({ peerId }) => {
      if (!current()) return;
      here.add(peerId);
      events.onJoin(peerId);
    });
    room.onPeerLeave(({ peerId }) => { if (current()) left(peerId); });
    room.onError(({ code: reason }) => { if (current() && reason === 'peer-connect-failed') events.onBlocked(); });
  }

  /** A phone that slept may have lost its connections without knowing it. If nobody answers, it comes in again. */
  let checking = false;
  async function wake() {
    if (document.visibilityState !== 'visible' || checking || closed) return;
    checking = true;
    const room = peers;
    const answers = await Promise.all([...here].map((id) => Promise.race([
      room.ping(id).then(() => true, () => false),
      new Promise<boolean>((resolve) => setTimeout(resolve, ANSWER, false)),
    ])));
    if (!closed && !answers.includes(true)) {
      for (const id of [...here]) left(id);
      await Promise.race([room.leave().catch(() => {}), new Promise((resolve) => setTimeout(resolve, ANSWER))]);
      if (!closed) enter();
    }
    checking = false;
  }

  enter();
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);

  return {
    send: (message, to) => send(message, to),
    reachable: () => Object.values(getRelaySockets()).some((s) => s.readyState === WebSocket.OPEN),
    async sameNetwork(id) {
      const connection = peers.getPeers()[id]?.connection;
      if (!connection) return null;
      const stats = new Map<string, Record<string, unknown>>();
      (await connection.getStats()).forEach((s) => stats.set(s.id, s));
      const all = [...stats.values()];
      const chosen = all.find((s) => s.type === 'transport')?.selectedCandidatePairId;
      const pair = stats.get(String(chosen)) ?? all.find((s) => s.type === 'candidate-pair' && s.nominated);
      const ends = [pair?.localCandidateId, pair?.remoteCandidateId].map((c) => stats.get(String(c))?.candidateType);
      return ends.includes('srflx') || ends.includes('relay') ? false : ends.every((t) => t === 'host') ? true : null;
    },
    close() {
      closed = true;
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      peers.leave().catch(() => {});
    },
  };
}
