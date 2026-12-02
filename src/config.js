export function loadConfig(env) {
  const password = env.TERM_PASSWORD;
  if (!password) throw new Error('TERM_PASSWORD is required');
  return {
    password,
    host: env.HOST || '0.0.0.0',
    port: env.PORT ? Number(env.PORT) : 7681,
  };
}
