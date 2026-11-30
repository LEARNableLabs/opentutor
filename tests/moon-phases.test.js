import { describe, expect, it } from 'vitest';
import { moonPosition } from '../public/lessons/moon-phases-script.js';

describe('Moon phases pilot (#363)', () => {
  it.each([
    [0, 'New Moon', 0, 1, 0],
    [90, 'First quarter', 50, 0, 1],
    [180, 'Full Moon', 100, -1, 0],
    [270, 'Third quarter', 50, 0, -1],
    [360, 'New Moon', 0, 1, 0],
  ])('synchronizes the Earth view with the orbit at %i°', (angle, phase, lit, x, y) => {
    expect(moonPosition(angle)).toMatchObject({ phase, lit });
    expect(moonPosition(angle).x).toBeCloseTo(x);
    expect(moonPosition(angle).y).toBeCloseTo(y);
  });

  it.each([
    [45, 'Waxing crescent', 15, 1],
    [135, 'Waxing gibbous', 85, 1],
    [225, 'Waning gibbous', 85, -1],
    [315, 'Waning crescent', 15, -1],
  ])('keeps the sunlit limb on the correct side at %i°', (angle, phase, lit, limb) => {
    expect(moonPosition(angle)).toMatchObject({ phase, lit, limb });
  });
});
