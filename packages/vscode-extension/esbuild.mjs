import esbuild from 'esbuild';

const watch = process.argv.includes('--watch');
// --production (vscode:prepublish) : bundle minifié, sans sourcemap
const production = process.argv.includes('--production');

/** Bundle l'extension (et le core avec) en un seul fichier CommonJS */
const ctx = await esbuild.context({
  entryPoints: ['src/extension.ts'],
  bundle: true,
  outfile: 'dist/extension.js',
  platform: 'node',
  format: 'cjs',
  external: ['vscode'],
  sourcemap: !production,
  minify: production,
});

if (watch) {
  await ctx.watch();
  console.log('esbuild en mode watch...');
} else {
  await ctx.rebuild();
  await ctx.dispose();
  console.log('Extension bundlee dans dist/extension.js');
}
