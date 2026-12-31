import '@fontsource/baloo-2/latin-800.css';
import '@fontsource/archivo/latin-400.css';
import '@fontsource/archivo/latin-600.css';
import './style.css';
import {
  CONFIG, InvalidMove, TEAMS, computeResult, strength, legalMoves, boardAfter, freeSpots, areNeighbours, lastMoveEvents,
} from '../rules/index.ts';
import type { Tree, Card, Weather, Team, GameEvent, Move, PlayerView } from '../rules/index.ts';
import { forgetLocal, resumeLocal, startLocal } from '../session/local.ts';
import type { Session } from '../session/session.ts';
import { slot } from '../session/storage.ts';
import { teamCardArt, definitions, treeArt, cardArt, weatherArt, winterArt, cardBack, svg } from './cards.ts';
import { CELL, createBoard } from './board.ts';
import type { Rect } from './board.ts';
import { createStage } from './stage.ts';
import { stepsBetween } from './steps.ts';

const app = document.querySelector<HTMLDivElement>('#app')!;
const rulesDialog = document.querySelector<HTMLDialogElement>('#rules')!;
document.body.insertAdjacentHTML('afterbegin', definitions);

const html = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const TEAM_NAME: Record<Team, string> = { native: 'nativas', exotic: 'exóticas' };
const CARD_NAME: Record<Card['type'], string> = {
  tree: 'Árbol', water: 'Riego', pest: 'Plaga', transplant: 'Trasplante', fire: 'Incendio',
};

const WEATHER: Record<Weather, [name: string, effect: string]> = {
  sun: ['Sol', 'No cambia nada.'],
  rain: ['Lluvia', 'El riego suma 2.'],
  drought: ['Sequía', 'El riego no suma.'],
  heat: ['Calor', 'La plaga resta 2.'],
  wind: ['Viento', 'El incendio quema también un árbol vecino.'],
  mud: ['Barro', 'No se puede trasplantar.'],
  frost: ['Helada', 'Ya se cambiaron los árboles de cada mano. No cambia nada más.'],
  winter: ['Invierno', 'Termina la partida.'],
};

// ---------- What this phone remembers ----------
const MODES = { normal: 'Ninguna', winter: 'Final sorpresa', weather: 'Mazo de clima' };
type Mode = keyof typeof MODES;
type Settings = { count: 2 | 4; names: string[]; hideHands: boolean; mode?: Mode };
const settingsSlot = slot<Settings>('settings');
const settings = ((): Settings => {
  const s = settingsSlot.load();
  return s?.names?.length === 4 ? s : { count: 4, names: ['', '', '', ''], hideHands: true };
})();

// ---------- Screen state ----------
let session: Session | null = null;
/** The last thing the session let this screen see. */
let view: PlayerView | null = null;
let stopListening = () => {};
let card: string | null = null;
let marked: string[] = [];
let proposal: Move | null = null;
let covered = true;
/** Changes still to be shown. They wait for the one on screen, so moves are seen one at a time. */
let queue: { next: PlayerView; mine: boolean }[] = [];
/** While something is being shown nobody can play. */
let busy = false;
/** The move being tried on the board and the board it was drawn on. */
let tried: Move | null = null;
let drawn: Tree[] = [];
/** Whether the queue is being shown, even if nothing on screen has to be waited for. */
let showingQueue = false;
/** A confirmed move is on its way to the session. */
let confirming = false;
/** The next change is the move confirmed here, which was already shown while trying it. */
let expectingMine = false;

const board = createBoard(tap, () => stage.skip());
const stage = createStage(board);

/** Moves the screen to a game, or to the home screen without one. */
function enter(next: Session | null) {
  stopListening();
  session = next;
  view = next?.view() ?? null;
  stopListening = next?.onChange(update) ?? (() => {});
  covered = settings.hideHands;
  queue = [];
  stage.clear();
  busy = showingQueue = expectingMine = false;
  tried = null;
  clearSelection();
  draw();
}

function update(next: PlayerView) {
  queue.push({ next, mine: expectingMine });
  expectingMine = false;
  if (!showingQueue) showQueue();
}

async function showQueue() {
  const showing = session;
  showingQueue = true;
  for (let change; (change = queue.shift());) {
    await show(change.next, change.mine);
    if (session !== showing) return;
  }
  showingQueue = false;
}

/** Shows a change one step at a time: the move first and then what it caused. */
async function show(next: PlayerView, mine: boolean) {
  const showing = session;
  const steps = view && stepsBetween(view, next);
  // Someone else is looking now: the phone changes hands.
  if (next.me !== view?.me) covered = settings.hideHands;
  clearSelection();
  tried = null;
  if (!steps) {
    view = next;
    draw();
    return;
  }
  busy = steps.length > 1 || !mine;
  for (const step of steps) {
    const { event } = step;
    if (event.type === 'weather') {
      const [name, effect] = WEATHER[event.weather];
      const place = squareOf('.weather svg');
      await stage.turnOver(weatherArt(event.weather), { name, effect }, place, event.weather === 'winter' ? null : place);
    } else if (event.type === 'winter') {
      await stage.turnOver(winterArt, { name: WEATHER.winter[0], effect: WEATHER.winter[1] }, squareOf('.deck svg'), null);
    }
    if (session !== showing) return;

    const before = drawn;
    // A discarded card leaves from the hand, which is about to change.
    const from = mine ? squareOf('.cards [aria-pressed=true] svg') : null;
    view = step.view;
    if (event.type === 'end') busy = false;
    draw();
    board.zoomBack();
    if (event.type === 'end') {
      stage.finale(TEAMS.map((e) => next.result!.forests[e].trees), next.board.map((a) => a.card.id));
      return;
    }
    if (event.type === 'weather' || event.type === 'winter' || event.type === 'hand-swap') continue;
    const ids = treesIn(event);
    const shown = !mine || event.type === 'discarded'
      ? playTheirs(event, before, from)
      : stage.settle(ids);
    if (busy) await shown;
    if (session !== showing) return;
  }
  if (busy) {
    busy = false;
    draw();
  }
}

function playTheirs(event: Extract<GameEvent, { player: number }>, before: Tree[], from: Rect | null) {
  board.bringIntoView(drawn.filter((a) => treesIn(event).includes(a.card.id)));
  return stage.play(event, before, drawn, from ?? squareOf(`.players li:nth-child(${event.player + 1})`), true);
}

const treesIn = (e: GameEvent | Move): string[] => {
  switch (e.type) {
    case 'tree': case 'planted': return [e.card];
    case 'water': case 'pest': return [e.tree];
    case 'fire': return e.other ? [e.tree, e.other] : [e.tree];
    case 'transplant': return [e.a, e.b];
    default: return [];
  }
};

/** The square in the middle of something on the page. */
function squareOf(selector: string): Rect | null {
  const r = app.querySelector(selector)?.getBoundingClientRect();
  if (!r) return null;
  const size = Math.min(r.width, r.height);
  return { left: r.left + (r.width - size) / 2, top: r.top + (r.height - size) / 2, size };
}

function start() {
  const names = settings.names.slice(0, settings.count).map((n, i) => n.trim() || `Jugador ${i + 1}`);
  enter(startLocal(names, { winter: settings.mode === 'winter', weather: settings.mode === 'weather' }));
  board.recenter(false);
}

function clearSelection() {
  card = null;
  marked = [];
  proposal = null;
}

async function confirmMove() {
  if (!session || !proposal || confirming) return;
  const move = proposal;
  confirming = expectingMine = true;
  try {
    await session.play(move);
  } catch (e) {
    clearSelection();
    draw();
    if (!(e instanceof InvalidMove)) throw e;
  } finally {
    confirming = expectingMine = false;
  }
}

function selectCard(id: string) {
  if (busy) return;
  const another = card !== id;
  clearSelection();
  if (another && view) {
    card = id;
    const possible = legalMoves(view).filter((j) => 'card' in j && j.card === id);
    // Only one option, such as discarding or planting the first tree: it is ready to confirm.
    if (possible.length === 1) proposal = possible[0]!;
  }
  draw();
}

/** A tap on a free spot (`x,y`) or on a tree (its id). */
function tap(target: string) {
  if (!view || busy || covered || view.phase === 'end') return;
  const possible = legalMoves(view);

  const mine = possible.filter((j) => 'card' in j && j.card === card);
  if (mine.some((j) => j.type === 'fire' && j.other)) {
    // With wind you pick two: first the tree, then its neighbour.
    const [a] = marked;
    const pair = marked.length === 1
      ? mine.find((j) => j.type === 'fire' && j.tree === a && j.other === target)
      : undefined;
    proposal = pair ?? mine.find((j) => j.type === 'fire' && j.tree === target && !j.other) ?? null;
    if (pair) marked = [a!, target];
    else marked = a === target || proposal || !mine.some((j) => 'tree' in j && j.tree === target) ? [] : [target];
    draw();
    return;
  }
  if (mine[0]?.type === 'transplant') {
    const [a] = marked;
    const change = a && marked.length === 1
      ? mine.find((j) => j.type === 'transplant' && [j.a, j.b].includes(a) && [j.a, j.b].includes(target) && a !== target)
      : undefined;
    if (change) {
      marked = [a!, target];
      proposal = change;
    } else {
      marked = a === target ? [] : [target];
      proposal = null;
    }
    draw();
    return;
  }
  const j = mine.find((m) =>
    m.type === 'tree' ? `${m.x},${m.y}` === target : 'tree' in m && m.tree === target);
  if (!j) return;
  proposal = j;
  draw();
}

// ---------- Drawing ----------
function draw() {
  const v = view;
  if (!v) {
    drawHome();
    return;
  }
  if (!app.querySelector('.game')) {
    app.innerHTML = `<main class="game"><header></header><section class="field"><p class="notice" role="status"></p>
      <button class="recenter" type="button">Centrar</button></section><section class="hand"></section></main>`;
    app.querySelector('.field')!.prepend(board.svg, stage.field);
  }
  const before = drawn;
  const changed = proposal !== tried;
  const back = changed ? tried : null;
  // Where things are now, even halfway: that is where they leave from.
  const now = (id: string): Rect | null => {
    const tree = before.find((a) => a.card.id === id);
    return stage.where(id) ?? (tree ? board.place(tree) : null);
  };
  const leaving = back ? treesIn(back).map(now) : [];
  const jumps = back?.type === 'tree' && proposal?.type === 'tree' && back.card === proposal.card;
  const origin = jumps ? leaving[0]! : proposal && squareOf(`[data-card="${proposal.card}"] svg`);
  stage.clear();
  const preview = proposal ? boardAfter(v, proposal) : v.board;
  app.querySelector('header')!.innerHTML = header(v, preview);
  app.querySelector('.notice')!.textContent = lastMoveEvents(v.events).map((e) => narrate(e, v)).filter(Boolean).join(' ')
    + (v.winter && v.phase !== 'end' && v.cardsInDeck <= CONFIG.lastCardsWithWinter ? ' El Invierno puede salir en cualquier momento.' : '');
  app.querySelector('.hand')!.innerHTML = panel(v);
  drawBoard(v, preview);
  drawn = preview;
  tried = proposal;
  if (!changed) return;
  if (proposal) stage.play(proposal, before, preview, origin, false);
  else if (back) {
    const used = v.myHand.find((c) => c.id === back.card);
    if (used) stage.undo(back, cardArt(used), leaving.filter((r) => r !== null), preview, squareOf(`[data-card="${used.id}"] svg`));
  }
}

/** Whoever is marked as playing: while a move is being shown, the player who made it. */
function activePlayer(v: PlayerView): number {
  const [move] = lastMoveEvents(v.events);
  return busy && move && 'player' in move ? move.player : v.turn;
}

function header(v: PlayerView, trees: Tree[]): string {
  const { forests } = computeResult(trees);
  const active = activePlayer(v);
  return `<ul class="players">${v.players.map((j, i) =>
    `<li${i === active && v.phase !== 'end' ? ' class="active" aria-current="true"' : ''}><b>${html(j.name)}</b><span>${j.cards} ${j.cards === 1 ? 'carta' : 'cartas'}</span></li>`).join('')}</ul>
    <div class="score">
      <p class="native"><span>Nativas</span><b>${forests.native.points}</b></p>
      <p class="exotic"><b>${forests.exotic.points}</b><span>Exóticas</span></p>
      <p class="deck">${svg(cardBack)}<span>${v.cardsInDeck}<span class="sr-only"> cartas en el mazo</span></span></p>
      <button class="help" type="button" aria-label="Reglas y opciones">?</button>
    </div>${v.weather ? weatherBar(v.weather) : ''}`;
}

function weatherBar({ card: c, cardsInDeck, turnsLeft }: NonNullable<PlayerView['weather']>): string {
  const [name, effect] = c ? WEATHER[c] : ['Sin clima', 'Todavía no salió ninguno.'];
  const turns = turnsLeft === 1 ? 'Cambia después de este turno' : `Cambia en ${turnsLeft} turnos`;
  // The next weather may be Winter.
  const { common, winter } = CONFIG.weather;
  const mayArrive = common.length + 2 - cardsInDeck + 1 >= winter[0];
  const when = c === 'winter' ? '' : `${turns}${mayArrive ? ' y puede llegar el Invierno' : ''}.`;
  return `<div class="weather">${svg(c ? weatherArt(c) : cardBack)}<p><b>${name}.</b> ${effect} <span>${when}</span></p></div>`;
}

function narrate(e: GameEvent, v: PlayerView): string {
  const who = 'player' in e ? v.players[e.player]!.name : '';
  const tree = (id: string) => {
    const a = v.board.find((m) => m.card.id === id)!;
    return `${a.card.team === 'native' ? 'nativo' : 'exótico'} de ${a.card.value}`;
  };
  switch (e.type) {
    case 'planted': return `${who} plantó un ${tree(e.card)}.`;
    case 'water': return `${who} regó un ${tree(e.tree)}.`;
    case 'pest': return `${who} le echó una plaga a un ${tree(e.tree)}.`;
    case 'transplant': return `${who} trasplantó un ${tree(e.a)} y un ${tree(e.b)}.`;
    case 'fire': return `${who} quemó un ${tree(e.tree)}${e.other ? ` y el viento llevó el fuego a un ${tree(e.other)}` : ''}.`;
    case 'discarded': return `${who} no podía jugar y descartó una carta.`;
    case 'hand-swap': return `${who} no tenía árboles y cambió la mano.`;
    case 'winter': return `${who} levantó el Invierno.`;
    case 'weather': return e.weather === 'winter' ? '' : `Cambió el clima: ${WEATHER[e.weather][0].toLowerCase()}.`;
    case 'end': return '';
  }
}

function panel(v: PlayerView): string {
  if (v.phase === 'end') {
    const { winner, forests } = v.result!;
    const team = (e: Team) => v.players.filter((j) => j.team === e).map((j) => html(j.name)).join(' y ');
    const [a, b] = TEAMS.map((e) => forests[e].points).sort((x, y) => y - x);
    const byTrees = winner !== 'tie' && a === b;
    return `${v.winter || v.weather?.card === 'winter' ? `<div class="arrival">${svg(winterArt)}<p><b>Llegó el Invierno.</b> La partida termina acá y lo que quedó en las manos no se juega.</p></div>` : ''}
      <h2>${winner === 'tie' ? 'Empate' : `Ganaron las ${TEAM_NAME[winner]}`}, ${a} a ${b}</h2>
      <p>${byTrees ? 'Empataron en puntos y ganó el monte con más árboles. ' : ''}Nativas: ${team('native')}. Exóticas: ${team('exotic')}.</p>
      <div class="buttons"><button class="primary" data-action="again">Jugar otra vez</button><button class="soft" data-action="home">Cambiar jugadores</button></div>`;
  }
  if (busy && covered) {
    return `<h2>Jugó ${html(v.players[activePlayer(v)]!.name)}</h2><p>Tocá la mesa para adelantar.</p>`;
  }
  const name = html(v.players[v.me]!.name);
  if (covered) {
    return `<h2>Le toca a ${name}</h2><p>Pasale el teléfono. Nadie más tiene que mirar.</p>
      <div class="buttons"><button class="primary" data-action="reveal">Ver mis cartas</button></div>`;
  }
  return `<div class="turn"><h2>${name}</h2><p class="team ${v.myTeam}">Sos de las ${TEAM_NAME[v.myTeam]}</p></div>
    <div class="cards" style="--n:${Math.max(4, v.myHand.length)}">${v.myHand.map((c) =>
      `<button type="button" data-card="${c.id}" aria-pressed="${c.id === card}" class="${isDisabled(c, v) ? 'disabled' : ''}${c.id === card && proposal && proposal.type !== 'discard' ? ' away' : ''}">${svg(cardArt(c))}<span>${
        c.type === 'tree' ? `${c.team === 'native' ? 'Nativo' : 'Exótico'}<span class="sr-only"> de ${c.value}</span>` : CARD_NAME[c.type] + boost(c, v)}</span></button>`).join('')}</div>
    <div class="action">${proposal
      ? `<button class="primary" data-action="confirm">${proposal.type === 'fire' && proposal.other ? 'Quemar los dos' : MOVE_LABEL[proposal.type]}</button>`
      : `<p>${busy ? 'Tocá la mesa para adelantar.' : hint(v)}</p>`}</div>`;
}

/** Cards that are useless in the current weather. */
const isDisabled = (c: Card, v: PlayerView) =>
  (c.type === 'water' && v.weather?.card === 'drought') || (c.type === 'transplant' && v.weather?.card === 'mud');
const boost = (c: Card, v: PlayerView) =>
  c.type === 'water' && v.weather?.card === 'rain' ? ' +2' : c.type === 'pest' && v.weather?.card === 'heat' ? ' −2' : '';

const MOVE_LABEL: Record<Move['type'], string> = {
  tree: 'Plantar acá', water: 'Regar este árbol', pest: 'Echarle la plaga', transplant: 'Cambiarlos de lugar',
  discard: 'Descartar: no se puede jugar nada', fire: 'Quemar este árbol',
};

function hint(v: PlayerView): string {
  const c = v.myHand.find((m) => m.id === card);
  switch (c?.type) {
    case undefined: return 'Elegí una carta para jugar.';
    case 'tree': return 'Tocá un lugar libre en la mesa.';
    case 'water': return v.weather?.card === 'drought' ? 'Con sequía el riego no suma. Podés jugarlo igual o elegir otra carta.' : 'Tocá el árbol que querés regar.';
    case 'pest': return 'Tocá el árbol que querés debilitar.';
    case 'fire':
      if (v.weather?.card !== 'wind') return 'Tocá el árbol que querés quemar.';
      return marked.length ? 'Ahora tocá el vecino que también se quema.' : 'Hay viento: se queman dos. Tocá el primero.';
    case 'transplant':
      if (v.weather?.card === 'mud') return 'Con barro no se puede trasplantar. Elegí otra carta.';
      if (v.board.length < 2) return 'Todavía no hay dos árboles para cambiar. Elegí otra carta.';
      return marked.length ? 'Ahora tocá uno de sus vecinos.' : 'Tocá el primer árbol que querés mover.';
  }
}

function drawBoard(v: PlayerView, trees: Tree[]) {
  const active = !busy && !covered && v.phase !== 'end';
  const type = v.myHand.find((c) => c.id === card)?.type;
  const eligible = new Set<string>();
  const wind = v.weather?.card === 'wind' && type === 'fire';
  if (active && wind && marked.length === 1) {
    const first = v.board.find((a) => a.card.id === marked[0])!;
    v.board.filter((a) => a === first || (!a.burnt && areNeighbours(a, first))).forEach((a) => eligible.add(a.card.id));
  } else if (active && (type === 'water' || type === 'pest' || type === 'fire')) {
    v.board.filter((a) => type !== 'fire' || !a.burnt).forEach((a) => eligible.add(a.card.id));
  } else if (active && type === 'transplant' && v.weather?.card !== 'mud' && trees.length > 1) {
    const first = !proposal && trees.find((a) => a.card.id === marked[0]);
    for (const a of trees) if (!first || a === first || areNeighbours(a, first)) eligible.add(a.card.id);
  }

  const chosen = new Set<string>(marked);
  if (proposal && 'tree' in proposal) chosen.add(proposal.tree);
  if (proposal?.type === 'tree') chosen.add(proposal.card);

  const best = v.result && new Set(TEAMS.flatMap((e) => v.result!.forests[e].trees));

  const cards = trees.map((a) => {
    const id = a.card.id;
    const cls = ['card', eligible.has(id) && 'eligible', chosen.has(id) && 'chosen', best && !best.has(id) && 'faded'].filter(Boolean).join(' ');
    const label = `${a.card.team === 'native' ? 'Nativo' : 'Exótico'}, fuerza ${strength(a)}${a.burnt ? ', quemado' : ''}`;
    const button = eligible.has(id) ? ` data-target="${id}" role="button" tabindex="0"` : ' role="img"';
    return `<g data-tree="${id}" transform="translate(${a.x * CELL} ${a.y * CELL}) scale(1.006)"><g class="${cls}"${button} aria-label="${label}">
      ${treeArt(a)}<rect class="ring backing" x="5" y="5" width="90" height="90" rx="4"/><rect class="ring" x="5" y="5" width="90" height="90" rx="4"/></g></g>`;
  }).join('');

  const spots = active && type === 'tree'
    ? freeSpots(v.board).filter((l) => !trees.some((a) => a.x === l.x && a.y === l.y)).map((l) =>
      `<g class="spot" data-target="${l.x},${l.y}" role="button" tabindex="0" aria-label="Lugar libre, columna ${l.x}, fila ${l.y}" transform="translate(${l.x * CELL} ${l.y * CELL})"><rect x="8" y="8" width="84" height="84" rx="6"/><path d="M50 38V62M38 50H62"/></g>`).join('')
    : '';

  // The margin is always there, so the board does not jump when a card is selected.
  const xs = v.board.length ? v.board.map((a) => a.x) : [0];
  const ys = v.board.length ? v.board.map((a) => a.y) : [0];
  board.draw(spots + cards, {
    x0: Math.min(...xs) - 1, x1: Math.max(...xs) + 1, y0: Math.min(...ys) - 1, y1: Math.max(...ys) + 1,
  });
}

// ---------- Home screen ----------
function drawHome() {
  // Two forests meeting, seen from above.
  const edge = [3, 4, 2, 3, 4, 2];
  const forest = edge.flatMap((n, y) => Array.from({ length: 6 }, (_, x) =>
    `<g transform="translate(${x * 100} ${y * 100}) scale(1.006)">${teamCardArt(x < n ? 'native' : 'exotic')}</g>`)).join('');
  app.innerHTML = `<main class="home">
    <div class="cover"><svg viewBox="0 0 600 600" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${forest}</svg></div>
    <form>
      <h1>El Monte que marcha</h1>
      <p>Nativas contra exóticas. Gana el equipo que forme el monte más fuerte.</p>
      <fieldset class="count"><legend>¿Cuántos juegan?</legend>${[2, 4].map((n) =>
        `<label><input type="radio" name="count" id="count-${n}" value="${n}"${n === settings.count ? ' checked' : ''}><span>${n}</span></label>`).join('')}</fieldset>
      <fieldset class="names"><legend>Nombres, en orden de mesa</legend>${settings.names.map((n, i) =>
        `<input id="name-${i}" maxlength="12" autocomplete="off" aria-label="Jugador ${i + 1}" placeholder="Jugador ${i + 1}" value="${html(n)}"${i >= settings.count ? ' hidden' : ''}>`).join('')}</fieldset>
      <label class="hide-hands"><input type="checkbox" id="hide-hands"${settings.hideHands ? ' checked' : ''}><span>Tapar las cartas entre turnos, para pasarse el teléfono</span></label>
      <fieldset class="modes"><legend>Variante a prueba</legend>${Object.entries(MODES).map(([mode, name]) =>
        `<label><input type="radio" name="mode" id="mode-${mode}" value="${mode}"${mode === (settings.mode ?? 'normal') ? ' checked' : ''}><span>${name}</span></label>`).join('')}</fieldset>
      <div class="buttons"><button class="primary">Empezar</button><button class="soft help" type="button">Cómo se juega</button></div>
    </form></main>`;
}

app.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.name === 'count') {
    settings.count = t.value === '2' ? 2 : 4;
    app.querySelectorAll<HTMLInputElement>('.names input').forEach((n, i) => { n.hidden = i >= settings.count; });
  } else if (t.id === 'hide-hands') {
    settings.hideHands = t.checked;
  } else if (t.name === 'mode') {
    settings.mode = t.value as Mode;
  } else if (t.id.startsWith('name-')) {
    settings.names[Number(t.id.slice('name-'.length))] = t.value;
  }
  settingsSlot.save(settings);
});
// Touching the board while something is being shown jumps to its end, and does nothing else.
app.addEventListener('pointerdown', (e) => {
  if (!busy || !(e.target as Element).closest('.field')) return;
  e.stopPropagation();
  stage.skip();
}, { capture: true });
document.addEventListener('keydown', (e) => {
  if (busy && e.key === 'Escape') stage.skip();
});
app.addEventListener('submit', (e) => {
  e.preventDefault();
  start();
});
app.addEventListener('click', (e) => {
  const b = (e.target as Element).closest('button');
  if (!b) return;
  if (b.dataset.card) selectCard(b.dataset.card);
  else if (b.classList.contains('recenter')) board.recenter();
  else if (b.classList.contains('help')) {
    askToQuit(false);
    rulesDialog.showModal();
  }
  switch (b.dataset.action) {
    case 'confirm': confirmMove(); break;
    case 'again': start(); break;
    case 'home': quit(); break;
    case 'reveal':
      covered = false;
      draw();
      break;
  }
});
const quitButton = document.querySelector<HTMLButtonElement>('#quit')!;
const quitQuestion = document.querySelector<HTMLElement>('#quit-question')!;
/** Quitting deletes the game, so it is asked first. */
function askToQuit(asking: boolean) {
  quitButton.hidden = !session;
  quitButton.form!.hidden = asking;
  quitQuestion.hidden = !asking;
}
quitButton.addEventListener('click', () => {
  askToQuit(true);
  quitQuestion.querySelector('button')!.focus();
});
document.querySelector('#quit-cancel')!.addEventListener('click', () => askToQuit(false));
document.querySelector('#quit-confirm')!.addEventListener('click', () => {
  rulesDialog.close();
  quit();
});
function quit() {
  forgetLocal();
  enter(null);
}

enter(resumeLocal());
