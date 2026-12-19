/**
 * Lesson scheduler — node-cron with timezone support.
 */

import cron from 'node-cron';
import { readProgress } from './state.js';
import { deliverNextLesson } from './lesson.js';
import { deliverFlashcards } from './flashcard.js';
import { getDueReviews } from './spaced-repetition.js';
import { SCHEDULE, TELEGRAM } from './config.js';
import { logger } from './logger.js';
import { getSharedReviewState, usesSharedGroup } from './shared-lesson-state.js';
import { stopGroupSchedulers } from './shared-group.js';

export { startGroupSchedulers } from './shared-group.js';

let jobs = [];

export function startScheduler(schedule, channel, skills) {
  stopOwnerScheduler();
  if (usesSharedGroup(TELEGRAM.chatId)) return;

  const times = schedule?.times || SCHEDULE.times;
  const tz = schedule?.timezone || SCHEDULE.timezone;

  for (let i = 0; i < times.length; i++) {
    const time = times[i];
    const isLastSlot = i === times.length - 1;
    const [hour, minute] = time.split(':');
    const expr = `${minute} ${hour} * * *`;

    const job = cron.schedule(expr, async () => {
      const progress = readProgress();

      // Skip if paused
      if (progress.schedule?.paused) return;

      const chatId = TELEGRAM.chatId;
      if (!chatId || usesSharedGroup(chatId)) return;

      try {
        // Keep the filesystem's default topic first, as /next does.
        const localTopic = progress.active_topics?.[0];
        const state = isLastSlot || !localTopic ? await getSharedReviewState(chatId) : null;
        const shared = state ? await state.readProgress() : null;
        const topic = localTopic || shared?.active_topics?.[0];

        // Last slot of the day → spaced repetition review (if anything is due)
        if (isLastSlot && (topic || shared)) {
          const due = getDueReviews(null, 3, shared ?? progress);
          if (due.length > 0) {
            logger.info({ time, due_count: due.length }, 'scheduler: flashcard review');
            await deliverFlashcards(chatId, channel, skills, due.length);
            return;
          }
        }

        // Regular slot → deliver next lesson
        if (!topic) return;
        logger.info({ time, topic }, 'scheduler: delivering lesson');
        const delivered = await deliverNextLesson(topic, chatId, channel, skills, undefined, { scheduled: true, scheduleZone: tz });
        // #626: not a delivery. The student was told (once a day); the log names the topic.
        if (delivered?.missingCourse) logger.warn({ time, topic }, 'scheduler: no course for topic, no lesson sent');
      } catch (err) {
        logger.error({ err, time }, 'scheduler: delivery error');
      }
    }, { timezone: tz });

    jobs.push(job);
  }

  logger.info({ job_count: jobs.length, times, timezone: tz }, 'scheduler started');
}

export function stopOwnerScheduler() {
  for (const job of jobs) job.stop();
  jobs = [];
}

export function stopScheduler() {
  stopOwnerScheduler();
  stopGroupSchedulers();
}
