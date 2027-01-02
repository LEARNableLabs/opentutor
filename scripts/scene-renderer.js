import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { validateLessonScene } from '../lib/core/lesson-scene.js';
import { findChromium } from './chromium.js';

const exec = promisify(execFile);
const origin = 'http://scene.opentutor.invalid';
const assets = new Map([
  ['/lesson-scene.js', 'text/javascript'],
  ['/lessons/scene-expression.js', 'text/javascript'],
  ['/style.css', 'text/css'],
  ['/css/tokens.css', 'text/css'],
  ['/css/layout.css', 'text/css'],
  ['/css/lesson.css', 'text/css'],
  ['/css/panels.css', 'text/css'],
  ['/controls.css', 'text/css'],
  ['/fonts/eb-garamond-latin.woff2', 'font/woff2'],
]);
const viewport = { width: 544, height: 528 };
const fps = 8;

export async function openSceneBrowser() {
  const { chromium } = await import('playwright-core').catch(() => ({}));
  if (!chromium) return null;
  return chromium.launch({ executablePath: findChromium(), timeout: 5_000 }).catch(() => null);
}

async function withScenePage(browser, input, motion, run) {
  const scene = validateLessonScene(input);
  if (!scene) throw new Error('Invalid lesson scene.');
  const page = await browser.newPage({ viewport, colorScheme: 'light', reducedMotion: motion });
  page.setDefaultTimeout(5_000);
  try {
    // #287: Only the shipped player and its styles can load. Scene data never goes into HTML.
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/') {
        return route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/style.css">',
        });
      }
      const contentType = assets.get(url.pathname);
      if (!contentType) return route.abort();
      const body = await readFile(new URL(`../public${url.pathname}`, import.meta.url));
      return route.fulfill({ contentType, body });
    });
    await page.goto(origin);
    await page.evaluate(async ({ sceneData, player }) => {
      const { createLessonScene } = await import(player);
      const figure = createLessonScene(sceneData);
      figure.setAttribute('data-export', 'true');
      document.body.style.padding = '16px';
      document.body.append(figure);
      figure.querySelector('.scene-controls').style.display = 'none';
      await document.fonts.ready;
    }, { sceneData: scene, player: '/lesson-scene.js' });
    return await run(page, scene);
  } finally {
    await page.close();
  }
}

export function captureSceneSteps(browser, scene) {
  return withScenePage(browser, scene, 'reduce', async (page, validated) => {
    const frames = [];
    for (const [index, { caption }] of validated.timeline.entries()) {
      if (index) await page.locator('.scene-controls button').nth(1).evaluate(button => button.click());
      frames.push({ step: index + 1, description: caption, png: await page.screenshot() });
    }
    return frames;
  });
}

export async function captureSceneAnimation(scene, { browser, ffmpeg = process.env.OPENTUTOR_FFMPEG || 'ffmpeg' } = {}) {
  // #287: An absent encoder or browser is a missing media capability, so the bot keeps the text turn.
  const encoders = await exec(ffmpeg, ['-hide_banner', '-encoders'], { timeout: 3_000 }).catch(() => null);
  if (!/\blibx264\b/.test(encoders?.stdout || '')) return null;
  const activeBrowser = browser || await openSceneBrowser();
  if (!activeBrowser) return null;
  try {
    const dir = await mkdtemp(join(tmpdir(), 'opentutor-scene-'));
    try {
      await withScenePage(activeBrowser, scene, 'no-preference', async (page) => {
        // #287: Advance the real player's clock between captures. Holding a pose in the
        // clip costs no real-time wait and reuses its PNG while the player is static.
        const time = new Date();
        await page.clock.install({ time });
        await page.clock.pauseAt(new Date(time.getTime() + 1_000));
        const play = page.locator('.scene-controls button').first();
        await play.evaluate(button => button.click());
        let previous;
        let png;
        for (let frame = 0; frame <= 32 * fps; frame++) {
          const rendered = await page.locator('figure').innerHTML();
          if (rendered !== previous) png = await page.screenshot();
          previous = rendered;
          await writeFile(join(dir, `frame-${frame}.png`), png);
          if ((await play.textContent()) === 'Replay') return;
          await page.clock.runFor(1000 / fps);
        }
        throw new Error('The lesson scene did not finish.');
      });
      const output = join(dir, 'scene.mp4');
      await exec(ffmpeg, [
        '-nostdin', '-loglevel', 'error', '-framerate', String(fps), '-i', join(dir, 'frame-%d.png'),
        '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', output,
      ], { timeout: 10_000 });
      return await readFile(output);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  } finally {
    if (!browser) await activeBrowser.close();
  }
}
