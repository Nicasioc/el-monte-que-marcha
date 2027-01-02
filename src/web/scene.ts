/**
 * The forest around the game: the ground under the board, what falls from the sky and the trees of the cover. The
 * weather in play decides all of it. Its colours are in `style.css`, one palette per weather.
 */
import type { Team, Weather } from '../rules/index.ts';
import { CONFIG } from '../rules/index.ts';

/** The same numbers every time, so a drawing does not change between two draws. */
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const point = (angle: number, r: number) => `${(Math.cos(angle) * r).toFixed(1)} ${(Math.sin(angle) * r).toFixed(1)}`;

// ---------- Trees from above, as in the cards ----------
const round = (r: number, lobes: number, turn = 0) => {
  const step = (2 * Math.PI) / lobes;
  return `M${point(turn, r * 0.84)}${range(lobes).map((i) => `Q${point(turn + step * (i + 0.5), r * 1.22)} ${point(turn + step * (i + 1), r * 0.84)}`).join('')}Z`;
};
const spiky = (r: number, tips: number, turn = 0) =>
  `M${range(tips * 2).map((i) => point(turn + (Math.PI * i) / tips, i % 2 ? r * 0.62 : r)).join('L')}Z`;
const TONES: Record<Team, [string, string, string]> = {
  native: ['#1F6B35', '#3B9447', '#8CCB5A'],
  exotic: ['#82B9B1', '#B9DFD2', '#F0FAF3'],
};
function crown(team: Team, x: number, y: number, r: number, turn = 0, delay = 0): string {
  const [shape, n] = team === 'native' ? [round, 8] : [spiky, 12];
  const [dark, middle, light] = TONES[team];
  return `<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)})"><g class="crown" style="animation-delay:${delay}ms">
    <path d="${shape(r, n, turn)}" transform="translate(${r * 0.12} ${r * 0.16})" fill="#0b1f1a" opacity=".38"/><path d="${shape(r, n, turn)}" fill="${dark}"/>
    <path transform="translate(${-r * 0.08} ${-r * 0.1})" d="${shape(r * 0.66, n - 1, turn + 0.3)}" fill="${middle}"/>
    <path transform="translate(${-r * 0.2} ${-r * 0.24})" d="${shape(r * 0.3, 6, turn)}" fill="${light}"/></g></g>`;
}

const url = (width: number, height: number, content: string, box = `0 0 ${width} ${height}`) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${width}" height="${height}">${content}</svg>`)}")`;

// ---------- Shapes the stylesheet uses ----------
/** The edge of the forest around the clearing, as a mask. It repeats every 120 pixels. */
function fringe(team: Team, side: 'down' | 'up' | 'left'): string {
  const trees = ([[10, 17], [42, 21], [76, 16], [104, 20], [130, 17], [-16, 20]] as const).map(([x, r], i) =>
    `<path transform="translate(${x} ${6 + (i % 2) * 2})" d="${team === 'native' ? round(r, 8, i) : spiky(r + 3, 12, i)}"/>`).join('');
  const turn = { down: '', up: 'translate(0 34) scale(1 -1)', left: 'translate(34 0) rotate(90)' }[side];
  return url(side === 'left' ? 34 : 120, side === 'left' ? 120 : 34, `<g transform="${turn}">${trees}</g>`);
}
for (const team of ['native', 'exotic'] as const) {
  const set = (name: string, value: string) => document.documentElement.style.setProperty(`--${name}`, value);
  set(`crown-${team}`, url(100, 100, crown(team, 0, 0, team === 'native' ? 44 : 49), '-50 -50 100 100'));
  for (const side of ['down', 'up', 'left'] as const) set(`fringe-${team}-${side}`, fringe(team, side));
}

// ---------- The ground ----------
/** Side of the square that repeats, in board units: a tree takes 100. `style.css` has it too. */
const TILE = 1000;
/** Tones of the ground, from the lightest to the darkest, and of what lies on it. */
const SOIL: Record<Weather | 'none', { patch: string; line: string; pool?: string; shine?: string }> = {
  none: { patch: '#82a54c', line: '#6c8f3c' },
  rain: { patch: '#42827d', line: '#2f6a6b', pool: '#2b6d8c', shine: '#bff0ff' },
  drought: { patch: '#d39d4b', line: '#9c6527' },
  heat: { patch: '#e87836', line: '#c9531f' },
  mud: { patch: '#845733', line: '#5d3a20', pool: '#50311b', shine: '#c89866' },
  spring: { patch: '#82c558', line: '#5ba13d' },
  frost: { patch: '#b9dbe8', line: '#8fc0d6' },
  hail: { patch: '#71859f', line: '#9fb2c6' },
  dew: { patch: '#90d4b1', line: '#74bf9b' },
  regrowth: { patch: '#4c3e35', line: '#30261f' },
};

const DEW = { tufts: 44, lights: 4 };
const BLADES = 'M0 0l-7 -12m7 12l0 -17m0 17l7 -12';
/** Where the drops hang from a tuft of grass: from one or two of its blades. */
const drops = (i: number) => ([[-7, -12], [0, -17], [7, -12]] as const).filter((_, k) => (i + k) % 3 > (i % 2));

function ground(weather: Weather | 'none', light?: number): string {
  const r = seeded(7);
  const { patch, line, pool, shine } = SOIL[weather];
  /** Scatters drawings. Whatever crosses an edge is drawn on the other side too, so the square repeats without a seam. */
  const scatter = (n: number, reach: number, draw: (i: number) => string) => range(n).map((i) => {
    const [x, y, drawing] = [r() * TILE, r() * TILE, draw(i)];
    const around = (c: number) => [c, ...(c < reach ? [c + TILE] : []), ...(c > TILE - reach ? [c - TILE] : [])];
    return around(x).flatMap((a) => around(y).map((b) => `<g transform="translate(${a.toFixed(0)} ${b.toFixed(0)})">${drawing}</g>`)).join('');
  }).join('');
  const blob = (size: number, tone: string, turn: number) => `<path transform="scale(1.5 1) rotate(${turn % 90})" d="${round(size, 7)}" fill="${tone}"/>`;
  const patches = scatter(15, 260, (i) => blob(50 + (i % 4) * 26, patch, i * 37));
  // The same tufts as below, because the numbers are the same, with the light of some of them and nothing else.
  if (light !== undefined) {
    return `<defs><radialGradient id="l"><stop stop-color="#f4fffb"/><stop offset=".3" stop-color="#e2fff5" stop-opacity=".55"/><stop offset="1" stop-color="#e2fff5" stop-opacity="0"/></radialGradient></defs>${
      scatter(DEW.tufts, 40, (i) => (i % DEW.lights === light ? drops(i).slice(0, 1).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="17" fill="url(#l)"/>`).join('') : ''))}`;
  }
  const tufts = () => scatter(50, 20, () => `<path d="M0 0l-5 -11m5 11l0 -15m0 15l5 -11" stroke="${line}" stroke-width="2.5" stroke-linecap="round" fill="none"/>`);
  const pools = () => scatter(9, 200, (i) => {
    const s = 30 + (i % 3) * 18;
    return `${blob(s, pool!, i * 53)}<path d="M${-s * 0.5} ${-s * 0.45}Q0 ${-s * 0.75} ${s * 0.5} ${-s * 0.45}" fill="none" stroke="${shine}" stroke-width="5" stroke-linecap="round"/>`;
  });
  switch (weather) {
    case 'rain': return patches + tufts() + pools();
    case 'mud': return patches + pools();
    case 'drought': case 'heat': {
      // A net of cracks: a grid with its corners moved around, which goes on into the next square.
      const n = 9;
      const side = TILE / n;
      const moved = range(n * n).map(() => [(r() - 0.5) * side * 0.7, (r() - 0.5) * side * 0.7] as const);
      const corner = (x: number, y: number) => {
        const [dx, dy] = moved[((y + n) % n) * n + ((x + n) % n)]!;
        return [(x + 0.5) * side + dx, (y + 0.5) * side + dy] as const;
      };
      const crack = (a: readonly [number, number], b: readonly [number, number]) =>
        `M${a[0].toFixed(0)} ${a[1].toFixed(0)}L${((a[0] + b[0]) / 2 + 9).toFixed(0)} ${((a[1] + b[1]) / 2 - 8).toFixed(0)}L${b[0].toFixed(0)} ${b[1].toFixed(0)}`;
      const cracks = range(n + 1).flatMap((y) => range(n + 1).map((x) => {
        const open = (((y + n - 1) % n) * n + ((x + n - 1) % n)) % 5 > 0;
        return crack(corner(x - 1, y - 1), corner(x, y - 1)) + (open ? crack(corner(x - 1, y - 1), corner(x - 1, y)) : '');
      })).join('');
      return `${patches}<path d="${cracks}" fill="none" stroke="${line}" stroke-width="${weather === 'heat' ? 4 : 8}" stroke-linejoin="round" stroke-linecap="round"/>`;
    }
    case 'spring': return patches + tufts() + scatter(46, 30, (i) =>
      `<g transform="scale(${0.8 + (i % 3) * 0.3})">${range(5).map((k) => `<circle cx="${(Math.cos(k * 1.257) * 8).toFixed(1)}" cy="${(Math.sin(k * 1.257) * 8).toFixed(1)}" r="6" fill="${['#ff8fb8', '#fff', '#ffd94f'][i % 3]}"/>`).join('')}<circle r="5" fill="${i % 3 === 2 ? '#e8743b' : '#f2b42c'}"/></g>`);
    case 'frost': case 'hail': return patches + scatter(28, 40, (i) =>
      `<g transform="rotate(${i * 17}) scale(${0.7 + (i % 3) * 0.5})" stroke="${line}" stroke-width="3.5" stroke-linecap="round" fill="none">${range(3).map((k) => `<path transform="rotate(${k * 60})" d="M-16 0H16M-11 -5L-6 0L-11 5M11 -5L6 0L11 5"/>`).join('')}</g>`);
    case 'dew': return patches + scatter(DEW.tufts, 40, (i) => `<path d="${BLADES}" stroke="${line}" stroke-width="2.5" stroke-linecap="round" fill="none"/>${
      drops(i).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="#d3f3ea"/><circle cx="${x + 1}" cy="${y + 1}" r="2.4" fill="#a9dfd9"/>`).join('')}`);
    case 'regrowth': return patches + scatter(17, 50, () =>
      '<circle r="21" fill="#120d0a"/><circle r="15" fill="#6b4a30"/><circle r="9" fill="#8d6541"/><path d="M0 2C-22 2 -26 -12 -26 -20C-10 -20 0 -12 0 2C0 -16 12 -26 30 -24C30 -8 18 2 0 2Z" fill="#9be15a"/>');
    default: return patches + tufts();
  }
}

// ---------- The sky ----------
/** What falls or drifts, in front of the ground. It stays still when the board moves. */
function sky(weather: Weather | 'none'): string {
  const r = seeded(3);
  const bits = (n: number, ms: number, cls: (i: number) => string = () => '') => range(n).map((i) =>
    `<i class="${cls(i)}" style="left:${(r() * 104 - 4).toFixed(1)}%;top:${(r() * 100).toFixed(1)}%;animation-duration:${(ms * (0.8 + r() * 0.5)).toFixed(0)}ms;animation-delay:${(-r() * ms * 2).toFixed(0)}ms;--s:${(0.6 + r() * 0.9).toFixed(2)}"></i>`).join('');
  switch (weather) {
    case 'rain': return bits(22, 620, () => 'streak') + bits(12, 1500, () => 'ripple');
    case 'hail': return bits(26, 900);
    case 'frost': return bits(34, 7000);
    case 'spring': return bits(20, 8000);
    case 'drought': return bits(12, 5000);
    case 'heat': return '<b></b><b></b>';
    case 'regrowth': return bits(20, 5200);
    // The dew shines on the ground, and the mud and the days without weather are still.
    default: return '';
  }
}

/** The winning forest, closing in from both sides. */
function grove(team: Team): string {
  const r = seeded(31);
  return ['west', 'east'].map((side) => `<svg class="grove ${side}" viewBox="0 0 120 800" preserveAspectRatio="xMinYMid slice" aria-hidden="true">${
    range(26).map((i) => crown(team, r() * 78 - 12, i * 31 + r() * 14, 34 + r() * 24, r() * 6, (i * 7 % 26) * 45)).join('')}</svg>`).join('');
}

/** Everything under the trees of a game. `winner` is there only at the end. */
export function scene(weather: Weather | null, winner: Team | null = null): string {
  const now = weather ?? 'none';
  const layer = (cls: string, content: string) => `<div class="${cls}" style='background-image:${url(TILE, TILE, content)}'></div>`;
  // The light of the dew goes with the ground, on its own drops, a few of them at a time.
  const lights = now === 'dew' ? range(DEW.lights).map((i) => layer('ground light', ground(now, i))).join('') : '';
  return `${layer('ground', ground(now))}${lights}<div class="sky">${sky(now)}</div>${winner ? grove(winner) : ''}`;
}

/** Two forests with a clearing between them, in any weather, and the title over it. */
export function cover(title: string): { weather: Weather; art: string } {
  const all = CONFIG.weather.cards;
  const weather = all[Math.floor(Math.random() * all.length)]!;
  const r = seeded(17);
  const edge = (x: number) => 400 + (x - 400) * 0.35;
  const trees = range(150).map(() => ({ x: r() * 900 - 50, y: r() * 900 - 50, size: 42 + r() * 34 }))
    .filter(({ x, y }) => Math.abs(y - edge(x)) > 165)
    .sort((a, b) => a.y - b.y)
    .map(({ x, y, size }) => crown(y < edge(x) ? 'native' : 'exotic', x, y, size, r() * 6)).join('');
  return {
    weather,
    art: `<div class="scene">${scene(weather)}</div><svg viewBox="0 0 800 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${trees}</svg>${title}`,
  };
}
