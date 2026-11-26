import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';

// A lost backslash once made every payments row fail the BFF schema.
test('net tick fields keep a digit pattern in the BFF order schema', () => {
  const source = readFileSync(new URL('../lib/admin-bff.mjs', import.meta.url), 'utf8');
  assert.ok(source.includes('netTiyin:z.string().regex(/^\\d{1,19}$/)'));
});
