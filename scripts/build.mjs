import { build } from 'esbuild';
import { mkdir, copyFile } from 'node:fs/promises';

await mkdir('dist/web', { recursive: true });
await build({
  entryPoints: ['web/app.tsx', 'web/admin.tsx'],
  outdir: 'dist/web',
  bundle: true,
  minify: true,
  target: 'es2020',
  legalComments: 'eof',
  define: { 'process.env.NODE_ENV': '"production"' },
});
for (const file of ['index.html', 'admin.html', 'mark.svg', 'signal.svg'])
  await copyFile('web/' + file, 'dist/web/' + file);
