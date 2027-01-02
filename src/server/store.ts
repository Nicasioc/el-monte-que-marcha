import type { Pool } from 'pg';
import type { Room } from './room.ts';

/** Where rooms live. Two players can be talking to different copies of the server, so nothing is kept only in it. */
export interface Store {
  read(code: string): Promise<Room | null>;
  /** Saves a room and tells everyone who listens, unless someone changed it after it was read. */
  replace(code: string, before: Room | null, after: Room): Promise<boolean>;
  /** Too many rooms were used in the last hour to make another one. */
  isFull(): Promise<boolean>;
  /** Calls back with the room after each change. Returns how to stop. */
  listen(code: string, listener: (room: Room) => void): () => void;
}

/** Rooms in an hour. At this pace, those of a week fit in the free database. */
const MOST = 500;

/** Who listens to each room in this copy of the server. */
function audience() {
  const rooms = new Map<string, Set<(room: Room) => void>>();
  return {
    rooms,
    tell(code: string, room: Room) {
      for (const listener of rooms.get(code) ?? []) listener(room);
    },
    listen(code: string, listener: (room: Room) => void) {
      const all = rooms.get(code) ?? new Set();
      rooms.set(code, all.add(listener));
      return () => {
        all.delete(listener);
        if (!all.size && rooms.get(code) === all) rooms.delete(code);
      };
    },
  };
}

/** Only for one copy of the server: to play on this computer and for the tests. */
export function memoryStore(): Store {
  const saved = new Map<string, Room>();
  const { tell, listen } = audience();
  return {
    read: async (code) => saved.get(code) ?? null,
    async replace(code, before, after) {
      if (saved.get(code)?.change !== before?.change) return false;
      saved.set(code, after);
      tell(code, after);
      return true;
    },
    isFull: async () => saved.size >= MOST,
    listen,
  };
}

/** Milliseconds between looks for what other copies of the server changed. What this copy changes is told at once. */
const LOOK = 1000;
/**
 * Milliseconds without news before it stops looking for a room. Otherwise a page left open would keep the database awake
 * and use up the free hours of the month. It looks again when someone comes in, plays or
 * touches their phone here.
 */
const QUIET = 15 * 60 * 1000;
const TABLE = `create table if not exists rooms (
  code text primary key,
  change int not null,
  room jsonb not null,
  changed_at timestamptz not null default now()
)`;
const FORGET = `delete from rooms where changed_at < now() - interval '7 days'`;
const USED = `select count(*)::int as used from rooms where changed_at > now() - interval '1 hour'`;
const CREATE = 'insert into rooms (code, change, room) values ($1, $2, $3) on conflict do nothing';
const UPDATE = 'update rooms set change = $2, room = $3, changed_at = now() where code = $1 and change = $4';
const CHANGED = `select code, room from rooms join unnest($1::text[], $2::int[]) as known (code, change) using (code)
  where rooms.change > known.change`;

/** Looks only while someone listens and things happen, so the database can go to sleep when nobody plays. */
export function postgresStore(pool: Pool, quiet = QUIET): Store {
  const { rooms, tell, listen } = audience();
  /** The last change told of each room that someone listens to. */
  const known = new Map<string, number>();
  /** When it stops looking for each room. */
  const until = new Map<string, number>();
  let ready: Promise<unknown> | undefined;
  const query = async (text: string, values?: unknown[]) => {
    // Two copies that start together can both try to create it: the one that fails tries again on the next request.
    await (ready ??= pool.query(TABLE).catch((e) => { ready = undefined; throw e; }));
    return pool.query(text, values);
  };
  const news = (code: string, room: Room) => {
    if (!rooms.has(code) || room.change <= (known.get(code) ?? -1)) return;
    known.set(code, room.change);
    wake(code);
    tell(code, room);
  };

  let looking = false;
  function wake(code: string) {
    until.set(code, Date.now() + quiet);
    if (looking) return;
    looking = true;
    setTimeout(look, LOOK);
  }
  async function look() {
    for (const code of until.keys()) {
      if (rooms.has(code)) continue;
      known.delete(code);
      until.delete(code);
    }
    const codes = [...rooms.keys()].filter((code) => until.get(code)! > Date.now());
    if (!codes.length) {
      looking = false;
      return;
    }
    try {
      const { rows } = await query(CHANGED, [codes, codes.map((code) => known.get(code) ?? -1)]);
      for (const { code, room } of rows as { code: string; room: Room }[]) news(code, room);
    } catch (e) {
      console.error(e);
    }
    setTimeout(look, LOOK);
  }

  return {
    async read(code) {
      if (rooms.has(code)) wake(code);
      return (await query('select room from rooms where code = $1', [code])).rows[0]?.room ?? null;
    },
    async replace(code, before, after) {
      if (!before) await query(FORGET);
      const { rowCount } = before
        ? await query(UPDATE, [code, after.change, after, before.change])
        : await query(CREATE, [code, after.change, after]);
      if (rowCount) news(code, after);
      return rowCount === 1;
    },
    isFull: async () => (await query(USED)).rows[0].used >= MOST,
    listen(code, listener) {
      const stop = listen(code, listener);
      wake(code);
      return stop;
    },
  };
}
