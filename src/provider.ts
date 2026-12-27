import { z } from 'zod';
import type { UserTool } from './userTools.js';

export type ProviderErrorKind = 'rate_limit' | 'auth' | 'unavailable' | 'timeout' | 'network' | 'invalid_response';

export class ProviderError extends Error {
  constructor(
    public readonly kind: ProviderErrorKind,
    message: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

function retryAfterSeconds(value: string | null) {
  if (!value) return undefined;
  const seconds = Number(value);
  const delay = Number.isFinite(seconds) ? seconds : (Date.parse(value) - Date.now()) / 1000;
  return Number.isFinite(delay) && delay > 0 ? Math.ceil(delay) : undefined;
}

export type ToolCall = {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
};

export type ProviderMessage = {
  role: 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
};

const responseSchema = z.object({
  choices: z.array(z.object({
    message: z.object({
      content: z.union([z.string(), z.null()]).optional(),
      tool_calls: z.array(z.object({
        id: z.string(),
        type: z.literal('function'),
        function: z.object({ name: z.string(), arguments: z.string() }),
      })).max(6).optional(),
    }),
  })).min(1),
  usage: z.object({
    prompt_tokens: z.number().optional(),
    completion_tokens: z.number().optional(),
    total_tokens: z.number().optional(),
  }).optional(),
});

export function isProviderConfigured() {
  if (process.env.NVIDIA_API_KEY || process.env.NVIDIA_MODEL) {
    return Boolean(process.env.NVIDIA_API_KEY && process.env.NVIDIA_MODEL);
  }
  return Boolean(process.env.GENIE_API_KEY && process.env.GENIE_MODEL);
}

export function ensureProviderConfigured() {
  if (!isProviderConfigured()) {
    throw new Error('Genie needs NVIDIA_API_KEY and NVIDIA_MODEL, or GENIE_API_KEY and GENIE_MODEL, configured before chat is available.');
  }
}

export function selectedProviderModel() {
  return process.env.NVIDIA_API_KEY || process.env.NVIDIA_MODEL
    ? process.env.NVIDIA_MODEL ?? null : process.env.GENIE_MODEL ?? null;
}

export async function callProvider(
  messages: ProviderMessage[],
  systemPrompt: string,
  tools: UserTool[],
) {
  ensureProviderConfigured();
  const useNvidia = Boolean(process.env.NVIDIA_API_KEY && process.env.NVIDIA_MODEL);
  const apiKey = useNvidia ? process.env.NVIDIA_API_KEY : process.env.GENIE_API_KEY;
  const model = useNvidia ? process.env.NVIDIA_MODEL : process.env.GENIE_MODEL;
  const baseUrl = (useNvidia
    ? process.env.NVIDIA_BASE_URL ?? 'https://integrate.api.nvidia.com/v1'
    : process.env.GENIE_API_BASE_URL ?? 'https://api.groq.com/openai/v1')
    .replace(/\/+$/, '');
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        stream: false,
        temperature: 0.2,
        ...(!useNvidia ? { parallel_tool_calls: false } : {}),
        messages: [{ role: 'system', content: systemPrompt }, ...messages],
        ...(tools.length ? {
          tools: tools.map((tool) => ({
            type: 'function',
            function: {
              name: tool.name,
              description: tool.description,
              parameters: z.toJSONSchema(z.object(tool.inputSchema)),
            },
          })),
          tool_choice: 'auto',
        } : {}),
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new ProviderError('timeout', 'Genie provider timed out.');
    }
    throw new ProviderError('network', 'Genie provider could not be reached.');
  }
  if (!response.ok) {
    if (response.status === 429) {
      throw new ProviderError('rate_limit', 'Genie provider is rate limited.',
        retryAfterSeconds(response.headers.get('retry-after')));
    }
    if (response.status === 401) throw new ProviderError('auth', 'Genie provider authentication failed.');
    throw new ProviderError('unavailable', `Genie provider returned HTTP ${response.status}.`,
      retryAfterSeconds(response.headers.get('retry-after')));
  }
  const parsed = responseSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    console.warn('Genie provider response schema mismatch:', parsed.error.issues.map((issue) =>
      `${issue.path.join('.') || '<root>'}: ${issue.code}`).join(', '));
    throw new ProviderError('invalid_response', 'Genie provider returned an invalid response.');
  }
  return parsed.data;
}
