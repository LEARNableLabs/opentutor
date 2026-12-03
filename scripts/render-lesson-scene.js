#!/usr/bin/env node

// #287: Pass a validated-scene JSON file or a domain curriculum with lesson.visual scenes.
// --mp4 requires ffmpeg with libx264. --review makes a Critic call using the pipeline backend.
// Use a vision-capable Claude SDK or OpenAI model to include the PNGs in that call.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { validateLessonScene } from '../lib/core/lesson-scene.js';
import { captureSceneAnimation, captureSceneSteps, openSceneBrowser } from './scene-renderer.js';

async function main([input, output, ...flags]) {
  if (!input || !output || flags.some(flag => flag !== '--mp4' && flag !== '--review')) {
    throw new Error('Usage: node scripts/render-lesson-scene.js <scene-or-curriculum.json> <output-dir> [--mp4] [--review]');
  }
  const data = JSON.parse(await readFile(input, 'utf8'));
  const lessons = Array.isArray(data?.lessons) ? data.lessons : [{ title: 'Scene', visual: { kind: 'scene', scene: data } }];
  const scenes = lessons.flatMap((lesson, index) => {
    const scene = lesson?.visual?.kind === 'scene' && validateLessonScene(lesson.visual.scene);
    return scene ? [{ lesson: `Lesson ${index + 1}: ${lesson.title || 'Scene'}`, number: index + 1, scene }] : [];
  });
  if (!scenes.length) throw new Error('No valid lesson scenes found.');
  const browser = await openSceneBrowser();
  if (!browser) throw new Error('Chromium unavailable. Install Playwright Chromium or set OPENTUTOR_CHROMIUM or CHROME_PATH.');

  const frames = [];
  try {
    await mkdir(output, { recursive: true });
    for (const { lesson, number, scene } of scenes) {
      const prefix = `lesson-${number}`;
      for (const frame of await captureSceneSteps(browser, scene)) {
        const file = `${prefix}-step-${frame.step}.png`;
        await writeFile(join(output, file), frame.png);
        frames.push({ lesson, file, ...frame });
      }
      if (flags.includes('--mp4')) {
        const clip = await captureSceneAnimation(scene, { browser });
        if (!clip) throw new Error('MP4 export requires ffmpeg with libx264 (set OPENTUTOR_FFMPEG if needed).');
        await writeFile(join(output, `${prefix}.mp4`), clip);
      }
    }
    await writeFile(join(output, 'frames.json'), JSON.stringify(frames.map(({ lesson, file, step, description }) =>
      ({ lesson, file, step, description })), null, 2) + '\n');
    console.log(`Rendered ${frames.length} steps from ${scenes.length} scene(s).`);
  } finally {
    await browser.close();
  }

  if (flags.includes('--review')) await review(data, dirname(input), output, frames);
}

// #287: Reviewing a shipped domain is explicit and uses scratch output. Ordinary builds
// have no Chromium dependency, and rendering alone never makes a model call.
async function review(curriculum, domain, output, sceneFrames) {
  const { CurriculumPipeline } = await import('../lib/core/pipeline.js');
  const { createPipelineAdapterFromEnv } = await import('../lib/adapters/index.js');
  const read = (file) => readFile(join(domain, file), 'utf8').catch(err => {
    if (err.code === 'ENOENT') return '';
    throw err;
  });
  const [plan, conceptMap, teachingNotes, resources, teacher] = await Promise.all(
    ['plan.md', 'concept-map.md', 'teaching-notes.md', 'resources.md', 'teacher.md'].map(read),
  );
  const state = { writeDomainFile() {} };
  const adapter = createPipelineAdapterFromEnv();
  const pipeline = new CurriculumPipeline({ adapter, state });
  const result = await pipeline._critique({
    topic: curriculum.topic || 'Lesson scene', plan,
    parsed: { curriculum, conceptMap, teachingNotes, resources, teacher },
  }, { sceneFrames });
  if (result.critique) await writeFile(join(output, 'critique.md'), result.critique);
  console.log(`Critic: ${result.status}`);
}

try {
  await main(process.argv.slice(2));
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
