// Tests de rendu headless des layouts (jsdom + d3 réels).
// Le code client des renderers (RENDERERS_JS) est évalué dans un DOM
// simulé, comme le ferait le navigateur ou la webview VSCode.
// Lancer : npm test (build automatique via pretest)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const { parse, renderHtml, renameLine, nodeEdit, computeMetrics, formatMetricsMarkdown, updateSavedViews } = require('@mindmark/core');
const { RENDERERS_JS } = require('@mindmark/core/dist/renderers.js');
const { VIEW_STATE_JS } = require('@mindmark/core/dist/view-state.js');

const EXAMPLES = new URL('../examples/', import.meta.url);
const D3_DIST = new URL('../node_modules/d3/dist/d3.min.js', import.meta.url);

function makeDom() {
  const dom = new JSDOM('<!DOCTYPE html><body><svg id="mindmap"></svg></body>', {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  // jsdom n'implémente ni getBBox, ni canvas 2d, ni les SVGAnimatedLength
  // que lit d3-zoom : stubs minimaux
  window.SVGElement.prototype.getBBox = function () {
    return { x: -200, y: -150, width: 400, height: 300 };
  };
  window.HTMLCanvasElement.prototype.getContext = function () {
    return { font: '', measureText: (t) => ({ width: t.length * 7 }) };
  };
  window.open = () => null; // évite les erreurs "not implemented" de jsdom
  const svg = window.document.querySelector('#mindmap');
  Object.defineProperty(svg, 'width', { value: { baseVal: { value: 800 } } });
  Object.defineProperty(svg, 'height', { value: { baseVal: { value: 600 } } });
  window.eval(readFileSync(D3_DIST, 'utf8'));
  window.eval(RENDERERS_JS);
  return { window, svg };
}

const fishboneSrc = readFileSync(new URL('fishbone.md', EXAMPLES), 'utf8');
const result = parse(fishboneSrc);
const CATS = ['Planification', 'Motivation', 'Environnement', 'Physique', 'Social', 'Outils'];

const textsOf = (svg) => [...svg.querySelectorAll('text')].map((t) => t.textContent);
// le clic sur le texte remonte au <g> du nœud qui porte le listener
const clickOn = (window, svg, label) => {
  const txt = [...svg.querySelectorAll('text')].find((n) => n.textContent === label);
  assert.ok(txt, 'nœud "' + label + '" présent');
  txt.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
};

test('focus et filtres : conservent le contexte et les descendants correspondants', () => {
  const { window } = makeDom();
  window.eval(VIEW_STATE_JS);
  const root = parse('# Projet\n## Alpha\n- [ ] Réviser\n  - Détail\n- [x] Livré\n## Bêta\n### Divers\n').root;
  const state = { focus: JSON.stringify([['Projet', 0], ['Alpha', 0]]), keyword: '', checkbox: 'all' };
  const prepare = () => window.mindmapViewState.prepare(root, state);
  const labels = (n) => [n.content.replace(/<[^>]*>/g, ''), ...n.children.flatMap(labels)];
  assert.deepEqual(labels(prepare()), ['Projet', 'Alpha', '[ ] Réviser', 'Détail', '[x] Livré']);
  state.focus = null;
  state.checkbox = 'todo';
  assert.deepEqual(labels(prepare()), ['Projet', 'Alpha', '[ ] Réviser', 'Détail']);
  state.keyword = 'reviser';
  assert.deepEqual(labels(prepare()), ['Projet', 'Alpha', '[ ] Réviser', 'Détail']);
  state.keyword = 'absent';
  assert.deepEqual(labels(prepare()), ['Projet']);
  state.keyword = '';
  state.checkbox = 'done';
  assert.deepEqual(labels(prepare()), ['Projet', 'Alpha', '[x] Livré']);
  state.focus = 'introuvable';
  prepare();
  assert.equal(state.focus, null);
  assert.equal(state.missingFocus, true);
  const withNote = parse('# Projet\n## Alpha\nUne note sur l’équipe.\n### Détail\n## Bêta\n').root;
  assert.deepEqual(labels(window.mindmapViewState.prepare(withNote, {
    focus: null, keyword: 'equipe', checkbox: 'all',
  })), ['Projet', 'Alpha', 'Détail']);
});

test('les clés de pliage restent stables quand des frères homonymes sont filtrés', () => {
  const { window } = makeDom();
  window.eval(VIEW_STATE_JS);
  const root = parse('# Racine\n## Même\n### Premier\n## Même\n### Second\n').root;
  const filtered = window.mindmapViewState.prepare(root, { keyword: 'second', checkbox: 'all', focus: null });
  const key = JSON.stringify([['Racine', 0], ['Même', 1]]);
  assert.equal(filtered.children[0].payload.viewKey, key);
  for (const layout of ['tree', 'map', 'radial']) {
    const renderer = window.createMindmapRenderer(layout, '#mindmap');
    renderer.setData(filtered, {});
    const line = Number(filtered.children[0].payload.lines.split(',')[0]);
    renderer.toggleFold(line);
    assert.deepEqual(Array.from(renderer.getFolds()), [key]);
    renderer.setData(window.mindmapViewState.prepare(root, { keyword: '', checkbox: 'all', focus: null }), {});
    assert.ok(!textsOf(window.document.querySelector('#mindmap')).includes('Second'));
    renderer.destroy();
  }
});

test('vues enregistrées : YAML compact, migration JSON et préservation du frontmatter', () => {
  const view = { name: 'Travail', layout: 'map', direction: 'left', folded: ['R/A'], focus: 'R/A', keyword: 'équipe', checkbox: 'todo' };
  const original = '---\r\ntitle: "R" # commentaire\r\nmindmap:\r\n  layout: tree\r\n---\r\n# R\r\n## A\r\n';
  const saved = updateSavedViews(original, [view]);
  assert.equal(saved.replace(/mindmarkViews:\r\n(?: +[^\r\n]*\r\n)+/, ''), original);
  assert.deepEqual(parse(saved).views, [view]);
  const changed = updateSavedViews(saved, [{ ...view, keyword: 'autre' }]);
  assert.equal(parse(changed).views[0].keyword, 'autre');
  assert.equal(changed.replace(/mindmarkViews:\r\n(?: +[^\r\n]*\r\n)+/, ''), original);
  const withoutHeader = updateSavedViews('# R\n', [view]);
  assert.equal(parse(withoutHeader).root.content, 'R');
  const withBom = '\uFEFF---\ntitle: T\n---\n# R\n';
  assert.equal(updateSavedViews(withBom, [view]).replace(/mindmarkViews:\n(?: +[^\n]*\n)+/, ''), withBom);
  assert.throws(() => updateSavedViews('---\n{title: T}\n---\n# R\n', [view]));
  assert.throws(() => updateSavedViews('---\r\ntitle: R\n---\r\n# R\r\n', [view]), /fins de ligne mixtes/);
  assert.throws(() => updateSavedViews('---\nmindmarkViews:\n  - name: autre # conserver\n---\n# R\n', [view]), /commentaires/);
  assert.throws(() => updateSavedViews("---\nmindmarkViews:\n  - name: l'été # garder\n---\n# R\n", [view]), /commentaires/);
  assert.throws(() => updateSavedViews('---\nmindmarkViews:\n  - name: autre\n    custom: garder\n---\n# R\n', [view]), /propriétés inconnues/);

  const key = (...parts) => JSON.stringify(parts.map((part) => typeof part === 'string' ? [part, 0] : part));
  const rich = {
    name: 'Vue #1', layout: 'map', direction: 'right', checkbox: 'all', keyword: '', focus: key('Racine', 'A/B'),
    folded: Array.from({ length: 20 }, (_, i) => key('Racine', 'Branche ' + i))
      .concat([key('Racine', ['Même', 1], 'Enfant: # spécial'), key('Racine')]),
  };
  const legacy = '---\ntitle: R # commentaire\nmindmarkViews: ' + JSON.stringify([rich]) +
    '\n# conserver ce commentaire\nauthor: Test\n---\n# R\n';
  assert.deepEqual(parse(legacy).views, [rich], 'les anciennes vues restent lisibles');
  const compact = updateSavedViews(legacy, parse(legacy).views);
  assert.deepEqual(parse(compact).views, [rich]);
  assert.ok(compact.includes('    root: "Racine"\n'));
  assert.ok(compact.includes('      - "Branche 0"\n'));
  assert.ok(compact.includes('      - [["Même",1],"Enfant: # spécial"]\n'));
  assert.ok(!compact.includes('    checkbox:') && !compact.includes('    keyword:') && !compact.includes('    direction:'));
  assert.ok(compact.length < legacy.length * 0.7, 'format réduit de plus de 30 %');
  assert.ok(compact.includes('# conserver ce commentaire\nauthor: Test'));
  const updated = updateSavedViews(compact, [{ ...rich, name: 'Autre' }]);
  assert.equal(parse(updated).views[0].name, 'Autre');
  assert.ok(updated.includes('# conserver ce commentaire\nauthor: Test'));
  const second = { ...view, name: 'Second', folded: [key(['Racine', 1], 'A"B')], focus: null };
  assert.deepEqual(parse(updateSavedViews(compact, [rich, second])).views, [rich, second]);
  assert.deepEqual(parse(updateSavedViews(compact, [])).views, []);
  assert.throws(() => parse('---\nmindmarkViews:\n  - name: Vue\n    root: R\n    folded:\n      - [A, [B, -1]]\n---\n# R\n'), /chemin de vue invalide/);
});

test('vues enregistrées : priorités facultatives et validation', () => {
  const view = { name: 'Priorités', layout: 'tree', direction: 'right', folded: [], focus: null,
    keyword: '', checkbox: 'all', priorities: [1, 3] };
  const saved = updateSavedViews('# R\n', [view]);
  assert.match(saved, /priorities: \[1,3\]/);
  assert.deepEqual(parse(saved).views, [view]);
  assert.deepEqual(parse(updateSavedViews(saved, [{ ...view, priorities: [] }])).views,
    [{ name: 'Priorités', layout: 'tree', direction: 'right', folded: [], focus: null, keyword: '', checkbox: 'all' }]);
  assert.throws(() => updateSavedViews('# R\n', [{ ...view, priorities: [1, 1] }]));
  assert.throws(() => updateSavedViews('# R\n', [{ ...view, priorities: [6] }]));
});

test('extension : vues locales persistantes, héritage et suppression sans modification du document', async () => {
  const Module = require('node:module');
  const handlers = {}, messages = [], errors = [];
  const legacyView = { name: 'Ancienne', layout: 'map', direction: 'right', folded: [], focus: null, keyword: '', checkbox: 'all' };
  let source = '---\nmindmarkViews: ' + JSON.stringify([legacyView]) + '\n---\n# Racine\n## Alpha\n';
  const original = source;
  const storage = new Map();
  let failUpdate = false;
  const workspaceState = {
    get: (key) => storage.get(key),
    update: async (key, value) => {
      if (failUpdate) throw new Error('Stockage indisponible');
      storage.set(key, value);
    },
  };
  let dispose;
  const doc = {
    uri: { toString: () => 'file:///test.md' }, fileName: 'test.md', languageId: 'markdown',
    getText: () => source,
  };
  const disposable = { dispose() {} };
  const panel = {
    webview: {
      cspSource: 'test:', asWebviewUri: () => ({ toString: () => 'test:' }),
      onDidReceiveMessage(fn) { handlers.message = fn; return disposable; },
      postMessage(msg) { messages.push(msg); },
    },
    onDidDispose(fn) { dispose = fn; }, reveal() {},
  };
  const vscode = {
    commands: { registerCommand(name, fn) { handlers[name] = fn; return disposable; } },
    window: {
      activeTextEditor: { document: doc }, createWebviewPanel: () => panel,
      onDidChangeTextEditorSelection: () => disposable,
      showErrorMessage: (message) => errors.push(message),
    },
    workspace: {
      workspaceFolders: [], onDidChangeTextDocument(fn) { handlers.change = fn; return disposable; },
    },
    Uri: { joinPath: () => ({ toString: () => 'test:' }) },
    ViewColumn: { Beside: 2 },
  };
  const load = Module._load;
  let extension;
  try {
    Module._load = function (id, ...args) { return id === 'vscode' ? vscode : load.call(this, id, ...args); };
    extension = require('../packages/vscode-extension/dist/extension.js');
  } finally {
    Module._load = load;
  }
  extension.activate({ subscriptions: [], workspaceState });
  handlers['mindmark.showPreview']();
  assert.ok(panel.webview.html.includes('"name":"Ancienne"'), 'ancienne vue disponible à l’ouverture');
  const view = { name: 'Travail', layout: 'tree', direction: 'right', folded: [], focus: null, keyword: '', checkbox: 'all' };
  await handlers.message({ type: 'savedView', action: 'save', view });
  assert.equal(source, original, 'aucune écriture dans le document');
  assert.deepEqual(messages.at(-1).views, [legacyView, view]);
  assert.equal(messages.at(-1).type, 'savedViewResult');
  source = original + '\nTexte ajouté\n';
  handlers.change({ document: doc });
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.deepEqual(messages.at(-1).views, [legacyView, view], 'les modifications du fichier conservent les vues locales');
  dispose();
  extension.activate({ subscriptions: [], workspaceState });
  handlers['mindmark.showPreview']();
  assert.ok(panel.webview.html.includes('"name":"Travail"'), 'vue restaurée après réactivation');
  const replacement = { ...view, keyword: 'modifiée' };
  await handlers.message({ type: 'savedView', action: 'save', view: replacement });
  assert.deepEqual(messages.at(-1).views, [legacyView, replacement], 'une vue locale de même nom est remplacée');
  await handlers.message({ type: 'savedView', action: 'delete', view: { name: 'Travail' } });
  await handlers.message({ type: 'savedView', action: 'delete', view: { name: 'Ancienne' } });
  assert.equal(source, original + '\nTexte ajouté\n');
  assert.deepEqual(messages.at(-1).views, []);
  dispose();
  handlers['mindmark.showPreview']();
  assert.ok(!panel.webview.html.includes('"name":"Ancienne"'), 'vue héritée supprimée localement ne réapparaît pas');
  await handlers.message({ type: 'savedView', action: 'save', view: { name: 'Invalide' } });
  assert.equal(errors.length, 1);
  assert.ok(messages.at(-1).error);
  failUpdate = true;
  await handlers.message({ type: 'savedView', action: 'save', view });
  assert.match(messages.at(-1).error, /Stockage indisponible/);
  assert.deepEqual(storage.get('mindmark.savedViews:file:///test.md'), []);
});

test('interface : focus, filtres et capture de vue fonctionnent dans les quatre dispositions', () => {
  const { VirtualConsole } = require('jsdom');
  for (const layout of ['tree', 'map', 'radial', 'fishbone']) {
    const messages = [], errors = [];
    const source = '---\nmindmap:\n  layout: ' + layout + '\n---\n# Projet\n## Alpha <!-- {"fold": true} -->\n### Détail\n## Bêta\n';
    const virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', (err) => errors.push(err.message));
    const dom = new JSDOM(renderHtml(parse(source), { webview: true }), {
      runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole,
      beforeParse(window) {
        window.SVGElement.prototype.getBBox = () => ({ x: -200, y: -150, width: 400, height: 300 });
        Object.defineProperty(window.SVGElement.prototype, 'width', { value: { baseVal: { value: 800 } } });
        Object.defineProperty(window.SVGElement.prototype, 'height', { value: { baseVal: { value: 600 } } });
        window.HTMLCanvasElement.prototype.getContext = () => ({ measureText: (s) => ({ width: s.length * 7 }) });
        window.acquireVsCodeApi = () => ({ postMessage: (msg) => messages.push(msg) });
      },
    });
    const { window } = dom, doc = window.document, svg = doc.querySelector('#mindmap');
    assert.deepEqual(errors, [], layout + ': scripts exécutés');
    const viewButton = doc.querySelector('#mm-view-btn');
    const panel = doc.querySelector('#mm-view-panel');
    viewButton.click();
    assert.equal(viewButton.getAttribute('aria-expanded'), 'true');
    assert.ok(panel.classList.contains('open'));
    doc.querySelector('#mm-filter-keyword').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(viewButton.getAttribute('aria-expanded'), 'false');
    assert.ok(!panel.classList.contains('open'));
    assert.equal(doc.activeElement, viewButton);
    viewButton.click();
    doc.querySelector('#mm-view-close').click();
    assert.ok(!panel.classList.contains('open'));
    assert.equal(viewButton.getAttribute('aria-expanded'), 'false');
    const alpha = [...svg.querySelectorAll('text')].find((t) => t.textContent === 'Alpha');
    alpha.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }));
    doc.querySelector('#mm-focus').click();
    assert.ok(!textsOf(svg).includes('Bêta'), layout + ': focus');
    doc.querySelector('#mm-focus-clear').click();
    assert.ok(textsOf(svg).includes('Bêta'), layout + ': focus retiré');
    const keyword = doc.querySelector('#mm-filter-keyword');
    keyword.value = 'bêta';
    keyword.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.ok(!textsOf(svg).includes('Alpha'), layout + ': filtre');
    doc.querySelector('#mm-view-name').value = 'Test';
    doc.querySelector('#mm-view-save').click();
    const msg = messages.at(-1);
    assert.equal(msg.type, 'savedView');
    assert.equal(msg.view.layout, layout);
    assert.equal(msg.view.keyword, 'bêta');
    window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'savedViewResult', views: [msg.view] } }));
    keyword.value = '';
    keyword.dispatchEvent(new window.Event('input', { bubbles: true }));
    const list = doc.querySelector('#mm-view-list');
    list.value = 'Test';
    doc.querySelector('#mm-view-apply').click();
    assert.equal(keyword.value, 'bêta', layout + ': filtre restauré');
    assert.ok(!textsOf(svg).includes('Alpha'), layout + ': vue restaurée');
    const foldedView = {
      ...msg.view, name: 'Pliée', layout: layout === 'map' ? 'tree' : 'map', direction: 'left', keyword: '',
      folded: [JSON.stringify([['Projet', 0], ['Alpha', 0]])], focus: null,
    };
    window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'savedViewResult', views: [foldedView] } }));
    list.value = 'Pliée';
    doc.querySelector('#mm-view-apply').click();
    assert.equal(doc.querySelector('#mm-view-layout').value, foldedView.layout, layout + ': disposition restaurée');
    assert.equal(doc.querySelector('#mm-view-direction').value, 'left', layout + ': direction restaurée');
    assert.ok(textsOf(svg).includes('Alpha'), layout + ': branche présente');
    assert.ok(!textsOf(svg).includes('Détail'), layout + ': pliage restauré après changement de disposition');
    const unfoldedView = { ...foldedView, name: 'Dépliée', keyword: 'bêta', folded: [] };
    window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'savedViewResult', views: [unfoldedView] } }));
    list.value = 'Dépliée';
    doc.querySelector('#mm-view-apply').click();
    doc.querySelector('#mm-filter-clear').click();
    assert.ok(textsOf(svg).includes('Détail'), layout + ': branche masquée restaurée dépliée');
    dom.window.close();
  }
});

test('filtre de priorité : mise en évidence, combinaison et restauration des vues', () => {
  const { VirtualConsole } = require('jsdom');
  for (const layout of ['tree', 'map', 'radial', 'fishbone']) {
    const messages = [], errors = [], virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', (err) => errors.push(err.message));
    const source = '---\nmindmap:\n  layout: ' + layout + '\n---\n# Projet\n' +
      '## Alpha <!-- {"priority":1} -->\n### Détail <!-- {"priority":3} -->\n## Bêta <!-- {"priority":2} -->\n## Sans priorité\n';
    const dom = new JSDOM(renderHtml(parse(source), { webview: true }), {
      runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole,
      beforeParse(window) {
        window.SVGElement.prototype.getBBox = () => ({ x: -200, y: -150, width: 400, height: 300 });
        Object.defineProperty(window.SVGElement.prototype, 'width', { value: { baseVal: { value: 800 } } });
        Object.defineProperty(window.SVGElement.prototype, 'height', { value: { baseVal: { value: 600 } } });
        window.HTMLCanvasElement.prototype.getContext = () => ({ measureText: (s) => ({ width: s.length * 7 }) });
        window.acquireVsCodeApi = () => ({ postMessage: (msg) => messages.push(msg) });
      },
    });
    const { window } = dom, doc = window.document, svg = doc.querySelector('#mindmap');
    const group = (name) => [...svg.querySelectorAll('text')].find((t) => t.textContent === name).parentNode;
    const filters = [...doc.querySelectorAll('[name="mm-priority-filter"]')];
    filters[0].click(); filters[2].click();
    assert.ok(!group('Alpha').classList.contains('mm-priority-dim'), layout);
    assert.ok(!group('Détail').classList.contains('mm-priority-dim'), layout);
    assert.ok(group('Bêta').classList.contains('mm-priority-dim'), layout);
    assert.ok(group('Sans priorité').classList.contains('mm-priority-dim'), layout);
    assert.ok(!window.mindmapExport.svg('#mindmap').svg.includes('mm-priority-dim'));
    if (layout !== 'fishbone') {
      group('Alpha').querySelector('text').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      assert.ok(!textsOf(svg).includes('Détail'), 'pliage conservé');
      group('Alpha').querySelector('text').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      assert.ok(!group('Détail').classList.contains('mm-priority-dim'), 'mise en évidence après dépliage');
    }
    const updated = parse(source.replace('"priority":2', '"priority":3'));
    window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'setData', ...updated } }));
    assert.ok(!group('Bêta').classList.contains('mm-priority-dim'), 'priorité mise à jour en direct');
    window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'setData', ...parse(source) } }));
    assert.ok(group('Bêta').classList.contains('mm-priority-dim'));
    doc.querySelector('#mm-view-name').value = 'Test';
    doc.querySelector('#mm-view-save').click();
    const msg = messages.at(-1);
    assert.deepEqual(Array.from(msg.view.priorities), [1, 3]);
    window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'savedViewResult', views: [msg.view] } }));
    doc.querySelector('#mm-filter-clear').click();
    assert.ok(!group('Bêta').classList.contains('mm-priority-dim'));
    assert.ok(filters.every((input) => !input.checked));
    doc.querySelector('#mm-view-list').value = 'Test';
    doc.querySelector('#mm-view-apply').click();
    assert.ok(filters[0].checked && filters[2].checked);
    assert.ok(group('Bêta').classList.contains('mm-priority-dim'));
    assert.ok(!group('Alpha').classList.contains('mm-priority-dim'));
    const keyword = doc.querySelector('#mm-filter-keyword');
    keyword.value = 'bêta';
    keyword.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.ok(group('Bêta').classList.contains('mm-priority-dim'), 'les filtres se combinent');
    assert.ok(!textsOf(svg).includes('Alpha'), 'le filtre texte reste hiérarchique');
    doc.querySelector('#mm-filter-clear').click();
    assert.ok(textsOf(svg).includes('Alpha'));
    assert.ok(!group('Bêta').classList.contains('mm-priority-dim'));
    assert.deepEqual(errors, [], layout);
    dom.window.close();
  }
});

test('parse : layout, titre et lineOffset', () => {
  assert.equal(result.layout, 'fishbone');
  assert.equal(result.title, 'Séances manquées');
  // payload.lines est relatif au contenu ; lineOffset ramène au fichier
  const [start] = result.root.payload.lines.split(',').map(Number);
  const fileLines = fishboneSrc.split('\n');
  assert.equal(fileLines[start + result.lineOffset], '# Séances manquées');
});

test('renderHtml : les 4 layouts produisent le bon payload', () => {
  for (const layout of ['tree', 'map', 'radial', 'fishbone']) {
    const r = parse(fishboneSrc.replace(/layout: \w+/, 'layout: ' + layout));
    assert.equal(r.layout, layout);
    const html = renderHtml(r);
    assert.ok(html.includes('"layout":"' + layout + '"'));
    assert.ok(html.includes('createMindmapRenderer'));
  }
});

test('renderHtml : d3 embarqué, aucun script externe (hors ligne)', () => {
  const html = renderHtml(result, { webview: true });
  assert.ok(!/<script[^>]+src=/.test(html), 'aucun <script src=...>');
  assert.ok(!html.includes('cdn.jsdelivr'), 'plus de CDN');
  assert.ok(/d3 v7\.\d+\.\d+ \| /.test(html), 'licence de d3 conservée');
  assert.ok(html.includes("script-src 'unsafe-inline';"), 'CSP webview sans origine externe');

  // la page s'exécute seule : d3 et les renderers proviennent du HTML
  // (le rendu lui-même échoue sous jsdom, sans canvas ni getBBox : erreurs
  // ignorées ici, le rendu est couvert par les autres tests)
  const { VirtualConsole } = require('jsdom');
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
  assert.equal(typeof dom.window.d3.select, 'function', 'd3 chargé depuis la page');
  assert.equal(typeof dom.window.createMindmapRenderer, 'function', 'renderers chargés');
  dom.window.close();
});

test('export SVG : carte entière, autonome, sans état d\'interaction', () => {
  const { window, svg } = makeDom();
  const map = window.createMindmapRenderer('map', '#mindmap');
  map.setData(result.root, result.jsonOptions);
  // zoom/déplacement de l'utilisateur et un nœud surligné : sans effet sur l'export
  svg.querySelector('g').setAttribute('transform', 'translate(123,45) scale(2)');
  const fileLines = fishboneSrc.split('\n');
  window.mindmapNavigation.highlight('#mindmap', fileLines.indexOf('## Social') - result.lineOffset);

  const out = window.mindmapExport.svg('#mindmap');
  // getBBox stubbé : { x: -200, y: -150, width: 400, height: 300 } + marge de 20
  assert.equal(out.width, 440);
  assert.equal(out.height, 340);
  const doc = new window.DOMParser().parseFromString(out.svg, 'image/svg+xml');
  const root = doc.documentElement;
  assert.equal(root.namespaceURI, 'http://www.w3.org/2000/svg', 'SVG valide (espace de noms)');
  assert.ok(out.svg.includes('xmlns="http://www.w3.org/2000/svg"'), 'xmlns déclaré pour un fichier autonome');
  assert.equal(root.getAttribute('viewBox'), '-220 -170 440 340');
  assert.equal(root.querySelector('g').getAttribute('transform'), null, 'zoom courant ignoré');
  assert.equal(root.getAttribute('id'), null);
  assert.equal(root.querySelectorAll('.mm-active').length, 0, 'pas de surlignage exporté');
  assert.ok([...root.querySelectorAll('text')].some((t) => t.textContent === 'Environnement'));
  assert.ok(svg.querySelector('.mm-active'), 'la vue elle-même est intacte');
  map.destroy();

  // la page générée propose l'export, nom de fichier tiré du titre
  const html = renderHtml(result);
  assert.ok(html.includes('id="mm-export"'));
  assert.ok(html.includes('"title":"Séances manquées"'));
  assert.ok(html.includes('.replace(/[\\\\/:*?"<>|]+/g'), 'regex du nom de fichier intacte dans la page');
});

test('parse : direction validée (right par défaut)', () => {
  const withDir = parse('---\nmindmap:\n  direction: left\n---\n# R\n## A\n');
  assert.equal(withDir.jsonOptions.direction, 'left');
  const invalid = parse('---\nmindmap:\n  direction: sideways\n---\n# R\n## A\n');
  assert.equal(invalid.jsonOptions.direction, 'right', 'valeur invalide -> right par défaut');
  const unset = parse('# R\n## A\n');
  assert.equal(unset.jsonOptions.direction, 'right', 'absent -> right par défaut');
});

const treeSrc = [
  '---', 'title: T', 'mindmap:', '  direction: right',
  '  palette: ["#4c6ef5", "#37b24d"]', '---',
  '# Racine', '## Alpha', '### Alpha-1', '## Beta', '',
].join('\n');

test('tree : la direction oriente la croissance de l\'arbre', () => {
  // capture le coin (px,py) ET les dimensions de la boîte (w,h) de chaque
  // nœud, pour comparer les boîtes bord à bord plutôt que des points
  const positions = (dir) => {
    const r = parse(treeSrc.replace('direction: right', 'direction: ' + dir));
    const { window, svg } = makeDom();
    const tree = window.createMindmapRenderer('tree', '#mindmap');
    tree.setData(r.root, r.jsonOptions);
    const byLabel = {};
    [...svg.querySelectorAll('g[transform]')].forEach((g) => {
      const t = g.querySelector('text');
      const rect = g.querySelector('rect');
      const m = /translate\(([-\d.]+),([-\d.]+)\)/.exec(g.getAttribute('transform'));
      if (t && rect && m) {
        byLabel[t.textContent.trim()] = {
          px: Number(m[1]), py: Number(m[2]),
          w: Number(rect.getAttribute('width')), h: Number(rect.getAttribute('height')),
        };
      }
    });
    tree.destroy();
    return byLabel;
  };

  const right = positions('right');
  const left = positions('left');
  const up = positions('up');
  const down = positions('down');

  // la boîte racine est centrée sur son propre texte, identiquement
  // quelle que soit la direction (elle ne "pousse" nulle part)
  assert.equal(right.Racine.px, left.Racine.px, 'racine centrée pareil en right/left');
  assert.equal(down.Racine.px, up.Racine.px, 'racine centrée pareil en up/down');

  // right : la boîte d'Alpha est entièrement à droite de celle de la racine
  assert.ok(right.Alpha.px >= right.Racine.px + right.Racine.w, 'right : Alpha à droite de Racine');
  // left : la boîte d'Alpha est entièrement à gauche de celle de la racine
  assert.ok(left.Alpha.px + left.Alpha.w <= left.Racine.px, 'left : Alpha à gauche de Racine');
  assert.equal(left.Alpha.py, right.Alpha.py, 'left : même étalement vertical que right');

  // down : la boîte d'Alpha est entièrement sous celle de la racine
  assert.ok(down.Alpha.py >= down.Racine.py + down.Racine.h, 'down : Alpha sous Racine');
  // up : la boîte d'Alpha est entièrement au-dessus de celle de la racine
  assert.ok(up.Alpha.py + up.Alpha.h <= up.Racine.py, 'up : Alpha au-dessus de Racine');
  assert.equal(down.Alpha.px, up.Alpha.px, 'up/down : même étalement horizontal');
});

test('tree : pliage au clic (racine exclue), expandLevel, notes et liens', () => {
  const src = [
    '---', 'mindmap:', '  direction: right', '---',
    '# Racine',
    '## [Alpha](https://example.com/a)', '',
    'Une note sur Alpha.', '',
    '### Sous-alpha',
    '## Beta', '',
  ].join('\n');
  const r = parse(src);
  const { window, svg } = makeDom();
  const opened = [];
  window.open = (u) => { opened.push(u); return null; };

  const tree = window.createMindmapRenderer('tree', '#mindmap');
  tree.setData(r.root, r.jsonOptions);

  const texts = () => [...svg.querySelectorAll('text')].map((t) => t.textContent);
  assert.ok(texts().some((t) => t.includes('Sous-alpha')), 'enfant visible avant pliage');

  // boîtes colorées : une par nœud, racine dans la couleur neutre
  assert.equal(svg.querySelectorAll('rect').length, 4, 'une boîte par nœud');
  const rootFill = [...svg.querySelectorAll('rect')][0].getAttribute('fill');
  assert.equal(rootFill, '#4a72a8', 'boîte racine dans la couleur neutre');

  const alphaText = [...svg.querySelectorAll('text')].find((t) => t.textContent.startsWith('Alpha'));
  alphaText.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.ok(!texts().some((t) => t.includes('Sous-alpha')), 'branche repliée après clic');

  const rootText = [...svg.querySelectorAll('text')].find((t) => t.textContent.startsWith('Racine'));
  rootText.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.ok(texts().some((t) => t.includes('Beta')), 'clic sur la racine sans effet : rien de replié');

  // icône de note : élément séparé (comme en map), pas concaténée au texte
  const noteIcon = [...svg.querySelectorAll('text')].find((t) => t.firstChild && t.firstChild.textContent === '📝');
  assert.ok(noteIcon, 'icône de note affichée sur Alpha');
  const linkIcon = [...svg.querySelectorAll('text')].find((t) => t.firstChild && t.firstChild.textContent === '🔗');
  assert.ok(linkIcon, 'icône de lien affichée sur Alpha');
  linkIcon.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.deepEqual(opened, ['https://example.com/a'], 'clic sur l\'icône ouvre le lien');
  tree.destroy();

  // expandLevel : repliement automatique au premier rendu
  const tree2 = window.createMindmapRenderer('tree', '#mindmap');
  tree2.setData(r.root, { ...r.jsonOptions, initialExpandLevel: 1 });
  assert.ok(!textsOf(svg).some((t) => t.includes('Sous-alpha')), 'expandLevel: 1 replie le niveau 2');
  tree2.destroy();
});

test('tree : le renommage préserve le lien, comme les autres layouts', () => {
  const lines = ['# Racine', '', '## [Idée](https://example.com/idee)', ''];
  const r = parse(lines.join('\n'));
  const { window, svg } = makeDom();
  const tree = window.createMindmapRenderer('tree', '#mindmap');
  tree.setData(r.root, r.jsonOptions);

  const renames = [];
  window.mindmapNavigation.attachEditing('#mindmap', (line, text) => renames.push({ line, text }));
  const txt = [...svg.querySelectorAll('text')].find((n) => n.textContent.includes('Idée'));
  txt.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }));
  const input = window.document.querySelector('.mm-edit');
  assert.equal(input.value, 'Idée', 'pré-rempli avec le seul texte du lien');
  input.value = 'Nouvelle idée';
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(renames.length, 1);
  const renamedLine = renameLine(lines[renames[0].line + r.lineOffset], renames[0].text);
  assert.equal(renamedLine, '## [Nouvelle idée](https://example.com/idee)');
  tree.destroy();
});

test('fishbone : tête, arêtes, causes, sous-détails, palette', () => {
  const { svg } = makeDom();
  const fb = svg.ownerDocument.defaultView.createMindmapRenderer('fishbone', '#mindmap');
  fb.setData(result.root, result.jsonOptions);
  const t = textsOf(svg);
  assert.ok(t.includes('Séances manquées'), 'tête (racine)');
  for (const cat of CATS) assert.ok(t.includes(cat), 'grande arête : ' + cat);
  assert.ok(t.includes('Plan trop ambitieux'), 'cause de niveau 2');
  assert.ok(t.includes('Volume hebdo irréaliste'), 'sous-détail de niveau 3');
  assert.ok(svg.querySelectorAll('line').length >= 19, 'colonne + arêtes + lignes');
  const strokes = new Set([...svg.querySelectorAll('line')].map((l) => l.getAttribute('stroke')));
  assert.ok(strokes.has('#4c6ef5') && strokes.has('#0ca678'), 'palette appliquée');

  // boîtes colorées : racine + une par catégorie/cause/sous-détail
  const fills = new Set([...svg.querySelectorAll('rect')].map((r) => r.getAttribute('fill')));
  assert.equal(svg.querySelector('rect').getAttribute('fill'), '#4a72a8', 'boîte racine neutre');
  assert.ok(fills.has('#4c6ef5') && fills.has('#0ca678'), 'boîtes des causes dans la palette');
  assert.ok(svg.querySelectorAll('rect').length >= 22, 'une boîte par nœud (racine incluse)');

  // mise à jour live : le <g> zoomable (et donc le zoom) survit
  const gBefore = svg.querySelector('g');
  fb.setData(result.root, result.jsonOptions);
  assert.equal(svg.querySelector('g'), gBefore, 'zoom conservé entre deux setData');
  fb.destroy();
  assert.equal(svg.childNodes.length, 0, 'svg vidé après destroy');
});

test('fishbone : navigation, renommage, menu et glisser-déposer disponibles', () => {
  const { window, svg } = makeDom();
  const fb = window.createMindmapRenderer('fishbone', '#mindmap');
  fb.setData(result.root, result.jsonOptions);
  const fileLines = fishboneSrc.split('\n');
  const fileLine = (l) => fileLines[l + result.lineOffset];
  const textOf = (label) => [...svg.querySelectorAll('text')].find((n) => n.textContent === label);

  const events = [];
  window.mindmapNavigation.attach('#mindmap', (line) => events.push(['reveal', fileLine(line)]));
  window.mindmapNavigation.attachActions('#mindmap', (a, line) => events.push([a, fileLine(line)]));
  window.mindmapNavigation.attachMoving('#mindmap', (line, t, p) => events.push(['move', fileLine(line), fileLine(t), p]));

  textOf('Pluie').dispatchEvent(new window.MouseEvent('click', { bubbles: true, ctrlKey: true }));
  textOf('Météo').dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true }));
  window.document.querySelector('.mm-menu button').click();
  const mouse = (type, label, x) =>
    textOf(label).dispatchEvent(new window.MouseEvent(type, { bubbles: true, view: window, button: 0, clientX: x, clientY: x }));
  mouse('mousedown', 'Météo', 300);
  mouse('mousemove', 'Physique', 0);
  mouse('mouseup', 'Physique', 0);

  assert.deepEqual(events, [
    ['reveal', '#### Pluie'],
    ['addChild', '### Météo'],
    ['move', '### Météo', '## Physique', 'child'],
  ]);

  window.mindmapNavigation.highlight('#mindmap', fileLines.indexOf('## Social') - result.lineOffset);
  assert.ok(svg.querySelector('.mm-active').textContent.includes('Social'), 'surlignage en fishbone');
  fb.destroy();
});

test('radial : rendu, pliage au clic, persistance, expandLevel', () => {
  const { window, svg } = makeDom();
  const rad = window.createMindmapRenderer('radial', '#mindmap');
  rad.setData(result.root, result.jsonOptions);
  assert.ok(textsOf(svg).includes('Pluie'), 'feuille profonde affichée');
  assert.ok(svg.querySelectorAll('path').length >= 15, 'liens radiaux');
  assert.ok(svg.querySelectorAll('rect').length >= 20, 'une boîte colorée par nœud');
  assert.equal(svg.querySelector('rect').getAttribute('fill'), '#4a72a8', 'boîte racine neutre');

  clickOn(window, svg, 'Environnement');
  let t = textsOf(svg);
  assert.ok(!t.includes('Météo') && !t.includes('Pluie'), 'branche repliée au clic');
  assert.ok(t.includes('Motivation'), 'les autres branches restent visibles');
  rad.setData(result.root, result.jsonOptions);
  assert.ok(!textsOf(svg).includes('Météo'), 'repli conservé après setData');
  clickOn(window, svg, 'Environnement');
  assert.ok(textsOf(svg).includes('Pluie'), 'branche restaurée après re-clic');
  rad.destroy();

  const rad2 = window.createMindmapRenderer('radial', '#mindmap');
  rad2.setData(result.root, { ...result.jsonOptions, initialExpandLevel: 1 });
  t = textsOf(svg);
  assert.ok(t.includes('Environnement') && !t.includes('Météo'), 'expandLevel: 1 respecté');
  clickOn(window, svg, 'Environnement');
  assert.ok(textsOf(svg).includes('Météo'), 'dépliable au clic malgré expandLevel');
  rad2.destroy();
});

test('map : deux côtés, boîtes, boutons +/−, pliage', () => {
  const { window, svg } = makeDom();
  const map = window.createMindmapRenderer('map', '#mindmap');
  map.setData(result.root, result.jsonOptions);
  const t = textsOf(svg);
  for (const cat of CATS) assert.ok(t.includes(cat), 'branche : ' + cat);
  const xs = [...svg.querySelectorAll('g[transform^="translate"]')]
    .map((n) => Number(/translate\((-?[\d.]+)/.exec(n.getAttribute('transform'))[1]))
    .filter((x) => !Number.isNaN(x));
  assert.ok(xs.some((x) => x < -50) && xs.some((x) => x > 50), 'branches des deux côtés');
  assert.ok(svg.querySelectorAll('rect').length >= 20, 'une boîte par nœud');
  assert.ok(t.filter((s) => s === '−').length >= 6, 'boutons − sur les nœuds dépliés');

  clickOn(window, svg, 'Environnement');
  assert.ok(!textsOf(svg).includes('Météo'), 'branche repliée au clic');
  assert.ok(textsOf(svg).includes('+'), 'bouton + sur le nœud replié');
  map.setData(result.root, result.jsonOptions);
  assert.ok(!textsOf(svg).includes('Météo'), 'repli conservé après setData');
  clickOn(window, svg, 'Environnement');
  assert.ok(textsOf(svg).includes('Pluie'), 'branche restaurée');
  map.destroy();
});

test('renameLine : préserve l\'URL d\'un lien markdown', () => {
  assert.equal(
    renameLine('## [Idée interface](https://example.com/idee)', 'Nouvelle idée'),
    '## [Nouvelle idée](https://example.com/idee)',
    'lien seul : URL préservée, texte renommé'
  );
  assert.equal(
    renameLine('# 🦊 [Mindmark](link.md)', 'Renard'),
    '# 🦊 [Renard](link.md)',
    'préfixe (emoji) avant le lien préservé'
  );
  assert.equal(
    renameLine('### Doc [externe](https://example.com/doc) (v2)', 'ext.'),
    '### Doc [ext.](https://example.com/doc) (v2)',
    'texte avant ET après le lien préservé'
  );
  assert.equal(
    renameLine('## [Titre](link.md) <!-- {"color": "#f00"} -->', 'Nouveau'),
    '## [Nouveau](link.md) <!-- {"color": "#f00"} -->',
    'lien et commentaire de style préservés ensemble'
  );
  assert.equal(
    renameLine('## [Titre](url)', 'a [b] c'),
    '## [a b c](url)',
    'crochets dans le nouveau texte neutralisés (ne casse pas la syntaxe)'
  );
  // sans lien : comportement inchangé (tout le corps est remplacé)
  assert.equal(renameLine('## Sans lien', 'Autre'), '## Autre');
});

test('renameLine : titres, listes, préservation du commentaire de style', () => {
  assert.equal(renameLine('## Ancien titre', 'Nouveau'), '## Nouveau');
  assert.equal(renameLine('#### Profond', 'Autre nom'), '#### Autre nom');
  assert.equal(renameLine('- item', 'mieux'), '- mieux');
  assert.equal(renameLine('  * imbriqué', 'x'), '  * x');
  assert.equal(renameLine('3. troisième', 'premier'), '3. premier');
  assert.equal(
    renameLine('## Titre <!-- {"color": "#f00"} -->', 'Renommé'),
    '## Renommé <!-- {"color": "#f00"} -->'
  );
  assert.equal(renameLine('du texte simple', 'x'), null, 'ligne non renommable');
  assert.equal(renameLine('## Titre', '   '), null, 'texte vide refusé');
  assert.equal(renameLine('## Titre', 'a\nb'), '## a b', 'retours à la ligne aplatis');
});

test('profondeur > 6 : ####### et au-delà deviennent des nœuds', () => {
  const deep = [
    '# Racine', '',
    '## Session',
    '### Stats',
    '#### Distance',
    '##### Mensuel',
    '###### Nombre de km', '',
    '####### Période', '',
    'Par an, par semaines, par sports (du texte, pas un nœud).', '',
    '######## Détail',
    '####### Autre période', '',
    '###### Autre h6',
  ].join('\n');
  const r = parse(deep);

  // la hiérarchie descend bien sous le h6
  const flat = [];
  (function walk(n, parent) {
    flat.push({ n, parent });
    (n.children || []).forEach((c) => walk(c, n));
  })(r.root, null);
  // markmap encode les contenus en HTML (é -> &#xe9;)
  const labelOf = (x) =>
    String(x.n.content).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  const km = flat.find((x) => labelOf(x) === 'Nombre de km');
  // un paragraphe dans la zone profonde enrobe le contenu du li dans du
  // HTML : on cherche par inclusion
  const periode = flat.find((x) => labelOf(x).includes('Période') && !labelOf(x).includes('Autre'));
  const detail = flat.find((x) => labelOf(x).includes('Détail'));
  assert.ok(km && periode && detail, 'tous les niveaux présents');
  assert.equal(periode.parent, km.n, '####### est enfant du ######');
  assert.equal(detail.parent, periode.n, '######## est enfant du ####### malgré le paragraphe');
  assert.ok(flat.find((x) => labelOf(x) === 'Autre h6'), 'le h6 suivant reste à sa place');

  // le texte libre ne crée pas de nœud (seuls les # font des nœuds)
  assert.ok(!flat.some((x) => labelOf(x).includes('pas un nœud') && !labelOf(x).includes('Période')),
    'le paragraphe n\'est pas un nœud');
  assert.ok(!flat.some((x) => x.n.payload && (x.n.payload.tag === 'ul' || x.n.payload.tag === 'ol')),
    'pas de nœud enveloppe vide');

  // payload.lines pointe la vraie ligne du fichier (navigation/édition)
  const lines = deep.split('\n');
  const [start] = String(periode.n.payload.lines).split(',').map(Number);
  assert.equal(lines[start + r.lineOffset], '####### Période');

  // édition à ces profondeurs
  assert.deepEqual(
    nodeEdit(lines, 'addChild', lines.indexOf('###### Nombre de km')).insert,
    ['####### Nouveau nœud'],
    'un h6 peut recevoir un enfant'
  );
  assert.equal(
    renameLine('####### Période', 'Trimestre'),
    '####### Trimestre',
    'renommage au-delà de h6'
  );
  const del = nodeEdit(lines, 'delete', lines.indexOf('####### Période'));
  const removed = lines.slice(del.start, del.end);
  assert.ok(removed.includes('######## Détail'), 'les descendants partent avec');
  assert.ok(!removed.includes('####### Autre période'), 'le frère survit');
});

test('notes : le texte libre est signalé par payload.notes et une icône', () => {
  const src = [
    '# Racine', '',
    '## Idée interface', '',
    'Un croquis vaut mieux qu\'un long discours.',
    'Deuxième ligne de note.', '',
    '## Sans note',
    '### Enfant', '',
    'Note de l\'enfant seulement.', '',
    '####### Profond', '',
    'Note en zone profonde.', '',
  ].join('\n');
  const r = parse(src);

  const flat = [];
  (function walk(n) { flat.push(n); (n.children || []).forEach(walk); })(r.root);
  const notesOf = (label) => {
    const n = flat.find((x) => String(x.content).includes(label));
    return n && n.payload ? n.payload.notes : undefined;
  };
  assert.equal(
    notesOf('interface'),
    'Un croquis vaut mieux qu\'un long discours.\nDeuxième ligne de note.',
    'note multi-lignes détectée'
  );
  assert.equal(notesOf('Sans note'), undefined, 'pas de note -> pas de flag');
  assert.equal(notesOf('Enfant'), 'Note de l\'enfant seulement.', 'note rattachée au bon titre');
  assert.equal(notesOf('Profond'), 'Note en zone profonde.', 'note détectée au-delà de h6');

  // les items de liste et les blocs de code sont des nœuds, pas des notes
  const withList = parse(
    ['# R', '## Courses', '- Pommes', '- Poires', '## Code', 'Texte.', '```', '# pas une note', '```'].join('\n')
  );
  const byLabel = (n, l) => (String(n.content).includes(l) ? n : (n.children || []).map((c) => byLabel(c, l)).find(Boolean));
  assert.equal(byLabel(withList.root, 'Courses').payload.notes, undefined, 'liste seule -> pas de note');
  assert.equal(byLabel(withList.root, 'Code').payload.notes, 'Texte.', 'contenu du bloc de code exclu');

  // la vue map affiche l'icône et l'infobulle, et le renommage reste propre
  const { window, svg } = makeDom();
  const map = window.createMindmapRenderer('map', '#mindmap');
  map.setData(r.root, r.jsonOptions);
  const icons = [...svg.querySelectorAll('text')].filter((t) => t.textContent === '📝');
  assert.equal(icons.length, 3, 'une icône par nœud annoté');
  icons[0].dispatchEvent(new window.MouseEvent('mouseenter', { clientX: 10, clientY: 10 }));
  const tip = window.document.querySelector('.mm-note-tip');
  assert.ok(tip && tip.textContent.includes('croquis'), 'texte de la note en aperçu au survol');
  icons[0].dispatchEvent(new window.MouseEvent('mouseleave'));

  window.mindmapNavigation.attachEditing('#mindmap', () => {});
  const txt = [...svg.querySelectorAll('text')].find((n) => n.textContent === 'Idée interface');
  txt.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }));
  const input = window.document.querySelector('.mm-edit');
  assert.equal(input.value, 'Idée interface', 'le champ de renommage ignore l\'icône');
  map.destroy();
});

test('notes : mise en forme, images, aperçu réduit au survol, modale au clic', () => {
  const src = [
    '# R', '',
    '## Idée interface', '',
    'Un **croquis** et un [lien](https://example.com/doc) :', '',
    '![maquette][2]', '',
    '<script>alert(1)</script>', '',
    '### Enfant', '',
    '## B', '',
    '[2]: images/maquette.png', '',
  ].join('\n');
  const r = parse(src);
  const idee = r.root.children[0];
  const html = idee.payload.notesHtml;
  assert.ok(html.includes('<strong>croquis</strong>'), 'markdown mis en forme');
  assert.ok(html.includes('<img src="images/maquette.png" alt="maquette">'), 'image par référence résolue');
  assert.ok(html.includes('&lt;script&gt;') && !html.includes('<script>'), 'HTML brut neutralisé');
  assert.equal(r.root.children[1].payload.notes, undefined, 'définition [2]: url : pas une note');

  for (const layout of ['tree', 'map', 'radial']) {
    const { window, svg } = makeDom();
    const opened = [];
    window.open = (u) => { opened.push(u); return null; };
    const view = window.createMindmapRenderer(layout, '#mindmap');
    view.setData(r.root, r.jsonOptions);
    const icon = [...svg.querySelectorAll('text')].find((t) => t.textContent === '📝');
    assert.ok(icon, layout + ' : icône de note');
    assert.equal(svg.querySelectorAll('title').length, 0, layout + ' : plus d\'infobulle système');

    // survol : aperçu réduit, avec l'image en vignette et l'invitation au clic
    icon.dispatchEvent(new window.MouseEvent('mouseenter', { clientX: 50, clientY: 50 }));
    const tip = window.document.querySelector('.mm-note-tip');
    assert.ok(tip.querySelector('.mm-note-tip-body img'), layout + ' : image dans l\'aperçu');
    assert.ok(tip.textContent.includes('Cliquer pour ouvrir'), layout + ' : invitation au clic');
    icon.dispatchEvent(new window.MouseEvent('mouseleave'));
    assert.equal(window.document.querySelector('.mm-note-tip'), null, layout + ' : aperçu retiré');

    // clic : modale complète, sans plier la branche
    icon.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    const modal = window.document.querySelector('.mm-note-modal');
    assert.ok(modal, layout + ' : modale ouverte');
    assert.equal(modal.querySelector('.mm-note-title').textContent, 'Idée interface');
    assert.ok(modal.querySelector('.mm-note-body img'), layout + ' : image dans la modale');
    assert.ok(textsOf(svg).includes('Enfant'), layout + ' : clic sur 📝 ne plie pas la branche');
    // un lien de la note s'ouvre comme ceux des nœuds
    modal.querySelector('.mm-note-body a').dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.deepEqual(opened, ['https://example.com/doc'], layout + ' : lien de la note');
    // Échap ferme
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
    assert.equal(window.document.querySelector('.mm-note-modal'), null, layout + ' : Échap ferme');
    // clic sur le fond ferme
    icon.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    const overlay = window.document.querySelector('.mm-note-modal');
    overlay.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(window.document.querySelector('.mm-note-modal'), null, layout + ' : clic à côté ferme');
    view.destroy();
  }

  // fishbone : aperçu au survol du libellé, modale au clic
  const { window, svg } = makeDom();
  const fb = window.createMindmapRenderer('fishbone', '#mindmap');
  fb.setData(r.root, r.jsonOptions);
  const label = [...svg.querySelectorAll('text')].find((t) => t.textContent.startsWith('Idée interface'));
  label.dispatchEvent(new window.MouseEvent('mouseenter', { clientX: 5, clientY: 5 }));
  assert.ok(window.document.querySelector('.mm-note-tip'), 'fishbone : aperçu');
  label.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.ok(window.document.querySelector('.mm-note-modal'), 'fishbone : modale');
  fb.destroy();

  // page générée : base des images relatives et CSP webview
  const page = renderHtml(r, { webview: true, baseHref: 'https://file+.vscode-resource.vscode-cdn.net/c%3A/notes/', imgSources: 'https://*.vscode-cdn.net' });
  assert.ok(page.includes('<base href="https://file+.vscode-resource.vscode-cdn.net/c%3A/notes/">'));
  assert.ok(page.includes("img-src https: data: https://*.vscode-cdn.net;"));
  assert.ok(!renderHtml(r).includes('<base '), 'pas de base par défaut');
});

test('liens : icône cliquable sur les titres contenant [texte](url)', () => {
  const src = [
    '# 🦊 [Mindmark](link.md)', '',
    '## [Idée interface](https://example.com/idee)',
    '### Enfant', '',
    '## Sans lien', '',
  ].join('\n');
  const r = parse(src);

  const flat = [];
  (function walk(n) { flat.push(n); (n.children || []).forEach(walk); })(r.root);
  const linkOfNode = (label) => {
    const n = flat.find((x) => String(x.content).includes(label));
    return n && n.content.match(/href="([^"]+)"/);
  };
  assert.ok(linkOfNode('Mindmark')[1] === 'link.md', 'lien relatif détecté sur la racine');
  assert.ok(linkOfNode('interface')[1] === 'https://example.com/idee', 'lien absolu détecté');
  assert.equal(linkOfNode('Sans lien'), null, 'pas de lien -> pas de <a>');

  const { window, svg } = makeDom();
  const opened = [];
  window.open = (url) => { opened.push(url); return null; };

  const map = window.createMindmapRenderer('map', '#mindmap');
  map.setData(r.root, r.jsonOptions);
  // textContent inclut le <title> enfant (infobulle) : on ne garde que
  // les <text> dont le premier nœud de texte est l'icône
  const iconOn = (label) =>
    [...svg.querySelectorAll('g')]
      .find((g) => g.querySelector('text') && g.querySelector('text').textContent === label)
      .querySelector('text + text');
  const icons = [...svg.querySelectorAll('text')].filter(
    (t) => t.firstChild && t.firstChild.textContent === '🔗'
  );
  assert.equal(icons.length, 2, 'une icône par nœud avec lien');

  // clic sur l'icône du nœud "Idée interface" (qui a un enfant repliable)
  // : ouvre le lien SANS déclencher le pliage
  assert.ok(textsOf(svg).includes('Enfant'), 'enfant visible avant le clic');
  iconOn('Idée interface').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.deepEqual(opened, ['https://example.com/idee'], 'window.open appelé avec la bonne URL');
  assert.ok(textsOf(svg).includes('Enfant'), 'le clic sur l\'icône n\'a pas replié le nœud');
  map.destroy();

  // radial : même comportement (icône dans un <text> séparé, comme en map)
  const rad = window.createMindmapRenderer('radial', '#mindmap');
  opened.length = 0;
  rad.setData(r.root, r.jsonOptions);
  const linkIcon = [...svg.querySelectorAll('text')].find(
    (t) => t.firstChild && t.firstChild.textContent === '🔗'
  );
  assert.ok(linkIcon, 'icône de lien présente en radial');
  linkIcon.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.ok(opened.includes('https://example.com/idee') || opened.includes('link.md'));
  rad.destroy();
});

test('édition : renommer un nœud avec lien préserve l\'URL', () => {
  const lines = ['# 🦊 [Mindmark](link.md)', '', '## Sans lien', ''];
  const src = lines.join('\n');
  const r = parse(src);

  const { window, svg } = makeDom();
  const map = window.createMindmapRenderer('map', '#mindmap');
  map.setData(r.root, r.jsonOptions);

  const renames = [];
  window.mindmapNavigation.attachEditing('#mindmap', (line, text) => renames.push({ line, text }));
  const txt = [...svg.querySelectorAll('text')].find((n) => n.textContent.includes('Mindmark'));
  txt.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }));

  const input = window.document.querySelector('.mm-edit');
  assert.ok(input, 'champ d\'édition affiché');
  assert.equal(input.value, 'Mindmark', 'pré-rempli avec le seul texte du lien (pas l\'emoji)');

  input.value = 'Renard';
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(renames.length, 1);
  assert.equal(renames[0].text, 'Renard');

  // applique l'édition à la ligne réelle du fichier, comme le ferait
  // l'extension ou la CLI : l'URL et l'emoji doivent survivre
  const renamedLine = renameLine(lines[renames[0].line + r.lineOffset], renames[0].text);
  assert.equal(renamedLine, '# 🦊 [Renard](link.md)');
  map.destroy();
});

test('liens : mindmapOpenLink (VSCode) prioritaire sur window.open (navigateur)', () => {
  const src = ['# 🦊 [Mindmark](link.md)', ''].join('\n');
  const r = parse(src);
  const { window, svg } = makeDom();

  const openCalls = [];
  const relayed = [];
  window.open = (url) => { openCalls.push(url); return null; };
  // simule ce que index.ts pose quand acquireVsCodeApi() existe
  window.mindmapOpenLink = (href) => relayed.push(href);

  const map = window.createMindmapRenderer('map', '#mindmap');
  map.setData(r.root, r.jsonOptions);
  const icon = [...svg.querySelectorAll('text')].find((t) => t.firstChild && t.firstChild.textContent === '🔗');
  icon.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));

  assert.deepEqual(relayed, ['link.md'], 'relayé à mindmapOpenLink (chemin webview VSCode)');
  assert.deepEqual(openCalls, [], 'window.open NON appelé quand mindmapOpenLink existe');
  map.destroy();
});

test('fishbone : titre, catégorie et cause avec lien restent cliquables', () => {
  const src = readFileSync(new URL('fishbone.md', EXAMPLES), 'utf8').replace(
    '## Planification',
    '## [Planification](https://example.com/plan)'
  );
  const r = parse(src);
  const { window, svg } = makeDom();
  const opened = [];
  window.open = (url) => { opened.push(url); return null; };

  const fb = window.createMindmapRenderer('fishbone', '#mindmap');
  fb.setData(r.root, r.jsonOptions);
  const label = [...svg.querySelectorAll('text')].find((t) => t.textContent.includes('Planification'));
  assert.ok(label.textContent.includes('🔗'), 'icône de lien inline sur la catégorie');
  label.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.deepEqual(opened, ['https://example.com/plan']);
  fb.destroy();
});

test('nodeEdit : ajout et suppression de sections', () => {
  const lines = fishboneSrc.split('\n');
  const envLine = lines.indexOf('## Environnement');
  const meteoLine = lines.indexOf('### Météo');

  // addChild : dernier enfant, en fin de section (après Matériel indisponible)
  const child = nodeEdit(lines, 'addChild', envLine);
  assert.equal(child.start, child.end, 'insertion pure');
  assert.deepEqual(child.insert, ['### Nouveau nœud']);
  assert.equal(lines[child.start - 1], '### Matériel indisponible', 'inséré en fin de section');

  // addChild sous un ### : niveau ####, après les #### existants
  const subChild = nodeEdit(lines, 'addChild', meteoLine);
  assert.deepEqual(subChild.insert, ['#### Nouveau nœud']);
  assert.equal(lines[subChild.start - 1], '#### Nuit tôt en hiver');

  // addSibling : même niveau, après la section entière
  const sibling = nodeEdit(lines, 'addSibling', envLine);
  assert.deepEqual(sibling.insert, ['## Nouveau nœud']);
  assert.equal(sibling.start, child.start, 'même point d\'insertion que le dernier enfant');

  // delete : toute la section (titre + sous-sections)
  const del = nodeEdit(lines, 'delete', envLine);
  assert.equal(del.start, envLine);
  assert.deepEqual(del.insert, []);
  const removed = lines.slice(del.start, del.end);
  assert.ok(removed.includes('#### Pluie'), 'les descendants partent avec la section');
  assert.ok(!removed.includes('## Physique'), 'la section suivante est préservée');

  // garde-fous
  const rootLine = lines.indexOf('# Séances manquées');
  assert.equal(nodeEdit(lines, 'delete', rootLine), null, 'racine non supprimable');
  assert.equal(nodeEdit(lines, 'addSibling', rootLine), null, 'pas de frère pour la racine');
  assert.ok(nodeEdit(lines, 'addChild', rootLine), 'mais un enfant de racine est permis');
  assert.equal(nodeEdit(lines, 'delete', 0), null, 'ligne non-titre refusée');
  assert.equal(nodeEdit(lines, 'inconnu', envLine), null, 'action inconnue refusée');
});

test('nodeEdit : les # dans un bloc de code ne sont pas des titres', () => {
  const lines = [
    '# R',
    '## A',
    '```bash',
    '# commentaire shell',
    '```',
    '### A1',
    '~~~',
    '## faux titre',
    '~~~',
    '## B',
    '',
  ];
  // supprimer A emporte tout le bloc de code et A1, pas seulement "## A" + "```bash"
  const del = nodeEdit(lines, 'delete', 1);
  assert.deepEqual([del.start, del.end], [1, 9], 'section A complète, B préservée');

  // addChild sur A : inséré après A1 et le bloc ~~~, jamais dans un bloc de code
  const child = nodeEdit(lines, 'addChild', 1);
  assert.equal(child.start, 9);

  // une ligne # dans un bloc n'est pas éditable comme un nœud
  assert.equal(nodeEdit(lines, 'delete', 3), null, 'commentaire shell non supprimable');
  assert.equal(nodeEdit(lines, 'addChild', 7), null, 'faux titre dans ~~~ ignoré');
});

const applyEdit = (lines, e) => [...lines.slice(0, e.start), ...e.insert, ...lines.slice(e.end)];

test('nodeEdit move : déplace une branche et réajuste ses niveaux', () => {
  const lines = [
    '# R', '',
    '## A', 'Note A', '```', '# pas un titre', '```', '### A1', '',
    '## B', '### B1', '',
    '## C', '',
  ];
  const at = (s) => lines.indexOf(s);
  const move = (src, target, position) => nodeEdit(lines, 'move', at(src), undefined, { line: at(target), position });

  // A devient dernier enfant de B : niveaux +1, note et bloc de code intacts
  assert.deepEqual(applyEdit(lines, move('## A', '## B', 'child')), [
    '# R', '',
    '## B', '### B1',
    '### A', 'Note A', '```', '# pas un titre', '```', '#### A1', '',
    '',
    '## C', '',
  ]);

  // C remonte avant A (vers le haut du fichier)
  assert.deepEqual(applyEdit(lines, move('## C', '## A', 'before')), [
    '# R', '',
    '## C', '',
    '## A', 'Note A', '```', '# pas un titre', '```', '### A1', '',
    '## B', '### B1', '',
  ]);

  // A1 promu frère de B (niveau -1), placé après la section B
  const promoted = applyEdit(lines, move('### A1', '## B', 'after'));
  assert.deepEqual(promoted.slice(promoted.indexOf('## B')), ['## B', '### B1', '## A1', '', '', '## C', '']);
  assert.ok(!promoted.includes('### A1'));

  // garde-fous
  assert.equal(move('## A', '### A1', 'child'), null, 'pas de dépôt dans sa propre branche');
  assert.equal(move('## A', '## A', 'after'), null, 'pas de dépôt sur soi-même');
  assert.equal(move('# R', '## B', 'child'), null, 'la racine ne se déplace pas');
  assert.equal(move('## A', '# R', 'before'), null, 'pas de frère pour la racine');
  assert.equal(move('## B', '## C', 'before'), null, 'déjà à cette place : aucune édition');
  assert.equal(nodeEdit(lines, 'move', at('## A')), null, 'cible manquante');
  assert.equal(move('## A', '## B', 'ailleurs'), null, 'position inconnue');
  assert.ok(move('## A', '# R', 'child'), 'mais devenir enfant de la racine est permis');
});

test('glisser-déposer : position selon la zone, clic suivant neutralisé', () => {
  const { window, svg } = makeDom();
  const map = window.createMindmapRenderer('map', '#mindmap');
  map.setData(result.root, result.jsonOptions);
  // boîte de 100x40 à l'origine pour chaque nœud (jsdom ne calcule pas de layout)
  window.Element.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 40 });

  const moves = [];
  window.mindmapNavigation.attachMoving('#mindmap', (line, target, position) => moves.push({ line, target, position }));
  const textOf = (label) => [...svg.querySelectorAll('text')].find((n) => n.textContent === label);
  const mouse = (type, el, x, y) =>
    el.dispatchEvent(new window.MouseEvent(type, { bubbles: true, view: window, button: 0, clientX: x, clientY: y }));
  const drag = (from, to, y) => {
    mouse('mousedown', textOf(from), 300, 300); // loin de la cible : seuil franchi
    mouse('mousemove', textOf(to), 50, y);
    assert.ok(window.document.querySelector('.mm-drag-ghost'), 'étiquette affichée pendant le glisser');
    mouse('mouseup', textOf(to), 50, y);
    assert.equal(window.document.querySelector('.mm-drag-ghost'), null, 'étiquette retirée');
  };
  const fileLines = fishboneSrc.split('\n');
  const fileLine = (l) => fileLines[l + result.lineOffset];

  drag('Météo', 'Physique', 20); // centre de la boîte
  assert.equal(moves[0].position, 'child');
  assert.equal(fileLine(moves[0].line), '### Météo');
  assert.equal(fileLine(moves[0].target), '## Physique');

  drag('Social', 'Motivation', 2); // haut de la boîte
  assert.equal(moves[1].position, 'before');
  drag('Social', 'Motivation', 38); // bas de la boîte
  assert.equal(moves[2].position, 'after');

  // dépôt dans sa propre branche : rien n'est émis
  drag('Environnement', 'Météo', 20);
  assert.equal(moves.length, 3, 'pas de dépôt sur un descendant');

  // le clic qui suit le glisser ne replie pas la cible
  drag('Social', 'Environnement', 20);
  textOf('Environnement').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.ok(textsOf(svg).includes('Météo'), 'pas de pliage après un dépôt');

  // simple clic (sans mouvement) : aucun déplacement, le pliage fonctionne
  const before = moves.length;
  mouse('mousedown', textOf('Environnement'), 50, 20);
  mouse('mouseup', textOf('Environnement'), 50, 20);
  textOf('Environnement').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.equal(moves.length, before);
  assert.ok(!textsOf(svg).includes('Météo'), 'clic simple = pliage');

  // la racine ne se glisse pas
  mouse('mousedown', textOf('Séances manquées'), 300, 300);
  mouse('mousemove', textOf('Physique'), 50, 20);
  assert.equal(window.document.querySelector('.mm-drag-ghost'), null, 'racine non déplaçable');
  mouse('mouseup', textOf('Physique'), 50, 20);
  map.destroy();
});

test('parse : les listes ne sont jamais perdues (limites de markmap corrigées)', () => {
  const tree = (src) => {
    const out = [];
    (function walk(n, d) {
      out.push('  '.repeat(d) + n.content);
      (n.children || []).forEach((c) => walk(c, d + 1));
    })(parse(src).root, 0);
    return out;
  };
  // liste suivie d'un sous-titre (markmap la supprimait)
  assert.deepEqual(tree('# R\n## B\n- x\n  - y\n### C\n- z'), ['R', '  B', '    x', '      y', '    C', '      z']);
  // liste directement sous la racine, puis un titre
  assert.deepEqual(tree('# R\n- a\n- b\n## C'), ['R', '  a', '  b', '  C']);
  // liste suivie d'un tableau et d'une citation : ceux-ci deviennent des notes
  const r = parse('# R\n## B\n1. un\n2. deux\n\n| t |\n|---|\n| 1 |\n\n> cit\n');
  const b = r.root.children[0];
  assert.deepEqual(b.children.map((c) => c.content), ['un', 'deux']);
  assert.ok(b.payload.notes.includes('> cit') && b.payload.notes.includes('| t |'), 'tableau et citation en note');
  // plusieurs titres de premier niveau : racine vide qui les regroupe
  assert.deepEqual(tree('# A\n# B'), ['', '  A', '  B']);
  // lignes source des items (navigation, édition)
  const lines = '# R\n## B\n- x\n### C'.split('\n');
  const x = parse(lines.join('\n')).root.children[0].children[0];
  assert.equal(lines[Number(x.payload.lines.split(',')[0])], '- x');
  assert.equal(x.payload.tag, 'li');
});

test('parse : transformer allégé (cases à cocher et formules en texte brut)', () => {
  const r = parse(['# R', '## Tâches', '- [ ] à faire', '- [x] fait', '## Aire $\\pi r^2$', '```js', 'x', '```'].join('\n'));
  const flat = [];
  (function walk(n) { flat.push(n); (n.children || []).forEach(walk); })(r.root);
  // markmap encode les caractères non ASCII en entités HTML (à -> &#xe0;)
  const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
  const contents = flat.map((n) => decode(String(n.content)));
  assert.ok(contents.includes('[ ] à faire'), 'case non cochée lisible');
  assert.ok(contents.some((c) => c.startsWith('[x] ')), 'case cochée lisible');
  assert.ok(contents.some((c) => c.includes('r^2')), 'formule laissée en texte');
  // payload.lines/tag toujours présents (plugin sourceLines maison), y compris sur un bloc de code
  for (const n of flat) assert.ok(n.payload && n.payload.lines && n.payload.tag, 'payload sur ' + n.content);
});

test('rendu : les cases Markdown deviennent des cases visuelles sans modifier la source', () => {
  const source = '# Projet\n## Tâches\n- [ ] À faire\n- [x] Terminée\n';
  const parsed = parse(source);
  const { window: stateWindow } = makeDom();
  stateWindow.eval(VIEW_STATE_JS);
  const filtered = stateWindow.mindmapViewState.prepare(parsed.root, {
    focus: null, keyword: '', checkbox: 'todo',
  });
  assert.equal(filtered.children[0].children.length, 1, 'le filtre conserve la case non cochée');
  assert.ok(filtered.children[0].children[0].content.includes('[ ]'), 'le texte source reste intact');

  for (const layout of ['tree', 'map', 'radial', 'fishbone']) {
    const { window, svg } = makeDom();
    window.createMindmapRenderer(layout, '#mindmap').setData(parsed.root, {});
    const labels = textsOf(svg);
    assert.ok(labels.includes('☐ À faire'), layout + ': case non cochée visible');
    assert.ok(labels.includes('☑ Terminée'), layout + ': case cochée visible');
    assert.ok(!labels.some((label) => /^\[[ xX]\] /.test(label)), layout + ': marqueur brut masqué');
  }
});

test('progression : chaque branche directe compte une fois, sans arrondi intermédiaire', () => {
  const source = [
    '# Racine', '## Tâches', '- [ ] À faire', '- [ ] Terminée',
    '- [ ] Livraison 1', '  - [ ] Relecture <!-- {"progress": 65} -->',
    '- [ ] Livraison 2', '  - [ ] Relecture', '  - [ ] Documentation', '  - [ ] Publier',
    '## Autre branche', '- [ ] Autre tâche',
  ].join('\n');
  const root = parse(source).root;
  assert.equal(root.children[0].payload.progress.value, 16, '(0 + 0 + 65 + 0) / 4');
  assert.equal(root.payload.progress.value, 8, '(16,25 + 0) / 2 sans arrondi intermédiaire');
  assert.equal(root.children[0].payload.progress.count, 6, 'le nombre de tâches terminales reste disponible');
});

test('progression : moyenne par branche et mise à jour atomique des descendants', () => {
  const source = [
    '# Projet', '## Travaux', '- [ ] Groupe', '  - [x] A',
    '  - [ ] B <!-- {"color":"red","custom":"conservé"} -->',
    '- [ ] C <!-- {"progress":25} -->', '## Autre', '- [ ] D', '',
  ].join('\n');
  const parsed = parse(source);
  const group = parsed.root.children[0].children[0];
  assert.equal(group.payload.progress.value, 50);
  assert.equal(parsed.root.children[0].payload.progress.value, 38);
  assert.equal(parsed.root.payload.progress.value, 19);
  const { window } = makeDom();
  window.eval(VIEW_STATE_JS);
  const filtered = window.mindmapViewState.prepare(parsed.root, { keyword: 'Groupe', checkbox: 'all', focus: null });
  assert.equal(filtered.payload.progress.value, 19, 'les filtres ne changent pas le calcul');
  const lines = source.split('\n');
  const change = (line, value, cascade) => nodeEdit(lines, 'progress', line, JSON.stringify({ value, cascade }));
  const single = change(4, 65, false);
  assert.ok(single);
  assert.match(single.insert[0], /\[ \] B/);
  assert.match(single.insert[0], /"custom":"conservé"/);
  assert.match(single.insert[0], /"progress":65/);
  const updated = lines.slice();
  updated.splice(single.start, single.end - single.start, ...single.insert);
  assert.equal(parse(updated.join('\n')).root.children[0].payload.progress.value, 54);
  assert.equal(change(2, 50, true), null, 'pas de progression intermédiaire imposée à un parent');
  assert.equal(change(2, 100, false), null, 'le parent calculé ne peut être modifié seul');
  const cascade = change(2, 100, true);
  assert.ok(cascade);
  const all = lines.slice();
  all.splice(cascade.start, cascade.end - cascade.start, ...cascade.insert);
  assert.match(all[2], /- \[x\] Groupe/);
  assert.match(all[4], /- \[x\] B/);
  assert.match(all[4], /"custom":"conservé"/);
  assert.equal(parse(all.join('\n')).root.children[0].children[0].payload.progress.value, 100);
  assert.equal(all[5], lines[5], 'les tâches hors de la branche restent intactes');
  const incomplete = change(2, 0, true);
  assert.ok(incomplete.insert.some((line) => line.includes('[ ] A')));
  const reset = nodeEdit(updated, 'progress', 4, JSON.stringify({ value: 100, cascade: false }));
  assert.match(reset.insert[0], /\[x\] B/);
  assert.doesNotMatch(reset.insert[0], /"progress"/);
  const bad = ['# R', '- [ ] A <!-- {"progress":25} -->', '- [ ] B <!-- {malforme} -->'];
  assert.equal(nodeEdit(bad, 'progress', 0, JSON.stringify({ value: 100, cascade: true })), null);
});

test('progression : menu de tâche et parent calculé sur les quatre dispositions', () => {
  const source = '# Projet\n## Tâches\n- [ ] A\n- [x] B\n';
  const root = parse(source).root;
  for (const layout of ['tree', 'map', 'radial', 'fishbone']) {
    const { window, svg } = makeDom(), actions = [];
    window.createMindmapRenderer(layout, '#mindmap').setData(root, {});
    window.mindmapNavigation.attachActions('#mindmap', (...args) => actions.push(args));
    const parent = [...svg.querySelectorAll('text')].find((t) => t.textContent === 'Tâches');
    assert.ok(parent, layout + ': cumul affiché');
    assert.equal(parent.parentNode.querySelector('.mm-metadata').textContent, '◑ 50 %');
    parent.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true }));
    let select = window.document.querySelector('.mm-progress-control select');
    assert.deepEqual([...select.options].map((o) => o.value), ['', '0', '100']);
    select.value = '100';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.deepEqual(JSON.parse(actions.at(-1)[2]), { value: 100, cascade: true });
    const leaf = [...svg.querySelectorAll('text')].find((t) => t.textContent === '☐ A');
    leaf.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true }));
    select = window.document.querySelector('.mm-progress-control select');
    select.value = '35';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.deepEqual(JSON.parse(actions.at(-1)[2]), { value: 35, cascade: false });
  }
});

test('progression : confirmation VS Code, annulation et modification concurrente', async () => {
  const Module = require('node:module');
  const handlers = {}, warnings = [], errors = [], changes = [];
  let choice, changeDuringConfirmation = false;
  const source = '# Projet\n## Tâches\n- [ ] A\n- [ ] B\n';
  const doc = {
    uri: { toString: () => 'file:///progress.md' }, fileName: 'progress.md', languageId: 'markdown',
    getText: () => source, version: 1, lineCount: 5,
    lineAt: (line) => ({ range: { end: new Position(line, source.split('\n')[line].length) } }),
  };
  class Position { constructor(line, character) { this.line = line; this.character = character; } }
  class Range { constructor(start, end) { this.start = start; this.end = end; } }
  class WorkspaceEdit {
    replace(uri, range, text) { changes.push({ range, text }); }
    insert() { assert.fail('remplacement attendu'); }
  }
  const disposable = { dispose() {} };
  const panel = {
    webview: {
      cspSource: 'test:', asWebviewUri: () => ({ toString: () => 'test:' }),
      onDidReceiveMessage(fn) { handlers.message = fn; return disposable; }, postMessage() {},
    },
    onDidDispose() {},
  };
  const vscode = {
    commands: { registerCommand(name, fn) { handlers[name] = fn; return disposable; } },
    window: {
      activeTextEditor: { document: doc }, createWebviewPanel: () => panel,
      onDidChangeTextEditorSelection: () => disposable,
      showWarningMessage: async (message) => {
        warnings.push(message);
        if (changeDuringConfirmation) doc.version++;
        return choice;
      },
      showErrorMessage: (message) => errors.push(message),
    },
    workspace: {
      workspaceFolders: [], onDidChangeTextDocument: () => disposable,
      openTextDocument: async () => doc, applyEdit: async () => true,
    },
    Uri: { joinPath: () => ({ toString: () => 'test:' }) },
    ViewColumn: { Beside: 2 }, WorkspaceEdit, Range, Position,
  };
  const load = Module._load;
  let extension;
  try {
    Module._load = function (id, ...args) { return id === 'vscode' ? vscode : load.call(this, id, ...args); };
    delete require.cache[require.resolve('../packages/vscode-extension/dist/extension.js')];
    extension = require('../packages/vscode-extension/dist/extension.js');
  } finally { Module._load = load; }
  extension.activate({ subscriptions: [], workspaceState: { get() {} } });
  handlers['mindmark.showPreview']();
  const message = { type: 'progress', line: 1, text: JSON.stringify({ value: 100, cascade: true }) };
  await handlers.message(message);
  assert.equal(changes.length, 0, 'annulation sans modification');
  choice = 'Appliquer';
  changeDuringConfirmation = true;
  await handlers.message(message);
  assert.equal(changes.length, 0, 'document modifié pendant la confirmation');
  assert.match(warnings.at(-1), /document a changé/);
  changeDuringConfirmation = false;
  await handlers.message(message);
  assert.equal(changes.length, 1, 'une seule édition atomique');
  assert.match(changes[0].text, /\[x\] A\n- \[x\] B/);
  assert.deepEqual(errors, []);
});

test('styles par nœud : lecture du commentaire <!-- {...} -->', () => {
  const r = parse([
    '# R',
    '## A <!-- {"color": "#f03e3e", "fold": true} -->',
    '### A1',
    '## B <!-- {"color": "red; x", "fold": "oui", "autre": 1} -->',
    '## C <!-- pas du JSON -->',
    '- item <!-- {"color": "rgb(1, 2, 3)"} -->',
    '####### profond <!-- {"color": "teal"} -->',
  ].join('\n'));
  const flat = [];
  (function walk(n) { flat.push(n); (n.children || []).forEach(walk); })(r.root);
  const node = (label) => flat.find((n) => String(n.content).startsWith(label));

  assert.equal(node('A').content, 'A', 'commentaire retiré du texte affiché');
  assert.deepEqual(node('A').payload.style, { color: '#f03e3e', fold: true });
  assert.equal(node('B').content, 'B');
  assert.equal(node('B').payload.style, undefined, 'valeurs invalides ignorées');
  assert.ok(String(node('C').content).includes('pas du JSON'), 'commentaire ordinaire intact');
  assert.deepEqual(node('item').payload.style, { color: 'rgb(1, 2, 3)' }, 'items de liste');
  assert.deepEqual(node('profond').payload.style, { color: 'teal' }, 'au-delà de h6');
});

test('styles par nœud : écriture (setLineStyle, nodeEdit style)', () => {
  const { setLineStyle } = require('@mindmark/core');
  assert.equal(setLineStyle('## A', { color: '#f00' }), '## A <!-- {"color": "#f00"} -->');
  assert.equal(
    setLineStyle('## A <!-- {"color": "#f00"} -->', { fold: true }),
    '## A <!-- {"color": "#f00", "fold": true} -->',
    'fusion avec l\'existant'
  );
  assert.equal(setLineStyle('## A <!-- {"color": "#f00", "fold": true} -->', { color: null }), '## A <!-- {"fold": true} -->');
  assert.equal(setLineStyle('## A <!-- {"fold": true} -->', { fold: null }), '## A', 'plus d\'attribut : commentaire retiré');
  assert.equal(setLineStyle('- item', { color: 'teal' }), '- item <!-- {"color": "teal"} -->');
  assert.equal(setLineStyle('## A', { color: 'red; x' }), null, 'couleur invalide refusée');
  assert.equal(setLineStyle('## A', { inconnu: 1 }), null, 'attribut inconnu refusé');
  assert.equal(setLineStyle('du texte', { color: '#f00' }), null, 'pas un nœud');
  // le renommage préserve le style
  assert.equal(renameLine('## A <!-- {"color": "#f00"} -->', 'Z'), '## Z <!-- {"color": "#f00"} -->');

  const lines = ['# R', '## A', '```', '# code', '```'];
  assert.deepEqual(nodeEdit(lines, 'style', 1, '{"color":"#f00"}').insert, ['## A <!-- {"color": "#f00"} -->']);
  assert.equal(nodeEdit(lines, 'style', 1, 'pas du json'), null);
  assert.equal(nodeEdit(lines, 'style', 1, '{"color":null}'), null, 'sans effet : aucune édition');
  assert.equal(nodeEdit(lines, 'style', 3, '{"color":"#f00"}'), null, 'ligne dans un bloc de code');
});

test('coût et priorité : édition et conservation des autres attributs', () => {
  const { setLineStyle } = require('@mindmark/core');
  const line = '- [ ] T <!-- {"progress":35,"color":"teal","autre":{"a":1},"cost":12.5} -->';
  const cumulative = setLineStyle(line, { costCumulative: true, priority: 2 });
  assert.deepEqual(JSON.parse(cumulative.match(/<!-- (.*) -->/)[1]), {
    progress: 35, color: 'teal', autre: { a: 1 }, cost: 12.5, costCumulative: true, priority: 2,
  });
  const manual = setLineStyle(cumulative, { costCumulative: null, cost: 0, priority: null });
  assert.deepEqual(JSON.parse(manual.match(/<!-- (.*) -->/)[1]), {
    progress: 35, color: 'teal', autre: { a: 1 }, cost: 0,
  });
  for (const patch of [{ cost: -1 }, { cost: Infinity }, { cost: '2' }, { priority: 0 },
    { priority: 6 }, { priority: 1.5 }, { costCumulative: 'true' }]) {
    assert.equal(setLineStyle('## A', patch), null);
  }
  assert.equal(setLineStyle('## A <!-- {"cost": invalide} -->', { cost: 1 }), null);
  assert.match(setLineStyle('## A <!-- autre commentaire -->', { cost: 1 }), /<!-- autre commentaire -->/);
  assert.match(nodeEdit([line], 'style', 0, '{"priority":5}').insert[0], /"priority": 5/);
});

test('coût cumulé : enfants directs, zéro, décimales et filtres', () => {
  const root = parse([
    '# R <!-- {"costCumulative":true} -->',
    '## A <!-- {"costCumulative":true,"cost":99} -->',
    '### A1 <!-- {"cost":0.1} -->',
    '### A2 <!-- {"cost":0.2} -->',
    '### Sans coût',
    '## B <!-- {"cost":0} -->',
    '### Caché du cumul <!-- {"cost":100} -->',
    '## Vide <!-- {"costCumulative":true} -->',
  ].join('\n')).root;
  assert.equal(root.payload.cost.value, 0.3);
  assert.equal(root.children[0].payload.cost.value, 0.3);
  assert.equal(root.children[1].payload.cost.value, 0);
  assert.equal(root.children[2].payload.cost.value, null);
  const { window } = makeDom();
  window.eval(VIEW_STATE_JS);
  const filtered = window.mindmapViewState.prepare(root, { keyword: 'A1', checkbox: 'all', focus: null });
  assert.equal(filtered.payload.cost.value, 0.3);
  assert.equal(filtered.children[0].payload.cost.value, 0.3);
  assert.throws(() => parse('# R <!-- {"costCumulative":true} -->\n## A <!-- {"cost":1e308} -->\n## B <!-- {"cost":1e308} -->'), /coût cumulé trop élevé/);
});

test('coût : cumul automatique sans annotation et remplacement manuel explicite', () => {
  const source = [
    '# R',
    '## Groupe',
    '### A <!-- {"cost":0.1} -->',
    '### B <!-- {"cost":0.2} -->',
    '## Manuel <!-- {"cost":4} -->',
    '### Enfant <!-- {"cost":10} -->',
    '## Désactivé <!-- {"costCumulative":false} -->',
    '### Exclu <!-- {"cost":100} -->',
    '## Vide',
  ].join('\n');
  const root = parse(source).root;
  assert.deepEqual(root.payload.cost, { value: 4.3, cumulative: true });
  assert.deepEqual(root.children[0].payload.cost, { value: 0.3, cumulative: true });
  assert.deepEqual(root.children[1].payload.cost, { value: 4, cumulative: false });
  assert.equal(root.children[2].payload.cost, undefined);
  assert.deepEqual(root.children[3].payload.cost, { value: null, cumulative: true });
  const { setLineStyle } = require('@mindmark/core');
  const disabled = setLineStyle('## Groupe', { costCumulative: false });
  assert.equal(disabled, '## Groupe <!-- {"costCumulative": false} -->');
  assert.equal(parse('# R\n' + disabled + '\n### A <!-- {"cost":4} -->').root.payload.cost.value, null);
  assert.equal(setLineStyle(disabled, { costCumulative: null }), '## Groupe');
  assert.equal(parse('# R\n## A <!-- {"cost":4,"costCumulative":true} -->\n### B <!-- {"cost":2} -->')
    .root.children[0].payload.cost.value, 2);
});

test('coût : menu initialise le cumul et permet le mode manuel vide', () => {
  const source = '# R\n## Groupe\n### A <!-- {"cost":3} -->';
  const { window, svg } = makeDom(), actions = [];
  window.createMindmapRenderer('tree', '#mindmap').setData(parse(source).root, {});
  window.mindmapNavigation.attachActions('#mindmap', (action, line, text) => actions.push({ action, line, text }));
  const label = [...svg.querySelectorAll('text')].find((item) => item.textContent.includes('Groupe'));
  label.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true }));
  const menu = window.document.querySelector('.mm-menu');
  const mode = menu.querySelector('.mm-cost-mode input');
  const input = menu.querySelector('input[aria-label="Coût"]');
  assert.equal(mode.checked, true);
  assert.equal(input.disabled, true);
  mode.click();
  assert.equal(input.disabled, false);
  menu.querySelector('.mm-metadata-control button').click();
  const patch = JSON.parse(actions[0].text);
  assert.deepEqual(patch, { costCumulative: false, cost: null });
  const edit = nodeEdit(source.split('\n'), 'style', 1, actions[0].text);
  const lines = source.split('\n');
  lines.splice(edit.start, edit.end - edit.start, ...edit.insert);
  assert.equal(parse(lines.join('\n')).root.payload.cost.value, null);
});

test('coût et priorité : badges et menu dans les quatre dispositions', () => {
  const root = parse('# R\n## A <!-- {"cost":12.5,"priority":3} -->\n### Enfant <!-- {"cost":4} -->').root;
  for (const layout of ['tree', 'map', 'radial', 'fishbone']) {
    const { window, svg } = makeDom();
    const renderer = window.createMindmapRenderer(layout, '#mindmap');
    renderer.setData(root, {});
    const label = [...svg.querySelectorAll('text')].find((item) => item.textContent === 'A');
    assert.ok(label, layout);
    assert.equal(label.parentNode.querySelector('.mm-priority text').textContent, '⚑ 3');
    assert.equal(label.parentNode.querySelector('.mm-metadata').textContent, '¤ 12,5');
    assert.equal(label.getAttribute('aria-label'), 'A, priorité 3, coût 12,5');
    const actions = [];
    window.mindmapNavigation.attachActions('#mindmap', (action, line, text) => actions.push({ action, line, text }));
    label.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true }));
    let menu = window.document.querySelector('.mm-menu');
    const priority = menu.querySelector('select[aria-label="Priorité"]');
    priority.value = '5';
    priority.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.deepEqual(actions.pop(), { action: 'style', line: 1, text: '{"priority":5}' });
    label.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true }));
    menu = window.document.querySelector('.mm-menu');
    menu.querySelector('.mm-cost-mode input').click();
    assert.equal(menu.querySelector('input[aria-label="Coût"]').disabled, true);
    menu.querySelector('.mm-metadata-control button').click();
    assert.deepEqual(actions.pop(), { action: 'style', line: 1, text: '{"costCumulative":true}' });
    label.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true }));
    menu = window.document.querySelector('.mm-menu');
    const input = menu.querySelector('input[aria-label="Coût"]');
    input.value = '-1';
    menu.querySelector('.mm-metadata-control button').click();
    assert.equal(actions.length, 0, 'coût négatif refusé');
    assert.equal(window.document.querySelector('.mm-menu'), menu);
    input.value = '0';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    menu.querySelector('.mm-metadata-control button').click();
    assert.deepEqual(actions.pop(), { action: 'style', line: 1, text: '{"costCumulative":null,"cost":0}' });
    renderer.destroy();
  }
});

test('icônes de métadonnées : valeurs et libellés accessibles dans chaque disposition', () => {
  const root = parse([
    '# R',
    '## Tâches',
    '- [ ] Début <!-- {"cost":0,"priority":1} -->',
    '- [ ] En cours <!-- {"progress":35,"cost":2.5,"priority":5} -->',
    '- [ ] Avancé <!-- {"progress":75} -->',
    '- [x] Fini',
    '- Sans métadonnées',
  ].join('\n')).root;
  for (const layout of ['tree', 'map', 'radial', 'fishbone']) {
    const { window, svg } = makeDom();
    window.createMindmapRenderer(layout, '#mindmap').setData(root, {});
    const labels = [...svg.querySelectorAll('text')];
    const find = (name) => labels.find((element) => element.textContent.includes(name));
    const task = find('En cours');
    const box = task.parentNode.querySelector('rect');
    const panel = task.parentNode.querySelector('.mm-metadata-panel');
    const metadata = task.parentNode.querySelector('.mm-metadata');
    assert.ok(panel, layout + ' : panneau présent');
    assert.notEqual(panel.getAttribute('fill'), box.getAttribute('fill'));
    assert.ok(Number(panel.getAttribute('y')) > Number(task.getAttribute('y') || 0));
    assert.ok(Number(panel.getAttribute('y')) + Number(panel.getAttribute('height')) <=
      Number(box.getAttribute('y')) + Number(box.getAttribute('height')));
    assert.ok(Number(panel.getAttribute('width')) <= Number(box.getAttribute('width')));
    assert.match(metadata.textContent, /◑ 35 %/);
    assert.ok(window.mindmapExport.svg('#mindmap').svg.includes('mm-metadata-panel'));
    assert.match(find('Début').parentNode.querySelector('.mm-metadata').textContent, /○ 0 %\s+¤ 0/);
    assert.equal(find('Début').parentNode.querySelector('.mm-priority text').textContent, '⚑ 1');
    assert.equal(find('Début').getAttribute('aria-label'), '[ ] Début, progression 0 %, priorité 1, coût 0');
    assert.match(find('En cours').parentNode.querySelector('.mm-metadata').textContent, /◑ 35 %\s+¤ 2,5/);
    assert.equal(find('En cours').parentNode.querySelector('.mm-priority text').textContent, '⚑ 5');
    assert.match(find('Avancé').parentNode.querySelector('.mm-metadata').textContent, /◕ 75 %/);
    assert.match(find('Fini').parentNode.querySelector('.mm-metadata').textContent, /● 100 %/);
    assert.equal(find('Sans métadonnées').textContent, 'Sans métadonnées');
    assert.equal(find('Sans métadonnées').parentNode.querySelector('.mm-metadata-panel'), null);
    const actions = [];
    window.mindmapNavigation.attachActions('#mindmap', (...args) => actions.push(args));
    metadata.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true }));
    assert.ok(window.document.querySelector('.mm-menu select[aria-label="Progression"]'), layout);
  }
});

test('priorité : badge à gauche, couleur distincte et absence de duplication', () => {
  const source = '# R\n## Branche\n' +
    [1, 2, 3, 4, 5].map((n) => '### T' + n + ' <!-- {"priority":' + n + '} -->').join('\n') +
    '\n### Sans priorité <!-- {"cost":2} -->';
  const root = parse(source).root;
  for (const layout of ['tree', 'map', 'radial', 'fishbone']) {
    const { window, svg } = makeDom();
    window.createMindmapRenderer(layout, '#mindmap').setData(root, {});
    const colors = new Set();
    for (let priority = 1; priority <= 5; priority++) {
      const label = [...svg.querySelectorAll('text')].find((t) => t.textContent === 'T' + priority);
      const badge = label.parentNode.querySelector('.mm-priority');
      const panel = label.parentNode.querySelector('.mm-metadata-panel');
      const rect = badge.querySelector('rect');
      assert.equal(badge.textContent, '⚑ ' + priority, layout);
      assert.equal(label.getAttribute('aria-label'), 'T' + priority + ', priorité ' + priority);
      assert.equal(label.parentNode.querySelector('.mm-metadata'), null, 'pas de priorité répétée');
      assert.ok(Number(rect.getAttribute('x')) >= Number(panel.getAttribute('x')));
      assert.ok(Number(rect.getAttribute('x')) + Number(rect.getAttribute('width')) <=
        Number(panel.getAttribute('x')) + Number(panel.getAttribute('width')));
      colors.add(rect.getAttribute('fill'));
    }
    assert.equal(colors.size, 5, layout + ' : une couleur par priorité');
    const noPriority = [...svg.querySelectorAll('text')].find((t) => t.textContent === 'Sans priorité');
    assert.equal(noPriority.parentNode.querySelector('.mm-priority'), null);
    assert.ok(window.mindmapExport.svg('#mindmap').svg.includes('mm-priority'));
  }
});

test('menu contextuel : cliquer sur la progression ne ferme pas la liste', async () => {
  const { window, svg } = makeDom();
  const renderer = window.createMindmapRenderer('tree', '#mindmap');
  renderer.setData(parse('# R\n- [ ] Tâche').root, {});
  const actions = [];
  window.mindmapNavigation.attachActions('#mindmap', (action, line, text) => actions.push({ action, line, text }));
  const label = [...svg.querySelectorAll('text')].find((item) => item.textContent.includes('Tâche'));
  label.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true }));
  await new Promise((resolve) => window.setTimeout(resolve, 10));
  const menu = window.document.querySelector('.mm-menu');
  const select = menu.querySelector('select[aria-label="Progression"]');
  select.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.equal(window.document.querySelector('.mm-menu'), menu);
  select.value = '35';
  select.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(actions[0].action, 'progress');
  assert.equal(JSON.parse(actions[0].text).value, 35);
  assert.equal(window.document.querySelector('.mm-menu'), null);
  renderer.destroy();
});

test('styles par nœud : couleur héritée et repli à l\'ouverture (4 layouts)', () => {
  const src = [
    '# R',
    '## A <!-- {"color": "#123456"} -->', '### A1', '#### A1a <!-- {"color": "#abcdef"} -->',
    '## B <!-- {"fold": true} -->', '### B1',
  ].join('\n');
  const r = parse(src);
  for (const layout of ['tree', 'map', 'radial', 'fishbone']) {
    const { window, svg } = makeDom();
    const view = window.createMindmapRenderer(layout, '#mindmap');
    view.setData(r.root, r.jsonOptions);
    const fillOf = (label) => {
      const t = [...svg.querySelectorAll('text')].find((n) => n.textContent === label);
      return t && t.parentNode.querySelector('rect').getAttribute('fill');
    };
    assert.equal(fillOf('A'), '#123456', layout + ' : couleur propre');
    assert.equal(fillOf('A1'), '#123456', layout + ' : héritée par la branche');
    assert.equal(fillOf('A1a'), '#abcdef', layout + ' : redéfinie plus bas');
    if (layout !== 'fishbone') {
      assert.ok(!textsOf(svg).includes('B1'), layout + ' : B replié à l\'ouverture');
      view.setData(r.root, r.jsonOptions);
      assert.ok(!textsOf(svg).includes('B1'), layout + ' : toujours replié après mise à jour');
      const b = [...svg.querySelectorAll('text')].find((n) => n.textContent === 'B');
      b.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      assert.ok(textsOf(svg).includes('B1'), layout + ' : dépliable au clic');
      view.setData(r.root, r.jsonOptions);
      assert.ok(textsOf(svg).includes('B1'), layout + ' : reste déplié (fold appliqué une fois)');
    }
    view.destroy();
  }
});

test('styles par nœud : pastilles et repli depuis le menu contextuel', () => {
  const r = parse(['# R', '## A <!-- {"color": "#f03e3e"} -->', '### A1', '## B'].join('\n'));
  const { window, svg } = makeDom();
  const map = window.createMindmapRenderer('map', '#mindmap');
  map.setData(r.root, r.jsonOptions);
  const actions = [];
  window.mindmapNavigation.attachActions('#mindmap', (action, line, text) => actions.push({ action, line, text }));
  const contextOn = (label) => [...svg.querySelectorAll('text')].find((n) => n.textContent === label)
    .dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true }));

  contextOn('A');
  let menu = window.document.querySelector('.mm-menu');
  const swatches = [...menu.querySelectorAll('.mm-swatch')];
  assert.equal(swatches.length, 9, '8 couleurs + retour à la couleur par défaut');
  assert.equal(menu.querySelector('.mm-swatch-current').title, '#f03e3e', 'couleur actuelle marquée');
  swatches.find((s) => s.title === '#37b24d').click();
  assert.deepEqual(actions.pop(), { action: 'style', line: 1, text: '{"color":"#37b24d"}' });

  contextOn('A');
  window.document.querySelector('.mm-swatch-reset').click();
  assert.deepEqual(actions.pop(), { action: 'style', line: 1, text: '{"color":null}' });

  contextOn('A');
  [...window.document.querySelectorAll('.mm-menu > button')].find((b) => b.textContent === "Replier à l'ouverture").click();
  assert.deepEqual(actions.pop(), { action: 'style', line: 1, text: '{"fold":true}' });

  // B : pas de couleur propre (pas de pastille ×), pas d'enfant (pas de repli)
  contextOn('B');
  menu = window.document.querySelector('.mm-menu');
  assert.equal(menu.querySelector('.mm-swatch-reset'), null);
  assert.ok(![...menu.querySelectorAll(':scope > button')].some((b) => b.textContent.includes('Replier')));
  map.destroy();
});

test('édition : clic droit ouvre le menu, actions émises', () => {
  const { window, svg } = makeDom();
  const map = window.createMindmapRenderer('map', '#mindmap');
  map.setData(result.root, result.jsonOptions);

  const actions = [];
  window.mindmapNavigation.attachActions('#mindmap', (action, line) => actions.push({ action, line }));
  const contextOn = (label) => {
    const txt = [...svg.querySelectorAll('text')].find((n) => n.textContent === label);
    assert.ok(txt, 'nœud "' + label + '" présent');
    txt.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true }));
  };

  // nœud ordinaire : 3 actions
  contextOn('Environnement');
  let menu = window.document.querySelector('.mm-menu');
  assert.ok(menu, 'menu affiché');
  let buttons = [...menu.querySelectorAll(':scope > button')];
  assert.deepEqual(
    buttons.map((b) => b.textContent),
    ['Ajouter un nœud enfant', 'Ajouter un nœud frère', 'Supprimer la branche', "Replier à l'ouverture", 'Relier à un autre nœud…']
  );
  buttons.find((b) => b.textContent === 'Supprimer la branche').click();
  assert.equal(window.document.querySelector('.mm-menu'), null, 'menu refermé');
  assert.equal(actions.length, 1);
  assert.equal(actions[0].action, 'delete');
  const fileLines = fishboneSrc.split('\n');
  assert.equal(fileLines[actions[0].line + result.lineOffset], '## Environnement', 'bonne ligne visée');

  // racine : seulement "ajouter un enfant"
  contextOn('Séances manquées');
  menu = window.document.querySelector('.mm-menu');
  buttons = [...menu.querySelectorAll(':scope > button')];
  assert.deepEqual(buttons.map((b) => b.textContent), ['Ajouter un nœud enfant', 'Relier à un autre nœud…'], 'racine protégée');
  buttons[0].click();
  assert.equal(actions[1].action, 'addChild');
  map.destroy();
});

test('disposition : les enfants dépliés ne chevauchent pas un frère plus large du parent', () => {
  const src = [
    '# Trace',
    '## Masque',
    '### Masque sens (pas de départ ou d\'arrivée) très long libellé',
    '#### Détail du sens',
    '### Court',
    '#### par zone (cercle de x mètres au départ)',
    '#### par durée (x min après le départ)',
    '#### par m',
    '### Zone d\'exclusion',
  ].join('\n');
  const r = parse(src);
  // boîtes absolues : translate du <g> + géométrie du <rect>
  const boxes = (svg) =>
    [...svg.querySelectorAll('g[transform]')].flatMap((g) => {
      const m = /translate\(([-\d.]+),([-\d.]+)\)/.exec(g.getAttribute('transform'));
      const rect = g.querySelector(':scope > rect');
      const t = g.querySelector(':scope > text');
      if (!m || !rect || !t) return [];
      const x = Number(m[1]) + Number(rect.getAttribute('x') || 0);
      const y = Number(m[2]) + Number(rect.getAttribute('y') || 0);
      return [{ label: t.textContent, x, y, w: Number(rect.getAttribute('width')), h: Number(rect.getAttribute('height')) }];
    });
  const overlaps = (bs) => {
    const found = [];
    for (let i = 0; i < bs.length; i++)
      for (let j = i + 1; j < bs.length; j++) {
        const a = bs[i], b = bs[j];
        if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) found.push(a.label + ' / ' + b.label);
      }
    return found;
  };
  const cases = [['map', {}], ['tree', { direction: 'right' }], ['tree', { direction: 'left' }]];
  for (const [layout, opts] of cases) {
    const { window, svg } = makeDom();
    const view = window.createMindmapRenderer(layout, '#mindmap');
    view.setData(r.root, { ...r.jsonOptions, ...opts });
    const name = layout + (opts.direction ? ' ' + opts.direction : '');
    assert.ok(textsOf(svg).includes('par durée (x min après le départ)'), name + ' : branche dépliée');
    assert.deepEqual(overlaps(boxes(svg)), [], name + ' : aucune boîte ne se chevauche');
    view.destroy();
  }
});

test('édition : double-clic sur une branche renomme sans plier (rapide ou lent)', async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const layout of ['tree', 'map', 'radial']) {
    const { window, svg } = makeDom();
    const view = window.createMindmapRenderer(layout, '#mindmap');
    view.setData(result.root, result.jsonOptions);
    const renames = [];
    window.mindmapNavigation.attachEditing('#mindmap', (line, text) => renames.push(text));
    const textOf = (label) => [...svg.querySelectorAll('text')].find((n) => n.textContent === label);
    // séquence réelle d'un clic : mousedown, mouseup, click (detail = rang du clic)
    const press = (label, detail) => {
      const el = textOf(label);
      for (const type of ['mousedown', 'mouseup', 'click'])
        el.dispatchEvent(new window.MouseEvent(type, { bubbles: true, detail, view: window }));
      return el;
    };
    const dbl = (el) => el.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true, detail: 2, view: window }));
    const finish = (value) => {
      const input = window.document.querySelector('.mm-edit');
      input.value = value;
      input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    };

    // 1) double-clic rapide : le pliage en attente est annulé, rien ne bouge
    press('Environnement', 1);
    dbl(press('Environnement', 2));
    let input = window.document.querySelector('.mm-edit');
    assert.ok(input, layout + ' : renommage ouvert (rapide)');
    assert.equal(input.value, 'Environnement');
    await wait(300);
    assert.ok(textsOf(svg).includes('Météo'), layout + ' : branche jamais repliée (rapide)');
    finish('Cadre');

    // 2) double-clic lent : le premier clic a replié (la disposition a bougé),
    //    le second tombe sur un autre nœud ; on renomme quand même le premier
    //    et le repli est annulé
    press('Environnement', 1);
    await wait(300);
    assert.ok(!textsOf(svg).includes('Météo'), layout + ' : replié après le délai');
    dbl(press('Physique', 2));
    input = window.document.querySelector('.mm-edit');
    assert.ok(input, layout + ' : renommage ouvert (lent)');
    assert.equal(input.value, 'Environnement', layout + ' : nœud du premier clic');
    await wait(0);
    assert.ok(textsOf(svg).includes('Météo'), layout + ' : repli annulé (lent)');
    finish('Contexte');
    assert.deepEqual(renames, ['Cadre', 'Contexte'], layout + ' : deux renommages');

    // 3) clic simple : repli après le délai
    press('Environnement', 1);
    assert.ok(textsOf(svg).includes('Météo'), layout + ' : pas encore replié');
    await wait(300);
    assert.ok(!textsOf(svg).includes('Météo'), layout + ' : replié');
    view.destroy();
  }
});

test('Ctrl+clic sur le bouton + : déplie toute la branche', async () => {
  const root = parse('# R\n## A\n### A1\n#### A2 <!-- {"fold": true} -->\n##### A3\n## B\n### B1\n').root;
  for (const layout of ['tree', 'map', 'radial']) {
    const { window, svg } = makeDom();
    const view = window.createMindmapRenderer(layout, '#mindmap');
    view.setData(root, { initialExpandLevel: 1 });
    const revealed = [];
    window.mindmapNavigation.attach('#mindmap', (line) => revealed.push(line));
    const click = (init) => {
      const g = [...svg.querySelectorAll('g')].find((n) => n.querySelector(':scope > rect')
        && [...n.querySelectorAll(':scope > text')].some((t) => t.textContent === 'A'));
      g.querySelector('.mm-fold circle').dispatchEvent(new window.MouseEvent('click', { bubbles: true, ...init }));
    };
    const has = (label) => textsOf(svg).includes(label);

    assert.ok(!has('A1'), layout + ' : branche repliée au départ');
    click({});
    assert.ok(has('A1') && !has('A2'), layout + ' : clic simple, un seul niveau');
    click({});
    for (const mod of ['ctrlKey', 'metaKey']) {
      view.expandToLevel(1);
      click({ [mod]: true, detail: 1 });
      assert.ok(has('A1') && has('A2') && has('A3'), layout + ' : toute la branche dépliée, ' + mod);
      assert.ok(!has('B1'), layout + ' : autre branche inchangée');
    }
    view.setData(root, {});
    assert.ok(has('A3'), layout + ' : conservé après mise à jour');

    // clic simple appliqué, puis Ctrl+clic rapproché (detail 2) : pas d'annulation
    view.expandToLevel(1);
    click({ detail: 1 });
    await new Promise((r) => setTimeout(r, 300));
    click({ ctrlKey: true, detail: 2 });
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(has('A3'), layout + ' : reste dépliée');
    assert.deepEqual(revealed, [], layout + ' : le curseur ne saute pas au titre');
    view.destroy();
  }
});

test('édition : « Renommer » dans le menu contextuel ouvre le champ', () => {
  const { window, svg } = makeDom();
  const map = window.createMindmapRenderer('map', '#mindmap');
  map.setData(result.root, result.jsonOptions);
  const renames = [];
  window.mindmapNavigation.attachEditing('#mindmap', (line, text) => renames.push({ line, text }));
  window.mindmapNavigation.attachActions('#mindmap', () => {});
  const contextOn = (label) => [...svg.querySelectorAll('text')].find((n) => n.textContent === label)
    .dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true }));
  const fileLines = fishboneSrc.split('\n');

  for (const label of ['Environnement', 'Séances manquées']) { // branche, puis racine
    contextOn(label);
    const first = window.document.querySelector('.mm-menu > button');
    assert.equal(first.textContent, 'Renommer', label + ' : premier item');
    first.click();
    assert.equal(window.document.querySelector('.mm-menu'), null, 'menu refermé');
    const input = window.document.querySelector('.mm-edit');
    assert.ok(input, label + ' : champ ouvert');
    assert.equal(input.value, label);
    input.value = label + ' bis';
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  }
  assert.deepEqual(
    renames.map((r) => [fileLines[r.line + result.lineOffset], r.text]),
    [['## Environnement', 'Environnement bis'], ['# Séances manquées', 'Séances manquées bis']]
  );
  map.destroy();
});

test('édition : double-clic ouvre un champ, Entrée renomme, Échap annule', () => {
  const { window, svg } = makeDom();
  const map = window.createMindmapRenderer('map', '#mindmap');
  map.setData(result.root, result.jsonOptions);

  const renames = [];
  window.mindmapNavigation.attachEditing('#mindmap', (line, text) => renames.push({ line, text }));
  const dblclickOn = (label) => {
    const txt = [...svg.querySelectorAll('text')].find((n) => n.textContent === label);
    assert.ok(txt, 'nœud "' + label + '" présent');
    txt.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }));
  };

  // Entrée valide
  dblclickOn('Motivation');
  let input = window.document.querySelector('.mm-edit');
  assert.ok(input, 'champ d\'édition affiché');
  assert.equal(input.value, 'Motivation', 'pré-rempli avec le texte du nœud');
  input.value = 'Discipline';
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(renames.length, 1, 'rename émis');
  assert.equal(renames[0].text, 'Discipline');
  const fileLines = fishboneSrc.split('\n');
  assert.equal(fileLines[renames[0].line + result.lineOffset], '## Motivation', 'bonne ligne visée');
  assert.equal(window.document.querySelector('.mm-edit'), null, 'champ retiré');

  // Échap annule
  dblclickOn('Physique');
  input = window.document.querySelector('.mm-edit');
  input.value = 'Peu importe';
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(renames.length, 1, 'aucun rename émis sur Échap');
  assert.equal(window.document.querySelector('.mm-edit'), null, 'champ retiré');

  // texte inchangé -> pas de rename
  dblclickOn('Social');
  input = window.document.querySelector('.mm-edit');
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(renames.length, 1, 'pas de rename si texte identique');
  map.destroy();
});

test('serve : POST /edit renomme dans le fichier et notifie via SSE', async () => {
  const { mkdtempSync, writeFileSync, readFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { spawn } = await import('node:child_process');

  const dir = mkdtempSync(join(tmpdir(), 'mindmap-test-'));
  const file = join(dir, 'doc.md');
  writeFileSync(file, fishboneSrc);
  const cli = new URL('../packages/cli/dist/index.js', import.meta.url).pathname
    .replace(/^\/([A-Za-z]:)/, '$1'); // chemin Windows
  const port = 8971;
  const child = spawn(process.execPath, [cli, 'serve', file, '-p', String(port)], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    await new Promise((resolve, reject) => {
      child.stdout.on('data', (d) => d.toString().includes('http://localhost') && resolve());
      child.on('error', reject);
      setTimeout(() => reject(new Error('serveur non démarré')), 10000);
    });

    const fileLines = fishboneSrc.split('\n');
    const line = fileLines.indexOf('## Motivation');
    const res = await fetch('http://localhost:' + port + '/edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'rename', line, text: 'Discipline' }),
    });
    assert.equal(res.status, 204);
    assert.ok(readFileSync(file, 'utf8').includes('## Discipline'), 'fichier réécrit');

    // ligne non renommable -> 422, fichier intact
    const bad = await fetch('http://localhost:' + port + '/edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'rename', line: 0, text: 'x' }),
    });
    assert.equal(bad.status, 422);

    // addChild : nouveau nœud en fin de section
    const post = (msg) => fetch('http://localhost:' + port + '/edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(msg),
    });
    let cur = readFileSync(file, 'utf8').split(/\r?\n/);
    const addRes = await post({ type: 'addChild', line: cur.indexOf('## Environnement') });
    assert.equal(addRes.status, 204);
    cur = readFileSync(file, 'utf8').split(/\r?\n/);
    const newIdx = cur.indexOf('### Nouveau nœud');
    assert.ok(newIdx > 0, 'nœud ajouté');
    assert.equal(cur[newIdx - 1], '### Matériel indisponible', 'en dernier enfant de la section');

    // delete : la section disparaît, la suivante survit
    const delRes = await post({ type: 'delete', line: cur.indexOf('## Environnement') });
    assert.equal(delRes.status, 204);
    const after = readFileSync(file, 'utf8');
    assert.ok(!after.includes('## Environnement') && !after.includes('#### Pluie'), 'section supprimée');
    assert.ok(after.includes('## Physique'), 'section suivante intacte');

    // move : Social remonte avant Discipline (ex-Motivation, renommée plus haut)
    cur = after.split(/\r?\n/);
    const moveRes = await post({
      type: 'move',
      line: cur.indexOf('## Social'),
      target: { line: cur.indexOf('## Discipline'), position: 'before' },
    });
    assert.equal(moveRes.status, 204);
    cur = readFileSync(file, 'utf8').split(/\r?\n/);
    assert.ok(cur.indexOf('## Social') < cur.indexOf('## Discipline'), 'branche déplacée');

    // suppression de la racine refusée
    const delRoot = await post({ type: 'delete', line: cur.indexOf('# Séances manquées') });
    assert.equal(delRoot.status, 422);

    // images des notes servies depuis le dossier du markdown, et rien d'autre
    const { mkdirSync } = await import('node:fs');
    mkdirSync(join(dir, 'images'));
    writeFileSync(join(dir, 'images', 'maquette.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const base = 'http://localhost:' + port;
    const img = await fetch(base + '/images/maquette.png');
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/png');
    assert.ok(img.headers.get('content-security-policy').includes("default-src 'none'"));
    assert.equal((await fetch(base + '/doc.md')).status, 404, 'pas une image : refusé');
    assert.equal((await fetch(base + '/%2e%2e/%2e%2e/secret.png')).status, 404, 'hors du dossier : refusé');
    assert.equal((await fetch(base + '/images/absente.png')).status, 404);
  } finally {
    child.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('navigation : Ctrl+clic -> ligne du titre, surlignage par ligne', () => {
  const { window, svg } = makeDom();
  const map = window.createMindmapRenderer('map', '#mindmap');
  map.setData(result.root, result.jsonOptions);

  const revealed = [];
  window.mindmapNavigation.attach('#mindmap', (line) => revealed.push(line));

  // clic simple : pliage, pas de reveal
  clickOn(window, svg, 'Environnement');
  assert.equal(revealed.length, 0, 'clic simple = pliage seulement');
  clickOn(window, svg, 'Environnement'); // rouvre

  // Ctrl+clic : reveal sans plier
  const txt = [...svg.querySelectorAll('text')].find((n) => n.textContent === 'Environnement');
  txt.dispatchEvent(new window.MouseEvent('click', { bubbles: true, ctrlKey: true }));
  assert.equal(revealed.length, 1, 'reveal émis');
  assert.ok(textsOf(svg).includes('Météo'), 'Ctrl+clic ne replie pas');
  // la ligne pointée (+ lineOffset) est bien celle du titre dans le fichier
  const fileLines = fishboneSrc.split('\n');
  assert.equal(fileLines[revealed[0] + result.lineOffset], '## Environnement');

  // surlignage : ligne du titre, puis ligne dans le corps de la section
  const lineOf = (s) => fileLines.indexOf(s) - result.lineOffset;
  window.mindmapNavigation.highlight('#mindmap', lineOf('## Environnement'));
  let active = svg.querySelector('.mm-active');
  assert.ok(active && active.textContent.includes('Environnement'), 'nœud surligné');
  window.mindmapNavigation.highlight('#mindmap', lineOf('#### Pluie'));
  active = svg.querySelector('.mm-active');
  assert.ok(active && active.textContent.includes('Pluie'), 'surlignage suit le curseur');
  assert.equal(svg.querySelectorAll('.mm-active').length, 1, 'un seul nœud surligné');
  map.destroy();
});

/* ---------------- clavier et recherche ---------------- */

// Carte éditable « en boucle » : les actions réécrivent le markdown, qui
// est réanalysé et redessiné (comme le ferait l'extension ou serve)
function editableMap(src, layout = 'tree', editable = true) {
  const { window, svg } = makeDom();
  const state = { src, view: window.createMindmapRenderer(layout, '#mindmap') };
  const redraw = () => {
    const r = parse(state.src);
    state.view.setData(r.root, r.jsonOptions);
  };
  const edit = (type, line, text) => {
    const lines = state.src.split('\n');
    const e = nodeEdit(lines, type, line, text);
    if (!e) return;
    lines.splice(e.start, e.end - e.start, ...e.insert);
    state.src = lines.join('\n');
    redraw();
  };
  redraw();
  if (editable) window.mindmapNavigation.attachEditing('#mindmap', (line, text) => edit('rename', line, text));
  window.mindmapNavigation.attachKeyboard('#mindmap', {
    getRenderer: () => state.view,
    onAction: editable ? edit : null,
  });
  const key = (k, opts = {}) => window.document.dispatchEvent(
    new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts }));
  const selected = () => {
    const el = svg.querySelector('.mm-selected');
    return el ? el.querySelector('text').textContent : null;
  };
  const press = (label, type = 'mousedown') => {
    const t = [...svg.querySelectorAll('text')].find((n) => n.textContent === label);
    assert.ok(t, 'nœud "' + label + '" présent');
    t.dispatchEvent(new window.MouseEvent(type, { bubbles: true, button: 0, view: window }));
  };
  return { window, svg, state, key, selected, press };
}

const KEY_SRC = ['# R', '## A', '### A1', '### A2', '## B'].join('\n');

test('clavier : sélection, flèches (sans mise en page), Espace plie, Échap', () => {
  const { svg, state, key, selected, press } = editableMap(KEY_SRC);
  key('ArrowDown');
  assert.equal(selected(), 'R', 'première flèche : la racine');
  key('ArrowRight');
  assert.equal(selected(), 'A', 'droite : premier enfant');
  key('ArrowDown');
  assert.equal(selected(), 'B', 'bas : frère suivant');
  key('ArrowUp');
  key('ArrowRight');
  assert.equal(selected(), 'A1');
  key('ArrowLeft');
  assert.equal(selected(), 'A', 'gauche : parent');

  key(' ');
  assert.ok(!textsOf(svg).includes('A1'), 'Espace replie la branche');
  assert.equal(selected(), 'A', 'sélection conservée après redessin');
  key(' ');
  assert.ok(textsOf(svg).includes('A1'), 'Espace la déplie');

  press('B');
  assert.equal(selected(), 'B', 'clic : sélection');
  key('Home');
  assert.equal(selected(), 'R', 'Début : racine');
  key('Escape');
  assert.equal(selected(), null, 'Échap désélectionne');
  state.view.destroy();
});

test('clavier : flèches selon la position des boîtes à l\'écran', () => {
  const { window, svg, state, key, selected, press } = editableMap(KEY_SRC);
  // mise en page simulée : position des boîtes d'après les transform
  window.SVGElement.prototype.getBoundingClientRect = function () {
    const g = this.parentNode;
    const m = /translate\(([-\d.e]+),([-\d.e]+)\)/.exec((g && g.getAttribute && g.getAttribute('transform')) || '');
    if (this.tagName !== 'rect' || !m) return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    const x = +m[1] + +this.getAttribute('x'), y = +m[2] + +this.getAttribute('y');
    const w = +this.getAttribute('width'), h = +this.getAttribute('height');
    return { left: x, top: y, right: x + w, bottom: y + h, width: w, height: h };
  };
  press('A');
  key('ArrowDown');
  assert.equal(selected(), 'B', 'bas : boîte suivante en dessous');
  key('ArrowUp');
  key('ArrowRight');
  assert.ok(['A1', 'A2'].includes(selected()), 'droite : colonne suivante');
  key('ArrowLeft');
  assert.equal(selected(), 'A', 'gauche : retour au parent');
  key('ArrowLeft');
  assert.equal(selected(), 'R');
  key('ArrowLeft');
  assert.equal(selected(), 'R', 'rien à gauche de la racine : sélection inchangée');
  state.view.destroy();
});

test('clavier : Tab, Entrée, F2, Suppr éditent ; le nouveau nœud est renommé', () => {
  const { window, svg, state, key, selected, press } = editableMap(KEY_SRC);
  const input = () => window.document.querySelector('.mm-edit');
  const typeIn = (text) => {
    input().value = text;
    input().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  };

  press('A');
  key('Tab');
  assert.ok(state.src.includes('### Nouveau nœud'), 'Tab : enfant ajouté');
  assert.equal(selected(), 'Nouveau nœud', 'nouveau nœud sélectionné');
  assert.equal(input() && input().value, 'Nouveau nœud', 'renommage ouvert');
  typeIn('A3');
  assert.deepEqual(state.src.split('\n'), ['# R', '## A', '### A1', '### A2', '### A3', '## B']);
  assert.equal(selected(), 'A3');

  key('Enter');
  assert.ok(input(), 'Entrée : frère ajouté, renommage ouvert');
  input().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(input(), null, 'Échap ferme le champ');
  assert.equal(selected(), 'Nouveau nœud', 'Échap du champ ne désélectionne pas');
  key('Delete');
  assert.ok(!state.src.includes('Nouveau nœud'), 'Suppr : branche supprimée');
  assert.equal(selected(), 'A', 'sélection sur le parent');

  key('F2');
  assert.equal(input() && input().value, 'A', 'F2 : renommage');
  typeIn('Alpha');
  assert.ok(state.src.includes('## Alpha'));

  // racine : Entrée ajoute un enfant, Suppr ne fait rien
  key('Home');
  key('Delete');
  assert.ok(state.src.startsWith('# R'), 'la racine ne se supprime pas');
  key('Enter');
  typeIn('C');
  assert.ok(state.src.endsWith('## C'), 'Entrée sur la racine : enfant');

  // parent replié : le nouvel enfant est déplié pour être renommé
  press('B');
  key(' ');
  press('Alpha');
  key(' ');
  assert.ok(!textsOf(svg).includes('A1'), 'Alpha replié');
  key('Tab');
  assert.ok(textsOf(svg).includes('A1'), 'branche dépliée pour montrer le nouveau nœud');
  assert.equal(input() && input().value, 'Nouveau nœud');
  state.view.destroy();
});

test('clavier : lecture seule (pas d\'édition), aide ?', () => {
  const ro = editableMap(KEY_SRC, 'map', false);
  ro.press('A');
  ro.key('Tab');
  ro.key('Delete');
  assert.equal(ro.state.src, KEY_SRC, 'aucune édition sans onAction');
  ro.key('?');
  const help = ro.window.document.querySelector('.mm-help');
  assert.ok(help && help.textContent.includes('Espace'), 'aide affichée');
  assert.ok(!help.textContent.includes('Tab'), 'sans les touches d\'édition');
  ro.key('?');
  assert.equal(ro.window.document.querySelector('.mm-help'), null, '? referme');

  const ed = editableMap(KEY_SRC, 'map');
  ed.key('?');
  assert.ok(ed.window.document.querySelector('.mm-help').textContent.includes('Tab'));
  ed.key('Escape');
  assert.equal(ed.window.document.querySelector('.mm-help'), null, 'Échap referme l\'aide');
});

test('recherche : titres et notes, sans accents, branches dépliées, navigation', async () => {
  const SRC = [
    '# Projet',
    '## Équipe <!-- {"fold": true} -->',
    '### Réunion hebdo',
    '### Recrutement',
    '## Budget',
    '',
    'Prévoir la REUNION annuelle.',
    '',
    '## Planning',
  ].join('\n');
  for (const layout of ['tree', 'map', 'radial']) {
    const { window, svg, state, key, selected } = editableMap(SRC, layout);
    const doc = window.document;
    assert.ok(!textsOf(svg).includes('Réunion hebdo'), layout + ' : branche repliée au départ');

    key('f', { ctrlKey: true });
    const input = doc.querySelector('.mm-search input');
    assert.ok(input, layout + ' : Ctrl+F ouvre la recherche');
    input.value = 'reunion';
    input.dispatchEvent(new window.Event('input'));
    await new Promise((r) => setTimeout(r, 160));

    const count = doc.querySelector('.mm-search-count');
    assert.equal(count.textContent, '1 / 2', layout + ' : titre + note');
    assert.ok(textsOf(svg).includes('Réunion hebdo'), layout + ' : résultat replié révélé');
    assert.equal(svg.querySelectorAll('.mm-match').length, 2);
    assert.ok(svg.querySelectorAll('.mm-dim').length >= 3, layout + ' : autres nœuds estompés');
    assert.equal(svg.querySelector('.mm-match-current text').textContent, 'Réunion hebdo');
    assert.equal(selected(), 'Réunion hebdo', layout + ' : premier résultat sélectionné');

    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.equal(count.textContent, '2 / 2');
    assert.ok(svg.querySelector('.mm-match-current text').textContent.startsWith('Budget'));
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }));
    assert.equal(count.textContent, '1 / 2', layout + ' : Maj+Entrée revient');

    // mise à jour live pendant la recherche : résultats recalculés
    state.src += '\n## Réunion client';
    const r = parse(state.src);
    state.view.setData(r.root, r.jsonOptions);
    assert.equal(count.textContent, '1 / 3', layout + ' : nouveau résultat après mise à jour');

    input.value = 'zzz';
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.equal(count.textContent, 'Aucun résultat');
    assert.equal(svg.querySelectorAll('.mm-match').length, 0);

    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(doc.querySelector('.mm-search'), null, layout + ' : Échap ferme');
    assert.equal(svg.querySelectorAll('.mm-match, .mm-dim').length, 0, layout + ' : marques retirées');

    key('/');
    assert.ok(doc.querySelector('.mm-search'), layout + ' : / ouvre aussi la recherche');
    window.mindmapSearch.close();
    state.view.destroy();
  }

  // fishbone : pas de pliage, la recherche marque les nœuds affichés
  const { window, svg } = editableMap(fishboneSrc, 'fishbone');
  window.mindmapSearch.open();
  const input = window.document.querySelector('.mm-search input');
  input.value = 'motivation';
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.ok(svg.querySelector('.mm-match-current'), 'fishbone : résultat marqué');
});

test('renderHtml : barre d\'outils recherche et raccourcis, message find', () => {
  const html = renderHtml(result, { webview: true });
  assert.ok(html.includes('id="mm-search-btn"') && html.includes('id="mm-keys-btn"'));
  assert.ok(html.includes("attachKeyboard('#mindmap'"));
  assert.ok(html.includes("m.type === 'find'"));
  const pkg = JSON.parse(readFileSync(new URL('../packages/vscode-extension/package.json', import.meta.url), 'utf8'));
  const kb = pkg.contributes.keybindings.find((k) => k.command === 'mindmark.find');
  assert.equal(kb.key, 'ctrl+f');
  assert.ok(kb.when.includes("activeWebviewPanelId == 'mindmapPreview'"));
});

test('niveaux : touches 1/2/3 déplient jusqu\'au niveau et replient le reste', () => {
  const src = ['# R', '## A', '### A1', '#### A1a', '## B', '### B1'].join('\n');
  for (const layout of ['tree', 'map', 'radial']) {
    const { svg, state, key } = editableMap(src, layout, false);
    key('1');
    assert.deepEqual(textsOf(svg).filter((t) => /^[RAB]/.test(t)).sort(), ['A', 'B', 'R'], layout + ' : niveau 1');
    key('3');
    assert.ok(textsOf(svg).includes('A1a'), layout + ' : niveau 3 montre la profondeur 3');
    key('2');
    const t = textsOf(svg);
    assert.ok(t.includes('A1') && t.includes('B1') && !t.includes('A1a'), layout + ' : niveau 2');
    state.view.expandToLevel(1);
    assert.ok(!textsOf(svg).includes('A1'), layout + ' : expandToLevel(1)');
    state.view.destroy();
  }
});

test('métriques : structure, texte, contenu, répartition', () => {
  const src = [
    '# Racine <!-- {"color": "#f03e3e"} -->',
    '## A [lien](https://x.y)',
    'Une note de cinq mots.',
    '### A1 un deux',
    '### A2',
    '#### A2a',
    '## B <!-- {"fold": true} -->',
    '- b1 🧠',
    '- b2',
    '```js',
    'code ici',
    '```',
  ].join('\n');
  const m = computeMetrics(parse(src).root);
  assert.equal(m.root.label, 'Racine');
  assert.equal(m.nodes, 9);
  assert.equal(m.leaves, 5, 'A1, A2a, b1, b2, bloc de code');
  assert.equal(m.internal, 4);
  assert.equal(m.branches, 2);
  assert.equal(m.maxDepth, 3);
  assert.deepEqual(m.levels, [1, 2, 5, 1]);
  assert.equal(m.avgLeafDepth, 2.2);
  assert.equal(m.avgBranching, 2);
  assert.equal(m.maxBranching.label, 'B');
  assert.equal(m.maxBranching.count, 3);
  assert.equal(m.codeBlocks, 1);
  assert.equal(m.words, 11, 'blocs de code et emojis exclus');
  assert.equal(m.avgWordsPerNode, 1.38);
  assert.equal(m.longest.label, 'A1 un deux');
  assert.equal(m.longest.line, 3);
  assert.equal(m.notes, 1);
  assert.equal(m.noteWords, 5);
  assert.equal(m.links, 1);
  assert.equal(m.colored, 1);
  assert.equal(m.folded, 1);
  assert.deepEqual(m.branchStats.map((b) => [b.label, b.nodes, b.leaves, b.depth]),
    [['A lien', 4, 2, 2], ['B', 4, 3, 1]]);

  // racine virtuelle (plusieurs titres de 1er niveau) : non comptée
  const v = computeMetrics(parse('# X\n## X1\n# Y').root);
  assert.equal(v.nodes, 3);
  assert.deepEqual(v.levels, [0, 2, 1]);
  assert.equal(v.branches, 2);
  // sous-arbre : sa tête est au niveau 0
  const sub = computeMetrics(parse(src).root.children[0]);
  assert.equal(sub.nodes, 4);
  assert.equal(sub.maxDepth, 2);

  const md = formatMetricsMarkdown(m, 'Démo');
  assert.ok(md.startsWith('## Métriques : Démo'));
  assert.ok(md.includes('| Nœuds | 9 |') && md.includes('| Profondeur moyenne des feuilles | 2,2 |'));
  assert.ok(md.includes('| A lien | 4 | 2 | 2 |'));
});

test('métriques : panneau (M, bouton), sous-arbre sélectionné, live, copie', () => {
  const { window, state, key, press } = editableMap(KEY_SRC);
  window.mindmapComputeMetrics = computeMetrics;
  window.mindmapFormatMetrics = formatMetricsMarkdown;
  const panel = () => window.document.querySelector('.mm-metrics');
  const value = (label) => {
    const row = [...panel().querySelectorAll('tr')].find((tr) => tr.firstChild.textContent === label);
    return row && row.lastChild.textContent;
  };
  key('m');
  assert.ok(panel(), 'M ouvre le panneau');
  assert.ok(panel().textContent.includes('Carte entière'));
  assert.equal(value('Nœuds'), '5');
  assert.equal(value('Profondeur max'), '2');

  press('A');
  assert.ok(panel().textContent.includes('Sous-arbre'), 'suit la sélection');
  assert.equal(value('Nœuds'), '3');

  // édition live : recalcul
  state.src = state.src.replace('### A2', '### A2\n### A3');
  state.view.setData(parse(state.src).root, {});
  assert.equal(value('Nœuds'), '4');

  // nœud remarquable cliquable -> sélection
  const ref = [...panel().querySelectorAll('.mm-metrics-ref')].find((e) => e.textContent.startsWith('A1'));
  ref.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.equal(value('Nœuds'), '1', 'sous-arbre de A1');

  let copied = null;
  window.mindmapCopyText = (t) => { copied = t; };
  const btn = [...panel().querySelectorAll('button')].find((b) => b.textContent === 'Copier');
  btn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.ok(copied.startsWith('## Métriques : A1'));

  key('Escape');
  assert.equal(panel(), null, 'Échap ferme le panneau');
  key('M');
  assert.ok(panel());
  key('m');
  assert.equal(panel(), null, 'M referme');
  state.view.destroy();
});

test('renderHtml : bouton métriques et fonctions embarquées', () => {
  const html = renderHtml(result, { webview: true });
  assert.ok(html.includes('id="mm-metrics-btn"'));
  assert.ok(html.includes('window.mindmapComputeMetrics = function computeMetrics('));
  assert.ok(html.includes('window.mindmapFormatMetrics = function formatMetricsMarkdown('));
  assert.ok(html.includes("type: 'copy'"));
  // le script embarqué s'exécute seul (fonctions autonomes)
  const script = /<script>([^<]*mindmapComputeMetrics[^]*?)<\/script>/.exec(html)[1];
  const window = {};
  new Function('window', script)(window);
  const m = window.mindmapComputeMetrics(JSON.parse(JSON.stringify(result.root)));
  assert.ok(window.mindmapFormatMetrics(m).includes('| Nœuds | ' + m.nodes + ' |'));
  assert.equal(m.nodes, computeMetrics(result.root).nodes);
});

// Date locale AAAA-MM-JJ décalée de n jours
const isoDay = (n) => {
  const d = new Date();
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  return [s.getFullYear(), String(s.getMonth() + 1).padStart(2, '0'), String(s.getDate()).padStart(2, '0')].join('-');
};
const LAYOUTS = ['tree', 'map', 'radial', 'fishbone'];

test('étiquettes : reconnaissance dans les titres et réécriture de la ligne', () => {
  const { setLineTags } = require('@mindmark/core');
  const kids = (src) => parse('# R\n' + src).root.children.map((n) => n.payload);
  const [c, d, e, a, b, f] = kids([
    '- [ ] #seul',
    '- `#code` et [lien #x](u) @paul.martin',
    '- Gras **#fort**',
    '## Corriger @marie le login #bug #été-2027 <!-- {"priority": 2} -->',
    '## Ticket #12, C#, a@b.fr, @types/node, #1a',
    '## Fin #ok.',
  ].join('\n'));
  assert.deepEqual(a.tags, ['@marie', '#bug', '#été-2027']);
  assert.deepEqual(a.tailTags, ['#bug', '#été-2027'], 'seules celles de fin deviennent des badges');
  assert.equal(b.tags, undefined);
  assert.deepEqual([c.tags, c.tailTags], [['#seul'], undefined], 'un titre garde toujours un texte');
  assert.deepEqual([d.tags, d.tailTags], [['@paul.martin'], ['@paul.martin']]);
  assert.deepEqual([e.tags, e.tailTags], [['#fort'], undefined]);
  assert.deepEqual([f.tags, f.tailTags], [['#ok'], undefined]);

  assert.equal(setLineTags('## A @x fin #b <!-- {"cost": 1} -->', '#c @d #c'), '## A @x fin #c @d <!-- {"cost": 1} -->');
  assert.equal(setLineTags('- [ ] A #b', ''), '- [ ] A');
  assert.equal(setLineTags('## A', 'sans-diese'), null);
  assert.equal(setLineTags('texte', '#a'), null);
  assert.equal(nodeEdit(['# R', '```', '# x', '```'], 'tags', 2, '#a'), null, 'bloc de code');
  assert.deepEqual(nodeEdit(['# R', '## A'], 'tags', 1, '#a'), { start: 1, end: 2, insert: ['## A #a'] });
});

test('échéance et étiquettes : validation, badges et accessibilité (4 layouts)', () => {
  const { setLineStyle } = require('@mindmark/core');
  assert.equal(setLineStyle('## A', { due: '2027-02-28' }), '## A <!-- {"due": "2027-02-28"} -->');
  for (const due of ['2027-02-30', '28/02/2027', '', 20270228]) assert.equal(setLineStyle('## A', { due }), null);
  assert.equal(setLineStyle('## A <!-- {"due": "2027-02-28"} -->', { due: null }), '## A');

  const root = parse(['# R', '## Retard #bug <!-- {"due": "' + isoDay(-1) + '", "priority": 1} -->',
    '- [x] Fait <!-- {"due": "' + isoDay(-1) + '"} -->',
    '## Jour <!-- {"due": "' + isoDay(0) + '"} -->', '## Sept <!-- {"due": "' + isoDay(7) + '"} -->',
    '## Loin <!-- {"due": "' + isoDay(8) + '"} -->'].join('\n')).root;
  root.children[0].payload.progress = undefined; // parent d'une tâche faite : testé à part
  for (const layout of LAYOUTS) {
    const { window, svg } = makeDom();
    const view = window.createMindmapRenderer(layout, '#mindmap');
    view.setData(root, {});
    const group = (label) => [...svg.querySelectorAll('text')].find((t) => t.textContent === label).parentNode;
    const due = (label) => group(label).querySelector('.mm-due').getAttribute('class');
    assert.match(due('Retard'), /overdue/, layout);
    assert.match(due('☑ Fait'), /done/, layout);
    assert.match(due('Jour'), /week/, layout);
    assert.match(due('Sept'), /week/, layout);
    assert.match(due('Loin'), /later/, layout);
    assert.equal(group('Retard').querySelector('.mm-tag text').textContent, '#bug');
    assert.match(group('Retard').querySelector('text').getAttribute('aria-label'), /#bug.*échéance .*en retard/);
    // les badges se suivent sans se chevaucher et tiennent dans la boîte
    const rects = [...group('Retard').querySelectorAll('.mm-priority rect, .mm-due rect, .mm-tag rect')]
      .map((r) => [+r.getAttribute('x'), +r.getAttribute('width')]);
    assert.equal(rects.length, 3);
    rects.slice(1).forEach(([x], i) => assert.ok(x >= rects[i][0] + rects[i][1]));
    const box = group('Retard').querySelector('rect');
    assert.ok(rects[2][0] + rects[2][1] <= +box.getAttribute('x') + +box.getAttribute('width'));
    view.destroy();
  }
});

test('filtres : échéance et étiquettes, vues enregistrées', () => {
  const { window } = makeDom();
  window.eval(VIEW_STATE_JS);
  const root = parse(['# R', '## A @marie #bug <!-- {"due": "' + isoDay(-2) + '"} -->', '## B @paul #bug',
    '## C @marie #doc <!-- {"due": "' + isoDay(3) + '"} -->', '- [x] D <!-- {"due": "' + isoDay(-2) + '"} -->',
    '## E <!-- {"due": "' + isoDay(30) + '"} -->'].join('\n')).root;
  const kids = (state) => window.mindmapViewState.prepare(root, { focus: null, ...state })
    .children.map((n) => n.content[0]).join('');
  assert.equal(kids({}), 'ABCE');
  assert.equal(kids({ due: 'overdue' }), 'A', 'une tâche terminée n\'est pas en retard');
  assert.equal(kids({ due: 'week' }), '', 'C est terminé (sa seule tâche est faite)');
  assert.equal(kids({ due: 'any' }), 'ACE');
  assert.equal(kids({ tags: ['#bug'] }), 'AB');
  assert.equal(kids({ tags: ['#bug', '#doc'] }), 'ABC', 'un des sujets');
  assert.equal(kids({ tags: ['#bug', '@marie'] }), 'A', 'personne ET sujet');

  const view = { name: 'V', layout: 'tree', direction: 'right', folded: [], focus: null, keyword: '', checkbox: 'all', due: 'week', tags: ['#bug'] };
  assert.deepEqual(parse(updateSavedViews('# R\n', [view])).views, [view]);
  assert.throws(() => updateSavedViews('# R\n', [{ ...view, due: 'demain' }]));
});

test('relations : édition, identifiants et retrait', () => {
  const apply = (lines, ...args) => {
    const e = nodeEdit(lines, ...args);
    if (!e) return null;
    const out = lines.slice();
    out.splice(e.start, e.end - e.start, ...e.insert);
    return out;
  };
  const src = ['---', 'title: x', '---', '# R', '## Écran d\'accueil #ui', 'note', '- [ ] Tâche <!-- {"priority": 1} -->'];
  const one = apply(src, 'link', 6, undefined, { line: 4 });
  assert.equal(one[4], '## Écran d\'accueil #ui <!-- {"id": "ecran-d-accueil"} -->');
  assert.equal(one[6], '- [ ] Tâche <!-- {"priority": 1, "links": ["ecran-d-accueil"]} -->');
  assert.equal(one[5], 'note');
  assert.equal(nodeEdit(one, 'link', 6, undefined, { line: 4 }), null, 'déjà reliés');
  assert.equal(nodeEdit(src, 'link', 4, undefined, { line: 4 }), null, 'vers soi-même');
  assert.equal(nodeEdit(src, 'link', 4, undefined, { line: 5 }), null, 'cible sans nœud');
  assert.equal(nodeEdit(src, 'move', 4, undefined, { line: 3 }), null, 'déplacement sans position');
  // une cible copiée avec son id en reçoit un nouveau
  const copy = apply([...one, one[4]], 'link', 6, undefined, { line: 7 });
  assert.match(copy[7], /"id": "ecran-d-accueil-2"/);
  assert.match(copy[6], /"links": \["ecran-d-accueil","ecran-d-accueil-2"\]/);
  assert.equal(apply(one, 'style', 6, '{"links":null}')[6], src[6]);
  assert.equal(nodeEdit(one, 'style', 6, '{"links":["a b"]}'), null);
});

test('relations : flèches dans les 4 layouts, branche repliée, cible absente', () => {
  const root = parse('# R\n## A\n### A1 <!-- {"links": ["b1", "perdu"]} -->\n## B\n### B1 <!-- {"id": "b1"} -->\n').root;
  for (const layout of LAYOUTS) {
    const { window, svg } = makeDom();
    const view = window.createMindmapRenderer(layout, '#mindmap');
    view.setData(root, {});
    const arrows = () => [...svg.querySelectorAll('.mm-relation')];
    assert.equal(arrows().length, 1, layout + ' : cible absente ignorée');
    assert.equal(arrows()[0].getAttribute('opacity'), '0.9');
    assert.ok(!/NaN|Infinity/.test(arrows()[0].innerHTML), layout);
    assert.ok(window.mindmapExport.svg('#mindmap').svg.includes('mm-relation'), 'exportées');
    if (layout !== 'fishbone') {
      view.expandToLevel(1);
      assert.equal(arrows()[0].getAttribute('opacity'), '0.45', layout + ' : vers les ancêtres visibles');
      view.expandToLevel(3);
      assert.equal(arrows().length, 1, layout + ' : pas de doublon après nouveau rendu');
    }
    view.destroy();
  }
});

test('menu : relier au clic, retirer, échéance et étiquettes', () => {
  const { window, svg } = makeDom();
  const map = window.createMindmapRenderer('map', '#mindmap');
  map.setData(parse('# R\n## A <!-- {"links": ["b"]} -->\n### Z\n## B <!-- {"id": "b"} -->\n## C #x\n').root, {});
  const calls = [];
  window.mindmapNavigation.attachActions('#mindmap', (...args) => calls.push(args));
  const doc = window.document;
  const node = (label) => [...svg.querySelectorAll('text')].find((t) => t.textContent === label);
  const open = (label) => node(label).dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  const item = (label) => [...doc.querySelectorAll('.mm-menu button')].find((b) => b.textContent === label);
  const field = (label) => doc.querySelector('.mm-menu input[aria-label="' + label + '"]');

  open('C');
  item('Relier à un autre nœud…').click();
  assert.ok(doc.querySelector('.mm-link-hint').textContent.includes('« C »'));
  clickOn(window, svg, 'A');
  assert.deepEqual(calls.pop(), ['link', 4, 1]);
  assert.ok(node('Z'), 'le clic sur la cible ne la replie pas');
  assert.equal(doc.querySelector('.mm-link-hint'), null);

  open('C');
  item('Relier à un autre nœud…').click();
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  clickOn(window, svg, 'A');
  assert.equal(calls.length, 0, 'Échap annule');
  clickOn(window, svg, 'A');

  open('A');
  item('Retirer la relation → B').click();
  assert.deepEqual(calls.pop(), ['style', 1, '{"links":null}']);
  open('B');
  item('Retirer la relation ← A').click();
  assert.deepEqual(calls.pop(), ['style', 1, '{"links":null}'], 'modifie la source');

  open('C');
  field('Échéance').value = '2027-01-15';
  item('Appliquer l’échéance').click();
  assert.deepEqual(calls.pop(), ['style', 4, '{"due":"2027-01-15"}']);
  open('C');
  assert.equal(field('Étiquettes').value, '#x');
  field('Étiquettes').value = 'x';
  item('Appliquer les étiquettes').click();
  assert.equal(calls.length, 0, 'format refusé, menu ouvert');
  field('Étiquettes').value = '#x, @marie';
  item('Appliquer les étiquettes').click();
  assert.deepEqual(calls.pop(), ['tags', 4, '#x @marie']);
  map.destroy();
});

test('page : filtre d\'étiquettes construit depuis le document', () => {
  const dom = new JSDOM(renderHtml(parse('# R\n## A #bug\n## B @marie\n')), {
    runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(window) {
      window.SVGElement.prototype.getBBox = () => ({ x: 0, y: 0, width: 400, height: 300 });
      window.HTMLCanvasElement.prototype.getContext = () => ({ measureText: (t) => ({ width: t.length * 7 }) });
      Object.defineProperty(window.SVGElement.prototype, 'width', { value: { baseVal: { value: 800 } } });
      Object.defineProperty(window.SVGElement.prototype, 'height', { value: { baseVal: { value: 600 } } });
    },
  });
  const doc = dom.window.document;
  const boxes = [...doc.querySelectorAll('#mm-filter-tags input')];
  assert.deepEqual(boxes.map((b) => b.value).sort(), ['#bug', '@marie']);
  boxes.find((b) => b.value === '#bug').click();
  let t = textsOf(doc.querySelector('#mindmap'));
  assert.ok(t.includes('A') && !t.includes('B'));
  doc.getElementById('mm-filter-clear').click();
  t = textsOf(doc.querySelector('#mindmap'));
  assert.ok(t.includes('A') && t.includes('B'));
  assert.equal(doc.querySelectorAll('#mm-filter-tags input:checked').length, 0);
  dom.window.close();
});

test('copie de branche : niveaux, séparation, identifiants, relation', () => {
  const run = (src, line, text, target, position) => {
    const lines = src.split('\n');
    const e = nodeEdit(lines, 'copyBranch', line, text, { line: target, position });
    if (!e) return null;
    lines.splice(e.start, e.end - e.start, ...e.insert);
    return lines.join('\n');
  };
  const src = '# R\n## Backlog\n## S1\n### US #bug <!-- {"cost": 3} -->\nnote\n- [x] T\n';
  assert.equal(run(src, 3, 'copy', 1, 'child'),
    '# R\n## Backlog\n### US #bug <!-- {"cost": 3} -->\nnote\n- [x] T\n## S1\n### US #bug <!-- {"cost": 3} -->\nnote\n- [x] T\n');
  assert.equal(run(src, 3, 'copy', 1, 'before').split('\n')[1], '## US #bug <!-- {"cost": 3} -->', 'niveau réajusté');
  assert.equal(run(src, 3, 'copy', 2, 'child').match(/US/g).length, 2, 'dans le même parent');

  // reliée : la copie pointe vers l'original, avant ou après lui
  const up = run(src, 3, 'link', 1, 'child').split('\n');
  assert.equal(up[2], '### US #bug <!-- {"cost": 3, "links": ["us"]} -->');
  assert.equal(up[6], '### US #bug <!-- {"cost": 3, "id": "us"} -->');
  assert.equal(up.length, 10);
  const down = run('---\nmindmap:\n  layout: map\n---\n# R\n## A\ntxt\n## B\nfin', 5, 'link', 7, 'after');
  assert.equal(down, '---\nmindmap:\n  layout: map\n---\n# R\n## A <!-- {"id": "a"} -->\ntxt\n## B\nfin\n## A <!-- {"links": ["a"]} -->\ntxt');

  // lignes vides de séparation conservées
  assert.equal(run('# R\n\n## A\n\n## B\n', 2, 'copy', 4, 'after'), '# R\n\n## A\n\n## B\n\n## A\n');
  assert.equal(run('# R\n\n## A\n\n## B\n', 4, 'copy', 2, 'before'), '# R\n\n## B\n\n## A\n\n## B\n');

  // identifiants : jamais en double, relations internes refaites
  const ids = run('# R\n## A <!-- {"id": "a"} -->\n### X <!-- {"links": ["y", "z"]} -->\n### Y <!-- {"id": "y"} -->\n## Z <!-- {"id": "z", "links": ["a"]} -->', 1, 'copy', 4, 'after').split('\n');
  assert.deepEqual(ids.slice(5), ['## A', '### X <!-- {"links": ["y-2","z"]} -->', '### Y <!-- {"id": "y-2"} -->']);
  assert.equal(ids[1], '## A <!-- {"id": "a"} -->', 'original intact');

  assert.equal(run(src, 0, 'copy', 1, 'child'), null, 'racine');
  assert.equal(run(src, 2, 'copy', 3, 'child'), null, 'dans sa propre branche');
  assert.equal(run(src, 3, 'copy', 0, 'after'), null, 'frère de la racine');
});

test('glisser avec Alt : copie, Alt+Maj : copie reliée', () => {
  const { window, svg } = makeDom();
  const map = window.createMindmapRenderer('map', '#mindmap');
  map.setData(parse('# R\n## A\n## B\n').root, {});
  const moves = [];
  window.mindmapNavigation.attachMoving('#mindmap', (...args) => moves.push(args));
  const doc = window.document;
  const textOf = (label) => [...svg.querySelectorAll('text')].find((n) => n.textContent === label);
  const mouse = (type, label, x, keys) => textOf(label).dispatchEvent(
    new window.MouseEvent(type, { bubbles: true, view: window, button: 0, clientX: x, clientY: x, ...keys }));
  const ghost = () => doc.querySelector('.mm-drag-ghost').textContent;
  const drag = (keys, drop = keys) => {
    mouse('mousedown', 'A', 300, keys);
    mouse('mousemove', 'B', 0, keys);
    const text = ghost();
    assert.equal(!!svg.querySelector('.mm-dragging'), !keys.altKey, 'original estompé seulement si déplacé');
    mouse('mouseup', 'B', 0, drop);
    assert.equal(svg.querySelector('.mm-dragging'), null);
    return text;
  };
  assert.equal(drag({}), 'A  →  enfant de « B »');
  assert.equal(drag({ altKey: true }), 'Copier : A  →  enfant de « B »');
  assert.equal(drag({ altKey: true, shiftKey: true }), 'Copier et relier : A  →  enfant de « B »');
  drag({ altKey: true }, {}); // Alt relâché avant le dépôt
  assert.deepEqual(moves.map((m) => m[3]), [null, 'copy', 'link', null]);

  // Alt pressé sans bouger la souris : l'étiquette suit, pas de barre de menus
  mouse('mousedown', 'A', 300, {});
  mouse('mousemove', 'B', 0, {});
  const alt = new window.KeyboardEvent('keydown', { key: 'Alt', altKey: true, bubbles: true, cancelable: true });
  doc.dispatchEvent(alt);
  assert.ok(alt.defaultPrevented && ghost().startsWith('Copier : '));
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(doc.querySelector('.mm-drag-ghost'), null);
  assert.equal(moves.length, 4, 'Échap annule');
  map.destroy();
});
