import { moonPhases, moonPosition, sequenceAngles } from './moon-phases-script.js';

const dark = '#536776';
const light = '#f9df9c';
const gold = '#ffcc65';

// The lit limb is a semicircle. Its terminator is an ellipse whose width
// follows the projected sunlight direction, collapsing to a line at quarter.
function moonDisk({ fraction, limb }, radius, unlit = dark, lit = light) {
  const base = `<circle r="${radius}" fill="${unlit}"/>`;
  if (fraction <= 0) return base;
  if (fraction >= 1) return `<circle r="${radius}" fill="${lit}"/>`;
  const width = Math.abs(1 - 2 * fraction) * radius;
  const outer = limb > 0 ? 1 : 0;
  const inner = fraction > 0.5 ? outer : 1 - outer;
  return `${base}<path fill="${lit}" d="M 0 -${radius}
    A ${radius} ${radius} 0 0 ${outer} 0 ${radius}
    A ${width} ${radius} 0 0 ${inner} 0 -${radius} Z"/>`;
}

function orbitDiagram(position, predicting) {
  const x = 240 + position.x * 106;
  const y = 124 - position.y * 93;
  return `<circle cx="442" cy="124" r="26" fill="${gold}"/>
    <path d="M 402 106 H 372 l 8 -5 M 372 106 l 8 5
      M 402 124 H 372 l 8 -5 M 372 124 l 8 5
      M 402 142 H 372 l 8 -5 M 372 142 l 8 5" fill="none" stroke="${gold}" stroke-width="2"/>
    <ellipse cx="240" cy="124" rx="106" ry="93" fill="none" stroke="#8da2af"/>
    <g transform="translate(240 124)">
      ${moonDisk({ fraction: 0.5, limb: 1 }, 28, '#285168', '#74b5d1')}
    </g>
    <g transform="translate(${x} ${y})">
      ${predicting ? `<circle r="19" fill="none" stroke="${gold}" stroke-width="2"/>` : ''}
      ${moonDisk({ fraction: 0.5, limb: 1 }, 12)}
    </g>`;
}

const orbitSvg = (content = '') => `<svg class="moon-orbit-diagram" viewBox="0 0 480 248" aria-hidden="true">${content}</svg>`;
const diskSvg = (content = '') => `<svg class="moon-disk" viewBox="-36 -36 72 72" aria-hidden="true">${content}</svg>`;

function staticSequence() {
  return sequenceAngles.map((angle) => {
    const position = moonPosition(angle);
    return `<figure>
      ${orbitSvg(orbitDiagram(position, false))}
      ${diskSvg(moonDisk(position, 27))}
      <figcaption>${angle}° · ${position.phase}<br>${position.lit}% lit from Earth</figcaption>
    </figure>`;
  }).join('');
}

export function mountMoonPhases(root, initialStage) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 372;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.hidden = true;
  root.innerHTML = `
    <section class="moon-activity" aria-labelledby="moon-heading">
      <h3 id="moon-heading">${moonPhases.title}</h3>
      <p class="dim">${moonPhases.schematic} ${moonPhases.sunlight}</p>
      <div class="moon-views">
        <div>
          <h4>View of the orbit</h4>
          <div class="moon-orbit">${orbitSvg()}</div>
          <p class="moon-legend"><span>Sun</span><span>Earth</span><span>Moon</span></p>
        </div>
        <div class="moon-earth">
          <h4>View from Earth</h4>
          <div class="moon-disk-panel">${diskSvg()}</div>
          <p class="moon-phase" role="status"></p>
        </div>
      </div>
      <div class="moon-sequence" role="group" aria-label="Static sequence of orbit positions" hidden></div>
      <div class="moon-controls">
        <div>
          <label for="moon-position">Moon’s orbital position</label>
          <output for="moon-position" aria-hidden="true"></output>
          <input id="moon-position" type="range" min="0" max="360" step="1">
        </div>
        <button type="button" class="secondary">Reset view</button>
      </div>
      <p class="moon-caption" role="status"></p>
    </section>`;

  const activity = root.querySelector('.moon-activity');
  const views = root.querySelector('.moon-views');
  const orbit = root.querySelector('.moon-orbit');
  const diagram = orbit.firstElementChild;
  const disk = root.querySelector('.moon-earth svg');
  const phase = root.querySelector('.moon-phase');
  const sequence = root.querySelector('.moon-sequence');
  const controls = root.querySelector('.moon-controls');
  const slider = controls.querySelector('input');
  const output = controls.querySelector('output');
  const caption = root.querySelector('.moon-caption');
  orbit.append(canvas);

  let stage = initialStage;
  let angle = moonPhases.startAngle;
  let renderer;
  let mounted = true;
  let requested = false;

  function draw() {
    const predicting = stage === 'diagnostic';
    const staticMode = motion.matches;
    const position = moonPosition(angle);
    const useWebGL = !staticMode && Boolean(renderer);

    activity.dataset.mode = staticMode ? 'static' : useWebGL ? 'webgl' : '2d';
    views.hidden = staticMode && !predicting;
    sequence.hidden = !staticMode || predicting;
    if (!sequence.hidden && !sequence.hasChildNodes()) sequence.innerHTML = staticSequence();
    if (predicting) sequence.replaceChildren();

    controls.hidden = staticMode || predicting;
    slider.value = angle;
    output.value = `${angle}°`;
    slider.setAttribute('aria-valuetext', `${angle} degrees`);
    diagram.toggleAttribute('hidden', useWebGL);
    canvas.hidden = !useWebGL;
    if (useWebGL) renderer.draw(position, predicting);
    else diagram.innerHTML = orbitDiagram(position, predicting);

    disk.toggleAttribute('hidden', predicting);
    disk.innerHTML = predicting ? '' : moonDisk(position, 27);
    phase.textContent = predicting ? moonPhases.awaitingPrediction : `${position.phase} · ${position.lit}% lit`;
    const cue = {
      diagnostic: '',
      followUp: moonPhases.explanation,
      application: moonPhases.eclipse,
    }[stage];
    if (caption.textContent !== cue) caption.textContent = cue;
  }

  async function enhance() {
    if (motion.matches || requested) return;
    requested = true;
    try {
      // #363: the diagram is ready while the optional renderer downloads.
      const context = canvas.getContext('webgl2', { antialias: true });
      if (!context) return;
      const { orbitRenderer } = await import('./moon-phases-webgl.js');
      if (!mounted || context.isContextLost()) {
        context.getExtension('WEBGL_lose_context')?.loseContext();
        return;
      }
      renderer = orbitRenderer(canvas, context);
      draw();
    } catch {
      renderer?.dispose();
      renderer = undefined;
      if (mounted) draw();
    }
  }

  function onMotionChange() {
    draw();
    void enhance();
  }

  canvas.addEventListener('webglcontextlost', () => {
    if (!mounted) return;
    renderer?.dispose();
    renderer = undefined;
    draw();
  });
  motion.addEventListener('change', onMotionChange);
  slider.addEventListener('input', () => {
    angle = slider.valueAsNumber;
    draw();
  });
  controls.querySelector('button').addEventListener('click', () => {
    angle = moonPhases.startAngle;
    draw();
  });

  draw();
  void enhance();
  return {
    update(nextStage) {
      stage = nextStage;
      draw();
    },
    dispose() {
      mounted = false;
      motion.removeEventListener('change', onMotionChange);
      renderer?.dispose();
      root.replaceChildren();
    },
  };
}
