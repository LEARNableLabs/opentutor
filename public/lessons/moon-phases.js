import { moonPhases, moonPosition, sequence as moments, stepCues, storyFor } from './moon-phases-script.js';
import { hiddenDisk, moonDisk, orbitDiagram } from './moon-phases-sketch.js';
import { createNarrator } from './narration.js';
import { createStory } from './captioned-story.js';

const orbitSvg = (content = '') => `<svg class="moon-orbit-diagram" viewBox="0 0 480 248" aria-hidden="true">${content}</svg>`;
const diskSvg = (content = '') => `<svg class="moon-disk" viewBox="-36 -36 72 72" aria-hidden="true">${content}</svg>`;

function staticSequence() {
  return moments.map(({ angle, caption }) => {
    const position = moonPosition(angle);
    return `<figure>
      ${orbitSvg(orbitDiagram(angle))}
      ${diskSvg(moonDisk(position, 27))}
      <figcaption>${angle}° · ${position.phase}<br>${position.lit}% lit from Earth<br>${caption}</figcaption>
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
        </div>
        <div class="moon-earth">
          <h4>View from Earth</h4>
          <div class="moon-disk-panel">${diskSvg()}</div>
          <p class="moon-phase" role="status"></p>
        </div>
      </div>
      <div class="moon-sequence" role="group" aria-label="Static sequence of orbit positions" hidden></div>
      <p class="moon-caption" role="status"></p>
      <div class="moon-playback">
        <button type="button" class="secondary moon-play"></button>
        <button type="button" class="secondary moon-replay">Replay</button>
        <button type="button" class="secondary moon-voice"></button>
      </div>
      <div class="moon-controls">
        <div>
          <label for="moon-position">Moon’s orbital position</label>
          <output for="moon-position" aria-hidden="true"></output>
          <input id="moon-position" type="range" min="0" max="360" step="1">
        </div>
        <button type="button" class="secondary moon-reset">Reset view</button>
      </div>
      <div class="moon-3d" hidden>
        <h4>The same orbit in 3D</h4>
        <p class="moon-legend"><span>Sun</span><span>Earth</span><span>Moon</span></p>
      </div>
    </section>`;

  const activity = root.querySelector('.moon-activity');
  const views = root.querySelector('.moon-views');
  const diagram = root.querySelector('.moon-orbit').firstElementChild;
  const spatial = root.querySelector('.moon-3d');
  const disk = root.querySelector('.moon-earth svg');
  const phase = root.querySelector('.moon-phase');
  const sequence = root.querySelector('.moon-sequence');
  const controls = root.querySelector('.moon-controls');
  const slider = controls.querySelector('input');
  const output = controls.querySelector('output');
  const caption = root.querySelector('.moon-caption');
  const play = root.querySelector('.moon-play');
  const replay = root.querySelector('.moon-replay');
  const voice = root.querySelector('.moon-voice');
  spatial.append(canvas);

  let stage = initialStage;
  let angle = moonPhases.startAngle;
  let renderer;
  let mounted = true;
  let requested = false;
  let storyCaption = '';
  let frame;
  let last;
  const narrator = createNarrator();
  const story = createStory(narrator, (nextAngle, nextCaption) => {
    // The preview runs past a full turn to come back to the marked position.
    angle = Math.round(nextAngle > 360 ? nextAngle - 360 : nextAngle);
    storyCaption = nextCaption;
  });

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
    diagram.innerHTML = orbitDiagram(angle, { predicting, labels: true });
    spatial.hidden = !useWebGL;
    canvas.hidden = !useWebGL;
    if (useWebGL) renderer.draw(position, predicting);

    disk.innerHTML = predicting ? hiddenDisk(27) : moonDisk(position, 27);
    // #363: a moving Moon would announce every degree; the captions speak for it.
    phase.setAttribute('aria-live', story.state === 'playing' ? 'off' : 'polite');
    const reading = predicting ? moonPhases.awaitingPrediction : `${position.phase} · ${position.lit}% lit`;
    if (phase.textContent !== reading) phase.textContent = reading;

    play.hidden = replay.hidden = staticMode;
    const action = { playing: 'Pause', paused: 'Resume' }[story.state]
      ?? (predicting ? 'Play preview' : 'Play animation');
    if (play.textContent !== action) play.textContent = action;
    replay.disabled = story.state === 'idle';
    voice.hidden = !narrator.supported;
    const toggle = `Turn voice narration ${narrator.on ? 'off' : 'on'}`;
    if (voice.textContent !== toggle) voice.textContent = toggle;
    const text = currentCaption();
    if (caption.textContent !== text) caption.textContent = text;
  }

  function currentCaption() {
    if (story.state !== 'idle') return storyCaption;
    // #363: without the animation, the explanation stays beside the later cue.
    if (motion.matches && stage === 'application') return `${stepCues.followUp} ${stepCues.application}`;
    return stepCues[stage];
  }

  // Reads what is on screen: in the static version, the sequence and then the cue.
  function sayScreen() {
    // #363: a late reply can move the step while the page is hidden or another tab is open.
    if (document.visibilityState === 'hidden' || root.closest('.view:not(.active)')) return;
    const stills = motion.matches && stage !== 'diagnostic' ? moments.map((moment) => moment.caption) : [];
    narrator.say(...stills, currentCaption());
  }

  function animate(time) {
    frame = undefined;
    const before = `${story.state} ${angle} ${storyCaption}`;
    // #363: a slow device keeps real time; the cap only absorbs a long stall.
    story.tick(Math.min(time - (last ?? time), 500));
    last = time;
    // A held moment changes nothing, so a slow device need not draw it again.
    if (`${story.state} ${angle} ${storyCaption}` !== before) draw();
    schedule();
  }

  function schedule() {
    if (story.state === 'playing') frame ??= requestAnimationFrame(animate);
  }

  function halt() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = last = undefined;
  }

  function stopStory() {
    halt();
    story.stop();
  }

  // #363: a hidden page or tab must not keep talking, or run ahead of the learner.
  function pause() {
    if (story.state !== 'playing') return narrator.stop();
    halt();
    story.pause();
    draw();
  }

  function start() {
    halt();
    story.play(storyFor(stage));
    draw();
    schedule();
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
    stopStory();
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
    stopStory();
    angle = slider.valueAsNumber;
    draw();
  });
  root.querySelector('.moon-reset').addEventListener('click', () => {
    stopStory();
    angle = moonPhases.startAngle;
    draw();
  });
  play.addEventListener('click', () => {
    if (story.state === 'playing') return pause();
    if (story.state !== 'paused') return start();
    story.resume();
    draw();
    schedule();
  });
  replay.addEventListener('click', start);
  voice.addEventListener('click', () => {
    narrator.on = !narrator.on;
    // A running story repeats its caption; a paused one stays quiet until resumed.
    if (story.state === 'playing') story.repeat();
    else if (story.state !== 'paused') sayScreen();
    draw();
  });
  const onHidden = () => { if (document.visibilityState === 'hidden') pause(); };
  document.addEventListener('visibilitychange', onHidden);
  addEventListener('pagehide', pause);

  draw();
  void enhance();
  return {
    update(nextStage) {
      if (stage === nextStage) return;
      stopStory();
      // The reveal answers the marked position, wherever the preview was.
      if (stage === 'diagnostic') angle = moonPhases.startAngle;
      stage = nextStage;
      draw();
      sayScreen();
    },
    pause,
    dispose() {
      mounted = false;
      stopStory();
      document.removeEventListener('visibilitychange', onHidden);
      removeEventListener('pagehide', pause);
      motion.removeEventListener('change', onMotionChange);
      renderer?.dispose();
      root.replaceChildren();
    },
  };
}
