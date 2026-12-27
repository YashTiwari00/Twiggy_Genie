export function retryableReadOnlyIntent(text: string) {
  const message = text.trim();
  return /^(?:find|show|list|suggest|recommend|a |an |get me |i want |what |which )/i.test(message) &&
    !/\b(?:order|add|put|buy|change|set|remove|swap|replace|preview|checkout|confirm|cancel|for two)\b/i.test(message);
}

export function rateLimitDelayMs(retryAfterSeconds: number | undefined, retryNumber: number) {
  const fallback = Math.min(4000, 1000 * 2 ** (retryNumber - 1));
  const requested = retryAfterSeconds && retryAfterSeconds > 0
    ? Math.ceil(retryAfterSeconds * 1000) : fallback;
  return requested <= 10_000 ? requested : null;
}

export function createPacer(
  intervalMs: number,
  now: () => number = () => Date.now(),
  wait: (milliseconds: number) => Promise<unknown> = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds)),
) {
  let lastRequestAt: number | null = null;
  return async () => {
    const delay = lastRequestAt === null ? 0 : Math.max(0, lastRequestAt + intervalMs - now());
    if (delay) await wait(delay);
    lastRequestAt = now();
  };
}

export async function withReadOnlyRateLimitRetry<T>(
  text: string,
  operation: () => Promise<T>,
  wait: (milliseconds: number) => Promise<unknown> = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds)),
) {
  for (let attempt = 0; ; attempt += 1) {
    try { return await operation(); }
    catch (error) {
      const failure = error as { providerError?: string; retryAfterSeconds?: number };
      if (failure?.providerError !== 'rate_limit' || attempt >= 2 ||
          !retryableReadOnlyIntent(text)) throw error;
      const delay = rateLimitDelayMs(failure.retryAfterSeconds, attempt + 1);
      if (delay === null) throw error; // Never retry before a longer provider cooldown expires.
      await wait(delay);
    }
  }
}
