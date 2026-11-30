// Keep the bot and scripted students on the same lesson rules without starting the bot (#296).

export const MODE_STEPS = {
  quick:    ['retrieval', 'application'],
  standard: ['retrieval', 'diagnostic', 'followUp', 'application'],
  deep:     ['retrieval', 'diagnostic', 'scaffolding', 'followUp', 'teachBack', 'application'],
};

export function selectMode(studentModel, constraints, options = {}) {
  if (options.mode) return options.mode;

  // Scheduled push type
  if (options.pushType === 'midday') return 'quick';
  if (options.pushType === 'evening') return 'quick';

  // Student state
  if (constraints.blocked) return 'deep';
  if (studentModel.recentAccuracy < 0.3) return 'deep';
  if (studentModel.trend === 'declining') return 'deep';

  // Quick mode ONLY for students who are both accurate AND engaged
  if (studentModel.recentAccuracy > 0.85
    && studentModel.trend === 'improving'
    && studentModel.engagement !== 'low'
    && studentModel.engagement !== 'declining') {
    return 'quick';
  }

  // Disengaged students get standard (not quick) — they need engagement hooks, not less attention
  return 'standard';
}

export function assessEngagement(history) {
  const studentMessages = history.filter((m) => m.role === 'user');
  if (!studentMessages.length) return 'minimal';

  // Multiple signals, not just length
  const avgLength = studentMessages.reduce((sum, m) => sum + m.content.length, 0) / studentMessages.length;
  const messageCount = studentMessages.length;
  const askedQuestions = studentMessages.some((m) => m.content.includes('?'));
  const usedBecause = studentMessages.some((m) => /because|since|therefore|so that/i.test(m.content));
  const saidSkip = studentMessages.some((m) => /^(skip|next|move on|idk|i don'?t know)$/i.test(m.content.trim()));

  if (saidSkip) return 'minimal';
  if (askedQuestions) return 'high';
  if (usedBecause && avgLength > 20) return 'high';
  if (messageCount >= 3 && avgLength > 15) return 'engaged';
  if (avgLength > 30) return 'engaged';
  if (avgLength > 10) return 'brief';
  return 'minimal';
}
