// How a student's confidence compared with their scores (#210). In its own file because the
// student model and the learner record (#211) both compute it.

export const TENDENCY = { over: 'surer than right', under: 'more often right than sure', even: 'no lean either way' };

// Over the last ten ratings, so a student who gets better at judging sees it. A confidence of 1
// to 5 reads as 0 to 1, the scale of a score; `match` is how close the two were, in percent.
export function computeCalibration(ratings) {
  const gaps = ratings.slice(-10).map((r) => (r.confidence - 1) / 4 - r.score);
  if (!gaps.length) return null;
  const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;
  const lean = mean(gaps);
  return {
    count: gaps.length,
    match: Math.round((1 - mean(gaps.map(Math.abs))) * 100),
    tendency: lean > 0.15 ? 'over' : lean < -0.15 ? 'under' : 'even',
  };
}
