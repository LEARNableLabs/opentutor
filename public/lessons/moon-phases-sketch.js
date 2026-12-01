// #363: original hand-drawn artwork for the Moon-phases lesson. The wobble is a
// fixed function of position, so the lines look sketched but never flicker.
import { moonPhases, moonPosition } from './moon-phases-script.js';

const ink = '#26231f';
const paper = '#fbf6e9';
const night = '#46545f';
const moonlight = '#f9df9c';
const gold = '#ffcc65';
const sea = '#8cc4dc';

const wobble = (turn, seed) => 0.65 * Math.sin(3 * turn + seed) + 0.35 * Math.sin(7 * turn + 2.3 * seed);
const point = (x, y) => `${x.toFixed(1)} ${y.toFixed(1)}`;

// A loop drawn by hand runs slightly past its start and misses it.
function loop(cx, cy, rx, ry, seed, jitter = 1.2) {
  const points = Array.from({ length: 49 }, (_, i) => {
    const turn = i / 44 * 2 * Math.PI;
    const offset = jitter * (wobble(turn, seed) + i / 96);
    return point(cx + (rx + offset) * Math.cos(turn + seed), cy + (ry + offset) * Math.sin(turn + seed));
  });
  return `M ${points.join(' L ')}`;
}

function line(x1, y1, x2, y2, seed) {
  const bend = 3.5 * Math.sin(seed * 5);
  return `M ${point(x1, y1)} Q ${point((x1 + x2) / 2 + bend, (y1 + y2) / 2 - bend)} ${point(x2, y2)}`;
}

const pen = (d, { color = ink, width = 1.8, fill = 'none', dash = '' } = {}) =>
  `<path d="${d}" fill="${fill}" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${dash && ` stroke-dasharray="${dash}"`}/>`;

// Two passes that do not quite meet read as pencil going round again.
const circled = (cx, cy, rx, ry, seed, jitter, fill) =>
  `${pen(loop(cx, cy, rx, ry, seed, jitter), { fill })}${pen(loop(cx, cy, rx, ry, seed + 2, jitter), { width: 0.9 })}`;

const label = (x, y, text, size = 19) =>
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="${ink}" font-size="${size}" font-style="italic" text-anchor="middle">${text}</text>`;

// The lit limb is a semicircle. Its terminator is an ellipse whose width
// follows the projected sunlight direction, collapsing to a line at quarter.
export function moonDisk({ fraction, limb }, radius) {
  let lit = '';
  if (fraction >= 1) lit = `<circle r="${radius}" fill="${moonlight}"/>`;
  else if (fraction > 0) {
    const width = Math.abs(1 - 2 * fraction) * radius;
    const outer = limb > 0 ? 1 : 0;
    const inner = fraction > 0.5 ? outer : 1 - outer;
    lit = `<path fill="${moonlight}" d="M 0 -${radius}
      A ${radius} ${radius} 0 0 ${outer} 0 ${radius}
      A ${width} ${radius} 0 0 ${inner} 0 -${radius} Z"/>`;
  }
  return `<circle r="${radius}" fill="${night}"/>${lit}${pen(loop(0, 0, radius, radius, 1, radius / 18), { width: radius / 16 })}
    ${pen(loop(0, 0, radius, radius, 4, radius / 18), { width: radius / 32 })}`;
}

export const hiddenDisk = (radius) =>
  `${pen(loop(0, 0, radius, radius, 2, 1), { dash: '5 5' })}${label(0, 10, '?', 30)}`;

const place = (angle) => {
  const { x, y } = moonPosition(angle);
  return { x: 240 + x * 106, y: 124 - y * 93 };
};

// A stick figure on Earth turns to face the Moon.
function observer(angle) {
  return `<g transform="translate(240 124) rotate(${90 - angle})">
    ${pen(loop(0, -47, 5, 5, 4, 0.5), { fill: paper })}
    ${pen(`${line(0, -42, 0, -34, 1)} ${line(0, -34, -5, -27, 2)} ${line(0, -34, 5, -27, 3)} ${line(0, -39, -6, -36, 4)} ${line(0, -39, 6, -44, 5)}`)}
  </g>`;
}

export function orbitDiagram(angle, { predicting = false, labels = false } = {}) {
  const moon = place(angle);
  const target = place(moonPhases.startAngle);
  const name = place(angle - 25); // trails the Moon, clear of the observer's line of sight
  const arrows = [102, 124, 146].map((y, i) =>
    pen(`${line(404, y, 368, y, i + 1)} M 377 ${y - 6} L 368 ${y} L 378 ${y + 5}`, { color: '#9a6200' })).join('');
  const rays = Array.from({ length: 9 }, (_, i) => {
    const turn = i * 2 * Math.PI / 9;
    return line(442 + 30 * Math.cos(turn), 124 + 30 * Math.sin(turn), 442 + 37 * Math.cos(turn), 124 + 37 * Math.sin(turn), i);
  }).join(' ');
  const dusk = `M 240 96 A 28 28 0 0 0 240 152 Z`;
  return `${circled(442, 124, 23, 23, 3, 2, gold)}${pen(rays, { color: '#9a6200' })}${arrows}
    ${pen(loop(240, 124, 106, 93, 5, 3), { color: '#6d675d', width: 1.4, dash: '9 6' })}
    ${pen(loop(240, 124, 28, 28, 6, 1.5), { fill: sea })}
    <path d="${dusk}" fill="${night}" opacity="0.65"/>
    ${pen(loop(240, 124, 28, 28, 8, 1.5), { width: 0.9 })}
    ${observer(angle)}
    ${predicting ? pen(loop(target.x, target.y, 20, 20, 7), { color: '#9a6200', width: 2.5 }) : ''}
    <g transform="translate(${point(moon.x, moon.y)})">${moonDisk({ fraction: 0.5, limb: 1 }, 12)}</g>
    ${labels ? `${label(442, 182, 'Sun')}${label(416, 70, 'sunlight')}${label(240, 173, 'Earth')}
      ${label(240 + (name.x - 240) * 0.76, 130 + (name.y - 124) * 0.76, 'Moon')}` : ''}`;
}
