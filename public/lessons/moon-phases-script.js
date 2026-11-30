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

export const sequenceAngles = [0, 90, 180, 270];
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
