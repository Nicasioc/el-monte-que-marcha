import { attachDatabasePool, upgradeWebSocket } from '@neon/functions';
import { Pool } from 'pg';
import { attend } from './server.ts';
import { postgresStore } from './store.ts';

// What runs on Neon, next to its database. It sets DATABASE_URL by itself.
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
attachDatabasePool(pool);
const store = postgresStore(pool);

export default {
  fetch(request: Request): Response {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('This is a WebSocket.', { status: 426 });
    }
    const { socket, response } = upgradeWebSocket(request);
    attend(socket, store);
    return response;
  },
};
