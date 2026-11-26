import { readdirSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { parse, compileScript } from '@vue/compiler-sfc';

const __dirname = resolve(fileURLToPath(import.meta.url), '..');
const projectRoot = resolve(__dirname, '../..');
const testDir = __dirname;
const outDir = join(projectRoot, 'node_modules', '.cache', `roboguide-tests-${process.pid}`);

const vueScriptPlugin = {
  name: 'vue-script-test-loader',
  setup(build) {
    build.onLoad({ filter: /\.vue$/ }, (args) => {
      const source = readFileSync(args.path, 'utf8');
      const { descriptor, errors } = parse(source, { filename: args.path });
      if (errors.length > 0) {
        return {
          errors: errors.map((e) => ({ text: e.message })),
        };
      }
      const compiled = compileScript(descriptor, {
        id: args.path,
        inlineTemplate: false,
      });
      return {
        contents: compiled.content,
        loader: compiled.lang === 'ts' ? 'ts' : 'js',
      };
    });
  },
};

const testFiles = readdirSync(testDir)
  .filter((name) => name.endsWith('.test.ts') || name.endsWith('.test.mts'))
  .sort();

if (testFiles.length === 0) {
  console.error('No *.test.ts files found in src/__tests__/');
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });

try {
  const entryPoints = testFiles.map((f) => join(testDir, f));
  const result = await esbuild.build({
    entryPoints,
    outdir: outDir,
    outExtension: { '.js': '.mjs' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    sourcemap: 'inline',
    packages: 'external',
    plugins: [vueScriptPlugin],
    alias: {
      '@': resolve(projectRoot, 'src'),
    },
    logLevel: 'silent',
  });

  if (result.errors.length > 0) {
    for (const err of result.errors) {
      console.error(err);
    }
    process.exit(1);
  }

  const builtFiles = testFiles.map((f) =>
    join(outDir, f.replace(/\.m?ts$/, '.mjs'))
  );

  const run = spawnSync(
    process.execPath,
    ['--test', '--test-reporter=spec', ...builtFiles],
    {
      cwd: projectRoot,
      stdio: 'inherit',
      env: { ...process.env },
    }
  );

  process.exitCode = run.status ?? 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
