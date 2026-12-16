// The pull request comment for .github/workflows/lesson-eval.yml (#297): which mode ran, the cost
// bound and the per-dimension difference from the base. Writes <out>/comment.md and prints it.

import fs from 'node:fs';
import path from 'node:path';
import { PERSONAS } from './personas.js';
import { readLessonSet, costBound, formatBound } from './run.js';
import { buildReport } from './report.js';

const SECRET = 'LESSON_EVAL_ANTHROPIC_API_KEY';

const out = process.argv[2];
const { MODE, HEAD_SHA = '', RUN_URL } = process.env;
const scores = path.join(out, 'scores.json');
// Absent when the eval crashed or ran out of time: scores are saved only at the end.
const saved = fs.existsSync(scores) ? JSON.parse(fs.readFileSync(scores, 'utf-8')) : null;
// The workflow runs the whole set, for every student, on the base and the change.
const bound = saved?.bound || costBound(readLessonSet(), Object.keys(PERSONAS), 2);
const failed = saved ? Object.values(saved.runs).flat().filter((c) => c.error).length : 0;

const text = [
  '<!-- lesson-eval -->',
  `Lesson eval of ${HEAD_SHA.slice(0, 7) || 'this change'} merged into its base. A report, not a pass/fail gate.`,
  MODE === 'stub'
    ? `**\`--stub\` mode: no model was called and nothing was spent**, because this run has no \`${SECRET}\` repository secret (a pull request from a fork never does). The scores come from a stand-in that only checks the harness; they say nothing about teaching.`
    : `Real models, paid for by the \`${SECRET}\` repository secret.`,
  `\`\`\`text\n${formatBound(bound)}\n\`\`\``,
  failed && `**${failed} lesson runs produced no score**, so the tables leave them out.`,
  saved
    ? buildReport({ ...saved, inComment: true }).trim()
    : '**The eval wrote no report**: it failed or ran out of time. See the run log.',
  `Transcripts and reasons: the \`lesson-eval\` artifact of ${RUN_URL ? `[this run](${RUN_URL})` : 'the run'}. Not covered: the same students against an agent following \`SKILL.md\`.`,
].filter(Boolean).join('\n\n') + '\n';

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'comment.md'), text);
process.stdout.write(text);
