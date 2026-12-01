// #363: the tutor and every visual mode use the same questions and teaching cues.
export const moonPhases = {
  id: 'moon-phases',
  startAngle: 90,
  title: 'Moon phases',
  schematic: 'Schematic · Sizes and distances are out of scale.',
  sunlight: 'Sunlight comes from the right.',
  goal: 'Explain how the Moon’s position changes what we see from Earth.',
  diagnostic: 'At the marked 90° position, predict how much of the Moon’s Earth-facing disk will look lit. What makes you think so?',
  awaitingPrediction: 'Send your prediction to reveal the view from Earth.',
  followUp: 'Explain why we see a half-lit disk at 90°. Where is the lit half of the Moon, and how much of it faces Earth?',
  explanation: 'Half the Moon is lit. We see different amounts of that half as the Moon orbits Earth.',
  application: 'Compare 0° and 180°. Which position shows a full Moon, and how does the direction of sunlight explain the difference?',
  eclipse: 'The Moon’s orbit is tilted. At most new and full Moons, the shadows pass above or below their targets. Eclipses happen when the Sun, Earth and Moon line up closely enough for a shadow to fall on Earth or the Moon.',
  commonMisconceptions: ['Earth’s shadow causes ordinary phases.', 'A quarter Moon has only one quarter of its visible disk lit.'],
};

// #363: one script feeds the captions, the voice and the static sequence. The
// preview plays before the prediction, so it asks and never explains.
export const previewStory = [
  { angle: 90, caption: moonPhases.sunlight },
  { angle: 270, caption: 'The Moon circles Earth.' },
  { angle: 450, caption: 'At the marked spot, how much of the Moon’s disk will look lit from Earth?' },
];

const orbitStory = [
  { angle: 0, caption: 'New Moon: the lit half faces away from Earth.' },
  { angle: 90, caption: 'First quarter: the side of the disk toward the Sun looks lit.' },
  { angle: 180, caption: 'Full Moon: the lit half faces Earth.' },
  { angle: 270, caption: 'Third quarter: now the other side of the disk looks lit.' },
];

export const sequence = orbitStory;
export const sequenceAngles = sequence.map(({ angle }) => angle);

// #363: the cue for each lesson step, shown whenever no animation is running.
export const stepCues = {
  diagnostic: previewStory.map(({ caption }) => caption).join(' '),
  followUp: moonPhases.explanation,
  application: moonPhases.eclipse,
};

export function storyFor(stage) {
  if (stage === 'diagnostic') return previewStory;
  const story = [...orbitStory, { angle: 360, caption: moonPhases.explanation }];
  if (stage === 'application') story.push({ angle: 360, caption: moonPhases.eclipse });
  return story;
}
const phases = ['New Moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full Moon', 'Waning gibbous', 'Third quarter', 'Waning crescent'];

export function moonPosition(angle) {
  const radians = angle * Math.PI / 180;
  const x = Math.cos(radians);
  const y = Math.sin(radians);
  // #363: the observer looks toward the Moon from Earth. The dot product with
  // the direction to the Sun gives -cos(angle), so the visible lit area is (1 - x) / 2.
  const fraction = (1 - x) / 2;
  const quarter = angle / 90;
  const phaseIndex = Number.isInteger(quarter) ? quarter * 2 : Math.floor(quarter) * 2 + 1;
  return {
    x, y, fraction,
    lit: Math.round(fraction * 100),
    phase: phases[phaseIndex % phases.length],
    limb: angle <= 180 ? 1 : -1,
  };
}
