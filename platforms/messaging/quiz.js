/**
 * Quiz generation — create and send review quizzes via Telegram polls.
 */

import { generate } from './claude.js';
import { buildQuizPrompt } from './context.js';
import { readCurriculum, rememberReviewCard } from './state.js';
import { sleep } from './helpers.js';
import { log } from './logger.js';

/** @param {Array<{topic: string, concept: string}>} [dueReviews] - quiz these instead of recent lessons */
export async function generateQuiz(topicSlug, chatId, channel, skills, dueReviews, state) {
  const curriculum = state ? await state.readCurriculum(topicSlug) : readCurriculum(topicSlug);
  if (!curriculum) {
    await channel.sendMessage(chatId, "Can't find that curriculum. Try /topics to see what's available.");
    return;
  }

  // Get recently completed lessons for quiz material
  const completed = curriculum.lessons.filter((l) => l.status === 'completed');
  if (completed.length < 2 && !dueReviews) {
    await channel.sendMessage(chatId, "You need at least a couple lessons under your belt before a quiz. Keep going!");
    return;
  }

  log.info({ topic: topicSlug, completed_count: completed.length }, 'generating quiz');
  const recent = completed.slice(-5); // last 5 completed lessons
  const quizTarget = dueReviews ? dueReviews.map((r) => r.concept).join(', ') : recent.map((l) => l.title).join(', ');
  // The concepts a question may test, each with its own topic: a review can span topics.
  const concepts = dueReviews || [...new Set(recent.flatMap((l) => l.concepts || []))].map((concept) => ({ topic: topicSlug, concept }));

  await channel.sendTyping(chatId);
  if (!dueReviews) {
    await channel.sendMessage(chatId, "🧠 <b>Pop quiz!</b> Don't panic — let's see what stuck.\n");
  }

  const { system, model, outputMode } = buildQuizPrompt(skills, topicSlug, recent, concepts.map(({ topic, concept }) => ({ topic, concept })));
  const response = await generate(system, [
    { role: 'user', content: `Generate a review quiz for: ${quizTarget}` },
  ], { model, outputMode });

  // Parse JSON from response
  try {
    const jsonMatch = response.text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) throw new Error('No JSON array found');
    // A question whose right answer is not one of its options can't be a quiz: Telegram refuses it,
    // which ended the whole quiz here, and there would be nothing to grade (#294).
    const questions = JSON.parse(jsonMatch[0]).filter((q) => Number.isInteger(q?.correct) && q.options?.[q.correct] !== undefined);

    log.info({ topic: topicSlug, question_count: questions.length }, 'quiz generated');
    const graded = new Set();
    let sentCount = 0;
    for (const q of questions) {
      let sent;
      try {
        sent = await channel.sendPoll(chatId, q.question, q.options, {
          correctOptionId: q.correct,
          explanation: q.explanation,
        });
      } catch (err) {
        // Telegram refuses a poll it can't show (one option, an overlong question): skip it, not the quiz.
        log.warn({ err, topic: topicSlug }, 'quiz poll refused');
        continue;
      }
      sentCount += 1;
      // #214: Measure every poll even when several questions share one scheduling decision (#294).
      const tested = concepts.find((c) => c.topic === String(q.topic ?? '').trim()
        && c.concept.toLowerCase() === String(q.concept ?? '').trim().toLowerCase());
      if (sent?.poll?.id) {
        const schedule = !!tested && !graded.has(tested);
        if (schedule) graded.add(tested);
        await rememberReviewCard(sent.poll.id, {
          chatId, topic: tested?.topic ?? topicSlug, concept: tested?.concept, correctIndex: q.correct, source: 'quiz', schedule,
        }, state);
      }
      await sleep(1500);
    }
    if (!sentCount) throw new Error('No question could be sent');
  } catch (err) {
    log.warn({ err, topic: topicSlug }, 'quiz JSON parse failed');
    await channel.sendMessage(chatId, 'I couldn\'t build that quiz cleanly. Please try /quiz again.');
  }
}
