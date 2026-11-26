import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc';

const srcDir = resolve(process.cwd(), 'src');

function collectVueFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectVueFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.vue')) {
      results.push(full);
    }
  }
  return results.sort();
}

test('all Vue SFC components parse and compile cleanly without syntax/template errors', () => {
  const files = collectVueFiles(srcDir);
  assert.ok(files.length >= 8, `Expected at least 8 Vue files, found ${files.length}`);

  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    const { descriptor, errors } = parse(source, { filename: file });
    assert.equal(errors.length, 0, `${file} parse errors: ${errors.map((e) => e.message).join('; ')}`);

    if (descriptor.script || descriptor.scriptSetup) {
      const script = compileScript(descriptor, { id: file });
      assert.ok(script.content.length > 0, `${file} compiled script should not be empty`);
    }

    if (descriptor.template) {
      const tpl = compileTemplate({
        source: descriptor.template.content,
        filename: file,
        id: file,
        compilerOptions: { mode: 'module' },
      });
      assert.equal(
        tpl.errors.length,
        0,
        `${file} template compile errors: ${tpl.errors.map((e) => String(e)).join('; ')}`
      );
    }
  }
});
