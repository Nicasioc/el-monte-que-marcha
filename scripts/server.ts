// The server of the online game on this computer: [port]. Games are kept in memory, or in DATABASE_URL if it is there.
import { Pool } from 'pg';
import { listen } from '../src/server/local.ts';
import { memoryStore, postgresStore } from '../src/server/store.ts';

const port = Number(process.argv[2] ?? 3001);
const { DATABASE_URL } = process.env;
listen(DATABASE_URL ? postgresStore(new Pool({ connectionString: DATABASE_URL })) : memoryStore(), port);
console.log(`ws://localhost:${port}`);
