import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TutorStore } from '../lib/core/store.js';
import { teacherForCourse, formatTeacherPersonaPrompt } from '../lib/core/pedagogy/teacher-persona.js';
import { buildLessonPlanPrompt, buildSocraticResponsePrompt } from '../lib/core/prompts.js';
import { lessonTurn } from '../lib/core/lesson-turn.js';

describe('named course teacher personas', () => {
  it('assigns a stable named teacher per course and honors custom curriculum.teacher', () => {
    const a1 = teacherForCourse('game-theory', { topic: 'Game Theory' });
    const a2 = teacherForCourse('game-theory', { topic: 'Game Theory' });
    expect(a1).toEqual(a2);
    expect(a1.name).toBeTruthy();
    expect(a1.role).toBe('Game Theory teacher');
    expect(a1.style).toBeTruthy();

    const custom = teacherForCourse('sourdough-science', {
      topic: 'Sourdough Science',
      teacher: { name: 'Marco', fullName: 'Marco Rossi', role: 'Bread microbiology teacher', style: 'warm baker' },
    });
    expect(custom).toEqual({
      name: 'Marco',
      fullName: 'Marco Rossi',
      role: 'Bread microbiology teacher',
      style: 'warm baker',
    });
    expect(formatTeacherPersonaPrompt(custom)).toContain('Marco Rossi');
  });

  it('introduces the teacher in first-lesson planner prompt and stays in persona unless plainTone is set', () => {
    const teacher = teacherForCourse('game-theory', { topic: 'Game Theory' });
    const firstPlan = buildLessonPlanPrompt(new Map(), { lesson: 1, title: 'Nash Equilibrium', concepts: ['Nash'] }, {
      web: true, firstLessonOfCourse: true, firstTimeEver: true, topicSlug: 'game-theory', teacher,
    }).system;
    expect(firstPlan).toContain(`Introduce yourself briefly as ${teacher.name}`);
    expect(firstPlan).toContain('OpenTutor set up this class for them');
    expect(firstPlan).toContain('## Course Teacher');

    const normalReply = buildSocraticResponsePrompt({ diagnostic: 'Q?' }, 'A', 'diagnostic', '', { teacher }).system;
    expect(normalReply).toContain(`You are ${teacher.fullName}`);

    const plainReply = buildSocraticResponsePrompt({ diagnostic: 'Q?' }, 'A', 'diagnostic', '', { teacher, plainTone: true }).system;
    expect(plainReply).not.toContain('## Course Teacher');
  });

  describe('lessonTurn returns teacher metadata on start and resume', () => {
    let root, store;

    beforeEach(() => {
      vi.stubEnv('OPENTUTOR_DATA_DIR', '');
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-teacher-'));
      const dir = path.join(root, 'skills', 'tutor', 'domains', 'game-theory');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'curriculum.json'), JSON.stringify({
        topic: 'Game Theory',
        lessons: [{ lesson: 1, module: 'Basics', title: 'Payoffs', concepts: ['payoff matrix'], status: 'pending' }],
      }));
      store = new TutorStore(root);
    });

    afterEach(() => {
      store.close();
      fs.rmSync(root, { recursive: true, force: true });
      vi.unstubAllEnvs();
    });

    it('includes teacher metadata on lesson start and resumed view', async () => {
      const adapter = {
        generate: vi.fn(async () => ({
          text: JSON.stringify({
            intro: 'Hi, I am your teacher for Game Theory.',
            goal: 'Read a payoff matrix',
            diagnostic: 'What does each cell represent?',
            followUp: 'Find the best response.',
            application: 'Apply it to pricing.',
            commonMisconceptions: [],
          }),
        })),
      };
      const ctx = { state: store, getAdapter: async () => adapter, skills: new Map() };

      const started = await lessonTurn(ctx, { topicSlug: 'game-theory' });
      expect(started.body.teacher).toMatchObject({
        name: expect.any(String),
        role: 'Game Theory teacher',
      });

      const resumed = await lessonTurn(ctx, { topicSlug: 'game-theory' });
      expect(resumed.body.resumed).toBe(true);
      expect(resumed.body.teacher).toEqual(started.body.teacher);
    });
  });
});
