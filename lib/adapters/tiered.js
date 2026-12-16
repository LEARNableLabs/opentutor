import { BaseLLMAdapter } from './base.js';

const tierFor = (model) => model === 'strong' || model === 'visual' ? 'strong' : 'cheap';
const modelFor = (adapter, tier) => adapter[`${tier}Model`] ?? adapter.models?.[tier];

export class TieredAdapter extends BaseLLMAdapter {
  constructor({ strong, cheap }) {
    super({ name: 'tiered' });
    this.adapters = { strong, cheap };
    this.strongModel = modelFor(strong, 'strong') ?? 'default';
    this.cheapModel = modelFor(cheap, 'cheap') ?? 'default';
  }

  forTier(model) {
    return this.adapters[tierFor(model)];
  }

  withImages(text, images, model = 'cheap') {
    return this.forTier(model).withImages?.(text, images) ?? text;
  }

  generate(system, messages, options = {}) {
    // A visual uses the configured strong model even on providers with a third alias (#543).
    return this.forTier(options.model).generate(system, messages, { ...options, model: tierFor(options.model) });
  }
}

export function describeAdapter(adapter) {
  const label = (tier) => {
    const backend = adapter.forTier?.(tier) ?? adapter;
    return `${backend.name}:${modelFor(backend, tier) ?? 'default'}`;
  };
  return `strong=${label('strong')}, cheap=${label('cheap')}`;
}
