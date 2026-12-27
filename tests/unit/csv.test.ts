// <!-- AGENT: BACKEND -->
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { csvCell, csvRow } from '../../src/lib/csv.ts';

test('commas and quotes stay inside their cell', () => {
  assert.equal(csvRow(['012-345 6789, ext 2', 'Ah "Boy" Tan']), '"012-345 6789, ext 2","Ah ""Boy"" Tan"');
});

test('formula-looking input is kept as text', () => {
  assert.equal(csvCell('=HYPERLINK("http://x","open")'), '"\'=HYPERLINK(""http://x"",""open"")"');
  assert.equal(csvCell('+60123'), '"\'+60123"');
  assert.equal(csvCell('@sum'), '"\'@sum"');
});

test('empty values become empty cells', () => {
  assert.equal(csvRow([null, undefined, '']), '"","",""');
});
