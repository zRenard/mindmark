// Génère src/d3.generated.ts : le code minifié de d3 (et sa licence ISC,
// qui doit accompagner toute copie) sous forme de chaîne, pour l'insérer
// dans le HTML produit par renderHtml(). La vue n'a ainsi besoin d'aucun
// CDN : elle fonctionne hors ligne, en webview VSCode comme en HTML statique.
// Lancé automatiquement par `npm run build` (fichier généré non versionné).
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
// le champ "exports" de d3 interdit require.resolve('d3/package.json') :
// on remonte depuis son point d'entrée jusqu'au package.json de d3
let pkgDir = dirname(require.resolve('d3'));
const readPkg = (dir) => {
  try { return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')); } catch { return null; }
};
while (readPkg(pkgDir)?.name !== 'd3') {
  const up = dirname(pkgDir);
  if (up === pkgDir) throw new Error('package d3 introuvable');
  pkgDir = up;
}
const { version } = readPkg(pkgDir);
const license = readFileSync(join(pkgDir, 'LICENSE'), 'utf8').trim();
const code = readFileSync(join(pkgDir, 'dist', 'd3.min.js'), 'utf8')
  // ne doit jamais fermer le <script> qui l'enveloppe
  .replace(/<\/script/gi, '<\\/script');

const js = '/*! d3 v' + version + ' | ' + license.replace(/\*\//g, '* /') + ' */\n' + code;

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'd3.generated.ts');
writeFileSync(
  out,
  '// Généré par scripts/embed-d3.mjs — ne pas modifier, ne pas versionner.\n' +
    'export const D3_VERSION: string = ' + JSON.stringify(version) + ';\n' +
    'export const D3_JS: string = ' + JSON.stringify(js) + ';\n'
);
console.log('d3 v' + version + ' embarqué dans ' + out);
