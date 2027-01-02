/**
 * What moves over the board: cards that travel, trees that walk and the effect of each card. The board is always drawn
 * as it ends up; the stage covers it with moving copies and takes them away. Those copies are HTML layers that only
 * change their transform and opacity, so a full board does not have to be painted again on every frame.
 */
import type { GameEvent, Tree, Weather } from '../rules/index.ts';
import type { Board, Rect } from './board.ts';
import { cardArt, cardBack, outlines, svg, treeArt } from './cards.ts';

type Point = { x: number; y: number };
export type Caption = { name: string; effect: string };

/** Milliseconds. Skipping a scene jumps to its end. */
const TIME = {
  fromHand: 420, fromName: 560, walk: 1250, spread: 420,
  still: 800, lift: 150, turnOver: 420, read: 1300, stow: 320, forest: 420,
};

/** How much a tree grows while a card works on it. 1 leaves it as it is. */
const LIFT: number = 1.14;

const reduced = matchMedia('(prefers-reduced-motion: reduce)');

const DROP = '<path d="M0 -9C4 -3 6 0 6 3A6 6 0 0 1 -6 3C-6 0 -4 -3 0 -9Z" fill="#2b86d0" stroke="#fff" stroke-width="1.6"/>';
const CATERPILLAR = `<g stroke="#36104a" stroke-width="2">${[24, 16, 8, 0].map((x, i) =>
  `<circle cx="${x}" cy="${i % 2 ? 2 : -2}" r="5.5" fill="#9550ad"/>`).join('')}</g>
  <circle cx="-7" cy="0" r="7" fill="#36104a"/><circle cx="-9" cy="-2.5" r="2.2" fill="#fff"/><circle cx="-9" cy="2.5" r="2.2" fill="#fff"/>`;
const star = (r: number, fill: string) => `<path fill="${fill}" d="M${Array.from({ length: 20 }, (_, i) => {
  const [a, d] = [(i * Math.PI) / 10, i % 2 ? r * 0.62 : r];
  return `${(Math.cos(a) * d).toFixed(1)} ${(Math.sin(a) * d).toFixed(1)}`;
}).join('L')}Z"/>`;
const FLAME = star(17, '#d9401f') + star(12, '#f58a1f') + star(6, '#ffd75e');
/** The line of fire that crosses a card, as in the drawing of the fire card. */
const FIRE_FRONT = [4, 20, 36, 52, 68, 84, 98].map((y, i) => `<g transform="translate(${i % 2 ? 44 : 56} ${y})">${FLAME}</g>`).join('');
const PIT = '<rect x="7" y="7" width="86" height="86" rx="16" fill="#6b4a2b"/><rect x="15" y="17" width="70" height="70" rx="14" fill="#523620"/>';
const DUST = '<circle r="13" fill="#d9c08f"/>';
/** Roots that work as legs, drawn for a tree that walks to the right. The two halves take turns stepping. */
const roots = (half: 0 | 1) => [14, 38, 62, 86].flatMap((x, i) => [-1, 1].filter((side) => (i + (side > 0 ? 1 : 0)) % 2 === half)
  .map((side) => `<path transform="translate(${x} ${side < 0 ? 6 : 94}) scale(1 ${side})" d="M-5 0C-6 9 -2 14 3 22M-2 9C-7 13 -8 16 -9 20M0 10C5 12 9 13 13 17" fill="none" stroke="#5b3a1e" stroke-width="5" stroke-linecap="round"/>`)).join('');

export function createStage(board: Board) {
  /** Over the board only. */
  const field = document.createElement('div');
  field.className = 'stage';
  /** Over the whole screen, for cards that come and go. */
  const screen = document.createElement('div');
  screen.className = 'stage screen';
  document.body.append(screen);

  const running = new Set<Animation>();
  const hidden = new Set<SVGElement>();
  let scene = 0;

  function clear() {
    scene++;
    for (const a of running) a.cancel();
    running.clear();
    for (const el of hidden) el.style.opacity = '';
    hidden.clear();
    field.replaceChildren();
    screen.replaceChildren();
  }

  /** Runs one scene, replacing any other. Resolves when it ends, is skipped or is replaced. */
  async function run(build: () => void) {
    clear();
    const mine = scene;
    build();
    const along = reduced.matches ? null : board.followGlide(field);
    if (along) running.add(along);
    try {
      await Promise.all([...running].map((a) => a.finished));
    } catch { /* replaced */ }
    if (scene === mine) clear();
  }

  /** Everything in a scene starts together and waits with a delay, so skipping can end it all at once. */
  function go(el: Element, frames: Keyframe[], duration: number, delay = 0, easing = 'ease-in-out', iterations = 1) {
    running.add(el.animate(frames, { duration, delay, easing, iterations, fill: 'both' }));
  }
  const wait = (ms: number) => {
    const a = new Animation(new KeyframeEffect(null, null, ms));
    a.play();
    running.add(a);
  };

  function layer(host: HTMLElement, r: Rect, content: string): HTMLElement {
    const el = document.createElement('div');
    const o = host.getBoundingClientRect();
    el.style.cssText = `left:${r.left - o.left}px;top:${r.top - o.top}px;width:${r.size}px;height:${r.size}px`;
    el.innerHTML = content;
    host.append(el);
    return el;
  }
  const conceal = (el: SVGElement | null) => {
    if (!el) return;
    el.style.opacity = '0';
    hidden.add(el);
  };
  const hide = (id: string) => conceal(board.tree(id));
  const shift = (from: Rect, to: Rect): Point =>
    ({ x: from.left + from.size / 2 - to.left - to.size / 2, y: from.top + from.size / 2 - to.top - to.size / 2 });
  const dust = (at: Rect, delay: number) => {
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1.2], [0, -1.2]] as const) {
      const el = layer(field, at, `<svg viewBox="-50 -50 100 100">${DUST}</svg>`);
      const to = (d: number) => `translate(${x * d * at.size}px, ${y * d * at.size}px)`;
      go(el, [{ transform: `${to(0.3)} scale(.4)`, opacity: 0 }, { opacity: 0.9, offset: 0.25 }, { transform: `${to(0.62)} scale(1.2)`, opacity: 0 }], 380, delay, 'ease-out');
    }
  };

  /** A card in the air: it rises, turns a little and lands. */
  function fly(art: string, from: Rect, to: Rect, ms: number, fadeOut = false) {
    const el = layer(screen, to, svg(art));
    el.className = 'flying';
    const d = shift(from, to);
    const s = from.size / to.size;
    const middle = `translate(${d.x * 0.4}px, ${d.y * 0.4 - to.size * 0.25}px) rotate(${d.x > 0 ? 7 : -7}deg) scale(${Math.max(1, (s + 1) / 2) * 1.15})`;
    go(el, [
      { transform: `translate(${d.x}px, ${d.y}px) scale(${s})`, opacity: 1 },
      { transform: middle, opacity: 1, offset: fadeOut ? 0.45 : 0.55 },
      ...(fadeOut ? [{ transform: 'none', opacity: 1, offset: 0.8 }, { transform: 'scale(.6)', opacity: 0 }] : [{ transform: 'none', opacity: 1 }]),
    ], ms);
  }

  /** Two trees trade places, each keeping to its right so they pass side by side. */
  function walk(trees: { id: string; art: string; from: Rect; to: Rect }[], start: number) {
    const ms = TIME.walk;
    for (const { to } of trees) layer(field, to, svg(PIT)).className = 'under';
    for (const { id, art, from, to } of trees) {
      hide(id);
      const d = shift(from, to);
      const length = Math.hypot(d.x, d.y) || 1;
      const [ux, uy] = [-d.x / length, -d.y / length];
      const side = 0.43 * to.size;
      const angle = (Math.atan2(uy, ux) * 180) / Math.PI;
      const at = (t: number, out: number, scale: number) =>
        `translate(${d.x * (1 - t) - uy * side * out}px, ${d.y * (1 - t) + ux * side * out}px) scale(${scale})`;
      const el = layer(field, to, `<i class="roots" style="transform:rotate(${angle}deg)"><b>${svg(roots(0))}</b><b>${svg(roots(1))}</b></i><i class="walker">${svg(art)}</i>`);
      go(el, [
        { transform: at(0, 0, 1) },
        { transform: at(0, 0, 0.8), offset: 0.14 },
        { transform: at(0.16, 1, 0.8), offset: 0.32 },
        { transform: at(0.84, 1, 0.8), offset: 0.7 },
        { transform: at(1, 0, 0.8), offset: 0.88 },
        { transform: at(1, 0, 1.06), offset: 0.95 },
        { transform: at(1, 0, 1) },
      ], ms, start, 'linear');
      const steps = Math.max(1, Math.round(ms / 300));
      go(el.querySelector('.walker')!, [0, -4, 4, 0].map((r) => ({ transform: `rotate(${r}deg)` })), (ms * 0.8) / steps, start + ms * 0.1, 'ease-in-out', steps);
      el.querySelectorAll('b').forEach((b, i) => {
        const [there, back] = i ? ['translateX(-9%)', 'translateX(9%)'] : ['translateX(9%)', 'translateX(-9%)'];
        go(b, [{ transform: there }, { transform: back }, { transform: there }], (ms * 0.8) / steps, start + ms * 0.1, 'ease-in-out', steps);
      });
      go(el.querySelector('.roots')!, [{ opacity: 0 }, { opacity: 1, offset: 0.14 }, { opacity: 1, offset: 0.86 }, { opacity: 0, offset: 0.95 }, { opacity: 0 }], ms, start, 'linear');
      dust(from, start + ms * 0.06);
      dust(to, start + ms * 0.86);
    }
  }

  /** The lines of the forests as they were. They stay until what changes them is over. */
  function keepLines(before: Tree[]) {
    board.svg.querySelectorAll<SVGElement>('.forest').forEach(conceal);
    const lines = svg(outlines(before));
    layer(field, board.place({ x: 0, y: 0 }), lines).className = 'lines';
    layer(field, board.place({ x: 0, y: 0 }), lines).className = 'points';
  }

  /**
   * A tree that is about to change, in place of the one on the board: how it ends up, with how it was on top and its piece
   * of the line over both. It rises while the effect lasts, unless `ms` is missing.
   */
  function changing(id: string, before: Tree[], after: Tree[], start = 0, ms?: number) {
    const [was, is] = [before, after].map((trees) => trees.find((a) => a.card.id === id)!) as [Tree, Tree];
    hide(id);
    const edge = `<svg class="edge" viewBox="${was.x * 100} ${was.y * 100} 100 100">${outlines(before, false)}</svg>`;
    const el = layer(field, board.place(was), `<i>${svg(treeArt(is))}</i><i class="was">${svg(treeArt(was))}</i><i>${edge}</i>`);
    if (ms && LIFT > 1) {
      const [low, high] = [{ transform: 'none', boxShadow: '0 0 0 rgb(10 20 15 / 0)' }, { transform: `scale(${LIFT})`, boxShadow: '0 8px 14px rgb(10 20 15 / .5)' }];
      const all = ms + 2 * TIME.lift;
      go(el, [low, { ...high, offset: TIME.lift / all }, { ...high, offset: 1 - TIME.lift / all }, low], all, Math.max(0, start - TIME.lift));
    }
    const add = (content: string) => {
      const i = document.createElement('i');
      i.innerHTML = content;
      el.append(i);
      return i;
    };
    return { was: el.querySelector('.was')!, add };
  }
  type Changing = ReturnType<typeof changing>;

  function water({ was, add }: Changing, start: number) {
    go(was, [{ opacity: 1 }, { opacity: 0 }], 200, start + 300);
    const drops: [number, number][] = [[26, 30], [55, 22], [78, 38], [38, 58], [66, 64], [22, 74], [50, 46]];
    drops.forEach(([x, y], i) => {
      const el = add(`<svg viewBox="0 0 100 100"><g transform="translate(${x} ${y}) scale(1.3)">${DROP}</g></svg>`);
      go(el, [{ transform: 'translateY(-45%) scale(1.1)', opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: 'none', opacity: 1, offset: 0.8 }, { transform: 'none', opacity: 0 }], 380, start + i * 45, 'ease-in');
    });
  }

  function pest({ was, add }: Changing, start: number) {
    go(was, [0, -3, 3, -3, 3, 0].map((r) => ({ transform: `rotate(${r}deg)` })), 320, start + 250);
    go(was, [{ opacity: 1 }, { opacity: 0 }], 160, start + 450);
    const ways: [y: number, angle: number][] = [[30, 0], [55, 12], [76, -10]];
    ways.forEach(([y, angle], i) => {
      const el = add(`<svg viewBox="0 0 100 100"><g transform="translate(45 ${y}) rotate(${angle}) scale(1.15)">${CATERPILLAR}</g></svg>`);
      go(el, [
        { transform: 'translateX(55%)', opacity: 0 },
        { transform: 'translateX(38%) scaleX(.82)', opacity: 1, offset: 0.25 },
        { transform: 'translateX(20%)', offset: 0.5 },
        { transform: 'translateX(8%) scaleX(.82)', opacity: 1, offset: 0.75 },
        { transform: 'none', opacity: 0 },
      ], 560, start + i * 45, 'linear');
    });
  }

  /** The fire crosses the tree in one direction and leaves it burnt behind. */
  function fire({ was, add }: Changing, start: number, { x, y }: Point) {
    const inset = (p: number) => `inset(${[y > 0 ? p : 0, x < 0 ? p : 0, y < 0 ? p : 0, x > 0 ? p : 0].map((n) => `${n}%`).join(' ')})`;
    go(was, [{ clipPath: inset(0) }, { clipPath: inset(100) }], 440, start + 80, 'linear');
    const el = add(`<i style="transform:rotate(${(Math.atan2(y, x) * 180) / Math.PI}deg)"><svg viewBox="0 0 100 100">${FIRE_FRONT}</svg></i>`);
    const at = (n: number) => `translate(${x * n}%, ${y * n}%)`;
    go(el, [{ transform: `${at(-55)} scale(.6)`, opacity: 0 }, { transform: at(-40), opacity: 1, offset: 0.18 }, { transform: at(40), opacity: 1, offset: 0.82 }, { transform: `${at(55)} scale(.6)`, opacity: 0 }], 600, start, 'linear');
  }

  /** What a move does to the board. `from` is where the card comes from. */
  function act(e: GameEvent, before: Tree[], after: Tree[], from: Rect | null, ms: number, weather?: Weather | null) {
    const find = (id: string) => before.find((a) => a.card.id === id)!;
    /** An action card goes to its tree and vanishes there. Returns when its effect starts. */
    const send = (type: 'water' | 'pest' | 'fire' | 'transplant', at: Rect) => {
      if (!from) return 0;
      const small = { left: at.left + at.size * 0.15, top: at.top + at.size * 0.15, size: at.size * 0.7 };
      fly(cardArt({ id: type, type }, weather), from, small, ms, true);
      return ms * 0.8;
    };
    if (e.type !== 'planted') keepLines(before);
    switch (e.type) {
      case 'planted': {
        const tree = after.find((a) => a.card.id === e.card)!;
        hide(e.card);
        if (from) fly(treeArt(tree), from, board.place(tree), ms);
        dust(board.place(tree), ms * 0.92);
        break;
      }
      case 'transplant': {
        const [a, b] = [board.place(find(e.a)), board.place(find(e.b))];
        const start = send(e.type, { left: (a.left + b.left) / 2, top: (a.top + b.top) / 2, size: a.size });
        walk([{ id: e.a, art: treeArt(find(e.a)), from: a, to: b }, { id: e.b, art: treeArt(find(e.b)), from: b, to: a }], start);
        break;
      }
      case 'water': case 'pest': {
        const start = send(e.type, board.place(find(e.tree)));
        (e.type === 'water' ? water : pest)(changing(e.tree, before, after, start, 650), start);
        break;
      }
      case 'fire': {
        const tree = find(e.tree);
        const start = send(e.type, board.place(tree));
        const other = e.other ? find(e.other) : null;
        const way = other ? { x: other.x - tree.x, y: other.y - tree.y } : { x: 1, y: 0 };
        fire(changing(e.tree, before, after, start, 600), start, way);
        if (e.other) fire(changing(e.other, before, after, start + TIME.spread, 600), start + TIME.spread, way);
        break;
      }
    }
  }

  return {
    field,
    clear,
    /** Milliseconds from the start of `play` until the card lands or starts its work, which is when it is heard. */
    lands(type: GameEvent['type'], theirs: boolean): number {
      if (reduced.matches) return 0;
      return (theirs ? TIME.fromName : TIME.fromHand) * (type === 'planted' ? 0.92 : 0.8);
    },
    /** Leaves everything as it is for a while, to read what has just happened. */
    pause: (ms: number): Promise<void> => run(() => wait(ms)),
    /** Jumps to the end of what is moving. */
    skip() { for (const a of running) a.finish(); },
    /** Plays a move on the board: the card travels and then does its work. Someone else's takes a little longer. */
    play(e: GameEvent, before: Tree[], after: Tree[], from: Rect | null, theirs: boolean, weather?: Weather | null): Promise<void> {
      if (reduced.matches) return run(() => { if (theirs) wait(TIME.still); });
      return run(() => {
        const ms = theirs ? TIME.fromName : TIME.fromHand;
        if (e.type === 'discarded' && from) {
          const f = field.getBoundingClientRect();
          const size = Math.min(110, f.height * 0.4);
          fly(cardBack, from, { left: f.left + (f.width - size) / 2, top: f.top + (f.height - size) / 2, size }, ms * 1.4, true);
        } else {
          act(e, before, after, from, ms, weather);
        }
      });
    },

    /** What a weather does to the trees it changes when it comes up. */
    arrive(weather: Weather, changed: string[], before: Tree[], after: Tree[]): Promise<void> {
      if (reduced.matches) return run(() => wait(TIME.still));
      return run(() => {
        keepLines(before);
        for (const [i, id] of changed.entries()) {
          const tree = changing(id, before, after);
          if (weather === 'dew') {
            water(tree, i * 60);
            continue;
          }
          if (weather === 'hail') go(tree.was, [0, -4, 4, -4, 4, 0].map((r) => ({ transform: `rotate(${r}deg)` })), 320, i * 60);
          go(tree.was, [{ opacity: 1 }, { opacity: 0 }], 260, 320 + i * 60);
          dust(board.place(before.find((a) => a.card.id === id)!), 320 + i * 60);
        }
      });
    },

    /** Turns a card over in the middle of the board and leaves time to read it. Then it goes to its place, if any. */
    turnOver(art: string, { name, effect }: Caption, from: Rect | null, to: Rect | null): Promise<void> {
      return run(() => {
        const f = field.getBoundingClientRect();
        const size = Math.min(170, f.height * 0.42, f.width * 0.5);
        const at = { left: f.left + (f.width - size) / 2, top: f.top + f.height * 0.45 - size / 2, size };
        const end = TIME.turnOver + TIME.read;
        const veil = document.createElement('div');
        veil.className = 'veil';
        veil.innerHTML = `<p style="top:calc(45% + ${size / 2 + 12}px)"><b>${name}</b><br>${effect}</p>`;
        field.append(veil);
        const text = veil.firstElementChild!;
        if (reduced.matches) {
          layer(screen, at, svg(art)).className = 'flying';
          wait(end);
          return;
        }
        const el = layer(screen, at, `<i>${svg(cardBack)}</i><i>${svg(art)}</i>`);
        el.className = 'flying two-sided';
        const [back, front] = el.children;
        const near = (r: Rect | null) => {
          if (!r) return 'scale(.3)';
          const d = shift(r, at);
          return `translate(${d.x}px, ${d.y}px) scale(${r.size / size})`;
        };
        go(el, [{ transform: near(from), opacity: from ? 1 : 0 }, { transform: 'none', opacity: 1 }], TIME.turnOver * 0.6, 0, 'ease-out');
        go(back!, [{ transform: 'perspective(700px) rotateY(0)' }, { transform: 'perspective(700px) rotateY(180deg)' }], TIME.turnOver * 0.7, TIME.turnOver * 0.45);
        go(front!, [{ transform: 'perspective(700px) rotateY(-180deg)' }, { transform: 'perspective(700px) rotateY(0)' }], TIME.turnOver * 0.7, TIME.turnOver * 0.45);
        go(veil, [{ opacity: 0 }, { opacity: 1 }], TIME.turnOver * 0.6);
        go(text, [{ opacity: 0 }, { opacity: 1 }], 200, TIME.turnOver);
        const out = el.animate([{ transform: 'none', opacity: 1 }, { transform: near(to), opacity: to ? 1 : 0 }],
          { duration: TIME.stow, delay: end, easing: 'ease-in', fill: 'forwards' });
        running.add(out);
        running.add(veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: TIME.stow, delay: end, fill: 'forwards' }));
      });
    },

    /** The end: the rest of the trees fade and the forest that counts for each team stands out. */
    finale(forests: string[][], all: string[]): Promise<void> {
      return run(() => {
        if (reduced.matches) return;
        const counted = new Set(forests.flat());
        for (const id of all) {
          const el = board.tree(id)?.firstElementChild;
          // It ends at whatever the stylesheet gives a faded tree.
          if (el && !counted.has(id)) go(el, [{ opacity: 1, offset: 0 }], TIME.forest);
        }
        forests.forEach((trees, i) => {
          for (const id of trees) {
            const el = board.tree(id)?.firstElementChild;
            if (el) go(el, [{ transform: 'scale(1)' }, { transform: 'scale(.9)', offset: 0.35 }, { transform: 'scale(1.05)', offset: 0.7 }, { transform: 'scale(1)' }], TIME.forest, TIME.forest * (i + 1));
          }
        });
      });
    },
  };
}
