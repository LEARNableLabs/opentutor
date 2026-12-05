// The eval's own judge and student models (#542).

// #542: "<backend>:<model>", split at the first colon (OpenRouter ids can contain one later).
export function parseModelSpec(spec, what) {
  if (spec === undefined || spec === '') return null;
  const at = spec.indexOf(':');
  const backend = at < 0 ? spec : spec.slice(0, at);
  const model = at < 0 ? '' : spec.slice(at + 1);
  if (!/^[a-z][a-z-]*$/.test(backend) || (at >= 0 && !model)) throw new Error(`--${what} must be <backend>:<model>, e.g. openrouter:anthropic/claude-sonnet-5`);
  return { backend, model };
}

export function modelLabel(tutorOrJudge, tier) {
  // A tiered tutor (#543) labels each tier by the backend that serves it, so it can match the judge.
  const adapter = tutorOrJudge.forTier?.(tier) ?? tutorOrJudge;
  const model = tier === 'strong' ? adapter.strongModel ?? adapter.models?.strong : adapter.cheapModel ?? adapter.models?.cheap;
  return `${adapter.name} ${model || '(its default)'}`;
}
