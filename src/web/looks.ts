/**
 * Three ways the whole game could look, to compare them while playing. Each one is a stylesheet block in `looks.css`
 * plus the drawings here: what lies under the board, the cover and what happens when someone wins.
 */
import type { Team, Weather } from '../rules/index.ts';

export const LOOKS = ['weather', 'park', 'march'] as const;
export type Look = (typeof LOOKS)[number];

/** The same numbers every time, so a drawing does not change between two draws. */
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const at = (a: number, r: number) => `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

// ---------- Trees from above, as in the cards ----------
const round = (r: number, lobes: number, turn = 0) => {
  const step = (2 * Math.PI) / lobes;
  return `M${at(turn, r * 0.84)}${range(lobes).map((i) => `Q${at(turn + step * (i + 0.5), r * 1.22)} ${at(turn + step * (i + 1), r * 0.84)}`).join('')}Z`;
};
const spiky = (r: number, tips: number, turn = 0) =>
  `M${range(tips * 2).map((i) => at(turn + (Math.PI * i) / tips, i % 2 ? r * 0.62 : r)).join('L')}Z`;
const TONES: Record<Team, string[]> = {
  native: ['#1F6B35', '#3B9447', '#8CCB5A'],
  exotic: ['#82B9B1', '#B9DFD2', '#F0FAF3'],
};
export function crown(team: Team, x: number, y: number, r: number, turn = 0, more = ''): string {
  const shape = team === 'native' ? round : spiky;
  const n = team === 'native' ? 8 : 12;
  const [a, b, c] = TONES[team];
  return `<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)})"${more}><path d="${shape(r, n, turn)}" transform="translate(${r * 0.12} ${r * 0.16})" fill="#0b1f1a" opacity=".38"/>
    <path d="${shape(r, n, turn)}" fill="${a}"/><path transform="translate(${-r * 0.08} ${-r * 0.1})" d="${shape(r * 0.66, n - 1, turn + 0.3)}" fill="${b}"/>
    <path transform="translate(${-r * 0.2} ${-r * 0.24})" d="${shape(r * 0.3, 6, turn)}" fill="${c}"/></g>`;
}

const picture = (cls: string, view: string, content: string, fit = 'xMidYMid slice') =>
  `<svg class="${cls}" viewBox="${view}" preserveAspectRatio="${fit}" aria-hidden="true">${content}</svg>`;
const url = (view: string, size: string, content: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}" ${size} preserveAspectRatio="none">${content}</svg>`)}")`;

// ---------- Textures the stylesheet uses ----------
function planks(): string {
  const r = seeded(11);
  const tones = ['#7b4a26', '#85522b', '#734422'];
  return url('0 0 480 168', 'width="480" height="168"', tones.map((tone, i) => {
    const y = i * 56;
    const grain = range(9).map((k) => {
      const g = y + 5 + k * 5.6;
      const [p, q] = [(r() - 0.5) * 7, (r() - 0.5) * 7];
      return `<path d="M0 ${g}C120 ${g + p} 200 ${g + q} 240 ${g}S400 ${g - p} 480 ${g}" fill="none" stroke="${k % 3 ? '#5f3719' : '#9a6537'}" stroke-width="${0.8 + r()}" opacity=".55"/>`;
    }).join('');
    const kx = 60 + r() * 360;
    return `<rect y="${y}" width="480" height="56" fill="${tone}"/>${grain}<ellipse cx="${kx}" cy="${y + 28}" rx="13" ry="6" fill="#64391a"/><ellipse cx="${kx}" cy="${y + 28}" rx="7" ry="3" fill="#532d13"/>
      <rect y="${y}" width="480" height="2" fill="#b07a47" opacity=".7"/><rect y="${y + 53}" width="480" height="3" fill="#35200f"/>`;
  }).join(''));
}
/** The edge of the forest around the clearing, as a mask: 120 wide, with the trees poking out downwards. */
const fringe = (team: Team, side: 'down' | 'up' | 'left') => {
  const shapes = ([[10, 17], [42, 21], [76, 16], [104, 20], [130, 17], [-16, 20]] as const).map(([x, r], i) =>
    `<path transform="translate(${x} ${6 + (i % 2) * 2})" d="${team === 'native' ? round(r, 8, i) : spiky(r + 3, 12, i)}"/>`).join('');
  const turn = { down: '', up: 'translate(0 34) scale(1 -1)', left: 'translate(34 0) rotate(90)' }[side];
  return side === 'left'
    ? url('0 0 34 120', 'width="34" height="120"', `<g transform="${turn}">${shapes}</g>`)
    : url('0 0 120 34', 'width="120" height="34"', `<g transform="${turn}">${shapes}</g>`);
};
const wave = url('0 0 120 16', 'width="120" height="16"', '<path d="M0 0H120V7C100 18 84 15 60 8S20 0 0 7Z"/>');
const badge = (team: Team) => url('-50 -50 100 100', 'width="100" height="100"', crown(team, 0, 0, team === 'native' ? 44 : 49));

const textures: Record<string, string> = {
  planks: planks(), wave, 'badge-native': badge('native'), 'badge-exotic': badge('exotic'),
  ...Object.fromEntries((['native', 'exotic'] as const).flatMap((t) => (['down', 'up', 'left'] as const).map((s) => [`fringe-${t}-${s}`, fringe(t, s)]))),
};
for (const [name, value] of Object.entries(textures)) document.documentElement.style.setProperty(`--${name}`, value);

// ---------- What lies under the board ----------
type Sky = Weather | 'none';

/** Things that fall or drift. They only change their transform and opacity. */
const bits = (n: number, seed: number, make: (r: () => number, i: number) => string) => {
  const r = seeded(seed);
  return `<div class="bits">${range(n).map((i) => make(r, i)).join('')}</div>`;
};
const bit = (r: () => number, ms: number, more = '') =>
  `<i style="left:${(r() * 104 - 4).toFixed(1)}%;top:${(r() * 100).toFixed(1)}%;animation-duration:${(ms * (0.8 + r() * 0.5)).toFixed(0)}ms;animation-delay:${(-r() * ms * 2).toFixed(0)}ms;${more}"></i>`;

function ground(sky: Sky): string {
  const r = seeded(7);
  const some = (n: number, f: (x: number, y: number, i: number) => string) => range(n).map((i) => f(r() * 800, r() * 800, i)).join('');
  const patch = (x: number, y: number, s: number, tone: string) =>
    `<path transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) scale(1.5 1) rotate(${(x % 90).toFixed(0)})" d="${round(s, 7)}" fill="${tone}"/>`;
  const patches = some(12, (x, y, i) => patch(x, y, 50 + (i % 4) * 26, 'var(--ground-2)'));
  const tufts = some(46, (x, y) => `<path d="M${x.toFixed(0)} ${y.toFixed(0)}l-5 -11m5 11l0 -15m0 15l5 -11" stroke="var(--ground-3)" stroke-width="2.5" stroke-linecap="round" fill="none"/>`);
  switch (sky) {
    case 'drought': case 'heat': {
      // A net of cracks: a loose grid whose corners are moved around.
      const n = 9;
      const p = range(n * n).map((i) => [(i % n) * 105 - 20 + (r() - 0.5) * 74, Math.floor(i / n) * 105 - 20 + (r() - 0.5) * 74]);
      const cracks = p.flatMap(([x, y], i) => [(i % n) < n - 1 ? p[i + 1] : null, i + n < p.length && (i * 7) % 5 ? p[i + n] : null]
        .filter((q) => !!q).map((q) => `M${x!.toFixed(0)} ${y!.toFixed(0)}L${((x! + q![0]!) / 2 + 9).toFixed(0)} ${((y! + q![1]!) / 2 - 8).toFixed(0)}L${q![0]!.toFixed(0)} ${q![1]!.toFixed(0)}`)).join('');
      return patches + `<path d="${cracks}" fill="none" stroke="var(--ground-3)" stroke-width="${sky === 'heat' ? 4 : 8}" stroke-linejoin="round"/>`;
    }
    case 'mud': case 'rain':
      return patches + (sky === 'rain' ? tufts : '') + some(9, (x, y, i) => {
        const s = 34 + (i % 3) * 22;
        return patch(x, y, s, 'var(--pool)') + `<path transform="translate(${(x - s * 0.5).toFixed(0)} ${(y - s * 0.45).toFixed(0)})" d="M0 0Q${s * 0.5} ${-s * 0.3} ${s} 0" fill="none" stroke="var(--shine)" stroke-width="5" stroke-linecap="round"/>`;
      });
    case 'spring':
      return patches + tufts + some(44, (x, y, i) => `<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) scale(${0.8 + (i % 3) * 0.3})">${range(5).map((k) => `<circle cx="${(Math.cos(k * 1.257) * 8).toFixed(1)}" cy="${(Math.sin(k * 1.257) * 8).toFixed(1)}" r="6" fill="${['#ff8fb8', '#fff', '#ffd94f'][i % 3]}"/>`).join('')}<circle r="5" fill="${i % 3 === 2 ? '#e8743b' : '#f2b42c'}"/></g>`);
    case 'frost': case 'hail':
      return patches + some(26, (x, y, i) => `<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${i * 17}) scale(${0.7 + (i % 3) * 0.5})" stroke="var(--ground-3)" stroke-width="3.5" stroke-linecap="round">${range(3).map((k) => `<path transform="rotate(${k * 60})" d="M-16 0H16M-11 -5L-6 0L-11 5M11 -5L6 0L11 5"/>`).join('')}</g>`);
    case 'dew':
      return patches + tufts + some(40, (x, y, i) => `<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) scale(${0.6 + (i % 4) * 0.3})"><circle r="11" fill="#dffcff" opacity=".85"/><circle cx="2" cy="3" r="8" fill="#8fdbe8"/><circle cx="-4" cy="-4" r="3" fill="#fff"/></g>`);
    case 'regrowth':
      return patches + some(13, (x, y) => `<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)})"><circle r="21" fill="#120d0a"/><circle r="15" fill="#6b4a30"/><circle r="9" fill="#8d6541"/><path d="M0 2C-22 2 -26 -12 -26 -20C-10 -20 0 -12 0 2C0 -16 12 -26 30 -24C30 -8 18 2 0 2Z" fill="#9be15a"/></g>`);
    default: return patches + tufts;
  }
}

function weatherBits(sky: Sky): string {
  switch (sky) {
    case 'rain': return bits(34, 3, (r, i) => bit(r, i % 3 ? 620 : 1500, `--s:${(0.7 + r()).toFixed(2)}`).replace('<i', i % 3 ? '<i class="streak"' : '<i class="ripple"'));
    case 'hail': return bits(26, 5, (r) => bit(r, 900, `--s:${(0.6 + r() * 0.9).toFixed(2)}`));
    case 'frost': return bits(34, 9, (r) => bit(r, 7000, `--s:${(0.5 + r()).toFixed(2)}`));
    case 'spring': return bits(20, 4, (r) => bit(r, 8000, `--s:${(0.7 + r() * 0.8).toFixed(2)}`));
    case 'drought': return bits(12, 6, (r) => bit(r, 5000, `--s:${(0.6 + r()).toFixed(2)}`));
    case 'heat': return '<div class="bits"><b></b><b></b></div>';
    case 'regrowth': case 'dew': return bits(20, 8, (r) => bit(r, 5200, `--s:${(0.6 + r()).toFixed(2)}`));
    default: return '<div class="bits"><b></b><b></b><b></b></div>';
  }
}

/** A map of hills with their height lines, a river and a trail. */
const map = (() => {
  const hills = [[190, 210, 150, 1], [620, 330, 190, 1.25], [300, 640, 170, 0.95], [760, 760, 160, 1], [60, 480, 110, 0.5], [520, 40, 110, 0.55]] as const;
  const height = (x: number, y: number) => hills.reduce((h, [a, b, s, k]) => h + k * Math.exp(-((x - a) ** 2 + (y - b) ** 2) / (2 * s * s)), Math.sin(x / 70) * Math.cos(y / 84) * 0.045);
  const step = 16;
  const lines = ['', ''];
  for (let level = 1; level <= 24; level++) {
    const h = level * 0.055;
    let d = '';
    for (let x = 0; x < 800; x += step) for (let y = 0; y < 800; y += step) {
      const c = [[x, y], [x + step, y], [x + step, y + step], [x, y + step]] as const;
      const v = c.map(([a, b]) => height(a, b) - h);
      const cuts = range(4).flatMap((i) => {
        const j = (i + 1) % 4;
        if (v[i]! > 0 === v[j]! > 0) return [];
        const t = v[i]! / (v[i]! - v[j]!);
        return [`${(c[i]![0] + (c[j]![0] - c[i]![0]) * t).toFixed(1)} ${(c[i]![1] + (c[j]![1] - c[i]![1]) * t).toFixed(1)}`];
      });
      for (let k = 0; k + 1 < cuts.length; k += 2) d += `M${cuts[k]}L${cuts[k + 1]}`;
    }
    lines[level % 4 ? 0 : 1] += d;
  }
  return `<rect width="800" height="800" fill="#e7d6a9"/>${hills.slice(0, 4).map(([x, y, s]) => `<path transform="translate(${x} ${y})" d="${round(s * 1.15, 9, x)}" fill="#d5cd92"/>`).join('')}
    <path d="M-20 360C120 330 210 420 330 400S480 180 560 150S720 130 820 40" fill="none" stroke="#5aa5b8" stroke-width="15"/><path d="M330 400C400 480 500 520 560 620S640 740 640 820" fill="none" stroke="#5aa5b8" stroke-width="10"/>
    <path d="${lines[0]}" fill="none" stroke="#a9793f" stroke-width="1.6" opacity=".75"/><path d="${lines[1]}" fill="none" stroke="#8d5d28" stroke-width="3" opacity=".8"/>
    <path d="M40 820C80 700 170 720 190 600S90 500 170 420S420 300 400 200S250 90 300 -20" fill="none" stroke="#c23b22" stroke-width="5" stroke-dasharray="14 11"/>
    <path d="M266 0V800M533 0V800" stroke="#fff6da" stroke-width="5" opacity=".55"/><path d="M270 0V800M537 0V800M0 403H800" stroke="#7c5a2c" stroke-width="3" opacity=".28"/><path d="M0 400H800" stroke="#fff6da" stroke-width="5" opacity=".55"/>`;
})();
const compass = `<g fill="#35200f"><circle r="46" fill="none" stroke="#35200f" stroke-width="3"/><path d="M0 -40L10 0L0 40L-10 0Z" fill="#fff6da" stroke="#35200f" stroke-width="2"/><path d="M0 -40L10 0H-10Z" fill="#c23b22"/><path d="M-40 0L0 -6V6ZM40 0L0 -6V6Z"/></g>`;

const PAPERS = ['#DCE48F', '#fff', '#24474B', '#ffd23f', '#B9DFD2'];
const papers = (n: number, seed: number) => bits(n, seed, (r, i) => bit(r, 5200, `--s:${(0.7 + r() * 0.8).toFixed(2)};background:${PAPERS[i % 5]}`));
const rays = `<g transform="translate(400 400)">${range(14).map((i) => `<path d="M0 0L${at((i * Math.PI) / 7, 900)}L${at(((i + 0.5) * Math.PI) / 7, 900)}Z" fill="#e63a6d"/>`).join('')}</g>`;
const litter = (() => {
  const r = seeded(21);
  return range(70).map((i) => `<rect transform="translate(${(r() * 800).toFixed(0)} ${(r() * 800).toFixed(0)}) rotate(${(r() * 180).toFixed(0)})" width="${i % 2 ? 9 : 14}" height="8" fill="${PAPERS[i % 5]}"/>`).join('');
})();

/** What is under everything during a game. `winner` is there only at the end. */
export function scene(look: Look, weather: Weather | null, winner: Team | 'tie' | null): string {
  const party = winner && winner !== 'tie' ? winner : null;
  switch (look) {
    case 'weather': return picture('ground', '0 0 800 800', ground(weather ?? 'none')) + weatherBits(weather ?? 'none') + (party ? grove(party) : '');
    case 'park': return picture('ground', '0 0 800 800', map) + picture('compass', '-50 -50 100 100', compass, 'xMidYMid meet');
    case 'march': return picture('ground', '0 0 800 800', `<rect width="800" height="800" fill="#f2507f"/>${rays}${litter}`) + (party ? grove(party) + papers(46, 12) : '');
  }
}

/** The winning forest closing in on the board from the sides. */
function grove(team: Team): string {
  const r = seeded(31);
  const side = (cls: string) => picture(`grove ${cls}`, '0 0 120 800', range(26).map((i) =>
    crown(team, r() * 78 - 12, i * 31 + r() * 14, 34 + r() * 24, r() * 6, ` style="--d:${(i % 9) * 90}ms"`)).join(''), cls === 'west' ? 'xMinYMid slice' : 'xMinYMid slice');
  return side('west') + side('east');
}

// ---------- The cover ----------
const TITLE = ['El Monte', 'que marcha'];

export function cover(look: Look): string {
  const r = seeded(17);
  const title = `<h1>${TITLE.map((t) => `<span>${t}</span>`).join(' ')}</h1>`;
  if (look === 'weather') {
    // Two forests with a clearing between them, where the title and the weather are.
    const trees = range(150).map(() => ({ x: r() * 900 - 50, y: r() * 900 - 50, s: 42 + r() * 34 }))
      .filter(({ x, y }) => Math.abs(y - 400 - (x - 400) * 0.35) > 165)
      .sort((a, b) => a.y - b.y)
      .map(({ x, y, s }) => crown(y < 400 + (x - 400) * 0.35 ? 'native' : 'exotic', x, y, s, r() * 6)).join('');
    return `<div class="scene" data-weather="rain">${scene('weather', 'rain', null)}</div>${picture('trees', '0 0 800 800', trees)}${title}`;
  }
  if (look === 'park') {
    const pines = (y: number, n: number, s: number, tone: string) => range(n).map((i) => {
      const x = (i + r() * 0.7) * (840 / n) - 20;
      const h = s * (0.8 + r() * 0.5);
      return `<path transform="translate(${x.toFixed(0)} ${y + r() * 16})" d="M0 ${-h}L${h * 0.2} ${-h * 0.62}H${h * 0.11}L${h * 0.28} ${-h * 0.28}H${h * 0.15}L${h * 0.34} 10H${-h * 0.34}L${-h * 0.15} ${-h * 0.28}H${-h * 0.28}L${-h * 0.11} ${-h * 0.62}H${-h * 0.2}Z" fill="${tone}"/>`;
    }).join('');
    const bushes = range(24).map((i) => `<path transform="translate(${i * 36 - 10} ${775 + r() * 20})" d="${round(40 + r() * 22, 8, i)}" fill="${['#173f2c', '#1f5236', '#123325'][i % 3]}"/>`).join('');
    return picture('trees', '0 0 800 800', `<defs><linearGradient id="dusk" x2="0" y2="1"><stop offset="0" stop-color="#2f7f9b"/><stop offset=".55" stop-color="#f4c56a"/><stop offset="1" stop-color="#f0924c"/></linearGradient></defs>
      <rect width="800" height="800" fill="url(#dusk)"/><circle cx="590" cy="330" r="64" fill="#fff0b8"/>
      <path d="M-20 470L110 300L190 380L330 170L440 340L520 270L640 400L720 330L830 460V800H-20Z" fill="#5d7f93"/><path d="M330 170L270 262L310 250L340 290L370 245L400 278ZM110 300L74 348L104 340L126 362L150 340ZM520 270L484 303L512 300L530 322L560 312Z" fill="#fff7e2"/>
      <path d="M-20 540Q160 420 330 510T640 480T830 520V800H-20Z" fill="#3a6a62"/>${pines(600, 26, 88, '#2a5a4b')}<path d="M-20 600H830V800H-20Z" fill="#2a5a4b"/>${pines(690, 18, 132, '#1c4736')}<path d="M-20 690H830V800H-20Z" fill="#1c4736"/>${bushes}`)
      + `<div class="sign">${title}</div>`;
  }
  // Two marches seen from above, face to face.
  const march = (['native', 'exotic'] as const).map((team, side) => {
    const crowd = range(64).map(() => ({ x: r() * 860 - 30, d: r() ** 0.8 * 330 })).sort((a, b) => a.d - b.d)
      .map(({ x, d }, i) => crown(team, x, side ? 800 - d + 50 : d - 50, 36 + r() * 22, r() * 6, ` class="walker-${i % 3}"`)).join('');
    return `<g class="crowd ${team}">${crowd}</g>`;
  }).join('');
  return picture('trees', '0 0 800 800', `<rect width="800" height="800" fill="#f2507f"/>${rays}${litter}${march}`) + title + papers(18, 5);
}
