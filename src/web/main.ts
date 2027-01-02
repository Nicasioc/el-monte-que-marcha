import '@fontsource/baloo-2/latin-800.css';
import '@fontsource/archivo/latin-400.css';
import '@fontsource/archivo/latin-600.css';
import '@fontsource/chango/latin-400.css';
import './style.css';
import {
  CONFIG, InvalidMove, TEAMS, computeResult, legalMoves, boardAfter, freeSpots, areNeighbours, lastMoveEvents, actionPoints,
} from '../rules/index.ts';
import type { Card, Tree, Weather, Team, GameEvent, Move, PlayerView } from '../rules/index.ts';
import { forgetLocal, resumeLocal, startLocal, startSolo } from '../session/local.ts';
import { SERVER, onlineGame, playOnline, rememberOnline } from '../session/online.ts';
import { isSecret, newSecret } from '../session/protocol.ts';
import type { Session } from '../session/session.ts';
import { slot } from '../session/storage.ts';
import { outlines, cardArt, boardSpot, boardTree, definitions, handCard, planMark, treeShadow, weatherArt, cardBack, svg } from './cards.ts';
import { createBoard } from './board.ts';
import type { Rect } from './board.ts';
import { cover, scene } from './scene.ts';
import { createStage } from './stage.ts';
import { createSound, type Sound } from './sound.ts';
import { sinceLastTurn, stepsBetween } from './steps.ts';

const app = document.querySelector<HTMLDivElement>('#app')!;
const rulesDialog = document.querySelector<HTMLDialogElement>('#rules')!;
const creditsDialog = document.querySelector<HTMLDialogElement>('#credits')!;
const menuDialog = document.querySelector<HTMLDialogElement>('#menu')!;
const quitDialog = document.querySelector<HTMLDialogElement>('#quit')!;
const onlineDialog = document.querySelector<HTMLDialogElement>('#online')!;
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
type Mode = 'bots' | 'phone' | 'online';
/** `solo` is how earlier versions saved whether the rivals were bots. */
type Settings = { muted?: boolean; noMusic?: boolean; taught?: boolean; solo?: boolean; mode?: Mode; count: 2 | 4; names: string[]; hideHands: boolean };
const settingsSlot = slot<Settings>('settings');
const settings = ((): Settings => {
  const s = settingsSlot.load();
  return s?.names?.length === 4 ? s : { mode: 'bots', count: 4, names: ['', '', '', ''], hideHands: true };
})();
settings.mode ??= settings.solo ? 'bots' : 'phone';
if (settings.mode === 'online' && !SERVER) settings.mode = 'bots';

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
/** The connection of an online game, while there is one. */
let online: { close(): void } | null = null;
/** The server cannot be reached. */
let offline = false;
/** A confirmed move is on its way to the session. */
let confirming = false;
/** The next change is the move confirmed here, so its card leaves from the hand. */
let expectingMine = false;

/** Milliseconds to read what someone else did before the next thing happens. */
const BOT_PAUSE = 1000;
/** Only when the phone goes around is there a hand to hide. */
const hidesHands = () => !!session?.shared && settings.hideHands;
/** Someone else is playing. */
const waiting = (v: PlayerView) => v.phase === 'play' && v.turn !== v.me;

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const sound = createSound(!settings.muted, !settings.noMusic);
const board = createBoard(tap, skip);
const stage = createStage(board);

/** Jumps to the end of what is being shown. */
function skip() {
  sound.stop();
  stage.skip();
}

/** There is music on the home screen and during a game: not while waiting for others to come in, nor once a game ends. */
function fitMusic() {
  sound.musicHere = view ? view.phase === 'play' : !onlineDialog.open;
}

/** Moves the screen to a game, or to the home screen without one. */
function enter(next: Session | null) {
  stopListening();
  session = next;
  view = next?.view() ?? null;
  stopListening = next?.onChange(update) ?? (() => {});
  covered = hidesHands();
  queue = [];
  sound.stop();
  fitMusic();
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
  // On a shared phone nobody waits: the turn comes with the phone.
  const waited = () => !!view && !session?.shared && waiting(view);
  let called = false;
  busy = true;
  for (let change; (change = queue.shift());) {
    // Bots do not wait for whoever is in the menu or reading the rules, but what they did does.
    for (let open; (open = document.querySelector('dialog[open]'));) {
      await new Promise((resolve) => open!.addEventListener('close', resolve, { once: true }));
    }
    if (session !== showing) return;
    const before = waited();
    await show(change.next, change.mine);
    if (session !== showing) return;
    called = before && !waited() && change.next.phase === 'play';
  }
  busy = false;
  if (called) sound.play('turn');
  // At the end, drawing again would cut the last animation short.
  if (view?.phase !== 'end') draw();
}

/** Shows a change one step at a time: the move first and then what it caused. */
async function show(next: PlayerView, mine: boolean) {
  const showing = session;
  const steps = view && stepsBetween(view, next);
  // Someone else is looking now: the phone changes hands.
  passing = next.me !== view?.me;
  if (passing) covered = hidesHands();
  if (!steps) {
    sound.stop();
    clearSelection();
    view = next;
    fitMusic();
    draw();
    return;
  }
  for (const step of steps) {
    const { event } = step;
    if (event.type === 'weather') {
      const [name, effect] = WEATHER[event.weather];
      const place = squareOf('.weather svg');
      drawScene(step.view);
      sound.play(event.weather, 300);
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
      const { winner } = next.result!;
      fitMusic();
      sound.play(session?.shared || winner === 'tie' || winner === next.myTeam ? 'win' : 'lose', 300);
      stage.finale(TEAMS.map((e) => next.result!.forests[e].trees), next.board.map((a) => a.card.id));
    } else if (event.type !== 'weather') {
      board.bringIntoView(view.board.filter((a) => treesIn(event).includes(a.card.id)));
      const start = from ?? squareOf(`.players li:nth-child(${event.player + 1})`);
      const heard = MOVE_SOUND[event.type];
      if (heard) sound.play(heard, stage.lands(event.type, !mine));
      await stage.play(event, before, view.board, start, !mine, view.weather?.card);
      if (session !== showing) return;
      if (!mine && !session?.shared) await stage.pause(BOT_PAUSE);
      if (session !== showing) return;
    } else if (event.changed.length > 0) {
      await stage.arrive(event.weather, event.changed.map((a) => a.card.id), before, view.board);
      if (session !== showing) return;
    }
  }
}

/** A discard is not heard: nothing happens on the board. */
const MOVE_SOUND: Partial<Record<GameEvent['type'], Sound>> =
  { planted: 'plant', water: 'water', pest: 'pest', fire: 'fire', transplant: 'transplant' };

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
  if (session?.again) {
    session.again();
    return;
  }
  if (settings.mode === 'online') {
    join(newSecret(), onlineGame().name, settings.count);
    return;
  }
  const names = settings.names.slice(0, settings.count).map((n, i) => n.trim() || `Jugador ${i + 1}`);
  enter(settings.mode === 'bots' ? startSolo(settings.count) : startLocal(names));
  welcome();
}

function welcome() {
  board.recenter(false);
  // The first time, the basics come before the first hand.
  if (!settings.taught) {
    settings.taught = true;
    settingsSlot.save(settings);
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
  if (busy || confirming || !view || waiting(view)) return;
  const another = card !== id;
  sound.touch(another ? 'pick' : 'unpick');
  clearSelection();
  if (another) {
    card = id;
    const possible = legalMoves(view).filter((j) => 'card' in j && j.card === id);
    // Only one option, such as discarding or planting the first tree: it is ready to confirm.
    if (possible.length === 1) proposal = possible[0]!;
  }
  draw();
}

/** A tap on a free spot (`x,y`) or on a tree (its id). It is only heard if it changes the move. */
function tap(target: string) {
  const before = JSON.stringify([proposal, marked]);
  mark(target);
  if (JSON.stringify([proposal, marked]) !== before) sound.touch('mark');
}

function mark(target: string) {
  if (!view || busy || confirming || covered || view.phase === 'end') return;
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
    app.querySelector('.field')!.prepend(board.floor, board.svg, stage.field);
    board.floor.replaceChildren();
  }
  stage.clear();
  drawScene(v);
  board.setTopMargin(hidesHands() ? 0 : session?.shared ? 58 : 82);
  const after = proposal ? boardAfter(v, proposal) : v.board;
  app.querySelector('header')!.innerHTML = header(v);
  app.querySelector('.notice')!.textContent = (hidesHands() && !busy ? [] : news(v)).map((e) => narrate(e, v)).filter(Boolean).join(session?.shared ? ' ' : '\n');
  app.querySelector('.hand')!.innerHTML = panel(v);
  // Until it is confirmed, a move is only marked: the trees stay as they are.
  drawBoard(v, proposal?.type === 'tree' ? after : v.board, proposal ? planMarks(proposal, v.board, after) : '');
}

/** Dresses the screen for the weather. A new one spreads from the middle of the board over the one before. */
function drawScene(v: PlayerView) {
  const game = app.querySelector<HTMLElement>('.game')!;
  const ended = v.phase === 'end' && !!v.result;
  const winner = ended && v.result!.winner !== 'tie' ? v.result!.winner as Team : null;
  const weather = v.weather?.card ?? null;
  game.dataset.weather = weather ?? 'none';
  // The trees around the clearing are from the team that plays, and at the end from the one that won.
  game.dataset.team = winner ?? v.players[activePlayer(v)]!.team;
  game.classList.toggle('covered', covered && !busy && !ended);
  const key = `${weather} ${winner}`;
  const last = board.floor.lastElementChild as HTMLElement | null;
  // Drawing it again would cut its movement short.
  if (last?.dataset.key === key) return;
  const fresh = document.createElement('div');
  fresh.className = 'scene';
  fresh.dataset.key = key;
  fresh.innerHTML = scene(weather, winner);
  board.floor.append(fresh);
  const old = [...board.floor.children].slice(0, -1);
  if (!last || reduced.matches) old.forEach((o) => o.remove());
  else {
    fresh.classList.add('spreading');
    fresh.addEventListener('animationend', (e) => { if (e.target === fresh) old.forEach((o) => o.remove()); });
  }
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

function header(v: PlayerView): string {
  const now = computeResult(v.board).forests;
  const active = activePlayer(v);
  const side = (team: Team) => {
    const names = v.players.map((j, i) => j.team === team
      ? `<li${i === active && v.phase !== 'end' ? ' class="active" aria-current="true"' : ''}>${html(j.name)}</li>` : '').join('');
    return `<div class="side ${team}"><div><p>${TEAM_NAME[team]}</p><ul>${names}</ul></div><b>${now[team].points}</b></div>`;
  };
  return `<div class="score">${side('native')}${side('exotic')}<button class="menu-button" type="button" aria-label="Menú" aria-haspopup="dialog"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6H21M3 12H21M3 18H21"/></svg></button></div>
    ${v.weather ? weatherBar(v, v.weather) : ''}`;
}

function weatherBar(v: PlayerView, { card: c, turnsLeft }: NonNullable<PlayerView['weather']>): string {
  const [name, effect] = c ? WEATHER[c] : ['Sin clima', ''];
  const last = turnsToGo(v) <= turnsLeft;
  const when = v.phase === 'end' ? '' : last ? 'Hasta el final' : `${c ? 'Cambia' : 'Llega'} en ${turnsLeft} ${turnsLeft === 1 ? 'turno' : 'turnos'}`;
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
  // Against bots, each move as it happens and then all of them together, until a card is chosen and the board needs the
  // room. Nobody needs to be told their own, and the weather is already at the top.
  if (!session?.shared) {
    if (busy || waiting(v)) return last.filter((e) => !('player' in e) || e.player !== v.me);
    return card ? [] : sinceLastTurn(v).filter((e) => 'player' in e);
  }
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
    // Against bots the names at the top are enough to know who was on each team.
    const note = [byTrees && 'Empataron en puntos y ganó el monte con más árboles.',
      session?.shared && `Nativas: ${team('native')}. Exóticas: ${team('exotic')}.`].filter(Boolean).join(' ');
    const won = winner === 'tie' ? 'Empate' : session?.shared ? `Ganaron las ${TEAM_NAME[winner]}` : winner === v.myTeam ? 'Ganaste' : 'Perdiste';
    return `<h2 class="won">${won}, <b>${a} a ${b}</b></h2>
      ${note ? `<p>${note}</p>` : ''}
      <div class="buttons"><button class="primary" data-action="again">Jugar otra vez</button><button class="soft" data-action="home">${session?.shared ? 'Cambiar jugadores' : 'Volver al inicio'}</button></div>`;
  }
  if (busy && (covered || passing)) {
    // Who played and what is already over the board.
    return '<p class="skip">Tocá la mesa para adelantar.</p>';
  }
  const name = html(v.players[v.me]!.name);
  if (covered) {
    return `<h2>Pasale el teléfono a <b>${name}</b></h2>${recap(v) || '<p>Nadie más tiene que mirar.</p>'}
      <div class="buttons"><button class="primary" data-action="reveal">Soy ${name}, ver mis cartas</button></div>`;
  }
  return `<div class="turn"><h2>${name}</h2><p class="team ${v.myTeam}">${TEAM_NAME[v.myTeam]}</p><p class="left">${turnsToGo(v) === 1 ? 'Último turno' : `Faltan ${turnsToGo(v)} turnos`}</p></div>
    <div class="cards${!session?.shared && (busy || waiting(v)) ? ' resting' : ''}" style="--n:${v.myHand.length > 4 ? 5 : 4}">${inOrder(v).map((c) => handCard(c, c.id === card, v.weather?.card)).join('')}</div>
    <div class="action">${offline ? `<p>Sin conexión. ${confirming ? 'Tu jugada sale sola cuando vuelva.' : 'Probando de nuevo…'}</p>` : proposal
      ? `<button class="primary" data-action="confirm">${proposal.type === 'fire' && proposal.other ? 'Quemar los dos' : MOVE_LABEL[proposal.type]}<small>${outcome(v, proposal)}</small></button>`
      : `<p>${busy ? 'Tocá la mesa para adelantar.' : waiting(v) ? `${html(v.players[v.turn]!.name)} está pensando.` : hint(v)}</p>`}</div>`;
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
  if (c && ['water', 'pest', 'fire'].includes(c.type) && v.board.every((a) => a.burnt)) {
    return 'No hay árboles sin quemar. Elegí otra carta.';
  }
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

/**
 * What the chosen move will do, marked on its trees. A tree about to be planted needs no mark: it is drawn
 * faintly, and the line of its team already goes around it if it adds to the forest that counts.
 */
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
    v.board.filter((a) => !a.burnt).forEach((a) => eligible.add(a.card.id));
  } else if (active && type === 'transplant' && v.weather?.card !== 'mud' && trees.length > 1) {
    const first = !proposal && trees.find((a) => a.card.id === marked[0]);
    for (const a of trees) if (!first || a === first || areNeighbours(a, first)) eligible.add(a.card.id);
  }

  // The first of two trees already has its mark.
  const first = !proposal && v.board.find((a) => a.card.id === marked[0]);
  if (first && (type === 'fire' || type === 'transplant')) marks = planMark(type, first);

  const best = v.result && new Set(TEAMS.flatMap((e) => v.result!.forests[e].trees));

  const cards = trees.map((a) => {
    const id = a.card.id;
    return boardTree(a, { eligible: eligible.has(id), planned: proposal?.type === 'tree' && proposal.card === id, faded: best ? !best.has(id) : eligible.size > 0 && !eligible.has(id) });
  }).join('');

  const spots = active && type === 'tree'
    ? freeSpots(v.board).filter((l) => !trees.some((a) => a.x === l.x && a.y === l.y)).map(boardSpot).join('')
    : '';

  // The margin is always there, so the board does not jump when a card is selected.
  const xs = v.board.length ? v.board.map((a) => a.x) : [0];
  const ys = v.board.length ? v.board.map((a) => a.y) : [0];
  // With a move chosen the button has the points, and the mark of the move needs the room.
  board.draw(trees.map(treeShadow).join('') + spots + cards + outlines(trees, !proposal) + marks, {
    x0: Math.min(...xs) - 1, x1: Math.max(...xs) + 1, y0: Math.min(...ys) - 1, y1: Math.max(...ys) + 1,
  });
}

// ---------- How to play ----------
function teach() {
  const tree = (team: Team, value: number, x: number, y: number, more: Partial<Tree> = {}): Tree =>
    ({ card: { id: `${team}-${x}-${y}`, type: 'tree', team, value }, x, y, waterings: 0, pests: 0, burnt: false, ...more });
  const table = (trees: Tree[], extra = '') => {
    return `<div class="table"><svg viewBox="-15 -45 330 260" aria-hidden="true">${extra}${trees.map((a) => boardTree(a)).join('')}${outlines(trees)}</svg></div>`;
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
/** A speaker, with its waves or crossed out: the style sheet shows one or the other. */
const SPEAKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="body" d="M4 9.5H7.5L12.5 5V19L7.5 14.5H4Z"/><path class="waves" d="M15.5 9Q17.7 12 15.5 15M18.2 6.5Q22 12 18.2 17.5"/><path class="cross" d="M16 9.5L21 14.5M21 9.5L16 14.5"/></svg>';

function drawHome() {
  const { weather, art } = cover('<h1><span>El Monte</span> <span>que marcha</span></h1>');
  app.innerHTML = `<main class="home" data-weather="${weather}">
    <div class="cover">${art}</div>
    <button class="sound-button" type="button">${SPEAKER}</button>
    <form>
      <p>Nativas contra exóticas. Gana el equipo que forme el monte más fuerte.</p>
      <fieldset class="count"><legend>¿Cuántos juegan?</legend>${[2, 4].map((n) =>
        `<label><input type="radio" name="count" id="count-${n}" value="${n}"${n === settings.count ? ' checked' : ''}><span>${n}</span></label>`).join('')}</fieldset>
      <fieldset class="count modes"><legend>¿Cómo juegan?</legend>${MODES.map(([id, text]) =>
        `<label><input type="radio" name="mode" id="${id}" value="${id}"${id === settings.mode ? ' checked' : ''}><span>${text}</span></label>`).join('')}</fieldset>
      <p data-mode="bots" data-count="4">Jugás con un compañero bot contra otros dos.</p>
      <p data-mode="online">Creás la partida y mandás un link. Cada uno juega en su teléfono.</p>
      <fieldset class="names" data-mode="online"><input id="my-name" maxlength="12" autocomplete="nickname" aria-label="Tu nombre" placeholder="Tu nombre" value="${html(onlineGame().name)}"></fieldset>
      <fieldset class="names" data-mode="phone"><legend>Nombres, en orden de mesa</legend>${settings.names.map((n, i) =>
        `<input id="name-${i}" maxlength="12" autocomplete="off" aria-label="Jugador ${i + 1}" placeholder="Jugador ${i + 1}" value="${html(n)}"${i >= settings.count ? ' hidden' : ''}>`).join('')}<p data-count="4">Cada renglón es un equipo.</p></fieldset>
      <label class="option" data-mode="phone"><input type="checkbox" id="hide-hands"${settings.hideHands ? ' checked' : ''}><span>Tapar las cartas entre turnos, para pasarse el teléfono</span></label>
      <div class="buttons"><button class="primary" data-mode="bots phone">Empezar</button><button class="primary" data-mode="online">Crear la partida</button><button class="soft help" type="button">Cómo se juega</button><button class="soft credits" type="button">Créditos</button></div>
    </form></main>`;
  nameSoundButtons();
  fitHome();
}

const MODES = ([['bots', 'Bots'], ['phone', 'Un teléfono'], ['online', 'En línea']] as const).filter(([id]) => id !== 'online' || SERVER);

/** Leaves only what the chosen way to play needs. */
function fitHome() {
  app.querySelectorAll<HTMLElement>('[data-mode], [data-count]').forEach((el) => {
    const { mode, count } = el.dataset;
    el.hidden = (!!mode && !mode.split(' ').includes(settings.mode!)) || (!!count && Number(count) !== settings.count);
  });
  app.querySelectorAll<HTMLInputElement>('.names [id^=name-]').forEach((n, i) => { n.hidden = i >= settings.count; });
}

app.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.name === 'count') {
    settings.count = t.value === '2' ? 2 : 4;
  } else if (t.name === 'mode') {
    settings.mode = t.value as Mode;
  } else if (t.id === 'my-name') {
    rememberOnline(null, t.value);
  } else if (t.id === 'hide-hands') {
    settings.hideHands = t.checked;
  } else if (t.id.startsWith('name-')) {
    settings.names[Number(t.id.slice('name-'.length))] = t.value;
  }
  fitHome();
  settingsSlot.save(settings);
});
// Touching the board while something is being shown jumps to its end, and does nothing else.
app.addEventListener('pointerdown', (e) => {
  if (!busy || !(e.target as Element).closest('.field')) return;
  e.stopPropagation();
  skip();
}, { capture: true });
document.addEventListener('keydown', (e) => {
  if (busy && e.key === 'Escape') skip();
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
  else if (b.classList.contains('sound-button')) toggleSound();
  else if (b.classList.contains('help')) rulesDialog.showModal();
  else if (b.classList.contains('credits')) creditsDialog.showModal();
  else if (b.classList.contains('menu-button')) menuDialog.showModal();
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
// The menu closes with whatever is chosen, and with a tap outside: its buttons cover it whole.
menuDialog.addEventListener('click', () => menuDialog.close());
const soundButton = document.querySelector('#menu-sound')!;
const musicButton = document.querySelector<HTMLButtonElement>('#menu-music')!;
const nameSoundButtons = () => {
  soundButton.textContent = sound.on ? 'Silenciar' : 'Activar el sonido';
  musicButton.textContent = sound.music ? 'Sacar la música' : 'Poner música';
  // With everything muted it would do nothing.
  musicButton.hidden = !sound.on;
  const home = app.querySelector('.sound-button');
  home?.setAttribute('aria-label', soundButton.textContent);
  home?.classList.toggle('muted', !sound.on);
};
nameSoundButtons();
musicButton.addEventListener('click', () => {
  sound.music = !sound.music;
  settings.noMusic = !sound.music;
  settingsSlot.save(settings);
  nameSoundButtons();
});
function toggleSound() {
  sound.on = !sound.on;
  sound.touch('tap');
  settings.muted = !sound.on;
  settingsSlot.save(settings);
  nameSoundButtons();
}
soundButton.addEventListener('click', toggleSound);
// Buttons and options. Cards have a sound of their own, and a disabled button never gets here.
document.addEventListener('click', (e) => {
  if ((e.target as Element).closest('button:not([data-card], #menu-sound, .sound-button), summary')) sound.touch('tap');
}, { capture: true });
document.addEventListener('change', (e) => {
  if ((e.target as Element).matches('[type=radio], [type=checkbox]')) sound.touch('tap');
});
document.querySelector('#menu-rules')!.addEventListener('click', () => rulesDialog.showModal());
// Quitting deletes the game, or leaves the others waiting, so it is asked first.
document.querySelector('#menu-quit')!.addEventListener('click', () => {
  const [title, text, yes] = online
    ? ['¿Salir de la partida?', 'Los demás te esperan. Podés volver con el mismo link.', 'Sí, salir']
    : ['¿Terminar la partida?', 'Se borra y no se puede recuperar.', 'Sí, terminarla'];
  document.querySelector('#quit-title')!.textContent = title!;
  document.querySelector('#quit-text')!.textContent = text!;
  document.querySelector('#quit-confirm')!.textContent = yes!;
  quitDialog.showModal();
});
document.querySelector('#quit-confirm')!.addEventListener('click', quit);
function quit() {
  if (online) {
    leaveOnline();
    return;
  }
  forgetLocal();
  enter(null);
}

// ---------- Online ----------
/** Goes into an online game, with a dialog over the screen until everyone is there. Only who makes it says for how many. */
function join(code: string, name: string, count?: 2 | 4) {
  online?.close();
  rememberOnline(code, name);
  // The address is the link: reloading the page comes back to the game.
  history.replaceState(null, '', `#${code}`);
  offline = false;
  ask('<h2>Conectando…</h2><div class="buttons"><button type="button" data-online="leave">Salir</button></div>');
  let here: number | null = null;
  online = playOnline({ code, key: onlineGame().key, name, ...(count && { count }) }, {
    onWaiting(names, seats) {
      ask(waitingRoom(names, seats));
      // Each player who comes in sounds higher than the one before, so the table is heard filling up.
      if (here !== null && names.length > here) sound.play('join', 0, 1 + (names.length - 2) / 8);
      here = names.length;
    },
    onStart(playing) {
      onlineDialog.close();
      enter(playing);
      // Not when coming back to a game that had already started.
      if (playing.view().events.length === 0) sound.play('start');
      welcome();
    },
    onRefused(reason) {
      const [text, button] = {
        missing: ['Esa partida ya no existe. Pedí un link nuevo.', '<button type="button" class="primary" data-online="leave">Volver al inicio</button>'],
        full: ['Ya están todos los jugadores.', '<button type="button" class="primary" data-online="leave">Volver al inicio</button>'],
        busy: ['Se crearon demasiadas partidas. Probá de nuevo en un rato.', '<button type="button" class="primary" data-online="leave">Volver al inicio</button>'],
        version: ['Hay una versión nueva del juego.', '<button type="button" class="primary" data-online="reload">Recargar</button>'],
      }[reason]!;
      ask(`<h2>No se puede entrar</h2><p>${text}</p><div class="buttons">${button}</div>`);
    },
    onConnection(connected) {
      offline = !connected;
      const state = onlineDialog.querySelector('[role=status]');
      if (state) state.textContent = offline ? 'Sin conexión. Probando de nuevo…' : '';
      if (view && !busy && view.phase !== 'end') draw();
    },
  });
}

function ask(content: string) {
  onlineDialog.innerHTML = content;
  if (!onlineDialog.open) onlineDialog.showModal();
  fitMusic();
}

function waitingRoom(names: string[], seats: number): string {
  const places = Array.from({ length: seats }, (_, i) => (names[i] === undefined ? '<li class="free">Falta</li>' : `<li>${html(names[i])}</li>`));
  return `<h2>Esperando jugadores</h2><ul class="seats">${places.join('')}</ul>
    ${seats === 4 ? '<p>Cada renglón es un equipo.</p>' : ''}<p role="status"></p>
    <div class="buttons"><button type="button" class="primary" data-online="share">Mandar el link</button><button type="button" data-online="leave">Salir</button></div>`;
}

function invited(code: string) {
  ask(`<h2>Te invitaron a jugar</h2><form id="invitation"><div class="names"><input id="guest-name" maxlength="12" autocomplete="nickname" aria-label="Tu nombre" placeholder="Tu nombre" value="${html(onlineGame().name)}"></div>
    <button class="primary">Entrar</button><button type="button" data-online="leave">Ahora no</button></form>`);
  onlineDialog.querySelector('form')!.addEventListener('submit', (e) => {
    e.preventDefault();
    join(code, onlineDialog.querySelector<HTMLInputElement>('#guest-name')!.value);
  });
}

function leaveOnline() {
  online?.close();
  online = null;
  offline = false;
  rememberOnline(null);
  history.replaceState(null, '', location.pathname + location.search);
  onlineDialog.close();
  // A game of this phone may have been left for the one of the link.
  enter(resumeLocal());
}

// It only closes with its buttons.
onlineDialog.addEventListener('cancel', (e) => e.preventDefault());
onlineDialog.addEventListener('click', async (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>('[data-online]');
  if (b?.dataset.online === 'leave') leaveOnline();
  if (b?.dataset.online === 'reload') location.reload();
  if (b?.dataset.online !== 'share') return;
  if (navigator.share) await navigator.share({ url: location.href }).catch(() => { /* closed without choosing */ });
  else b.textContent = await navigator.clipboard.writeText(location.href).then(() => 'Link copiado', () => 'Copiá la dirección de esta página');
});

// Opening another link with the page already open.
window.addEventListener('hashchange', () => location.reload());

const invitation = location.hash.slice(1);
const { code: current, name: myName } = onlineGame();
if (SERVER && isSecret(invitation) && invitation !== current) {
  drawHome();
  invited(invitation);
} else if (SERVER && current) {
  drawHome();
  join(current, myName);
} else enter(resumeLocal());
