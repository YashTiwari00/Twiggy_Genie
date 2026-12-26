import { z } from 'zod';
import type { UserTool } from './userTools.js';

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

export function ensureProviderConfigured() {
  if (!process.env.GENIE_API_KEY || !process.env.GENIE_MODEL) {
    throw new Error('Genie needs GENIE_API_KEY and GENIE_MODEL configured before chat is available.');
  }
}

export async function callProvider(
  messages: ProviderMessage[],
  systemPrompt: string,
  tools: UserTool[],
) {
  ensureProviderConfigured();
  const baseUrl = (process.env.GENIE_API_BASE_URL ?? 'https://api.groq.com/openai/v1')
    .replace(/\/+$/, '');
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.GENIE_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env.GENIE_MODEL,
        temperature: 0.2,
        parallel_tool_calls: false,
        messages: [{ role: 'system', content: systemPrompt }, ...messages],
        tools: tools.map((tool) => ({
          type: 'function',
          function: {
            name: tool.name,
            description: tool.description,
            parameters: z.toJSONSchema(z.object(tool.inputSchema)),
          },
        })),
        tool_choice: 'auto',
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new Error('Genie provider is unavailable or timed out.');
  }
  if (!response.ok) {
    throw new Error(`Genie provider returned HTTP ${response.status}.`);
  }
  const parsed = responseSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    console.warn('Genie provider response schema mismatch:', parsed.error.issues.map((issue) =>
      `${issue.path.join('.') || '<root>'}: ${issue.code}`).join(', '));
    throw new Error('Genie provider returned an invalid response.');
  }
  return parsed.data;
}
