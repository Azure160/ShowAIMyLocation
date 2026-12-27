import { build } from 'esbuild';
import { mkdir, copyFile, readFile, writeFile, readdir } from 'node:fs/promises';

await mkdir('dist/web', { recursive: true });
const browser = await build({
  metafile: true,
  entryPoints: ['web/app.tsx', 'web/admin.tsx'],
  outdir: 'dist/web',
  // Fail the build if the automatic JSX runtime configuration is missing.
  tsconfig: 'tsconfig.json',
  bundle: true,
  minify: true,
  target: 'es2020',
  legalComments: 'eof',
  define: { 'process.env.NODE_ENV': '"production"' },
});
for (const file of ['index.html', 'admin.html', 'mark.svg', 'signal.svg'])
  await copyFile('web/' + file, 'dist/web/' + file);

// Compile only our TypeScript. Keep Node dependencies external and inspectable.
await build({
  entryPoints: ['server/main.ts'],
  outfile: 'dist/server.js',
  platform: 'node',
  format: 'esm',
  target: 'node24',
  packages: 'external',
  bundle: true,
});

// Distribute upstream notices alongside bundled browser code.
const packages = new Set(
  Object.keys(browser.metafile.inputs).flatMap((file) => {
    const match = /^(node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file);
    return match ? [match[1]] : [];
  }),
);
const notices = [];
for (const dir of Array.from(packages).sort()) {
  const license = (await readdir(dir)).find((name) => /^license(\.md|\.txt)?$/i.test(name));
  if (!license) throw Error('Review distribution terms for ' + dir);
  const { name, version } = JSON.parse(await readFile(dir + '/package.json', 'utf8'));
  notices.push(name + ' ' + version + '\n\n' + (await readFile(dir + '/' + license, 'utf8')));
}
await writeFile('dist/web/third-party-licenses.txt', notices.join('\n\n'));
