// Suggested answers (#255): one tap to answer a question that checks what the student knows.
// The application step never gets them: there the student has to produce the answer, which is
// the point of it. The web route and the Telegram bot both settle a plan's answers here.

export const CHECKING_STEPS = ['retrieval', 'diagnostic', 'followUp'];

/** A step's suggested answers, cleaned: 2 to 5 distinct non-empty strings, or null. */
export function suggestedAnswers(plan, step) {
  if (!CHECKING_STEPS.includes(step)) return null;
  const list = plan?.[`${step}Options`];
  if (!Array.isArray(list)) return null;
  const clean = [...new Set(list.filter((o) => typeof o === 'string').map((o) => o.trim()).filter((o) => o && o.length <= 120))];
  return clean.length >= 2 ? clean.slice(0, 5) : null;
}

/**
 * Clean each checking step's answers and shuffle them once, when the lesson is planned, so a
 * resumed lesson shows the same order. Planners tend to put the right answer first; the escape
 * option ("I'm not sure") stays last. The application step's answers are dropped.
 */
export function settleOptions(plan, random = Math.random) {
  const keys = plan.answerKeys;
  delete plan.answerKeys;
  delete plan.settledAnswerKeys;
  for (const step of CHECKING_STEPS) {
    const field = `${step}Options`;
    const options = suggestedAnswers(plan, step);
    const key = validatedKey(plan, step, options, keys?.[step]);
    const shuffled = options && shuffleButLast(options, random);
    plan[field] = shuffled;
    if (key) {
      // #255: Keep the key aligned with the order shown again on resume.
      const shownIndex = (index) => shuffled.indexOf(options[index]);
      (plan.settledAnswerKeys ??= {})[step] = {
        correctIndex: shownIndex(key.correctIndex),
        misconceptions: Object.fromEntries(Object.entries(key.misconceptions).map(([index, label]) => [shownIndex(index), label])),
      };
    }
  }
  plan.applicationOptions = null;
  return plan;
}

function validatedKey(plan, step, options, key) {
  const { correctIndex, misconceptions } = key ?? {};
  // #255: A positional key is ambiguous if cleaning dropped or merged any options.
  if (typeof plan[step] !== 'string' || !plan[step].trim() || !options || options.length < 3
    || options.length !== plan[`${step}Options`].length) return null;
  const escapeIndex = options.length - 1;
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= escapeIndex
    || !misconceptions || typeof misconceptions !== 'object' || Array.isArray(misconceptions)
    || Object.keys(misconceptions).length !== escapeIndex - 1 || !Array.isArray(plan.commonMisconceptions)) return null;

  const labels = {};
  for (let index = 0; index < escapeIndex; index++) {
    if (index === correctIndex) continue;
    const mapped = misconceptions[index];
    if (!Number.isInteger(mapped) || mapped < 0) return null;
    const label = plan.commonMisconceptions[mapped]?.theyProbablyThink;
    if (typeof label !== 'string' || !label.trim() || label.length > 160) return null;
    labels[index] = label;
  }
  return { correctIndex, misconceptions: labels };
}

/** Grade a tap against a settled key. A typed answer has no choice index. */
export function assessSuggestedAnswer(plan, step, choice) {
  const key = plan.settledAnswerKeys?.[step];
  const options = suggestedAnswers(plan, step);
  if (!key || !Number.isInteger(choice) || !options?.[choice]) return null;
  if (choice === key.correctIndex) return { score: 1, understanding: 'full', correct: [options[choice]], missing: [] };
  // The escape option signals a gap in recall without identifying a misconception (#255).
  const misconception = key.misconceptions[choice];
  return {
    score: 0, understanding: 'none', correct: [], missing: misconception ? [misconception] : [],
    ...(misconception && { misconception }),
  };
}

function shuffleButLast(list, random) {
  const head = list.slice(0, -1);
  for (let i = head.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [head[i], head[j]] = [head[j], head[i]];
  }
  return [...head, list.at(-1)];
}
