import '@fontsource/baloo-2/latin-800.css';
import '@fontsource/archivo/latin-400.css';
import '@fontsource/archivo/latin-600.css';
import './style.css';
import {
  CONFIG, InvalidMove, TEAMS, computeResult, legalMoves, boardAfter, cardsToPlay, freeSpots, areNeighbours, lastMoveEvents,
} from '../rules/index.ts';
import type { Card, Tree, Weather, Team, GameEvent, Move, PlayerView } from '../rules/index.ts';
import { forgetLocal, resumeLocal, startLocal } from '../session/local.ts';
import type { Session } from '../session/session.ts';
import { slot } from '../session/storage.ts';
import { teamCardArt, boardSpot, boardTree, definitions, handCard, planMark, weatherArt, cardBack, svg } from './cards.ts';
import { createBoard } from './board.ts';
import type { Rect } from './board.ts';
import { createStage } from './stage.ts';
import { stepsBetween } from './steps.ts';

const app = document.querySelector<HTMLDivElement>('#app')!;
const rulesDialog = document.querySelector<HTMLDialogElement>('#rules')!;
document.body.insertAdjacentHTML('afterbegin', definitions);

const html = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const TEAM_NAME: Record<Team, string> = { native: 'nativas', exotic: 'exóticas' };

const WEATHER: Record<Weather, [name: string, effect: string]> = {
  rain: ['Lluvia', 'El riego suma 3.'],
  drought: ['Sequía', 'El riego no suma y el incendio quema también un árbol vecino.'],
  heat: ['Calor', 'La plaga resta 3.'],
  mud: ['Barro', 'No se puede trasplantar.'],
  spring: ['Primavera', 'Los árboles que se plantan valen 1 más.'],
  frost: ['Helada', 'Los árboles que se plantan valen 1 menos.'],
  hail: ['Granizo', 'Al salir, los árboles de 4 y 5 pierden 1.'],
  dew: ['Rocío', 'Al salir, los árboles de 1 y 2 ganan 1.'],
  regrowth: ['Rebrote', 'Al salir, los árboles quemados vuelven y valen 1.'],
};

// ---------- What this phone remembers ----------
type Settings = { count: 2 | 4; names: string[]; hideHands: boolean; weather?: boolean };
const settingsSlot = slot<Settings>('settings');
const settings = ((): Settings => {
  const s = settingsSlot.load();
  // Earlier versions saved the name of the variant.
  const old = (s ?? {}) as Settings & { mode?: string };
  if (old.mode === 'weather') old.weather = true;
  delete old.mode;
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
/** The phone goes to someone else once the move has been shown. */
let passing = false;
/** A confirmed move is on its way to the session. */
let confirming = false;
/** The next change is the move confirmed here, so its card leaves from the hand. */
let expectingMine = false;

/** With 2 players there is nothing to hide: everyone knows which trees the other has left, and the actions are face up. */
const coversHands = () => settings.hideHands && !view?.duel;

const board = createBoard(tap, () => stage.skip());
const stage = createStage(board);

/** Moves the screen to a game, or to the home screen without one. */
function enter(next: Session | null) {
  stopListening();
  session = next;
  view = next?.view() ?? null;
  stopListening = next?.onChange(update) ?? (() => {});
  covered = coversHands();
  queue = [];
  stage.clear();
  busy = expectingMine = false;
  clearSelection();
  draw();
}

function update(next: PlayerView) {
  queue.push({ next, mine: expectingMine });
  expectingMine = false;
  if (!busy) showQueue();
}

async function showQueue() {
  const showing = session;
  busy = true;
  for (let change; (change = queue.shift());) {
    await show(change.next, change.mine);
    if (session !== showing) return;
  }
  busy = false;
  // At the end, drawing again would cut the last animation short.
  if (view?.phase !== 'end') draw();
}

/** Shows a change one step at a time: the move first and then what it caused. */
async function show(next: PlayerView, mine: boolean) {
  const showing = session;
  const steps = view && stepsBetween(view, next);
  // Someone else is looking now: the phone changes hands.
  passing = next.me !== view?.me;
  if (passing) covered = coversHands();
  if (!steps) {
    clearSelection();
    view = next;
    draw();
    return;
  }
  for (const step of steps) {
    const { event } = step;
    if (event.type === 'weather') {
      const [name, effect] = WEATHER[event.weather];
      const place = squareOf('.weather svg');
      await stage.turnOver(weatherArt(event.weather), { name, effect }, place, place);
    }
    if (session !== showing) return;

    const before = view!.board;
    // The card leaves from the hand, which is about to change.
    const from = mine ? squareOf('.cards [aria-pressed=true] svg') : null;
    clearSelection();
    view = step.view;
    draw();
    board.zoomBack();
    if (event.type === 'end') {
      stage.finale(TEAMS.map((e) => next.result!.forests[e].trees), next.board.map((a) => a.card.id));
    } else if (event.type !== 'weather') {
      board.bringIntoView(view.board.filter((a) => treesIn(event).includes(a.card.id)));
      const start = from ?? squareOf(`.players li:nth-child(${event.player + 1})`);
      await stage.play(event, before, view.board, start, !mine, view.weather?.card);
      if (session !== showing) return;
    } else if (event.changed.length > 0) {
      await stage.arrive(event.weather, event.changed);
      if (session !== showing) return;
    }
  }
}

const treesIn = (e: GameEvent): string[] => {
  switch (e.type) {
    case 'planted': return [e.card];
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
  enter(startLocal(names, { weather: !!settings.weather }));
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
    // In a drought you pick two: first the tree, then its neighbour.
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
  stage.clear();
  const after = proposal ? boardAfter(v, proposal) : v.board;
  app.querySelector('header')!.innerHTML = header(v, after);
  app.querySelector('.notice')!.textContent = lastMoveEvents(v.events).map((e) => narrate(e, v)).filter(Boolean).join(' ');
  app.querySelector('.hand')!.innerHTML = panel(v);
  // Until it is confirmed, a move is only marked: the trees stay as they are.
  drawBoard(v, proposal?.type === 'tree' ? after : v.board, proposal ? planMarks(proposal, v.board, after) : '');
}

/** Each move uses one card. */
const movesLeft = (v: PlayerView) => v.players.reduce((n, j) => n + j.cards, v.cardsInDeck + (v.duel?.row.length ?? 0));
/** Turns left, counting this one. */
const turnsToGo = (v: PlayerView) =>
  v.duel ? 1 + Math.ceil((movesLeft(v) - v.duel.playsLeft) / CONFIG.duel.plays) : movesLeft(v);

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** What a player still has to play. */
const remaining = (v: PlayerView, i: number) => v.duel
  ? `${count(v.players[i]!.cards, 'árbol', 'árboles')} y ${count(v.duel.actionsLeft[i]!, 'acción', 'acciones')}`
  : count(v.players[i]!.cards, 'carta', 'cartas');

/** Whoever is marked as playing: while a move is being shown, the player who made it. */
function activePlayer(v: PlayerView): number {
  const [move] = lastMoveEvents(v.events);
  return busy && move && 'player' in move ? move.player : v.turn;
}

function header(v: PlayerView, trees: Tree[]): string {
  const { forests } = computeResult(trees);
  const active = activePlayer(v);
  return `<ul class="players">${v.players.map((j, i) =>
    `<li${i === active && v.phase !== 'end' ? ' class="active" aria-current="true"' : ''}><b>${html(j.name)}</b><span>${remaining(v, i)}</span><span class="side ${j.team}">${TEAM_NAME[j.team]}</span></li>`).join('')}</ul>
    <div class="score">
      <p class="native"><span>Nativas</span><b>${forests.native.points}</b></p>
      <p class="exotic"><b>${forests.exotic.points}</b><span>Exóticas</span></p>
      <p class="deck">${svg(cardBack)}<span>${v.cardsInDeck}<span class="sr-only"> cartas en el mazo</span></span></p>
      <button class="help" type="button" aria-label="Reglas y opciones">?</button>
    </div>${v.weather ? weatherBar(v, v.weather) : ''}`;
}

function weatherBar(v: PlayerView, { card: c, turnsLeft }: NonNullable<PlayerView['weather']>): string {
  const [name, effect] = c ? WEATHER[c] : ['Sin clima', 'Por ahora no cambia nada.'];
  const turns = turnsLeft === 1 ? 'Cambia después de este turno' : `Cambia en ${turnsLeft} turnos`;
  const when = v.phase === 'end' ? '' : turnsToGo(v) <= turnsLeft ? 'Queda hasta el final.' : `${turns}.`;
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
    case 'fire': return `${who} quemó un ${tree(e.tree)}${e.other ? ` y el fuego pasó a un ${tree(e.other)}` : ''}.`;
    case 'discarded': return `${who} no podía jugar y descartó una carta.`;
    case 'weather': return `Cambió el clima: ${WEATHER[e.weather][0].toLowerCase()}.`;
    case 'end': return '';
  }
}

function panel(v: PlayerView): string {
  if (v.phase === 'end') {
    const { winner, forests } = v.result!;
    const team = (e: Team) => v.players.filter((j) => j.team === e).map((j) => html(j.name)).join(' y ');
    const [a, b] = TEAMS.map((e) => forests[e].points).sort((x, y) => y - x);
    const byTrees = winner !== 'tie' && a === b;
    return `<h2>${winner === 'tie' ? 'Empate' : `Ganaron las ${TEAM_NAME[winner]}`}, ${a} a ${b}</h2>
      <p>${byTrees ? 'Empataron en puntos y ganó el monte con más árboles. ' : ''}Nativas: ${team('native')}. Exóticas: ${team('exotic')}.</p>
      <div class="buttons"><button class="primary" data-action="again">Jugar otra vez</button><button class="soft" data-action="home">Cambiar jugadores</button></div>`;
  }
  if (busy && (covered || passing)) {
    return `<h2>Jugó ${html(v.players[activePlayer(v)]!.name)}</h2><p>Tocá la mesa para adelantar.</p>`;
  }
  const name = html(v.players[v.me]!.name);
  if (covered) {
    return `<h2>Le toca a ${name}</h2><p>Pasale el teléfono. Nadie más tiene que mirar.</p>
      <div class="buttons"><button class="primary" data-action="reveal">Ver mis cartas</button></div>`;
  }
  return `<div class="turn"><h2>${name}</h2><p class="team ${v.myTeam}">Sos de las ${TEAM_NAME[v.myTeam]}</p></div>
    ${v.duel ? duelCards(v, v.duel) : `<div class="cards" style="--n:${Math.max(4, v.myHand.length)}">${hand(v.myHand, v)}</div>`}
    <div class="action">${proposal
      ? `<button class="primary" data-action="confirm">${proposal.type === 'fire' && proposal.other ? 'Quemar los dos' : MOVE_LABEL[proposal.type]}</button>`
      : `<p>${busy ? 'Tocá la mesa para adelantar.' : hint(v)}</p>`}</div>`;
}

const hand = (cards: Card[], v: PlayerView) => cards.map((c) => handCard(c, c.id === card, v.weather?.card)).join('');

/** With 2 players: the actions on the table, for both, and the trees of whoever is in turn. */
function duelCards(v: PlayerView, { row, actionsLeft }: NonNullable<PlayerView['duel']>): string {
  const left = actionsLeft[v.me]!;
  const note = left === 0 ? 'Ya usaste todas tus acciones.' : `Acciones para los dos. ${left === 1 ? 'Te queda 1.' : `Te quedan ${left}.`}`;
  return `<div class="cards row${left === 0 ? ' spent' : ''}">${hand(row, v)}<p>${note}</p></div>
    <div class="cards trees" style="--n:${CONFIG.values.length}">${hand(v.myHand, v)}</div>`;
}

/** How many cards are left to play in this turn, said before choosing one. */
function playsLeft(v: PlayerView): string {
  if (!v.duel) return 'Elegí una carta para jugar.';
  if (v.duel.playsLeft > 1) return 'Jugás dos cartas. Elegí la primera.';
  const [last] = lastMoveEvents(v.events);
  return last && 'player' in last && last.player === v.turn ? 'Ahora elegí la segunda.' : 'En este turno jugás una sola carta. Elegila.';
}

const MOVE_LABEL: Record<Move['type'], string> = {
  tree: 'Plantar acá', water: 'Regar este árbol', pest: 'Echarle la plaga', transplant: 'Cambiarlos de lugar',
  discard: 'Descartar: no se puede jugar nada', fire: 'Quemar este árbol',
};

function hint(v: PlayerView): string {
  const c = cardsToPlay(v).find((m) => m.id === card);
  switch (c?.type) {
    case undefined: return playsLeft(v);
    case 'tree': return 'Tocá un lugar libre en la mesa.';
    case 'water': return v.weather?.card === 'drought' ? 'Con sequía el riego no suma. Podés jugarlo igual o elegir otra carta.' : 'Tocá el árbol que querés regar.';
    case 'pest': return 'Tocá el árbol que querés debilitar.';
    case 'fire':
      if (v.weather?.card !== 'drought') return 'Tocá el árbol que querés quemar.';
      return marked.length ? 'Ahora tocá el vecino que también se quema.' : 'Con sequía se queman dos. Tocá el primero.';
    case 'transplant':
      if (v.weather?.card === 'mud') return 'Con barro no se puede trasplantar. Elegí otra carta.';
      if (v.board.length < 2) return 'Todavía no hay dos árboles para cambiar. Elegí otra carta.';
      return marked.length ? 'Ahora tocá uno de sus vecinos.' : 'Tocá el primer árbol que querés mover.';
  }
}

/** What the chosen move will do, marked on its trees. A tree about to be planted needs no mark: it is drawn faintly. */
function planMarks(move: Move, before: Tree[], after: Tree[]): string {
  const find = (trees: Tree[], id: string) => trees.find((a) => a.card.id === id)!;
  switch (move.type) {
    case 'water':
    case 'pest': {
      const [a, b] = [find(before, move.tree), find(after, move.tree)];
      const change = move.type === 'water'
        ? `+${b.waterings - a.waterings}`
        : `−${b.pests - a.pests}`;
      return planMark(move.type, a, a, change);
    }
    case 'fire': return [move.tree, move.other].map((id) => id ? planMark('fire', find(before, id)) : '').join('');
    case 'transplant': return planMark('transplant', find(before, move.a), find(before, move.b));
    default: return '';
  }
}

function drawBoard(v: PlayerView, trees: Tree[], marks: string) {
  const active = !busy && !covered && v.phase !== 'end';
  const type = cardsToPlay(v).find((c) => c.id === card)?.type;
  const eligible = new Set<string>();
  const spreads = v.weather?.card === 'drought' && type === 'fire';
  if (active && spreads && marked.length === 1) {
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

  // A frame goes a little over the neighbours, so the trees that have one are drawn last.
  const height = (a: Tree) => (chosen.has(a.card.id) ? 2 : eligible.has(a.card.id) ? 1 : 0);
  const cards = trees.toSorted((a, b) => height(a) - height(b)).map((a) => {
    const id = a.card.id;
    return boardTree(a, { eligible: eligible.has(id), chosen: chosen.has(id), planned: proposal?.type === 'tree' && proposal.card === id, faded: !!best && !best.has(id) });
  }).join('');

  const spots = active && type === 'tree'
    ? freeSpots(v.board).filter((l) => !trees.some((a) => a.x === l.x && a.y === l.y)).map(boardSpot).join('')
    : '';

  // The margin is always there, so the board does not jump when a card is selected.
  const xs = v.board.length ? v.board.map((a) => a.x) : [0];
  const ys = v.board.length ? v.board.map((a) => a.y) : [0];
  board.draw(spots + cards + marks, {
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
      <label class="option"${settings.count === 2 ? ' hidden' : ''}><input type="checkbox" id="hide-hands"${settings.hideHands ? ' checked' : ''}><span>Tapar las cartas entre turnos, para pasarse el teléfono</span></label>
      <label class="option"><input type="checkbox" id="weather"${settings.weather ? ' checked' : ''}><span>Mazo de clima, a prueba: cada pocos turnos cambia el clima, que altera las cartas</span></label>
      <div class="buttons"><button class="primary">Empezar</button><button class="soft help" type="button">Cómo se juega</button></div>
    </form></main>`;
}

app.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.name === 'count') {
    settings.count = t.value === '2' ? 2 : 4;
    app.querySelectorAll<HTMLInputElement>('.names input').forEach((n, i) => { n.hidden = i >= settings.count; });
    app.querySelector<HTMLInputElement>('#hide-hands')!.closest('label')!.hidden = settings.count === 2;
  } else if (t.id === 'hide-hands') {
    settings.hideHands = t.checked;
  } else if (t.id === 'weather') {
    settings.weather = t.checked;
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
/** Milliseconds after tapping any button in which the next hand stays hidden. */
const REVEAL_WAIT = 600;
let lastTap = -REVEAL_WAIT;
app.addEventListener('click', (e) => {
  const b = (e.target as Element).closest('button');
  if (!b) return;
  // "Ver mis cartas" can come up right under the button just tapped: a double tap must not show the next player's hand.
  // A tap ignored here does not start the wait again.
  if (b.dataset.action === 'reveal' && e.timeStamp - lastTap < REVEAL_WAIT) return;
  lastTap = e.timeStamp;
  if (b.dataset.card) selectCard(b.dataset.card);
  else if (b.classList.contains('recenter')) {
    stage.skip();
    board.recenter();
  }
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
