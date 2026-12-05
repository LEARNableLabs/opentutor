// #298: Keep operational usage metadata at the model boundary, where the
// actual backend and payer are known. Upstream errors can contain private text.
const tokenCount = (n) => Number.isSafeInteger(n) && n >= 0 ? n : null;

function errorCode(err) {
  return Number.isInteger(err?.status) && err.status >= 400 && err.status <= 599
    ? `http_${err.status}`
    : err?.name === 'TimeoutError' ? 'timeout' : 'generation_failed';
}

export const modelCallCutoff = (now = new Date()) =>
  new Date(now.getTime() - 90 * 86_400_000).toISOString();

export async function recordModelCall(adapter, state, { purpose, payer, trial }, args) {
  const tier = args[2]?.model;
  const backend = adapter.forTier?.(tier) ?? adapter;
  const model = adapter.forTier && tier === 'visual' ? adapter.strongModel
    : tier === 'strong' ? adapter.strongModel : adapter.cheapModel;
  const row = {
    called_at: new Date().toISOString(),
    purpose, payer, trial,
    backend: backend.name || 'unknown',
    model: backend.extraBody?.model ?? model ?? null,
    input_tokens: null,
    output_tokens: null,
    error: null,
  };

  try {
    const result = await adapter.generate(...args);
    row.model = result?.model ?? row.model;
    row.input_tokens = tokenCount(result?.usage?.input_tokens);
    row.output_tokens = tokenCount(result?.usage?.output_tokens);
    return result;
  } catch (err) {
    row.error = errorCode(err);
    throw err;
  } finally {
    try {
      await state.recordModelCall(row);
    } catch {
      console.error('[model-calls] Could not record model call.');
    }
  }
}
