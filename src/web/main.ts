import '@fontsource/baloo-2/latin-800.css';
import '@fontsource/archivo/latin-400.css';
import '@fontsource/archivo/latin-600.css';
import '@fontsource/chango/latin-400.css';
import '@fontsource/fredoka/latin-600.css';
import '@fontsource/protest-strike/latin-400.css';
import './style.css';
import './looks.css';
import {
  CONFIG, InvalidMove, TEAMS, computeResult, legalMoves, boardAfter, freeSpots, areNeighbours, lastMoveEvents, actionPoints,
} from '../rules/index.ts';
import type { Card, Tree, Weather, Team, GameEvent, Move, PlayerView } from '../rules/index.ts';
import { forgetLocal, resumeLocal, startLocal } from '../session/local.ts';
import type { Session } from '../session/session.ts';
import { slot } from '../session/storage.ts';
import { forestOutline, lastTouched, cardArt, boardSpot, boardTree, definitions, handCard, planMark, weatherArt, cardBack, svg } from './cards.ts';
import { createBoard } from './board.ts';
import type { Rect } from './board.ts';
import { LOOKS, cover, scene } from './looks.ts';
import type { Look } from './looks.ts';
import { createStage } from './stage.ts';
import { sinceLastTurn, stepsBetween } from './steps.ts';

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
type Settings = { taught?: boolean; count: 2 | 4; names: string[]; hideHands: boolean };
const settingsSlot = slot<Settings>('settings');
const settings = ((): Settings => {
  const s = settingsSlot.load();
  return s?.names?.length === 4 ? s : { count: 4, names: ['', '', '', ''], hideHands: true };
})();

// ---------- Looks being compared ----------
const lookInUrl = () => LOOKS.find((l) => `#${l}` === location.hash) ?? LOOKS[0];
let look: Look = lookInUrl();
function wear(next: Look) {
  look = next;
  document.documentElement.dataset.look = look;
  document.querySelectorAll<HTMLAnchorElement>('#looks a').forEach((a) => {
    a.toggleAttribute('aria-current', a.hash === `#${look}`);
  });
}
addEventListener('hashchange', () => {
  wear(lookInUrl());
  app.replaceChildren();
  draw();
  board.recenter(false);
});
document.querySelector('#looks')!.addEventListener('click', (e) => {
  const a = (e.target as Element).closest('a');
  if (!a) return;
  e.preventDefault();
  location.hash = a.hash;
});

/** Redraws what is under the board only when it changes, so that its movement goes on. */
function drawScene(v: PlayerView) {
  const game = app.querySelector<HTMLElement>('.game')!;
  const winner = v.phase === 'end' && v.result ? v.result.winner : null;
  const weather = v.weather?.card ?? null;
  const key = [look, weather, winner].join();
  const old = game.querySelector<HTMLElement>('.scene')!;
  game.dataset.weather = weather ?? 'none';
  game.dataset.team = winner && winner !== 'tie' ? winner : v.players[activePlayer(v)]!.team;
  game.classList.toggle('ended', !!winner);
  game.classList.toggle('covered', covered && !busy && !winner);
  if (old.dataset.key === key) return;
  const fresh = document.createElement('div');
  fresh.className = 'scene';
  fresh.dataset.key = key;
  fresh.innerHTML = scene(look, weather, winner);
  old.replaceWith(fresh);
}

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
  if (passing) covered = settings.hideHands;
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
  enter(startLocal(names));
  board.recenter(false);
  // The first time, the basics come before the first hand.
  if (!settings.taught) {
    settings.taught = true;
    settingsSlot.save(settings);
    askToQuit(false);
    rulesDialog.showModal();
  }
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
    app.innerHTML = `<main class="game"><div class="scene"></div><header></header><section class="field"><p class="notice" role="status"></p>
      <button class="recenter" type="button">Centrar</button></section><section class="hand"></section></main>`;
    app.querySelector('.field')!.prepend(board.svg, stage.field);
  }
  stage.clear();
  drawScene(v);
  board.setTopMargin(settings.hideHands ? 24 : 58);
  const after = proposal ? boardAfter(v, proposal) : v.board;
  app.querySelector('header')!.innerHTML = header(v);
  app.querySelector('.notice')!.textContent = (settings.hideHands && !busy ? [] : news(v)).map((e) => narrate(e, v)).filter(Boolean).join(' ');
  app.querySelector('.hand')!.innerHTML = panel(v);
  // Until it is confirmed, a move is only marked: the trees stay as they are.
  drawBoard(v, proposal?.type === 'tree' ? after : v.board, proposal ? planMarks(proposal, v.board, after) : '');
}

/** Each move uses one card. */
const movesLeft = (v: PlayerView) => v.players.reduce((n, j) => n + j.cards, v.cardsInDeck);
/** Turns left, counting this one. */
const turnsToGo = (v: PlayerView) =>
  v.playsLeft === null ? movesLeft(v) : 1 + Math.ceil((movesLeft(v) - v.playsLeft) / CONFIG.duel.plays);

/** Whoever is marked as playing: while a move is being shown, the player who made it. */
function activePlayer(v: PlayerView): number {
  const [move] = lastMoveEvents(v.events);
  return busy && move && 'player' in move ? move.player : v.turn;
}

/** How far the front between the two teams has moved, from -1 to 1. */
const share = (a: number, b: number) => (a + b ? (a - b) / (a + b) : 0).toFixed(2);

function header(v: PlayerView): string {
  const now = computeResult(v.board).forests;
  const active = activePlayer(v);
  const side = (team: Team) => {
    const names = v.players.map((j, i) => j.team === team
      ? `<li${i === active && v.phase !== 'end' ? ' class="active" aria-current="true"' : ''}>${html(j.name)}</li>` : '').join('');
    return `<div class="side ${team}"><div><p>${TEAM_NAME[team]}</p><ul>${names}</ul></div><b>${now[team].points}</b></div>`;
  };
  return `<div class="score" style="--share:${share(now.native.points, now.exotic.points)}">${side('native')}${side('exotic')}<button class="help" type="button" aria-label="Reglas y opciones">?</button></div>
    ${v.weather ? weatherBar(v, v.weather) : ''}`;
}

function weatherBar(v: PlayerView, { card: c, turnsLeft }: NonNullable<PlayerView['weather']>): string {
  const [name, effect] = c ? WEATHER[c] : ['Sin clima', 'Por ahora no cambia nada.'];
  const last = turnsToGo(v) <= turnsLeft;
  const when = v.phase === 'end' ? '' : last ? 'Hasta el final' : turnsLeft === 1 ? 'Cambia en 1 turno' : `Cambia en ${turnsLeft} turnos`;
  return `<div class="weather">${svg(c ? weatherArt(c) : cardBack)}<p><b>${name}<span class="sr-only">.</span></b> ${effect}</p><span>${when}</span></div>`;
}

const EVENT_ART: Partial<Record<GameEvent['type'], string>> = { water: 'water', pest: 'pest', fire: 'fire', transplant: 'transplant' };
function recap(v: PlayerView): string {
  const items = sinceLastTurn(v).map((e) => {
    const tree = e.type === 'planted' ? v.board.find((a) => a.card.id === e.card)!.card : null;
    const kind = EVENT_ART[e.type] as 'water' | undefined;
    const art = e.type === 'weather' ? weatherArt(e.weather) : tree ? cardArt(tree) : kind ? cardArt({ id: '', type: kind }) : cardBack;
    return `<li>${svg(art)}<span>${html(narrate(e, v))}</span></li>`;
  });
  return items.length ? `<ul class="recap">${items.join('')}</ul>` : '';
}

/** The last move, with the one before it if they were the two cards of the same turn: the other player has to know both. */
function news(v: PlayerView): GameEvent[] {
  const last = lastMoveEvents(v.events);
  const [move] = last;
  const previous = v.events.at(-last.length - 1);
  const sameTurn = v.playsLeft !== null && move && previous && 'player' in move && 'player' in previous && move.player === previous.player;
  return sameTurn ? [previous, ...last] : last;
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
    return `<h2 class="won">${winner === 'tie' ? 'Empate' : `Ganaron las ${TEAM_NAME[winner]}`}, <b>${a} a ${b}</b></h2>
      <p>${byTrees ? 'Empataron en puntos y ganó el monte con más árboles. ' : ''}Nativas: ${team('native')}. Exóticas: ${team('exotic')}.</p>
      <div class="buttons"><button class="primary" data-action="again">Jugar otra vez</button><button class="soft" data-action="home">Cambiar jugadores</button></div>`;
  }
  if (busy && (covered || passing)) {
    return `<h2>Jugó ${html(v.players[activePlayer(v)]!.name)}</h2><p>Tocá la mesa para adelantar.</p>`;
  }
  const name = html(v.players[v.me]!.name);
  if (covered) {
    return `<h2>Pasale el teléfono a <b>${name}</b></h2>${recap(v) || '<p>Nadie más tiene que mirar.</p>'}
      <div class="buttons"><button class="primary" data-action="reveal">Soy ${name}, ver mis cartas</button></div>`;
  }
  return `<div class="turn"><h2>${name}</h2><p class="team ${v.myTeam}">${TEAM_NAME[v.myTeam]}</p><p class="left">${turnsToGo(v) === 1 ? 'Último turno' : `Faltan ${turnsToGo(v)} turnos`}</p></div>
    <div class="cards" style="--n:${v.myHand.length > 4 ? 5 : 4}">${inOrder(v).map((c) => handCard(c, c.id === card, v.weather?.card)).join('')}</div>
    <div class="action">${proposal
      ? `<button class="primary" data-action="confirm">${proposal.type === 'fire' && proposal.other ? 'Quemar los dos' : MOVE_LABEL[proposal.type]}<small>${outcome(v, proposal)}</small></button>`
      : `<p>${busy ? 'Tocá la mesa para adelantar.' : hint(v)}</p>`}</div>`;
}

/** What the chosen move does to the score. */
function outcome(v: PlayerView, move: Move): string {
  const [now, then] = [computeResult(v.board).forests, computeResult(boardAfter(v, move)).forests];
  const changes = TEAMS.filter((t) => now[t].points !== then[t].points)
    .map((t) => `${TEAM_NAME[t]} ${now[t].points} → ${then[t].points}`);
  return changes.join(', ') || 'El puntaje no cambia';
}

/** Trees go first, from the weakest to the strongest, and then the actions. */
function inOrder(v: PlayerView): Card[] {
  const place = (c: Card) => (c.type === 'tree' ? c.value : 10 + ['water', 'pest', 'transplant', 'fire'].indexOf(c.type));
  return v.myHand.toSorted((a, b) => place(a) - place(b));
}

/** What to do before choosing a card: with 2 players it says how many are left in this turn. */
function askForCard(v: PlayerView): string {
  if (v.playsLeft === null) return 'Elegí una carta para jugar.';
  if (v.playsLeft > 1) return 'Jugás dos cartas. Elegí la primera.';
  const [last] = lastMoveEvents(v.events);
  return last && 'player' in last && last.player === v.turn ? 'Ahora elegí la segunda.' : 'En este turno jugás una sola carta.';
}

const MOVE_LABEL: Record<Move['type'], string> = {
  tree: 'Plantar acá', water: 'Regar este árbol', pest: 'Echarle la plaga', transplant: 'Cambiarlos de lugar',
  discard: 'Descartar: no se puede jugar nada', fire: 'Quemar este árbol',
};

function hint(v: PlayerView): string {
  const c = v.myHand.find((m) => m.id === card);
  switch (c?.type) {
    case undefined: return askForCard(v);
    case 'tree': return '<b>Plantar.</b> Si toca a otros de tu equipo, suman juntos. Tocá un lugar libre.';
    case 'water': return v.weather?.card === 'drought' ? 'Con sequía el riego no suma. Podés jugarlo igual o elegir otra carta.' : `<b>Riego.</b> Un árbol gana ${actionPoints('water', v.weather?.card)}. Tocá cuál.`;
    case 'pest': return `<b>Plaga.</b> Un árbol pierde ${actionPoints('pest', v.weather?.card)}. Tocá cuál.`;
    case 'fire':
      if (v.weather?.card !== 'drought') return '<b>Incendio.</b> El árbol vale 0 y corta el monte. Tocá cuál.';
      return marked.length ? 'Ahora tocá el vecino que también se quema.' : 'Con sequía se queman dos. Tocá el primero.';
    case 'transplant':
      if (v.weather?.card === 'mud') return 'Con barro no se puede trasplantar. Elegí otra carta.';
      if (v.board.length < 2) return 'Todavía no hay dos árboles para cambiar. Elegí otra carta.';
      return marked.length ? 'Ahora tocá uno de sus vecinos.' : '<b>Trasplante.</b> Dos vecinos cambian de lugar. Tocá el primero.';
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
  const type = v.myHand.find((c) => c.id === card)?.type;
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
  // With a move chosen the button has the points, and the mark of the move needs the room.
  const { forests } = computeResult(v.board);
  const outlines = TEAMS.map((t) =>
    forestOutline(t, v.board.filter((a) => forests[t].trees.includes(a.card.id)), proposal ? null : forests[t].points, v.board)).join('');
  const touched = covered && !busy ? sinceLastTurn(v).flatMap(treesIn) : [];
  const halos = trees.filter((a) => touched.includes(a.card.id)).map(lastTouched).join('');
  const shadows = trees.map((a) => `<rect class="shadow" x="${a.x * 100}" y="${a.y * 100}" width="100" height="100"/>`).join('');
  board.draw(shadows + spots + cards + (covered && !busy ? halos : outlines) + marks, {
    x0: Math.min(...xs) - 1, x1: Math.max(...xs) + 1, y0: Math.min(...ys) - 1, y1: Math.max(...ys) + 1,
  });
}

// ---------- How to play ----------
function teach() {
  const tree = (team: Team, value: number, x: number, y: number, more: Partial<Tree> = {}): Tree =>
    ({ card: { id: `${team}-${x}-${y}`, type: 'tree', team, value }, x, y, waterings: 0, pests: 0, burnt: false, ...more });
  const table = (trees: Tree[], extra = '') => {
    const { forests } = computeResult(trees);
    const lines = TEAMS.map((t) => forestOutline(t, trees.filter((a) => forests[t].trees.includes(a.card.id)), forests[t].points, trees)).join('');
    return `<div class="table"><svg viewBox="-15 -45 330 260" aria-hidden="true">${extra}${trees.map((a) => boardTree(a)).join('')}${lines}</svg></div>`;
  };
  const own = [tree('native', 3, 0, 0), tree('native', 2, 0, 1), tree('exotic', 4, 1, 0), tree('native', 1, 2, 1)];
  const actions = (['water', 'pest', 'transplant', 'fire'] as const).map((type) => svg(cardArt({ id: '', type }))).join('');
  document.querySelector('#lesson')!.innerHTML = [
    [table(own), '<b>Armá el monte más fuerte.</b> Los árboles de tu equipo que se tocan de costado suman juntos. Solo cuenta el mejor monte de cada equipo, el que está marcado.'],
    [table(own.slice(0, 3), (boardSpot({ x: 1, y: 1 }) + boardSpot({ x: 2, y: 0 })).replace(/ data-target="[^"]*" role="button" tabindex="0"/g, '')), '<b>Plantá al lado de otro árbol.</b> Elegí una carta, tocá un lugar libre y confirmá.'],
    [`<div class="four">${actions}</div>`, '<b>O jugá una acción.</b> Regá los tuyos, o debilitá, mové y quemá los del otro equipo.'],
  ].map(([art, text]) => `<li>${art}<p>${text}</p></li>`).join('');
}
teach();

// ---------- Home screen ----------
function drawHome() {
  app.innerHTML = `<main class="home">
    <div class="cover">${cover(look)}</div>
    <form>
      <p>Nativas contra exóticas. Gana el equipo que forme el monte más fuerte.</p>
      <fieldset class="count"><legend>¿Cuántos juegan?</legend>${[2, 4].map((n) =>
        `<label><input type="radio" name="count" id="count-${n}" value="${n}"${n === settings.count ? ' checked' : ''}><span>${n}</span></label>`).join('')}</fieldset>
      <fieldset class="names"><legend>Nombres, en orden de mesa</legend>${settings.names.map((n, i) =>
        `<input id="name-${i}" maxlength="12" autocomplete="off" aria-label="Jugador ${i + 1}" placeholder="Jugador ${i + 1}" value="${html(n)}"${i >= settings.count ? ' hidden' : ''}>`).join('')}<p id="pairs"${settings.count === 4 ? '' : ' hidden'}>Cada renglón es un equipo.</p></fieldset>
      <label class="option"><input type="checkbox" id="hide-hands"${settings.hideHands ? ' checked' : ''}><span>Tapar las cartas entre turnos, para pasarse el teléfono</span></label>
      <div class="buttons"><button class="primary">Empezar</button><button class="soft help" type="button">Cómo se juega</button></div>
    </form></main>`;
}

app.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.name === 'count') {
    settings.count = t.value === '2' ? 2 : 4;
    app.querySelectorAll<HTMLInputElement>('.names input').forEach((n, i) => { n.hidden = i >= settings.count; });
    app.querySelector<HTMLElement>('#pairs')!.hidden = settings.count !== 4;
  } else if (t.id === 'hide-hands') {
    settings.hideHands = t.checked;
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

wear(look);
enter(resumeLocal());
