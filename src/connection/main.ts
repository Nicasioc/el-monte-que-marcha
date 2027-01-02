// Two real phones try the connection here before the game uses it. Remove it once the game is played online.
import '@fontsource/archivo/latin-400.css';
import '@fontsource/archivo/latin-600.css';
import '@fontsource/chango/latin-400.css';
import '../web/style.css';
import './style.css';
import { newCode, openRoom } from '../session/room.ts';
import type { Room } from '../session/room.ts';
import { slot } from '../session/storage.ts';

/** The host keeps the total, as it will keep the game: guests ask for a tap and the host tells everyone the result. */
type Message = { type: 'tap' } | { type: 'total'; total: number };
type Test = { code: string; total: number };

const app = document.querySelector<HTMLElement>('#connection')!;
const saved = slot<Test>('connection-test');

const link = location.hash.slice(1);
const mine = saved.load();
if (link && mine?.code !== link) start(link, null);
else if (mine && link) start(link, mine);
else {
  app.innerHTML = `<h1>Prueba de conexión</h1>
    <p>Conectá dos teléfonos con un link, sin cuentas. Uno crea la prueba y el otro abre el link.</p>
    <button class="primary" id="create">Crear la prueba</button>`;
  app.querySelector('#create')!.addEventListener('click', () => {
    const test = { code: newCode(), total: 0 };
    saved.save(test);
    history.replaceState(null, '', `#${test.code}`);
    start(test.code, test);
  });
}

function start(code: string, hosted: Test | null) {
  app.innerHTML = `<h1>${hosted ? 'Vos creaste la prueba' : 'Entraste con el link'}</h1>
    ${hosted ? '<button class="primary" id="share">Mandar el link</button>' : ''}
    <p class="status" role="status"></p>
    <p class="total" aria-label="Toques entre todos">–</p>
    <button class="primary tap" id="tap" disabled>Sumar 1 en todos los teléfonos</button>
    <section><h2>Qué pasó</h2><ol id="log"></ol></section>
    <button class="soft" id="copy">Copiar el resultado</button>`;
  const $ = <E extends HTMLElement>(q: string) => app.querySelector<E>(q)!;
  const status = $('.status');
  const tap = $<HTMLButtonElement>('#tap');

  const lines: string[] = [];
  const log = (text: string) => {
    const line = `${new Date().toLocaleTimeString('es-AR')} · ${text}`;
    lines.push(line);
    const item = document.createElement('li');
    item.textContent = line;
    $('#log').prepend(item);
  };

  let total = hosted?.total ?? null;
  const show = () => { $('.total').textContent = total === null ? '–' : String(total); };
  const others = new Set<string>();
  /** When the wait for the other phone began. */
  let since = performance.now();
  let blocked = false;
  let room: Room<Message>;

  const update = () => {
    tap.disabled = others.size === 0;
    status.textContent = others.size > 0 ? (others.size === 1 ? 'Conectado' : `Conectado con ${others.size} teléfonos`)
      : !navigator.onLine ? 'Este teléfono no tiene internet'
      : blocked ? 'Se encontraron, pero esta red no los deja conectar'
      : performance.now() - since > 15000 && !room.reachable() ? 'No se pudo llegar al servicio que los presenta'
      : 'Esperando al otro teléfono…';
  };
  const setTotal = (n: number) => {
    total = n;
    if (hosted) saved.save({ code, total });
    show();
  };
  const add = () => {
    setTotal((total ?? 0) + 1);
    room.send({ type: 'total', total: total! });
  };

  room = openRoom<Message>(code, {
    async onJoin(id) {
      const seconds = ((performance.now() - since) / 1000).toFixed(1).replace('.', ',');
      others.add(id);
      blocked = false;
      update();
      if (hosted) room.send({ type: 'total', total: total! }, id);
      const near = await room.sameNetwork(id).catch(() => null);
      log(`Conectado en ${seconds} s${near === null ? '' : near ? ', por la misma red' : ', por internet'} ${network()}`);
    },
    onLeave(id) {
      others.delete(id);
      if (others.size === 0) since = performance.now();
      log('Se cortó la conexión');
      update();
    },
    onMessage(message) {
      if (message.type === 'total' && !hosted) setTotal(message.total);
      if (message.type === 'tap' && hosted) add();
    },
    onBlocked() {
      if (!blocked) log(`La red no los dejó conectar ${network()}`);
      blocked = true;
      update();
    },
  });

  tap.addEventListener('click', () => (hosted ? add() : room.send({ type: 'tap' })));
  app.querySelector('#share')?.addEventListener('click', async (e) => {
    if (navigator.share) await navigator.share({ url: location.href }).catch(() => { /* closed without choosing */ });
    else copy(location.href, e.currentTarget as HTMLElement);
  });
  $('#copy').addEventListener('click', (e) => copy(
    [hosted ? 'Creó la prueba' : 'Entró con el link', navigator.userAgent, ...lines].join('\n'), e.currentTarget as HTMLElement));

  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    else {
      if (hiddenAt) log(`Volviste después de ${duration(Date.now() - hiddenAt)}`);
      since = performance.now();
      keepAwake();
    }
  });
  keepAwake();
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  setInterval(update, 1000);
  show();
  update();
}

/** Asks the phone not to turn the screen off by itself. It has to be asked again each time the page comes back. */
function keepAwake() {
  navigator.wakeLock?.request('screen').catch(() => { /* low battery, or not allowed */ });
}

/** What this phone is connected with, if its browser tells. */
function network(): string {
  const type = (navigator as { connection?: { type?: string } }).connection?.type;
  return type === 'cellular' ? '(datos móviles)' : type === 'wifi' ? '(wifi)' : '';
}

function duration(ms: number): string {
  return ms < 60000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60000)} min`;
}

async function copy(text: string, button: HTMLElement) {
  const label = button.textContent;
  button.textContent = await navigator.clipboard.writeText(text).then(() => 'Copiado', () => 'No se pudo copiar');
  setTimeout(() => { button.textContent = label; }, 2000);
}
