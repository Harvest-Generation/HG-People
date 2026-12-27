// <!-- AGENT: INTEGRATION -->

/**
 * Postgres address for direct SQL in tests. Without an explicit address it is worked out from the
 * Supabase API address (local Supabase serves the database one port above the API), so the SQL can
 * never reach another project's stack on the same machine.
 * @param {Record<string, string | undefined>} env
 */
export function testDatabaseUrl(env = process.env) {
  const explicit = env.TEST_DATABASE_URL || env.SUPABASE_DB_URL;
  if (explicit) return explicit;

  const api = env.NEXT_PUBLIC_SUPABASE_URL ? new URL(env.NEXT_PUBLIC_SUPABASE_URL) : null;
  if (!api?.port || !['127.0.0.1', 'localhost', '[::1]'].includes(api.hostname)) {
    throw new Error(
      'Set TEST_DATABASE_URL: the test database address can only be worked out for a local Supabase stack'
    );
  }
  return `postgresql://postgres:postgres@${api.hostname}:${Number(api.port) + 1}/postgres`;
}
