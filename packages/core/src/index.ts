import { Transformer } from 'markmap-lib';
import matter from 'gray-matter';
import { RENDERERS_JS } from './renderers';

/** Dispositions disponibles pour la vue */
export type MindmapLayout = 'tree' | 'map' | 'radial' | 'fishbone';

/** Sens de croissance de l'arbre, uniquement pour layout: tree */
export type MindmapDirection = 'right' | 'left' | 'up' | 'down';

/** Options de design lues dans le frontmatter YAML, bloc `mindmap:` */
export interface DesignOptions {
  /** Disposition : 'tree' (défaut), 'map', 'radial' ou 'fishbone' */
  layout?: MindmapLayout;
  /** Sens de croissance de l'arbre ('right' par défaut), valide seulement pour layout: tree */
  direction?: MindmapDirection;
  /** Palette de couleurs des branches, ex. ["#4c6ef5", "#37b24d"] */
  palette?: string[];
  /** Niveau à partir duquel la couleur du parent est héritée */
  colorFreezeLevel?: number;
  /** Profondeur dépliée à l'ouverture (1 = racine seule) */
  expandLevel?: number;
  /** Largeur max d'un nœud en px (0 = illimité) */
  maxWidth?: number;
  /** Durée des animations en ms */
  duration?: number;
}

export interface ParseResult {
  /** Arbre de nœuds au format markmap */
  root: unknown;
  /** Options JSON consommées par deriveOptions() côté navigateur */
  jsonOptions: Record<string, unknown>;
  /** Titre déduit (frontmatter `title` ou premier titre du document) */
  title: string;
  /** Disposition demandée dans le frontmatter ('tree' par défaut) */
  layout: MindmapLayout;
  /**
   * Décalage entre les lignes du fichier source et celles vues par le
   * parseur (= nombre de lignes du frontmatter). Les `payload.lines` des
   * nœuds sont relatives au contenu ; ajouter ce décalage donne la ligne
   * réelle dans le fichier.
   */
  lineOffset: number;
}

const transformer = new Transformer();

/**
 * Markdown standard s'arrête à ###### (h6). Au-delà, on convertit les
 * lignes #######... en items de liste imbriqués, que markmap transforme
 * en nœuds enfants du titre au-dessus. Conversion ligne à ligne : le
 * nombre de lignes est préservé, donc payload.lines reste exact et la
 * navigation/édition fonctionne à ces profondeurs.
 *
 * Dans une « zone profonde » (entre un titre 7+ et le titre 1-6 suivant),
 * les lignes de texte sont neutralisées : markmap ignore les paragraphes
 * sous les titres normaux, mais ici ils couperaient la liste synthétique
 * en deux (nœud vide, hiérarchie cassée). On les remplace par des lignes
 * vides pour garder le même comportement — seuls les # font des nœuds.
 */
function deepHeadingsToList(content: string): string {
  let inDeepZone = false;
  return content
    .split('\n')
    .map((line) => {
      const m = /^(#{7,})\s(.*)$/.exec(line);
      if (m) {
        inDeepZone = true;
        return '  '.repeat(m[1].length - 7) + '- ' + m[2].trim();
      }
      if (/^#{1,6}\s/.test(line)) {
        inDeepZone = false;
        return line;
      }
      return inDeepZone ? '' : line;
    })
    .join('\n');
}

/**
 * Le texte libre sous un titre ne crée pas de nœud, mais il est signalé :
 * chaque nœud dont la section contient du texte reçoit payload.notes
 * (le texte, affiché en infobulle derrière une icône dans la vue).
 */
function annotateNotes(node: any, lines: string[]): void {
  const spec = node?.payload?.lines;
  if (spec != null) {
    const start = Number(String(spec).split(',')[0]);
    // uniquement les nœuds adossés à un titre # (pas les items de liste,
    // dont les lignes suivantes sont leurs frères, pas leur contenu)
    if (/^#+\s/.test(lines[start] ?? '')) {
      // les items de liste et les blocs de code sont déjà des nœuds
      // (markmap) : ils ne font pas partie de la note
      const notes: string[] = [];
      let inFence = false;
      for (let i = start + 1; i < lines.length && !/^#+\s/.test(lines[i]); i++) {
        if (/^ {0,3}(`{3,}|~{3,})/.test(lines[i])) { inFence = !inFence; continue; }
        if (inFence || /^\s*(?:[-*+]|\d+[.)])\s/.test(lines[i])) continue;
        const t = lines[i].trim();
        if (t) notes.push(t);
      }
      if (notes.length) node.payload.notes = notes.join('\n');
    }
  }
  (node.children ?? []).forEach((c: any) => annotateNotes(c, lines));
}

/** Markdown (avec frontmatter optionnel) -> données de mindmap */
export function parse(source: string): ParseResult {
  const { data, content } = matter(source);
  const design: DesignOptions = (data && (data as any).mindmap) || {};

  const { root } = transformer.transform(deepHeadingsToList(content));
  annotateNotes(root, content.split('\n'));

  const jsonOptions: Record<string, unknown> = {};
  if (design.palette) jsonOptions.color = design.palette;
  if (design.colorFreezeLevel != null) jsonOptions.colorFreezeLevel = design.colorFreezeLevel;
  if (design.expandLevel != null) jsonOptions.initialExpandLevel = design.expandLevel;
  if (design.maxWidth != null) jsonOptions.maxWidth = design.maxWidth;
  if (design.duration != null) jsonOptions.duration = design.duration;
  jsonOptions.direction =
    design.direction === 'left' || design.direction === 'up' || design.direction === 'down'
      ? design.direction
      : 'right';

  const title =
    (data as any)?.title ??
    ((root as any)?.content ? String((root as any).content).replace(/<[^>]+>/g, '') : 'Mindmap');

  const layout: MindmapLayout =
    design.layout === 'map' || design.layout === 'radial' || design.layout === 'fishbone'
      ? design.layout
      : 'tree';

  const lineOffset = source.split('\n').length - content.split('\n').length;

  return { root, jsonOptions, title, layout, lineOffset };
}

/**
 * Renomme le texte d'une ligne de titre (`# ...`) ou d'item de liste
 * (`- ...`, `1. ...`), en préservant le marqueur, l'indentation et un
 * éventuel commentaire HTML de fin de ligne (futur bloc de style par nœud).
 * Retourne null si la ligne n'est pas renommable ou le texte vide.
 */
export function renameLine(lineText: string, newText: string): string | null {
  const m = /^(\s*(?:#+|[-*+]|\d+[.)])\s)(.*)$/.exec(lineText);
  if (!m) return null;
  const clean = newText.replace(/[\r\n]+/g, ' ').trim();
  if (!clean) return null;

  // préserve un éventuel commentaire HTML en fin de ligne
  const body = m[2].trimEnd();
  const ci = body.lastIndexOf('<!--');
  const comment = ci >= 0 && body.endsWith('-->') ? ' ' + body.slice(ci) : '';
  const withoutComment = comment ? body.slice(0, ci).trimEnd() : body;

  // un titre contenant un lien markdown [texte](url) ne renomme que le
  // texte visible du lien : l'URL et tout texte autour (emoji, préfixe...)
  // sont préservés tels quels
  const link = /\[([^\]]*)\]\(([^)]*)\)/.exec(withoutComment);
  if (link) {
    const safe = clean.replace(/[[\]]/g, ''); // ne casse pas la syntaxe [texte]
    const rewritten =
      withoutComment.slice(0, link.index) +
      '[' + safe + '](' + link[2] + ')' +
      withoutComment.slice(link.index + link[0].length);
    return m[1] + rewritten + comment;
  }

  return m[1] + clean + comment;
}

/** Édition de lignes : remplace lines[start, end) par insert */
export interface LineEdit {
  start: number;
  end: number;
  insert: string[];
}

export type NodeEditType = 'rename' | 'addChild' | 'addSibling' | 'delete';

const NEW_NODE_TEXT = 'Nouveau nœud';

/**
 * Calcule l'édition à appliquer au document pour une action sur le nœud
 * dont le titre est à `line` (0-based, lignes du fichier complet).
 * - rename : remplace le texte du titre (voir renameLine)
 * - addChild : insère un titre de niveau +1 en fin de section (dernier enfant)
 * - addSibling : insère un titre de même niveau après la section
 * - delete : supprime la section entière (titre, corps et sous-sections)
 * Retourne null si l'action est invalide à cet endroit (pas un titre,
 * enfant sous un h6, frère ou suppression de la racine...).
 */
export function nodeEdit(
  lines: string[],
  type: NodeEditType,
  line: number,
  text?: string
): LineEdit | null {
  if (line < 0 || line >= lines.length) return null;

  if (type === 'rename') {
    if (typeof text !== 'string') return null;
    const renamed = renameLine(lines[line], text);
    if (renamed == null || renamed === lines[line]) return null;
    return { start: line, end: line + 1, insert: [renamed] };
  }

  const depths = headingDepths(lines);
  const depth = depths[line];
  if (!depth) return null; // seuls les titres (hors blocs de code) sont éditables
  const end = sectionEnd(depths, line, depth);

  // les insertions se font avant les lignes vides qui ferment la section
  let ins = end;
  while (ins > line + 1 && lines[ins - 1].trim() === '') ins--;

  switch (type) {
    case 'addChild':
      // au-delà de ###### (h6), parse() convertit en listes imbriquées
      return { start: ins, end: ins, insert: ['#'.repeat(depth + 1) + ' ' + NEW_NODE_TEXT] };
    case 'addSibling':
      if (depth <= 1) return null; // un frère de la racine casserait la carte
      return { start: ins, end: ins, insert: ['#'.repeat(depth) + ' ' + NEW_NODE_TEXT] };
    case 'delete':
      if (depth <= 1) return null; // la racine ne se supprime pas depuis la vue
      return { start: line, end, insert: [] };
    default:
      return null;
  }
}

/**
 * Niveau de titre de chaque ligne (0 = pas un titre). Les lignes situées
 * dans un bloc de code délimité (``` ou ~~~) ne sont jamais des titres :
 * un commentaire shell `# ...` ne doit ni couper une section ni être
 * édité comme un nœud.
 */
function headingDepths(lines: string[]): number[] {
  let fence: string | null = null; // marqueur du bloc ouvert, ex. "```" ou "~~~~"
  return lines.map((raw) => {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(raw);
    if (f) {
      if (fence === null) fence = f[1];
      else if (f[1][0] === fence[0] && f[1].length >= fence.length && !raw.slice(f.index + f[0].length).trim()) fence = null;
      return 0;
    }
    if (fence !== null) return 0;
    const h = /^(#+)\s/.exec(raw);
    return h ? h[1].length : 0;
  });
}

/** Première ligne après la section commençant à `line` (titre de niveau depth) */
function sectionEnd(depths: number[], line: number, depth: number): number {
  let i = line + 1;
  while (i < depths.length && !(depths[i] && depths[i] <= depth)) i++;
  return i;
}

export interface RenderOptions {
  /** Active le rechargement live via SSE (utilisé par `mindmap serve`) */
  live?: boolean;
  /** Ajoute une meta CSP compatible webview VSCode */
  webview?: boolean;
  title?: string;
}

const CDN_D3 = 'https://cdn.jsdelivr.net/npm/d3@7/dist/d3.min.js';

/** Génère une page HTML autonome affichant la mindmap */
export function renderHtml(result: ParseResult, opts: RenderOptions = {}): string {
  const payload = JSON.stringify({
    root: result.root,
    jsonOptions: result.jsonOptions,
    layout: result.layout,
    lineOffset: result.lineOffset,
    live: !!opts.live,
  }).replace(/</g, '\\u003c'); // évite de fermer le <script> par accident

  const csp = opts.webview
    ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src https://cdn.jsdelivr.net 'unsafe-inline'; style-src 'unsafe-inline'; img-src https: data:;">`
    : '';

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${csp}
<title>${escapeHtml(opts.title ?? result.title)}</title>
<style>
  html, body { margin: 0; padding: 0; height: 100%; }
  body { color: #24292e; }
  @media (prefers-color-scheme: dark) { body { color: #d4d4d4; } }
  #mindmap { width: 100vw; height: 100vh; display: block; user-select: none; }
  /* nœud correspondant à la position du curseur dans l'éditeur */
  .mm-active > rect, .mm-active > circle { stroke: #ff9800; stroke-width: 3px; }
  /* menu contextuel d'actions sur un nœud */
  .mm-menu {
    position: fixed; z-index: 20; display: flex; flex-direction: column;
    background: #ffffff; color: #24292e; border: 1px solid #d0d7de;
    border-radius: 8px; box-shadow: 0 6px 18px rgba(0,0,0,0.25); overflow: hidden;
  }
  .mm-menu button {
    all: unset; font: 13px sans-serif; padding: 7px 14px; cursor: pointer;
  }
  .mm-menu button:hover { background: #eaeef2; }
  @media (prefers-color-scheme: dark) {
    .mm-menu { background: #2d2d2d; color: #d4d4d4; border-color: #454545; }
    .mm-menu button:hover { background: #094771; }
  }
</style>
</head>
<body>
<svg id="mindmap"></svg>
<script src="${CDN_D3}"></script>
<script>
${RENDERERS_JS}
</script>
<script>
  const DATA = ${payload};
  let renderer = null;
  let lineOffset = DATA.lineOffset || 0;

  // (Re)construit le renderer si la disposition change, puis pousse les données
  function apply(msg) {
    if (msg.lineOffset != null) lineOffset = msg.lineOffset;
    const layout = msg.layout || 'tree';
    if (!renderer || renderer.layout !== layout) {
      if (renderer) renderer.destroy();
      renderer = window.createMindmapRenderer(layout, '#mindmap');
    }
    renderer.setData(msg.root, msg.jsonOptions || {});
  }
  apply(DATA);

  // Dans VSCode : Ctrl/Cmd+clic sur un nœud -> curseur sur le titre
  const vscodeApi = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;
  if (vscodeApi) {
    window.mindmapNavigation.attach('#mindmap', (line) => {
      vscodeApi.postMessage({ type: 'reveal', line: line + lineOffset });
    });
    // window.open() est bloqué dans une webview VSCode : on relaie
    // l'ouverture d'un lien à l'extension (vscode.env.openExternal côté hôte)
    window.mindmapOpenLink = (href) => vscodeApi.postMessage({ type: 'openLink', href });
  }

  // Édition depuis la vue : réécrit le markdown (buffer VSCode via
  // postMessage, ou fichier via POST /edit en mode serve)
  if (vscodeApi || DATA.live) {
    const sendEdit = (msg) => {
      if (vscodeApi) vscodeApi.postMessage(msg);
      else fetch('/edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(msg),
      });
    };
    // double-clic -> renommage
    window.mindmapNavigation.attachEditing('#mindmap', (line, text) => {
      sendEdit({ type: 'rename', line: line + lineOffset, text });
    });
    // clic droit -> ajouter un enfant/frère, supprimer la branche
    window.mindmapNavigation.attachActions('#mindmap', (action, line) => {
      sendEdit({ type: action, line: line + lineOffset });
    });
  }

  // Mises a jour et surlignage pousses par l'extension VSCode
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (!m) return;
    if (m.type === 'setData') apply(m);
    else if (m.type === 'highlight') window.mindmapNavigation.highlight('#mindmap', m.line - lineOffset);
  });

  // Mises a jour poussees par "mindmap serve" (SSE)
  if (DATA.live) {
    const es = new EventSource('/events');
    es.onmessage = (ev) => apply(JSON.parse(ev.data));
  }
</script>
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
