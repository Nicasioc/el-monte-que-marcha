/** The board: an SVG that pans with one finger, zooms with two and recentres itself. */
export type Bounds = { x0: number; y0: number; x1: number; y1: number };

/** A square on the screen, in pixels. */
export type Rect = { left: number; top: number; size: number };

export const CELL = 100;
const MIN_SCALE = 0.2;
const MAX_SCALE = 2;
/** Trees smaller than this on screen, in pixels, are hard to tap: the first tap zooms in to the comfortable size. */
const MIN_TAP = 36;
const COMFORTABLE_TAP = 60;

/** Milliseconds the board takes to glide to a new place, as in the stylesheet. */
const GLIDE = 300;

export type Board = ReturnType<typeof createBoard>;

/**
 * `onShift` is called when the board leaves the place things were moving over: a finger moves it, a tap zooms in or the
 * screen changes size. `recenter` does not call it, because what starts with it already aims at the final place.
 */
export function createBoard(onTap: (target: string) => void, onShift: () => void = () => {}) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'board');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', 'Mesa');
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  svg.append(g);
  /** What the trees stand on. Its size and place follow the board through the stylesheet. */
  const floor = document.createElement('div');
  floor.className = 'floor';

  let bounds: Bounds = { x0: 0, y0: 0, x1: 0, y1: 0 };
  let v = { x: 0, y: 0, k: 1 };
  /** Room kept free above the trees, in pixels, for what is shown over the board. */
  let topMargin = 0;
  /** Where the board is on the screen, and where it comes from if it starts to glide there on the next frame. */
  let drawn = v;
  let gliding: typeof v | null = null;
  let moved = false;
  let zoomedToTap = false;
  /** Size of the screen area the board was last centred in. */
  let size = '';
  const currentSize = () => `${svg.clientWidth}x${svg.clientHeight}`;

  const apply = (smooth: boolean) => {
    if (!smooth) onShift();
    if (!smooth) gliding = null;
    else if (!gliding) {
      gliding = drawn;
      requestAnimationFrame(() => { gliding = null; });
    }
    drawn = v;
    g.classList.toggle('soft', smooth);
    svg.classList.toggle('moved', moved);
    floor.classList.toggle('soft', smooth);
    floor.style.setProperty('--x', `${v.x}px`);
    floor.style.setProperty('--y', `${v.y}px`);
    floor.style.setProperty('--k', `${v.k}`);
    g.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`;
  };

  function recenter(smooth = true) {
    const { clientWidth: w } = svg;
    const h = svg.clientHeight - topMargin;
    if (!w || h <= 0) return;
    size = currentSize();
    moved = false;
    zoomedToTap = false;
    const width = (bounds.x1 - bounds.x0 + 1) * CELL;
    const height = (bounds.y1 - bounds.y0 + 1) * CELL;
    const k = Math.min(w / width, h / height, 1.25);
    v = {
      k,
      x: w / 2 - k * (bounds.x0 * CELL + width / 2),
      y: topMargin + h / 2 - k * (bounds.y0 * CELL + height / 2),
    };
    apply(smooth);
  }

  function zoom(factor: number, px: number, py: number) {
    const k = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.k * factor));
    const r = k / v.k;
    v = { k, x: px - (px - v.x) * r, y: py - (py - v.y) * r };
    moved = true;
    apply(false);
  }

  function zoomToTap(p: { x: number; y: number }) {
    onShift();
    const k = COMFORTABLE_TAP / CELL;
    v = {
      k,
      x: svg.clientWidth / 2 - ((p.x - v.x) / v.k) * k,
      y: (topMargin + svg.clientHeight) / 2 - ((p.y - v.y) / v.k) * k,
    };
    moved = true;
    zoomedToTap = true;
    apply(true);
  }

  const fingers = new Map<number, { x: number; y: number }>();
  let travelled = 0;
  let target: string | null = null;
  const point = (e: PointerEvent) => {
    const r = svg.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const findTarget = (t: EventTarget | null) =>
    (t as Element | null)?.closest('[data-target]')?.getAttribute('data-target') ?? null;

  svg.addEventListener('pointerdown', (e) => {
    if (fingers.size === 0) {
      travelled = 0;
      target = findTarget(e.target);
    } else {
      target = null;
    }
    fingers.set(e.pointerId, point(e));
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', (e) => {
    const before = fingers.get(e.pointerId);
    if (!before) return;
    const now = point(e);
    const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
    travelled += Math.hypot(now.x - before.x, now.y - before.y);
    fingers.set(e.pointerId, now);
    if (other) {
      const d = (p: { x: number; y: number }) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
      zoom(d(now) / d(before), (now.x + other.x) / 2, (now.y + other.y) / 2);
    } else if (travelled > 8) {
      v = { ...v, x: v.x + now.x - before.x, y: v.y + now.y - before.y };
      moved = true;
      apply(false);
    }
  });
  svg.addEventListener('pointerup', (e) => {
    if (!fingers.delete(e.pointerId)) return;
    if (fingers.size > 0 || travelled > 8) return;
    const tooSmall = e.pointerType === 'touch' && v.k * CELL < MIN_TAP;
    if (tooSmall && svg.querySelector('[data-target]')) zoomToTap(point(e));
    else if (target) onTap(target);
  });
  svg.addEventListener('pointercancel', (e) => {
    fingers.delete(e.pointerId);
    target = null;
  });
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    zoom(Math.exp(-e.deltaY / 400), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  svg.addEventListener('keydown', (e) => {
    const t = findTarget(e.target);
    if (t && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onTap(t);
    }
  });
  new ResizeObserver(() => { if (!moved && currentSize() !== size) recenter(false); }).observe(svg);

  return {
    svg,
    floor,
    setTopMargin(pixels: number) { topMargin = pixels; },
    recenter,
    /** Where a spot ends up on the screen, even if the board is still gliding there. */
    place({ x, y }: { x: number; y: number }): Rect {
      const o = svg.getBoundingClientRect();
      return { left: o.left + v.x + x * CELL * v.k, top: o.top + v.y + y * CELL * v.k, size: CELL * v.k };
    },
    /** The movement that keeps something placed over the board in step with a glide that is just starting. */
    followGlide(el: Element): Animation | null {
      if (!gliding) return null;
      const from = gliding;
      const s = from.k / v.k;
      return el.animate([
        { transform: `translate(${from.x - v.x * s}px, ${from.y - v.y * s}px) scale(${s})` }, { transform: 'none' },
      ], { duration: GLIDE, easing: 'ease-out' });
    },
    tree: (id: string) => g.querySelector<SVGGElement>(`[data-tree="${id}"]`),
    /** Recentres if one of these spots is out of sight. */
    bringIntoView(spots: { x: number; y: number }[]) {
      const k = v.k * CELL;
      const isOut = (l: { x: number; y: number }) => {
        const [x, y] = [v.x + l.x * k, v.y + l.y * k];
        return x < 0 || y < 0 || x + k > svg.clientWidth || y + k > svg.clientHeight;
      };
      if (spots.some(isOut)) recenter();
    },
    /** Shows the whole board again if a tap had zoomed in. */
    zoomBack() { if (zoomedToTap) recenter(); },
    draw(content: string, fresh: Bounds) {
      g.innerHTML = content;
      const change = JSON.stringify(fresh) !== JSON.stringify(bounds);
      bounds = fresh;
      if (!moved && (change || currentSize() !== size)) recenter();
    },
  };
}
