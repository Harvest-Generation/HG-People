// <!-- AGENT: INTEGRATION -->
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { testDatabaseUrl } from '../support/database-url.mjs';

const local = (port: number) => `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`;

test('direct SQL follows the Supabase stack the tests are using', () => {
  assert.equal(testDatabaseUrl({ NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:61321' }), local(61322));
  assert.equal(testDatabaseUrl({ NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321' }), local(54322));
  assert.equal(testDatabaseUrl({ TEST_DATABASE_URL: local(1), NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:61321' }), local(1));
});

test('direct SQL refuses to guess a database', () => {
  for (const url of [undefined, 'https://ref.supabase.co', 'http://127.0.0.1']) {
    assert.throws(() => testDatabaseUrl({ NEXT_PUBLIC_SUPABASE_URL: url }), /Set TEST_DATABASE_URL/);
  }
});
