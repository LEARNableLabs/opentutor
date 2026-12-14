import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';
import { expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { findChromium } from './helpers/chromium.js';

const exec = promisify(execFile);
const fixture = 'tests/fixtures/lesson-scene.json';
const hasBrowser = findChromium() || existsSync(chromium.executablePath());

it('exports a distinct PNG and a matching description for every scene step (#287)', async ({ skip }) => {
  if (!hasBrowser) skip();
  const dir = await mkdtemp(join(tmpdir(), 'ot-render-test-'));
  try {
    await exec(process.execPath, ['scripts/render-lesson-scene.js', fixture, dir]);
    const frames = JSON.parse(await readFile(join(dir, 'frames.json'), 'utf8'));
    expect(frames.map(({ step, description }) => [step, description])).toEqual([
      [1, 'Draw the vector from (0, 0) to (3, 4).'],
      [2, 'Highlight the vector.'],
    ]);
    const [first, second] = await Promise.all(frames.map(({ file }) => readFile(join(dir, file))));
    expect(first.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(second.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(first.equals(second)).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 20_000);

it('records the same player to MP4 and submits it as a Telegram animation (#287)', async ({ skip }) => {
  const ffmpeg = process.env.OPENTUTOR_FFMPEG || 'ffmpeg';
  const encoders = await exec(ffmpeg, ['-hide_banner', '-encoders']).catch(() => null);
  if (!hasBrowser || !/\blibx264\b/.test(encoders?.stdout || '')) skip();

  const dir = await mkdtemp(join(tmpdir(), 'ot-record-test-'));
  try {
    await exec(process.execPath, ['scripts/render-lesson-scene.js', fixture, dir, '--mp4']);
    const clip = await readFile(join(dir, 'lesson-1.mp4'));
    expect(clip.subarray(4, 8).toString()).toBe('ftyp');
    const { stderr } = await exec(ffmpeg, ['-hide_banner', '-i', join(dir, 'lesson-1.mp4'), '-f', 'null', '-']);
    expect(stderr).toMatch(/Video: h264/);
    expect(stderr).toMatch(/Duration: 00:00:0[45]/);

    const { TelegramChannel } = await import('../platforms/messaging/channels/telegram.js');
    const fetch = vi.fn().mockResolvedValue(Response.json({ ok: true, result: { message_id: 4 } }));
    vi.stubGlobal('fetch', fetch);
    const channel = new TelegramChannel({ token: 'test' });
    expect(await channel.sendAnimation(42, clip)).toEqual({ message_id: 4 });
    const [[url, { method, body }]] = fetch.mock.calls;
    expect(url).toMatch(/\/sendAnimation$/);
    expect(method).toBe('POST');
    expect(body.get('chat_id')).toBe('42');
    expect(body.get('animation')).toMatchObject({ name: 'scene.mp4', type: 'video/mp4', size: clip.length });
  } finally {
    vi.unstubAllGlobals();
    await rm(dir, { recursive: true, force: true });
  }
}, 25_000);

it('returns optional media as unavailable when the encoder cannot run (#287)', async () => {
  const { captureSceneAnimation } = await import('../scripts/scene-renderer.js');
  const scene = JSON.parse(await readFile(fixture, 'utf8'));
  expect(await captureSceneAnimation(scene, { ffmpeg: join(tmpdir(), 'ot287-missing-ffmpeg') })).toBeNull();
});
