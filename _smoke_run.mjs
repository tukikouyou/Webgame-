/* 运行 _smoke.ts 的小启动器:用 vite 的 JS API 把它打成 node 可执行的包(输出到 node_modules/.smoke,已被 .gitignore 忽略)再执行。
   用法:  node _smoke_run.mjs
   ⚠ 与 _smoke.ts 一样从未被运行过(见该文件开头的说明),不需要可直接删除。 */
import { build } from 'vite';
import { pathToFileURL } from 'node:url';
import { readdirSync } from 'node:fs';
import path from 'node:path';

const out = path.resolve('node_modules/.smoke');
await build({ configFile: false, logLevel: 'warn', build: { ssr: '_smoke.ts', outDir: out, emptyOutDir: true } });
const f = readdirSync(out).find(n => /^_smoke\.m?js$/.test(n));
await import(pathToFileURL(path.join(out, f)).href);
