import { describe, it, expect, afterEach, vi } from 'vitest';
import { initCelestialBg } from '../public/js/celestial-bg.js';

function stubDom({ bgMotionAttr = null, storagePref = null, reducedMotion = false } = {}) {
  const ctx = {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    setLineDash: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  };
  const canvas = {
    clientWidth: 1200,
    clientHeight: 800,
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  };
  const raf = vi.fn(() => 1);
  const cancelRaf = vi.fn();
  const attrs = new Map();
  if (bgMotionAttr) attrs.set('data-bg-motion', bgMotionAttr);

  vi.stubGlobal('document', {
    querySelector: vi.fn((sel) => (sel === '#bg-canvas' ? canvas : null)),
    documentElement: {
      getAttribute: vi.fn((name) => attrs.get(name) ?? null),
    },
  });
  vi.stubGlobal('window', {
    innerWidth: 1200,
    innerHeight: 800,
    devicePixelRatio: 1,
    requestAnimationFrame: raf,
    cancelAnimationFrame: cancelRaf,
    addEventListener: vi.fn(),
    matchMedia: vi.fn((query) => ({
      matches: query.includes('reduced-motion') ? reducedMotion : false,
      addEventListener: vi.fn(),
    })),
    localStorage: {
      getItem: vi.fn((k) => (k === 'opentutor-bg-motion' ? storagePref : null)),
    },
  });
  return { ctx, raf };
}

describe('celestial background animation default', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('draws a static frame and does not start requestAnimationFrame by default', () => {
    const { ctx, raf } = stubDom();
    initCelestialBg();
    expect(ctx.clearRect).toHaveBeenCalledTimes(1);
    expect(raf).not.toHaveBeenCalled();
  });

  it('animates only when explicitly opted in via data-bg-motion="on" or localStorage', () => {
    const { raf: rafAttr } = stubDom({ bgMotionAttr: 'on' });
    initCelestialBg();
    expect(rafAttr).toHaveBeenCalledTimes(1);

    const { raf: rafStorage } = stubDom({ storagePref: 'on' });
    initCelestialBg();
    expect(rafStorage).toHaveBeenCalledTimes(1);

    const { raf: rafReduced } = stubDom({ bgMotionAttr: 'on', reducedMotion: true });
    initCelestialBg();
    expect(rafReduced).not.toHaveBeenCalled();
  });
});
