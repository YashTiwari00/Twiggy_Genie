import '../src/env.js';
import { performance } from 'node:perf_hooks';
import { z } from 'zod';

const apiKey = process.env.NVIDIA_API_KEY;
const model = process.env.NVIDIA_MODEL;
if (!apiKey || !model) {
  throw new Error('Set NVIDIA_API_KEY and NVIDIA_MODEL before running smoke:nvidia.');
}

const baseUrl = (process.env.NVIDIA_BASE_URL ?? 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, '');
const endpoint = new URL(`${baseUrl}/chat/completions`);
console.log(`NVIDIA smoke: endpoint=${endpoint.origin}${endpoint.pathname}, model=${model.replaceAll(apiKey, '[REDACTED]')}`);

function safeBody(body: string) {
  return body
    .replaceAll(apiKey!, '[REDACTED]')
    .replace(/nvapi-[\w-]+/gi, '[REDACTED]')
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]')
    .replace(/("(?:api_key|authorization|token)"\s*:\s*")[^"]+/gi, '$1[REDACTED]')
    .slice(0, 1200);
}

async function probe(label: string, route: string, body?: Record<string, unknown>) {
  const started = performance.now();
  let phase = 'before HTTP headers';
  const signal = AbortSignal.timeout(45_000);
  try {
    const response = await fetch(`${baseUrl}${route}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal,
    });
    const headersMs = Math.round(performance.now() - started);
    phase = 'reading HTTP body';
    const responseBody = await response.text();
    const elapsedMs = Math.round(performance.now() - started);
    const kind = response.status === 401 ? 'authentication' : response.status === 429
      ? 'rate limit' : response.status >= 500 ? 'server error' : response.ok ? 'success' : 'HTTP error';
    console.log(`${label}: HTTP ${response.status} (${kind}), headers=${headersMs}ms, total=${elapsedMs}ms`);
    const requestId = response.headers.get('x-request-id') ?? response.headers.get('nvcf-reqid');
    if (requestId) console.log(`${label}: request_id=${safeBody(requestId)}`);
    if (response.status === 429 && response.headers.get('retry-after')) {
      console.log(`${label}: retry_after=${safeBody(response.headers.get('retry-after')!)}`);
    }
    if (body || !response.ok) console.log(`${label}: body=${safeBody(responseBody)}`);
    return { ok: response.ok, status: response.status, body: responseBody };
  } catch (error) {
    const elapsedMs = Math.round(performance.now() - started);
    const timeout = signal.aborted || (error instanceof Error && error.name === 'TimeoutError');
    const cause = error instanceof Error && 'cause' in error ? error.cause : undefined;
    const causeCode = cause && typeof cause === 'object' && 'code' in cause ? String(cause.code) : 'unavailable';
    console.log(`${label}: ${timeout ? 'timeout' : 'network failure'} ${phase} after ${elapsedMs}ms; HTTP status/body unavailable; cause_code=${safeBody(causeCode)}`);
    return { ok: false, status: null, body: null };
  }
}

// This GET checks that the configured endpoint responds before model generation starts.
const models = await probe('models', '/models');
let modelListed = false;
if (models.ok && models.body) {
  const catalogue = JSON.parse(models.body) as { data?: Array<{ id?: string }> };
  const ids = catalogue.data?.map((entry) => entry.id) ?? [];
  modelListed = ids.includes(model);
  console.log(`models: selected_model_listed=${modelListed}`);
}
if (models.status === 401 || (process.argv.includes('--models-only') && !modelListed)) process.exitCode = 1;
else if (process.argv.includes('--route-only')) {
  // Intentionally invalid, so NVIDIA can acknowledge the POST route without model generation.
  const route = await probe('chat-route', '/chat/completions', { model, stream: false, messages: [] });
  if (route.status === null || route.status === 401 || route.status === 429 || route.status >= 500) {
    process.exitCode = 1;
  }
}
else if (!process.argv.includes('--models-only')) {
  const chat = await probe('chat', '/chat/completions', {
    model, stream: false, temperature: 0.2,
    messages: [{ role: 'system', content: 'Keep the answer short.' },
      { role: 'user', content: 'Reply with the word ready.' }],
  });
  if (!chat.ok || !chat.body) process.exitCode = 1;
  else {
    const parsed = JSON.parse(chat.body) as { choices?: Array<{ message?: { content?: string } }> };
    if (!parsed.choices?.[0]?.message?.content) process.exitCode = 1;
    else {
      const tool = await probe('tool', '/chat/completions', {
        model, stream: false, temperature: 0.2,
        messages: [{ role: 'system', content: 'Use the available tool to satisfy the request.' },
          { role: 'user', content: 'Call smoke_echo with text set to ready.' }],
        tools: [{ type: 'function', function: {
          name: 'smoke_echo', description: 'Echo a short string for a provider compatibility test.',
          parameters: z.toJSONSchema(z.object({ text: z.string() })),
        } }],
        tool_choice: 'auto',
      });
      if (!tool.ok || !tool.body) process.exitCode = 1;
      else {
        const result = JSON.parse(tool.body) as { choices?: Array<{ message?: { tool_calls?: Array<{
          function: { name: string; arguments: string };
        }> } }> };
        const call = result.choices?.[0]?.message?.tool_calls?.find((entry) => entry.function.name === 'smoke_echo');
        if (!call || JSON.parse(call.function.arguments).text !== 'ready') process.exitCode = 1;
        else console.log('NVIDIA chat and OpenAI-compatible tool calling: OK');
      }
    }
  }
}
