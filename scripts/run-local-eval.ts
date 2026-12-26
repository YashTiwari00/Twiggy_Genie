const calibration = process.argv.includes('--calibration');
const port = Number(process.env.EVAL_PORT ?? 3102);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('EVAL_PORT must be a valid TCP port.');
}

process.env.EVAL_BASE_URL = `http://127.0.0.1:${port}`;
process.env.TWIGGY_NO_LISTEN = '1';
process.env.DATABASE_PATH ??= 'data/twiggy-eval.db';
if (calibration) process.env.EVAL_CALIBRATION_COUNT ??= '3';

const { app } = await import('../src/server.js');
await app.listen({ port, host: '127.0.0.1' });
try {
  await import('./evaluate.js');
} finally {
  await app.close();
}
