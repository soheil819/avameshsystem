import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';

await mkdir('work', { recursive: true });
for (const [entryPoint, outfile] of [
  ['web/src/shared/format.ts', 'work/ui-format.mjs'],
  ['web/src/telegram/data.ts', 'work/telegram-data.mjs'],
  ['web/src/shared/language/registry.ts', 'work/language-registry.mjs'],
  ['web/src/panel/palette-registry.ts', 'work/palette-registry.mjs'],
  ['web/src/panel/github.ts', 'work/panel-github.mjs'],
  ['web/src/panel/forward-model.ts', 'work/forward-model.mjs'],
  ['web/src/panel/tunnel-config.ts', 'work/tunnel-config.mjs'],
  ['web/src/panel/self-route.ts', 'work/self-route.mjs'],
  ['web/src/panel/server-rendering.ts', 'work/server-rendering.mjs'],
  ['web/src/panel/tunnel-presenters.ts', 'work/tunnel-presenters.mjs'],
  ['web/src/panel/traffic-dashboard.ts', 'work/traffic-dashboard.mjs'],
  ['web/src/panel/mesh-status.ts', 'work/mesh-status.mjs'],
]) {
  await build({
    entryPoints: [entryPoint],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    outfile,
  });
}

const result = spawnSync(process.execPath, ['--test', 'scripts/ui-format.test.mjs'], {
  stdio: 'inherit',
});
process.exitCode = result.status ?? 1;
