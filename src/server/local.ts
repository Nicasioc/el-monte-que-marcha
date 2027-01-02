import { WebSocketServer } from 'ws';
import { attend } from './server.ts';
import type { Store } from './store.ts';

/** The server on this computer, to develop and for the tests. */
export function listen(store: Store, port: number): WebSocketServer {
  const server = new WebSocketServer({ port });
  server.on('connection', (socket) => attend(socket as unknown as WebSocket, store));
  server.on('close', () => server.clients.forEach((socket) => socket.terminate()));
  return server;
}
