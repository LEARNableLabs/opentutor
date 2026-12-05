import { OpenAIAdapter } from './openai.js';

export class VeniceAdapter extends OpenAIAdapter {
  constructor(options = {}) {
    super({
      ...options,
      name: 'venice',
      apiKey: options.apiKey ?? (process.env.VENICE_API_KEY || undefined),
      baseURL: 'https://api.venice.ai/api/v1',
      strongModel: options.strongModel || process.env.VENICE_STRONG_MODEL || 'claude-sonnet-5',
      cheapModel: options.cheapModel || process.env.VENICE_CHEAP_MODEL || 'mistral-small-3-2-24b-instruct',
      // Use the tutor's system prompt and keep Venice's refusal bodies out of errors (#543).
      extraBody: { venice_parameters: { include_venice_system_prompt: false }, ...options.extraBody },
      includeErrorDetail: false,
    });
  }
}
