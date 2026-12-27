import { buildTree, collectReferences, renderNoteHtml, MindmapNode } from './tree';

export type { MindmapNode };
import matter from 'gray-matter';
import { RENDERERS_JS } from './renderers';
import { computeMetrics, formatMetricsMarkdown } from './metrics';

export { computeMetrics, formatMetricsMarkdown };
export type { MindmapMetrics, MetricsRef, BranchMetrics } from './metrics';
import { D3_JS } from './d3.generated';
import { VIEW_STATE_JS } from './view-state';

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
  /** Arbre de nœuds (voir buildTree) */
  root: MindmapNode;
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
  views: SavedView[];
}

export interface SavedView {
  name: string;
  layout: MindmapLayout;
  direction: MindmapDirection;
  folded: string[];
  focus: string | null;
  keyword: string;
  checkbox: 'all' | 'done' | 'todo';
  priorities?: number[];
  /** Filtre d'échéance ; absent = toutes */
  due?: DueFilter;
  /** Étiquettes filtrées (#sujet, @personne) */
  tags?: string[];
}

export type DueFilter = 'overdue' | 'week' | 'any';

export function isSavedView(value: unknown): value is SavedView {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return typeof v.name === 'string' && v.name.trim().length > 0 &&
    (v.layout === 'tree' || v.layout === 'map' || v.layout === 'radial' || v.layout === 'fishbone') &&
    (v.direction === 'right' || v.direction === 'left' || v.direction === 'up' || v.direction === 'down') &&
    Array.isArray(v.folded) && v.folded.every((key: unknown) => typeof key === 'string') &&
    (v.focus === null || typeof v.focus === 'string') && typeof v.keyword === 'string' &&
    (v.checkbox === 'all' || v.checkbox === 'done' || v.checkbox === 'todo') &&
    (v.priorities === undefined || (Array.isArray(v.priorities) &&
      v.priorities.every((p: unknown) => Number.isInteger(p) && typeof p === 'number' && p >= 1 && p <= 5) &&
      new Set(v.priorities).size === v.priorities.length)) &&
    (v.due === undefined || v.due === 'overdue' || v.due === 'week' || v.due === 'any') &&
    (v.tags === undefined || (Array.isArray(v.tags) &&
      v.tags.every((t: unknown) => typeof t === 'string' && ONE_TAG.test(t))));
}

function readViews(value: unknown): SavedView[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error('Mindmark : le frontmatter mindmarkViews est invalide.');
  }
  const views = value.map((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('Mindmark : le frontmatter mindmarkViews est invalide.');
    }
    const v = item as Record<string, unknown>;
    if (v.root === undefined && isSavedView(item)) return item;
    const root = v.root;
    const segment = (part: unknown): part is string | [string, number] =>
      typeof part === 'string' || (Array.isArray(part) && part.length === 2 &&
        typeof part[0] === 'string' && Number.isSafeInteger(part[1]) && part[1] > 0);
    const path = (value: unknown): string => {
      const parts = typeof value === 'string' ? [value] : value;
      if (!segment(root) || !Array.isArray(parts) || !parts.every(segment)) {
        throw new Error('Mindmark : chemin de vue invalide.');
      }
      const expand = (part: string | [string, number]): [string, number] =>
        typeof part === 'string' ? [part, 0] : part;
      return JSON.stringify([expand(root), ...parts.map(expand)]);
    };
    const folded = v.folded === undefined ? [] : v.folded;
    if (!Array.isArray(folded)) throw new Error('Mindmark : pliage de vue invalide.');
    const result = {
      name: v.name,
      layout: v.layout === undefined ? 'tree' : v.layout,
      direction: v.direction === undefined ? 'right' : v.direction,
      folded: root === undefined ? folded : folded.map(path),
      focus: v.focus === undefined || v.focus === null ? null : root === undefined ? v.focus : path(v.focus),
      keyword: v.keyword === undefined ? '' : v.keyword,
      checkbox: v.checkbox === undefined ? 'all' : v.checkbox,
      ...(v.priorities === undefined ? {} : { priorities: v.priorities }),
      ...(v.due === undefined ? {} : { due: v.due }),
      ...(v.tags === undefined ? {} : { tags: v.tags }),
    };
    if (!isSavedView(result)) throw new Error('Mindmark : le frontmatter mindmarkViews est invalide.');
    return result;
  });
  if (new Set(views.map((view) => view.name)).size !== views.length) {
    throw new Error('Mindmark : les noms de vues doivent être uniques.');
  }
  return views;
}

type ViewSegment = [string, number];

function parseViewKey(key: string): ViewSegment[] | null {
  try {
    const value: unknown = JSON.parse(key);
    if (Array.isArray(value) && value.length && value.every((part) =>
      Array.isArray(part) && part.length === 2 && typeof part[0] === 'string' &&
      Number.isSafeInteger(part[1]) && part[1] >= 0)) return value;
  } catch {
    // Older views can contain non-JSON keys; preserve those verbatim.
  }
  return null;
}

function formatViews(views: SavedView[]): string[] {
  if (!views.length) return ['mindmarkViews: []'];
  const lines = ['mindmarkViews:'];
  for (const view of views) {
    lines.push('  - name: ' + JSON.stringify(view.name));
    if (view.layout !== 'tree') lines.push('    layout: ' + view.layout);
    if (view.direction !== 'right') lines.push('    direction: ' + view.direction);
    const keys = view.folded.concat(view.focus === null ? [] : [view.focus]);
    const paths = keys.map(parseViewKey);
    const root = paths[0]?.[0];
    const compact = !!root && paths.every((path) => path && path[0][0] === root[0] && path[0][1] === root[1]);
    const encodeSegment = ([label, count]: ViewSegment): string | [string, number] =>
      count === 0 ? label : [label, count];
    const formatPath = (path: ViewSegment[]): string => {
      const parts = path.slice(1).map(encodeSegment);
      return JSON.stringify(parts.length === 1 && typeof parts[0] === 'string' ? parts[0] : parts);
    };
    if (compact && root) lines.push('    root: ' + JSON.stringify(encodeSegment(root)));
    if (view.folded.length) {
      lines.push('    folded:');
      view.folded.forEach((key, index) => {
        const path = paths[index];
        lines.push('      - ' + (compact && path ? formatPath(path) : JSON.stringify(key)));
      });
    }
    if (view.focus !== null) {
      const path = paths[view.folded.length];
      lines.push('    focus: ' + (compact && path ? formatPath(path) : JSON.stringify(view.focus)));
    }
    if (view.keyword) lines.push('    keyword: ' + JSON.stringify(view.keyword));
    if (view.checkbox !== 'all') lines.push('    checkbox: ' + view.checkbox);
    if (view.priorities?.length) lines.push('    priorities: ' + JSON.stringify(view.priorities));
    if (view.due) lines.push('    due: ' + view.due);
    if (view.tags?.length) lines.push('    tags: ' + JSON.stringify(view.tags));
  }
  return lines;
}

function hasYamlComment(line: string): boolean {
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote === '"' && c === '\\') { i++; continue; }
    if (quote === "'" && c === "'" && line[i + 1] === "'") { i++; continue; }
    if (quote && c === quote) { quote = ''; continue; }
    if (!quote && (c === '"' || c === "'") &&
        (i === 0 || /[\s:[{,]/.test(line[i - 1]))) { quote = c; continue; }
    if (!quote && c === '#' && (i === 0 || /\s/.test(line[i - 1]))) return true;
  }
  return false;
}

/** Replaces only Mindmark's own frontmatter field, preserving other YAML. */
export function updateSavedViews(source: string, views: SavedView[]): string {
  readViews(views);
  const parsed = matter(source);
  readViews(parsed.data.mindmarkViews);
  const allowedKeys = new Set(['name', 'layout', 'direction', 'root', 'folded', 'focus', 'keyword', 'checkbox', 'priorities', 'due', 'tags']);
  if (Array.isArray(parsed.data.mindmarkViews) && parsed.data.mindmarkViews.some((view: Record<string, unknown>) =>
    Object.keys(view).some((key) => !allowedKeys.has(key)))) {
    throw new Error('Mindmark : propriétés inconnues dans mindmarkViews.');
  }
  if (/\r(?!\n)/.test(source) || (source.includes('\r\n') && /(?<!\r)\n/.test(source))) {
    throw new Error('Mindmark : fins de ligne mixtes non prises en charge pour les vues.');
  }
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
  const lines = source.slice(bom.length).split(/\r?\n/);
  const hasFrontmatter = lines[0] === '---';
  const end = hasFrontmatter ? lines.findIndex((line, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(line)) : -1;
  if (hasFrontmatter && end < 0) throw new Error('Mindmark : frontmatter non terminé.');
  const field = formatViews(views);
  function finish(updated: string[]): string {
    const text = bom + updated.join(eol);
    const result = matter(text);
    const normalized = readViews(result.data.mindmarkViews);
    const comparable = (v: SavedView) => [v.name, v.layout, v.direction, v.folded, v.focus, v.keyword, v.checkbox, v.priorities ?? [], v.due ?? null, v.tags ?? []];
    const { mindmarkViews: _oldViews, ...oldData } = parsed.data;
    const { mindmarkViews: _newViews, ...newData } = result.data;
    if (result.content !== parsed.content ||
        JSON.stringify(oldData) !== JSON.stringify(newData) ||
        JSON.stringify(normalized.map(comparable)) !== JSON.stringify(views.map(comparable))) {
      throw new Error('Mindmark : impossible de modifier ce frontmatter sans risque.');
    }
    return text;
  }
  if (!hasFrontmatter) return finish(['---', ...field, '---', ...lines]);
  const fields: number[] = [];
  for (let i = 1; i < end; i++) {
    if (/^mindmarkViews\s*:/.test(lines[i])) fields.push(i);
  }
  if (fields.length > 1 || (parsed.data.mindmarkViews !== undefined && fields.length !== 1)) {
    throw new Error('Mindmark : impossible de modifier le champ mindmarkViews existant.');
  }
  if (fields.length) {
    const start = fields[0];
    let stop = start + 1;
    if (/^mindmarkViews:\s*$/.test(lines[start])) {
      while (stop < end && (/^\s+$/.test(lines[stop]) || /^ +\S/.test(lines[stop]) || lines[stop] === '')) stop++;
      while (stop > start + 1 && /^\s*$/.test(lines[stop - 1])) stop--;
    } else if (!/^mindmarkViews:\s*\[.*\]\s*$/.test(lines[start])) {
      throw new Error('Mindmark : format du champ mindmarkViews non pris en charge.');
    }
    if (lines.slice(start, stop).some(hasYamlComment)) {
      throw new Error('Mindmark : les commentaires dans mindmarkViews ne peuvent pas être conservés.');
    }
    lines.splice(start, stop - start, ...field);
  } else {
    lines.splice(end, 0, ...field);
  }
  return finish(lines);
}

/**
 * Markdown standard s'arrête à ###### (h6). Au-delà, on convertit les
 * lignes #######... en items de liste imbriqués, dont buildTree fait des
 * nœuds enfants du titre au-dessus. Conversion ligne à ligne : le
 * nombre de lignes est préservé, donc payload.lines reste exact et la
 * navigation/édition fonctionne à ces profondeurs.
 *
 * Dans une « zone profonde » (entre un titre 7+ et le titre 1-6 suivant),
 * les lignes de texte sont neutralisées : un paragraphe n'est pas un nœud
 * sous un titre normal, mais ici il couperait la liste synthétique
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

/** Définition de référence markdown : `[2]: https://...` */
const REF_DEFINITION = /^ {0,3}\[[^\]]+\]:\s*\S/;

/**
 * Le texte libre sous un titre ne crée pas de nœud, mais il est signalé :
 * chaque nœud dont la section contient du texte reçoit payload.notes (le
 * texte brut) et payload.notesHtml (le même, mis en forme : images,
 * listes, liens), affichés au survol et au clic de l'icône 📝 de la vue.
 * Les définitions de référence ([2]: url) ne sont pas du contenu : elles
 * servent seulement à résoudre les ![][2] des notes (`env`).
 */
function annotateNotes(node: any, lines: string[], env: Record<string, unknown>): void {
  const spec = node?.payload?.lines;
  if (spec != null) {
    const start = Number(String(spec).split(',')[0]);
    // uniquement les nœuds adossés à un titre # (pas les items de liste,
    // dont les lignes suivantes sont leurs frères, pas leur contenu)
    if (/^#+\s/.test(lines[start] ?? '')) {
      // les items de liste et les blocs de code sont déjà des nœuds
      // (buildTree) : ils ne font pas partie de la note
      const notes: string[] = []; // texte brut, lignes non vides
      const source: string[] = []; // markdown de la note, lignes vides comprises
      let inFence = false;
      for (let i = start + 1; i < lines.length && !/^#+\s/.test(lines[i]); i++) {
        if (/^ {0,3}(`{3,}|~{3,})/.test(lines[i])) { inFence = !inFence; continue; }
        if (inFence || /^\s*(?:[-*+]|\d+[.)])\s/.test(lines[i]) || REF_DEFINITION.test(lines[i])) continue;
        source.push(lines[i]);
        const t = lines[i].trim();
        if (t) notes.push(t);
      }
      if (notes.length) {
        node.payload.notes = notes.join('\n');
        node.payload.notesHtml = renderNoteHtml(source.join('\n'), env);
      }
    }
  }
  (node.children ?? []).forEach((c: any) => annotateNotes(c, lines, env));
}

/** Attributs de style par nœud : commentaire `<!-- {...} -->` en fin de titre */
export interface NodeStyle {
  /** Couleur de la boîte (héritée par toute la branche), ex. "#f03e3e" */
  color?: string;
  /** Branche repliée à l'ouverture */
  fold?: boolean;
  /** Progression manuelle d'une tâche, comprise entre 1 et 99. */
  progress?: number;
  /** Coût numérique sans devise et mode de calcul. */
  cost?: number;
  costCumulative?: boolean;
  priority?: number;
  /** Échéance, AAAA-MM-JJ */
  due?: string;
  /** Identifiant du nœud, cible de relations */
  id?: string;
  /** Relations : identifiants des nœuds vers lesquels tracer une flèche */
  links?: string[];
}

const NODE_ID = /^[\p{L}\p{N}_-]{1,64}$/u;

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * Étiquettes : #sujet ou @personne, précédées d'un espace et commençant par
 * une lettre (« #12 », « C# », « a@b.fr » et « @types/node » n'en sont pas).
 */
const TAG = '[#@]\\p{L}[\\p{L}\\p{N}_-]*(?:\\.[\\p{L}\\p{N}_-]+)*';
const ONE_TAG = new RegExp('^' + TAG + '$', 'u');
const ANY_TAG = new RegExp('(?<=^|\\s)' + TAG + '(?=$|[\\s,.;:!?)])', 'gu');
const LAST_TAG = new RegExp('(?<=^|\\s)' + TAG + '$', 'u');

/** Sépare les étiquettes qui terminent un titre ; il reste toujours un texte */
function splitTailTags(text: string): { base: string; tail: string[] } {
  let base = text.trimEnd();
  const tail: string[] = [];
  for (let m = LAST_TAG.exec(base); m; m = LAST_TAG.exec(base)) {
    const rest = base.slice(0, m.index).trimEnd();
    if (!rest.replace(/^\s*\[[ xX]\]/, '').trim()) break;
    tail.unshift(m[0]);
    base = rest;
  }
  return { base, tail };
}

function annotateTags(node: MindmapNode): void {
  if (node.payload && node.payload.tag !== 'pre') {
    const text = node.content.replace(/<(code|a)\b[^>]*>[^]*?<\/\1>/g, ' ').replace(/<[^>]*>/g, ' ');
    const tags = [...new Set(text.match(ANY_TAG) ?? [])];
    if (tags.length) {
      node.payload.tags = tags;
      const { tail } = splitTailTags(node.content);
      if (tail.length) node.payload.tailTags = tail;
    }
  }
  node.children.forEach(annotateTags);
}

/**
 * Remplace les étiquettes qui terminent une ligne de titre ou d'item de
 * liste (`text` : étiquettes séparées par des espaces, vide pour les
 * retirer). Le commentaire de fin de ligne est préservé.
 */
export function setLineTags(lineText: string, text: string): string | null {
  const m = /^(\s*(?:#+|[-*+]|\d+[.)])\s)(.*)$/.exec(lineText);
  if (!m) return null;
  const tags = [...new Set(text.split(/[\s,]+/).filter(Boolean))];
  if (!tags.every((tag) => ONE_TAG.test(tag))) return null;
  const body = m[2].trimEnd();
  const ci = body.endsWith('-->') ? body.lastIndexOf('<!--') : -1;
  const comment = ci >= 0 ? ' ' + body.slice(ci) : '';
  const { base } = splitTailTags(ci >= 0 ? body.slice(0, ci) : body);
  return m[1] + [base, ...tags].join(' ') + comment;
}

/** Commentaire de style en fin de ligne ou de contenu : groupe 1 = JSON */
const STYLE_COMMENT = /<!--\s*(\{[^]*?\})\s*-->\s*$/;
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|[a-z]{3,30}|(?:rgb|hsl)a?\([\d\s.,%]{1,40}\))$/i;

/** JSON du commentaire -> attributs reconnus et valides (le reste est ignoré) */
function readStyle(json: string): NodeStyle | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const style: NodeStyle = {};
  if (typeof r.color === 'string' && SAFE_COLOR.test(r.color.trim())) style.color = r.color.trim();
  if (r.fold === true) style.fold = true;
  if (typeof r.progress === 'number' && Number.isInteger(r.progress) && r.progress > 0 && r.progress < 100) {
    style.progress = r.progress;
  }
  if (typeof r.cost === 'number' && Number.isFinite(r.cost) && r.cost >= 0) style.cost = r.cost;
  if (typeof r.costCumulative === 'boolean') style.costCumulative = r.costCumulative;
  if (typeof r.priority === 'number' && Number.isInteger(r.priority) && r.priority >= 1 && r.priority <= 5) {
    style.priority = r.priority;
  }
  if (typeof r.due === 'string' && isIsoDate(r.due)) style.due = r.due;
  if (typeof r.id === 'string' && NODE_ID.test(r.id)) style.id = r.id;
  if (Array.isArray(r.links) && r.links.length &&
      r.links.every((id: unknown) => typeof id === 'string' && NODE_ID.test(id))) {
    style.links = [...new Set(r.links as string[])];
  }
  return style;
}

/**
 * Lit les attributs de style en fin de contenu de chaque nœud
 * (`## Titre <!-- {"color": "#f03e3e", "fold": true} -->`), les range
 * dans payload.style et retire le commentaire du contenu affiché.
 */
function annotateStyles(node: any): void {
  if (node && typeof node.content === 'string') {
    const m = STYLE_COMMENT.exec(node.content);
    if (m) {
      const style = readStyle(m[1]);
      if (style) {
        node.content = node.content.slice(0, m.index).trimEnd();
        if (Object.keys(style).length) node.payload = { ...node.payload, style };
      }
    }
  }
  (node?.children ?? []).forEach(annotateStyles);
}

function annotateProgress(node: MindmapNode): { value: number; count: number } | null {
  const children = node.children.map(annotateProgress)
    .filter((child): child is { value: number; count: number } => child !== null);
  const task = node.payload?.tag === 'li' && /^\s*\[([ xX])\](?:\s|$)/.exec(
    node.content.replace(/<[^>]*>/g, ''),
  );
  if (children.length > 0) {
    const value = children.reduce((sum, child) => sum + child.value, 0) / children.length;
    const count = children.reduce((sum, child) => sum + child.count, 0);
    if (node.payload) node.payload.progress = {
      value: Math.round(value), count, calculated: true, task: !!task,
    };
    return { value, count };
  }
  if (!task || !node.payload) return null;
  const manual = node.payload.style?.progress;
  const value = typeof manual === 'number' ? manual : task[1].toLowerCase() === 'x' ? 100 : 0;
  node.payload.progress = { value, count: 1, calculated: false, task: true };
  return { value, count: 1 };
}

function annotateCost(node: MindmapNode): number | null {
  const children = node.children.map(annotateCost);
  const style = node.payload?.style;
  if (style?.costCumulative === true ||
      (style?.costCumulative !== false && typeof style?.cost !== 'number')) {
    const defined = children.filter((value): value is number => value !== null);
    const parts = defined.map((value) => {
      const [digits, exponent = '0'] = String(value).split('e');
      const [whole, fraction = ''] = digits.split('.');
      return { coefficient: BigInt(whole + fraction), exponent: Number(exponent) - fraction.length };
    });
    const minExponent = parts.length ? Math.min(...parts.map((part) => part.exponent)) : 0;
    const total = parts.length ? Number(parts.reduce((sum, part) =>
      sum + part.coefficient * 10n ** BigInt(part.exponent - minExponent), 0n) + 'e' + minExponent) : null;
    if (total !== null && !Number.isFinite(total)) throw new Error('Mindmark : coût cumulé trop élevé.');
    if (node.payload) node.payload.cost = { value: total, cumulative: true };
    return total;
  }
  if (typeof style?.cost === 'number') {
    if (node.payload) node.payload.cost = { value: style.cost, cumulative: false };
    return style.cost;
  }
  return null;
}

/**
 * Modifie les attributs de style d'une ligne de titre ou d'item de liste.
 * `patch` est fusionné avec les attributs existants ; une valeur null ou
 * false retire l'attribut, sauf pour costCumulative où il désactive le cumul.
 * Sans attribut restant, le commentaire disparaît.
 * Retourne null si la ligne n'est pas un nœud ou le patch invalide.
 */
export function setLineStyle(lineText: string, patch: Record<string, unknown>): string | null {
  if (!/^\s*(?:#+|[-*+]|\d+[.)])\s/.test(lineText)) return null;
  const m = STYLE_COMMENT.exec(lineText);
  let existing: Record<string, unknown> = {};
  if (m) {
    try {
      const parsed: unknown = JSON.parse(m[1]);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      existing = parsed as Record<string, unknown>;
    } catch { return null; }
  }
  // un commentaire de fin qui n'est pas un style est laissé intact
  const base = (m ? lineText.slice(0, m.index) : lineText).trimEnd();
  const merged: Record<string, unknown> = { ...existing };
  for (const [k, v] of Object.entries(patch)) {
    if (!['color', 'fold', 'progress', 'cost', 'costCumulative', 'priority', 'due', 'id', 'links'].includes(k)) return null;
    if (v === null || (v === false && k !== 'costCumulative')) delete merged[k];
    else merged[k] = v;
  }
  const style = readStyle(JSON.stringify(patch));
  if (!style || Object.entries(patch).some(([key, value]) =>
    value !== null && value !== false && !(key in style))) return null;
  const entries = Object.entries(merged);
  if (!entries.length) return base;
  const json = '{' + entries.map(([k, v]) => JSON.stringify(k) + ': ' + JSON.stringify(v)).join(', ') + '}';
  return base + ' <!-- ' + json + ' -->';
}

/** Markdown (avec frontmatter optionnel) -> données de mindmap */
export function parse(source: string): ParseResult {
  const { data, content } = matter(source);
  const design: DesignOptions = (data && (data as any).mindmap) || {};

  const root = buildTree(deepHeadingsToList(content));
  annotateNotes(root, content.split('\n'), collectReferences(content));
  annotateStyles(root);
  annotateTags(root);
  annotateProgress(root);
  annotateCost(root);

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

  const views = readViews(data.mindmarkViews);
  return { root, jsonOptions, title, layout, lineOffset, views };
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

export type NodeEditType = 'rename' | 'addChild' | 'addSibling' | 'delete' | 'move' | 'style' | 'progress' | 'tags' | 'link' | 'copyBranch';

/** Où déposer un nœud déplacé, relativement au nœud cible */
export type MovePosition = 'child' | 'before' | 'after';

export interface MoveTarget {
  /** Ligne (0-based, fichier complet) du titre du nœud cible */
  line: number;
  /** child : dernier enfant de la cible ; before/after : frère de la cible */
  position?: MovePosition;
}

const NEW_NODE_TEXT = 'Nouveau nœud';
const PROGRESS_STEPS = [0, 10, 25, 35, 50, 65, 75, 90, 100];

function progressEdit(lines: string[], line: number, text: string | undefined): LineEdit | null {
  if (typeof text !== 'string') return null;
  let request: unknown;
  try { request = JSON.parse(text); } catch { return null; }
  if (!request || typeof request !== 'object' || Array.isArray(request)) return null;
  const { value, cascade } = request as Record<string, unknown>;
  if (typeof value !== 'number' || !PROGRESS_STEPS.includes(value) || typeof cascade !== 'boolean') return null;
  if (cascade && value !== 0 && value !== 100) return null;
  const result = parse(lines.join('\n'));
  let target: MindmapNode | undefined;
  function find(node: MindmapNode): void {
    if (node.payload?.lines && Number(node.payload.lines.split(',')[0]) + result.lineOffset === line) target = node;
    node.children.forEach(find);
  }
  find(result.root);
  if (!target || !target.payload?.progress) return null;
  if (cascade !== target.payload.progress.calculated || (!cascade && !target.payload.progress.task)) return null;
  const taskLines: number[] = [];
  function collect(node: MindmapNode): void {
    if (node.payload?.progress?.task && node.payload.lines) {
      taskLines.push(Number(node.payload.lines.split(',')[0]) + result.lineOffset);
    }
    if (cascade) node.children.forEach(collect);
  }
  collect(target);
  if (!taskLines.length) return null;
  const replacements = new Map<number, string>();
  for (const taskLine of taskLines) {
    const original = lines[taskLine];
    if (!/^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\](?=\s|$)/.test(original)) return null;
    const m = STYLE_COMMENT.exec(original);
    let style: Record<string, unknown> = {};
    if (m) {
      try {
        const parsed: unknown = JSON.parse(m[1]);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
        style = parsed as Record<string, unknown>;
      } catch { return null; }
    }
    if (value > 0 && value < 100) style.progress = value;
    else delete style.progress;
    const base = (m ? original.slice(0, m.index) : original).trimEnd()
      .replace(/^(\s*(?:[-*+]|\d+[.)])\s+)\[[ xX]\]/, '$1[' + (value === 100 ? 'x' : ' ') + ']');
    replacements.set(taskLine, base + (Object.keys(style).length ? ' <!-- ' + JSON.stringify(style) + ' -->' : ''));
  }
  const start = Math.min(...taskLines), end = Math.max(...taskLines) + 1;
  const insert = lines.slice(start, end).map((text, offset) => replacements.get(start + offset) ?? text);
  if (insert.every((text, offset) => text === lines[start + offset])) return null;
  return { start, end, insert };
}

/** Identifiant lisible tiré du titre, absent de `used` */
function makeId(content: string, used: Set<string>): string {
  const slug = splitTailTags(content.replace(/<[^>]*>/g, '').replace(/&[^;\s]+;/g, ' ')).base
    .replace(/^\s*\[[ xX]\]/, '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40).replace(/^-+|-+$/g, '') || 'noeud';
  let id = slug;
  for (let n = 2; used.has(id); n++) id = slug + '-' + n;
  return id;
}

/** Relation source -> cible : `links` sur la source, `id` sur la cible si besoin */
function linkEdit(lines: string[], line: number, target: number): LineEdit | null {
  if (line === target) return null;
  const result = parse(lines.join('\n'));
  const used = new Set<string>();
  const owners = new Map<string, number>(); // premier nœud portant l'id
  const nodes = new Map<number, MindmapNode>();
  (function walk(node: MindmapNode): void {
    if (node.payload?.lines) {
      const at = Number(node.payload.lines.split(',')[0]) + result.lineOffset;
      nodes.set(at, node);
      const style = node.payload.style as NodeStyle | undefined;
      if (style?.id) {
        used.add(style.id);
        if (!owners.has(style.id)) owners.set(style.id, at);
      }
      style?.links?.forEach((id) => used.add(id)); // ne ranime pas une relation orpheline
    }
    node.children.forEach(walk);
  })(result.root);
  const from = nodes.get(line), to = nodes.get(target);
  if (!from || !to) return null;
  let id = (to.payload?.style as NodeStyle | undefined)?.id;
  let targetText: string | null = lines[target];
  if (!id || owners.get(id) !== target) { // sans id, ou branche copiée avec son id
    id = makeId(to.content, used);
    targetText = setLineStyle(lines[target], { id });
  }
  const links = (from.payload?.style as NodeStyle | undefined)?.links ?? [];
  if (links.includes(id)) return null;
  const sourceText = setLineStyle(lines[line], { links: [...links, id] });
  if (sourceText == null || targetText == null) return null;
  const start = Math.min(line, target), end = Math.max(line, target) + 1;
  const insert = lines.slice(start, end);
  insert[line - start] = sourceText;
  insert[target - start] = targetText;
  return { start, end, insert };
}

/**
 * Calcule l'édition à appliquer au document pour une action sur le nœud
 * dont le titre est à `line` (0-based, lignes du fichier complet).
 * - rename : remplace le texte du titre (voir renameLine)
 * - addChild : insère un titre de niveau +1 en fin de section (dernier enfant)
 * - addSibling : insère un titre de même niveau après la section
 * - delete : supprime la section entière (titre, corps et sous-sections)
 * - move : déplace la section entière vers `move` (voir moveSection)
 * - style : `text` = patch JSON des attributs de style (voir setLineStyle)
 * - tags : `text` = étiquettes de fin de titre (voir setLineTags)
 * - copyBranch : copie la section entière vers `move` (voir copySection) ;
 *   `text` = 'link' relie en plus la copie à l'original
 * - link : trace une relation vers le nœud à la ligne `move.line`
 * Retourne null si l'action est invalide à cet endroit (pas un titre,
 * frère ou suppression de la racine...).
 */
export function nodeEdit(
  lines: string[],
  type: NodeEditType,
  line: number,
  text?: string,
  move?: MoveTarget
): LineEdit | null {
  if (line < 0 || line >= lines.length) return null;

  if (type === 'progress') return progressEdit(lines, line, text);

  if (type === 'link') {
    return move && typeof move.line === 'number' ? linkEdit(lines, line, move.line) : null;
  }

  if (type === 'copyBranch') {
    if (!move || typeof move.line !== 'number' || !move.position) return null;
    return copySection(lines, line, move.line, move.position, text === 'link');
  }

  if (type === 'tags') {
    if (typeof text !== 'string') return null;
    if (headingDepths(lines)[line] === 0 && /^#+\s/.test(lines[line])) return null;
    const tagged = setLineTags(lines[line], text);
    if (tagged == null || tagged === lines[line]) return null;
    return { start: line, end: line + 1, insert: [tagged] };
  }

  if (type === 'move') {
    if (!move || typeof move.line !== 'number' || !move.position) return null;
    return moveSection(lines, line, move.line, move.position);
  }

  if (type === 'style') {
    if (typeof text !== 'string') return null;
    let patch: unknown;
    try {
      patch = JSON.parse(text);
    } catch {
      return null;
    }
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return null;
    // les lignes dans un bloc de code ne sont pas des nœuds
    if (headingDepths(lines)[line] === 0 && /^#+\s/.test(lines[line])) return null;
    const styled = setLineStyle(lines[line], patch as Record<string, unknown>);
    if (styled == null || styled === lines[line]) return null;
    return { start: line, end: line + 1, insert: [styled] };
  }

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
  const ins = insertionPoint(lines, line, end);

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

/** Point d'insertion en fin de section : avant les lignes vides qui la ferment */
function insertionPoint(lines: string[], line: number, end: number): number {
  let ins = end;
  while (ins > line + 1 && lines[ins - 1].trim() === '') ins--;
  return ins;
}

/**
 * Place d'une section déposée sur `target` : ligne d'insertion et niveau de
 * titre. null si le dépôt est invalide (section racine ou absente, frère de
 * la racine, dépôt dans sa propre branche).
 */
function dropPlace(
  lines: string[],
  depths: number[],
  line: number,
  target: number,
  position: MovePosition
): { ins: number; delta: number; srcEnd: number; blockEnd: number } | null {
  if (target < 0 || target >= lines.length) return null;
  if (position !== 'child' && position !== 'before' && position !== 'after') return null;
  const ds = depths[line];
  const dt = depths[target];
  if (!ds || !dt || ds <= 1) return null; // ni déplacement ni copie de la racine
  if (position !== 'child' && dt <= 1) return null; // pas de frère pour la racine

  const srcEnd = sectionEnd(depths, line, ds);
  if (target >= line && target < srcEnd) return null; // dans sa propre branche

  return {
    ins: position === 'before' ? target : insertionPoint(lines, target, sectionEnd(depths, target, dt)),
    delta: (position === 'child' ? dt + 1 : dt) - ds,
    srcEnd,
    blockEnd: insertionPoint(lines, line, srcEnd), // sans les lignes vides finales
  };
}

/** Lignes [start, end) avec les niveaux de titre décalés de `delta` */
function shiftHeadings(lines: string[], depths: number[], start: number, end: number, delta: number): string[] {
  return lines.slice(start, end).map((l, i) => {
    const d = depths[start + i];
    return d ? '#'.repeat(d + delta) + l.slice(d) : l;
  });
}

/**
 * Copie la section (titre, corps, sous-sections) dont le titre est à `line`
 * vers la cible, comme moveSection mais sans toucher à l'original. Un
 * identifiant désigne un seul nœud : ceux de la branche ne sont pas copiés,
 * sauf s'ils servent à une relation interne, alors refaite entre les copies.
 * `link` : trace en plus une relation de la copie vers l'original.
 */
export function copySection(
  lines: string[],
  line: number,
  target: number,
  position: MovePosition,
  link = false
): LineEdit | null {
  const depths = headingDepths(lines);
  const place = dropPlace(lines, depths, line, target, position);
  if (!place) return null;
  const { ins, delta, srcEnd, blockEnd } = place;
  const block = shiftHeadings(lines, depths, line, blockEnd, delta);

  const result = parse(lines.join('\n'));
  const used = new Set<string>();
  const copied: { at: number; node: MindmapNode; style: NodeStyle }[] = [];
  (function walk(node: MindmapNode): void {
    const style = node.payload?.style as NodeStyle | undefined;
    if (style?.id) used.add(style.id);
    style?.links?.forEach((id) => used.add(id));
    if (style && node.payload?.lines) {
      const at = Number(node.payload.lines.split(',')[0]) + result.lineOffset - line;
      if (at >= 0 && at < block.length) copied.push({ at, node, style });
    }
    node.children.forEach(walk);
  })(result.root);
  const internal = new Set(copied.flatMap(({ style }) => style.links ?? []));
  const renamed = new Map<string, string>();
  for (const { at, node, style } of copied) {
    if (!style.id) continue;
    let id: string | null = null;
    if (internal.has(style.id) && !renamed.has(style.id)) {
      id = makeId(node.content, used);
      used.add(id);
      renamed.set(style.id, id);
    }
    block[at] = setLineStyle(block[at], { id }) ?? block[at];
  }
  for (const { at, style } of copied) {
    if (!style.links?.some((id) => renamed.has(id))) continue;
    block[at] = setLineStyle(block[at], { links: style.links.map((id) => renamed.get(id) ?? id) }) ?? block[at];
  }

  // ligne vide de séparation si l'original en a une (en fin de fichier, la
  // dernière ligne vide n'est que le saut de ligne final)
  const spaced = srcEnd < lines.length ? blockEnd < srcEnd : lines[line - 1]?.trim() === '';
  const lead = spaced && position !== 'before' ? [''] : [];
  const insert = [...lead, ...block, ...(spaced && position === 'before' ? [''] : [])];
  const plain: LineEdit = { start: ins, end: ins, insert };
  if (!link) return plain;

  const after = [...lines.slice(0, ins), ...insert, ...lines.slice(ins)];
  const relation = linkEdit(after, ins + lead.length, ins <= line ? line + insert.length : line);
  if (!relation) return plain;
  after.splice(relation.start, relation.end - relation.start, ...relation.insert);
  // une seule édition, de l'original à la copie
  const start = Math.min(ins, line), end = Math.max(ins, line + 1);
  return { start, end, insert: after.slice(start, end + insert.length) };
}

/**
 * Déplace la section (titre, corps, sous-sections) dont le titre est à
 * `line` : dernier enfant de la cible (`child`), ou frère juste avant /
 * juste après elle (`before` / `after`). Les niveaux de titre de toute la
 * branche sont décalés pour suivre la nouvelle profondeur.
 *
 * Le résultat est une seule LineEdit couvrant la zone entre l'ancienne et
 * la nouvelle position. Retourne null si le déplacement est invalide
 * (racine déplacée, frère de la racine, dépôt dans sa propre branche) ou
 * sans effet.
 */
export function moveSection(
  lines: string[],
  line: number,
  target: number,
  position: MovePosition
): LineEdit | null {
  const depths = headingDepths(lines);
  const place = dropPlace(lines, depths, line, target, position);
  if (!place) return null;
  const { ins, delta, srcEnd, blockEnd } = place;
  const block = shiftHeadings(lines, depths, line, blockEnd, delta);
  // ligne vide de séparation conservée si la branche en avait une
  if (blockEnd < srcEnd) block.push('');

  // `ins` est forcément hors de la branche (avant `line` ou après srcEnd,
  // une cible en dehors ne peut pas s'insérer au milieu de la branche)
  let start: number;
  let end: number;
  let insert: string[];
  if (ins <= line) {
    start = ins;
    end = srcEnd;
    insert = [...block, ...lines.slice(ins, line)];
  } else {
    start = line;
    end = ins;
    insert = [...lines.slice(srcEnd, ins), ...block];
  }
  const unchanged =
    insert.length === end - start && insert.every((l, i) => l === lines[start + i]);
  return unchanged ? null : { start, end, insert };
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
  /**
   * Base des URL relatives (images des notes) : dossier du fichier
   * markdown, ex. URI webview du dossier. Doit finir par « / ».
   */
  baseHref?: string;
  /** Sources d'images autorisées en plus (CSP webview), ex. webview.cspSource */
  imgSources?: string;
  title?: string;
}

/**
 * Génère une page HTML autonome affichant la mindmap. d3 y est embarqué
 * (aucun CDN) : la page fonctionne hors ligne.
 */
export function renderHtml(result: ParseResult, opts: RenderOptions = {}): string {
  const payload = JSON.stringify({
    root: result.root,
    jsonOptions: result.jsonOptions,
    layout: result.layout,
    lineOffset: result.lineOffset,
    views: result.views,
    title: opts.title ?? result.title,
    live: !!opts.live,
  }).replace(/</g, '\\u003c'); // évite de fermer le <script> par accident

  const csp = opts.webview
    ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src https: data:${opts.imgSources ? ' ' + escapeHtml(opts.imgSources) : ''};">`
    : '';
  const base = opts.baseHref ? `<base href="${escapeHtml(opts.baseHref).replace(/"/g, '&quot;')}">` : '';

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${csp}
${base}
<title>${escapeHtml(opts.title ?? result.title)}</title>
<style>
  html, body { margin: 0; padding: 0; height: 100%; }
  body { color: #24292e; }
  @media (prefers-color-scheme: dark) { body { color: #d4d4d4; } }
  #mindmap { width: 100vw; height: 100vh; display: block; user-select: none; }
  /* nœud correspondant à la position du curseur dans l'éditeur */
  .mm-active > rect:not(.mm-metadata-panel), .mm-active > circle { stroke: #ff9800; stroke-width: 3px; }
  /* nœud sélectionné (clic, flèches du clavier) */
  .mm-selected > rect:not(.mm-metadata-panel) { stroke: #1971c2; stroke-width: 3px; }
  .mm-selected.mm-active > rect:not(.mm-metadata-panel) { stroke: #ff9800; outline: 2px solid #1971c2; }
  /* recherche : résultats, résultat courant, autres nœuds estompés */
  .mm-match > rect { stroke: #f59f00; stroke-width: 3px; }
  .mm-match-current > rect { stroke: #e8590c; stroke-width: 4px; }
  .mm-dim, .mm-priority-dim { opacity: 0.3; }
  .mm-link-hint {
    position: fixed; top: 10px; left: 50%; transform: translateX(-50%); z-index: 17;
    padding: 6px 12px; border-radius: 8px; background: #c2410c; color: #fff;
    box-shadow: 0 4px 14px rgba(0,0,0,0.2); font: 12px sans-serif;
  }
  .mm-linking { cursor: crosshair; }
  .mm-search {
    position: fixed; top: 10px; left: 50%; transform: translateX(-50%); z-index: 16;
    display: flex; align-items: center; gap: 4px; padding: 4px 6px; border-radius: 8px;
    background: #ffffff; color: #24292e; border: 1px solid #d0d7de;
    box-shadow: 0 4px 14px rgba(0,0,0,0.2); font: 12px sans-serif;
  }
  .mm-search input {
    width: 220px; font: 13px sans-serif; padding: 4px 6px; border-radius: 5px;
    border: 1px solid #d0d7de; background: inherit; color: inherit; outline: none;
  }
  .mm-search input:focus { border-color: #1971c2; }
  .mm-search-count { min-width: 70px; text-align: center; opacity: 0.75; }
  .mm-search button {
    all: unset; cursor: pointer; width: 22px; height: 22px; text-align: center;
    line-height: 22px; border-radius: 4px; font-size: 14px;
  }
  .mm-search button:hover { background: #eaeef2; }
  /* aide des raccourcis clavier */
  .mm-help {
    position: fixed; right: 10px; bottom: 10px; z-index: 16; padding: 10px 14px;
    background: #ffffff; color: #24292e; border: 1px solid #d0d7de; border-radius: 8px;
    box-shadow: 0 6px 18px rgba(0,0,0,0.25); font: 12px/1.9 sans-serif; cursor: default;
  }
  .mm-help-title { font-weight: 600; margin-bottom: 2px; }
  .mm-help kbd {
    display: inline-block; min-width: 86px; margin-right: 8px; font: 11px monospace;
    padding: 0 4px; border-radius: 4px; background: #eaeef2;
  }
  /* métriques de la carte ou du sous-arbre sélectionné */
  .mm-metrics {
    position: fixed; top: 46px; right: 10px; z-index: 16; width: 320px;
    max-height: calc(100vh - 60px); overflow: auto; padding: 8px 12px 10px;
    background: #ffffff; color: #24292e; border: 1px solid #d0d7de; border-radius: 8px;
    box-shadow: 0 6px 18px rgba(0,0,0,0.25); font: 12px/1.5 sans-serif; cursor: default;
  }
  .mm-metrics-head { display: flex; align-items: center; gap: 6px; }
  .mm-metrics-title { flex: 1; font-weight: 600; font-size: 13px; }
  .mm-metrics-head button {
    all: unset; cursor: pointer; padding: 1px 8px; border-radius: 4px;
    border: 1px solid #d0d7de; font: 11px sans-serif;
  }
  .mm-metrics-head button.mm-metrics-close { border: none; font: 16px/1 sans-serif; padding: 2px 6px; }
  .mm-metrics-head button:hover { background: #eaeef2; }
  .mm-metrics-scope { opacity: 0.75; margin-bottom: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mm-metrics-section {
    margin-top: 8px; padding-bottom: 2px; border-bottom: 1px solid #d0d7de;
    font-weight: 600; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; opacity: 0.8;
  }
  .mm-metrics-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  .mm-metrics-table td, .mm-metrics-table th { padding: 1px 0; vertical-align: top; }
  .mm-metrics-table th { font-weight: 600; text-align: right; opacity: 0.75; }
  .mm-metrics-table th:first-child { text-align: left; width: 40%; padding-left: 0; }
  .mm-metrics-value { text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mm-metrics-ref { cursor: pointer; color: #1971c2; }
  .mm-metrics-ref:hover { text-decoration: underline; }
  .mm-metrics-branch { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mm-metrics-table td:first-child { width: 58%; }
  .mm-metrics-table td.mm-metrics-level { width: 28px; opacity: 0.75; }
  .mm-metrics-table td.mm-metrics-barcell { padding: 3px 6px; }
  .mm-metrics-levels td.mm-metrics-value { width: 40px; }
  .mm-metrics-branches td:first-child { width: 40%; }
  .mm-metrics-branches th, .mm-metrics-branches td.mm-metrics-value { padding-left: 6px; }
  .mm-metrics-branches th { font-size: 10px; }
  .mm-metrics-bar { height: 8px; border-radius: 3px; background: #4c6ef5; }
  @media (prefers-color-scheme: dark) {
    .mm-search, .mm-help, .mm-metrics { background: #2d2d2d; color: #d4d4d4; border-color: #454545; }
    .mm-search input, .mm-metrics-head button, .mm-metrics-section { border-color: #454545; }
    .mm-search button:hover, .mm-help kbd, .mm-metrics-head button:hover { background: #3c3c3c; }
    .mm-metrics-ref { color: #4dabf7; }
  }
  /* glisser-déposer : nœud déplacé, cible, étiquette qui suit la souris */
  .mm-dragging { opacity: 0.4; }
  .mm-drop-target > rect:not(.mm-metadata-panel) { stroke: #ff9800; stroke-width: 3px; stroke-dasharray: 5 3; }
  .mm-drag-ghost {
    position: fixed; z-index: 30; pointer-events: none; white-space: nowrap;
    font: 12px sans-serif; padding: 4px 8px; border-radius: 6px;
    background: #24292e; color: #fff; opacity: 0.9;
  }
  /* note d'un nœud : aperçu réduit au survol de 📝, modale au clic */
  .mm-note-tip {
    position: fixed; z-index: 25; pointer-events: none;
    max-width: 320px; padding: 8px 10px; border-radius: 8px;
    background: #ffffff; color: #24292e; border: 1px solid #d0d7de;
    box-shadow: 0 6px 18px rgba(0,0,0,0.25); font: 12px/1.4 sans-serif;
  }
  .mm-note-tip-body { max-height: 180px; overflow: hidden; position: relative; }
  .mm-note-tip-body::after {
    content: ''; position: absolute; left: 0; right: 0; top: 150px; height: 30px;
    background: linear-gradient(rgba(255,255,255,0), #ffffff);
  }
  .mm-note-tip-body > :first-child { margin-top: 0; }
  .mm-note-tip-body p, .mm-note-tip-body ul, .mm-note-tip-body ol { margin: 0 0 4px; }
  .mm-note-tip-body ul, .mm-note-tip-body ol { padding-left: 18px; }
  .mm-note-tip-body h1, .mm-note-tip-body h2, .mm-note-tip-body h3 { font-size: 12px; margin: 0 0 4px; }
  .mm-note-tip-body img { max-height: 70px; max-width: 120px; vertical-align: middle; border-radius: 4px; }
  .mm-note-tip-hint { margin-top: 6px; font-size: 11px; opacity: 0.6; }
  .mm-note-modal {
    position: fixed; inset: 0; z-index: 40; display: flex;
    align-items: center; justify-content: center; background: rgba(0,0,0,0.45);
  }
  .mm-note-panel {
    display: flex; flex-direction: column; width: min(760px, 90vw); max-height: 85vh;
    background: #ffffff; color: #24292e; border-radius: 10px;
    box-shadow: 0 12px 40px rgba(0,0,0,0.4); overflow: hidden;
  }
  .mm-note-head {
    display: flex; align-items: center; gap: 12px; padding: 10px 14px;
    border-bottom: 1px solid #d0d7de; font: 600 14px sans-serif;
  }
  .mm-note-title { flex: 1; }
  .mm-note-close {
    all: unset; cursor: pointer; font: 20px/1 sans-serif; padding: 2px 6px; border-radius: 4px;
  }
  .mm-note-close:hover { background: #eaeef2; }
  .mm-note-body { padding: 12px 18px 16px; overflow: auto; font: 14px/1.55 sans-serif; user-select: text; }
  .mm-note-body img { max-width: 100%; height: auto; border-radius: 6px; }
  .mm-note-body pre { background: #f6f8fa; padding: 8px 10px; border-radius: 6px; overflow: auto; }
  .mm-note-body code { font-size: 90%; }
  .mm-note-body a { color: #1971c2; }
  @media (prefers-color-scheme: dark) {
    .mm-note-tip, .mm-note-panel { background: #2d2d2d; color: #d4d4d4; border-color: #454545; }
    .mm-note-tip-body::after { background: linear-gradient(rgba(45,45,45,0), #2d2d2d); }
    .mm-note-head { border-bottom-color: #454545; }
    .mm-note-close:hover { background: #3c3c3c; }
    .mm-note-body pre { background: #1e1e1e; }
    .mm-note-body a { color: #4dabf7; }
  }
  /* bouton d'export (haut à droite) */
  .mm-toolbar { position: fixed; top: 10px; right: 10px; z-index: 15; }
  .mm-toolbar button {
    font: 12px sans-serif; padding: 5px 10px; cursor: pointer; border-radius: 6px;
    background: #ffffff; color: #24292e; border: 1px solid #d0d7de; opacity: 0.85;
  }
  .mm-toolbar button:hover { opacity: 1; }
  .mm-view-panel {
    position: fixed; top: 46px; left: 10px; z-index: 16; display: none;
    box-sizing: border-box; width: min(360px, calc(100vw - 20px));
    max-height: calc(100vh - 56px); overflow-y: auto; overscroll-behavior: contain;
    border-radius: 10px; border: 1px solid var(--vscode-widget-border, #d0d7de);
    background: var(--vscode-editorWidget-background, #fff);
    color: var(--vscode-editorWidget-foreground, #24292e);
    box-shadow: 0 8px 24px rgba(0,0,0,.24);
    font: 12px/1.45 var(--vscode-font-family, sans-serif);
  }
  .mm-view-panel.open { display: block; }
  .mm-view-header {
    display: flex; align-items: center; justify-content: space-between;
    gap: 12px; padding: 13px 16px 10px;
    border-bottom: 1px solid var(--vscode-widget-border, #e1e4e8);
  }
  .mm-view-header h2 { margin: 0; font-size: 15px; line-height: 1.3; font-weight: 600; }
  .mm-view-section { padding: 12px 16px; }
  .mm-view-section + .mm-view-section { border-top: 1px solid var(--vscode-widget-border, #e1e4e8); }
  .mm-view-section h3 { margin: 0 0 10px; font-size: 12px; font-weight: 600; }
  .mm-view-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .mm-view-field { display: flex; flex-direction: column; min-width: 0; gap: 4px; }
  .mm-view-field-row { margin-top: 10px; }
  .mm-view-field label { color: var(--vscode-descriptionForeground, #586069); font-size: 11px; }
  .mm-priority-filter { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; border: 0; }
  .mm-priority-filter legend { padding: 0 0 4px; color: var(--vscode-descriptionForeground, #586069); font-size: 11px; }
  .mm-priority-filter label { display: flex; align-items: center; gap: 4px; }
  .mm-view-panel .mm-priority-filter input { width: auto; min-width: 0; min-height: 0; margin: 0; padding: 0; }
  .mm-view-panel input, .mm-view-panel select {
    box-sizing: border-box; width: 100%; min-width: 0; min-height: 30px;
    padding: 5px 8px; border-radius: 5px;
    border: 1px solid var(--vscode-input-border, #c8d1da);
    background: var(--vscode-input-background, #fff); color: var(--vscode-input-foreground, #24292e);
    font: inherit;
  }
  .mm-view-panel input::placeholder { color: var(--vscode-input-placeholderForeground, #6a737d); opacity: 1; }
  .mm-view-panel button {
    box-sizing: border-box; min-height: 30px; padding: 5px 10px; border-radius: 5px;
    border: 1px solid var(--vscode-button-border, transparent);
    background: var(--vscode-button-secondaryBackground, #eef1f4);
    color: var(--vscode-button-secondaryForeground, #24292e);
    font: inherit; text-align: center; cursor: pointer;
  }
  .mm-view-panel button:hover:not(:disabled) { background: var(--vscode-button-secondaryHoverBackground, #dfe5eb); }
  .mm-view-panel button.mm-view-primary {
    background: var(--vscode-button-background, #0969da); color: var(--vscode-button-foreground, #fff);
  }
  .mm-view-panel button.mm-view-primary:hover:not(:disabled) { background: var(--vscode-button-hoverBackground, #075abf); }
  .mm-view-panel button.mm-view-close {
    min-width: 28px; min-height: 28px; padding: 0; background: transparent;
    color: inherit; font-size: 20px; line-height: 1;
  }
  .mm-view-panel button.mm-view-close:hover { background: var(--vscode-toolbar-hoverBackground, #eaeef2); }
  .mm-view-panel :is(button, input, select):focus-visible {
    outline: 2px solid var(--vscode-focusBorder, #0969da); outline-offset: 2px;
  }
  .mm-view-panel :is(button, input, select):disabled { opacity: .5; cursor: not-allowed; }
  .mm-view-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
  .mm-view-actions > button:first-child { flex: 1 1 auto; }
  .mm-view-status { color: var(--vscode-descriptionForeground, #586069); overflow-wrap: anywhere; }
  .mm-view-status:empty { display: none; }
  #mm-focus-status { margin-bottom: 2px; }
  #mm-view-status { margin-top: 8px; }
  @media (prefers-color-scheme: dark) {
    .mm-toolbar button { background: #2d2d2d; color: #d4d4d4; border-color: #454545; }
    .mm-view-panel {
      background: var(--vscode-editorWidget-background, #252526);
      color: var(--vscode-editorWidget-foreground, #ddd);
      border-color: var(--vscode-widget-border, #454545);
    }
    .mm-view-header, .mm-view-section + .mm-view-section { border-color: var(--vscode-widget-border, #454545); }
    .mm-view-field label, .mm-view-status { color: var(--vscode-descriptionForeground, #b3b3b3); }
    .mm-view-panel input, .mm-view-panel select {
      background: var(--vscode-input-background, #3c3c3c); color: var(--vscode-input-foreground, #eee);
      border-color: var(--vscode-input-border, #555);
    }
    .mm-view-panel input::placeholder { color: var(--vscode-input-placeholderForeground, #b3b3b3); }
    .mm-view-panel button {
      background: var(--vscode-button-secondaryBackground, #3a3d41);
      color: var(--vscode-button-secondaryForeground, #fff);
    }
    .mm-view-panel button:hover:not(:disabled) { background: var(--vscode-button-secondaryHoverBackground, #4a4d50); }
    .mm-view-panel button.mm-view-close:hover { background: var(--vscode-toolbar-hoverBackground, #454545); }
  }
  @media (max-width: 300px) { .mm-view-fields { grid-template-columns: 1fr; } }
  /* menu contextuel d'actions sur un nœud */
  .mm-menu {
    position: fixed; z-index: 20; display: flex; flex-direction: column;
    max-height: calc(100vh - 16px); max-width: calc(100vw - 16px); overflow-y: auto;
    background: #ffffff; color: #24292e; border: 1px solid #d0d7de;
    border-radius: 8px; box-shadow: 0 6px 18px rgba(0,0,0,0.25);
  }
  .mm-menu button {
    all: unset; font: 13px sans-serif; padding: 7px 14px; cursor: pointer;
  }
  .mm-menu button:hover { background: #eaeef2; }
  .mm-progress-control { padding: 8px 12px; border-top: 1px solid #d0d7de; }
  .mm-progress-control label { display: flex; flex-direction: column; gap: 5px; font: 12px sans-serif; }
  .mm-progress-control select, .mm-metadata-control input:not([type="checkbox"]) {
    padding: 5px; border-radius: 4px; border: 1px solid var(--vscode-input-border, #d0d7de);
    background: var(--vscode-input-background, #fff); color: var(--vscode-input-foreground, #24292e);
    font: inherit;
  }
  .mm-metadata-control { display: flex; flex-direction: column; gap: 8px; }
  .mm-metadata-control input:not([type="checkbox"]) { box-sizing: border-box; width: 100%; }
  .mm-metadata-control .mm-cost-mode { flex-direction: row; align-items: center; }
  .mm-metadata-control input:disabled { opacity: .5; }
  .mm-menu .mm-metadata-control button {
    padding: 6px; border: 1px solid #d0d7de; border-radius: 4px; text-align: center;
  }
  /* pastilles de couleur (attribut de style color) */
  .mm-swatches { display: flex; gap: 6px; padding: 8px 12px; border-top: 1px solid #d0d7de; }
  .mm-menu button.mm-swatch {
    width: 16px; height: 16px; padding: 0; border-radius: 50%;
    box-shadow: inset 0 0 0 1px rgba(0,0,0,0.15);
  }
  .mm-menu button.mm-swatch:hover { transform: scale(1.2); }
  .mm-menu button.mm-swatch-current { box-shadow: 0 0 0 2px #ff9800; }
  .mm-menu button.mm-swatch-reset { font: 13px/16px sans-serif; text-align: center; }
  @media (prefers-color-scheme: dark) {
    .mm-menu { background: #2d2d2d; color: #d4d4d4; border-color: #454545; }
    .mm-menu button:hover { background: #094771; }
    .mm-swatches { border-top-color: #454545; }
    .mm-progress-control { border-top-color: #454545; }
    .mm-progress-control select, .mm-metadata-control input:not([type="checkbox"]) {
      background: var(--vscode-input-background, #3c3c3c); color: var(--vscode-input-foreground, #fff);
    }
    .mm-menu .mm-metadata-control button { border-color: #555; }
  }
</style>
</head>
<body>
<svg id="mindmap"></svg>
<div class="mm-toolbar"><button type="button" class="mm-level" data-level="1" title="Déplier jusqu'au niveau 1 et recentrer (1)">N1</button> <button type="button" class="mm-level" data-level="2" title="Déplier jusqu'au niveau 2 et recentrer (2)">N2</button> <button type="button" class="mm-level" data-level="3" title="Déplier jusqu'au niveau 3 et recentrer (3)">N3</button> <button type="button" id="mm-view-btn" title="Focus, filtres et vues" aria-controls="mm-view-panel" aria-expanded="false">Vues</button> <button type="button" id="mm-search-btn" title="Rechercher (Ctrl+F)">🔍</button> <button type="button" id="mm-metrics-btn" title="Métriques de la carte ou du nœud sélectionné (M)">📊</button> <button type="button" id="mm-keys-btn" title="Raccourcis clavier (?)">⌨</button> <button type="button" id="mm-export" title="Exporter la carte entière">⤓ Exporter</button></div>
<section class="mm-view-panel" id="mm-view-panel" aria-labelledby="mm-view-title">
  <header class="mm-view-header">
    <h2 id="mm-view-title">Vues et filtres</h2>
    <button type="button" class="mm-view-close" id="mm-view-close" aria-label="Fermer le panneau">×</button>
  </header>
  <section class="mm-view-section" aria-labelledby="mm-focus-title">
    <h3 id="mm-focus-title">Focus</h3>
    <div class="mm-view-status" id="mm-focus-status" aria-live="polite"></div>
    <div class="mm-view-actions">
      <button type="button" id="mm-focus">Centrer sur la sélection</button>
      <button type="button" id="mm-focus-clear">Retirer le focus</button>
    </div>
  </section>
  <section class="mm-view-section" aria-labelledby="mm-layout-title">
    <h3 id="mm-layout-title">Disposition</h3>
    <div class="mm-view-fields">
      <div class="mm-view-field"><label for="mm-view-layout">Type</label><select id="mm-view-layout"><option value="tree">Arbre</option><option value="map">Carte</option><option value="radial">Radial</option><option value="fishbone">Ishikawa</option></select></div>
      <div class="mm-view-field"><label for="mm-view-direction">Direction de l'arbre</label><select id="mm-view-direction"><option value="right">Droite</option><option value="left">Gauche</option><option value="up">Haut</option><option value="down">Bas</option></select></div>
    </div>
  </section>
  <section class="mm-view-section" aria-labelledby="mm-filter-title">
    <h3 id="mm-filter-title">Filtres</h3>
    <div class="mm-view-fields">
      <div class="mm-view-field"><label for="mm-filter-keyword">Mots-clés</label><input id="mm-filter-keyword" type="search" placeholder="Titres et notes"></div>
      <div class="mm-view-field"><label for="mm-filter-checkbox">Cases</label><select id="mm-filter-checkbox"><option value="all">Toutes</option><option value="todo">Non cochées</option><option value="done">Cochées</option></select></div>
    </div>
    <fieldset class="mm-priority-filter mm-view-field-row">
      <legend>Mettre en évidence les priorités</legend>
      <label><input type="checkbox" name="mm-priority-filter" value="1"> 1</label>
      <label><input type="checkbox" name="mm-priority-filter" value="2"> 2</label>
      <label><input type="checkbox" name="mm-priority-filter" value="3"> 3</label>
      <label><input type="checkbox" name="mm-priority-filter" value="4"> 4</label>
      <label><input type="checkbox" name="mm-priority-filter" value="5"> 5</label>
    </fieldset>
    <div class="mm-view-field mm-view-field-row"><label for="mm-filter-due">Échéance</label><select id="mm-filter-due"><option value="">Toutes</option><option value="overdue">En retard</option><option value="week">Dans les 7 jours</option><option value="any">Avec échéance</option></select></div>
    <fieldset class="mm-priority-filter mm-view-field-row" id="mm-filter-tags" hidden><legend>Étiquettes</legend></fieldset>
    <div class="mm-view-actions"><button type="button" id="mm-filter-clear">Effacer les filtres</button></div>
  </section>
  <section class="mm-view-section" aria-labelledby="mm-saved-title">
    <h3 id="mm-saved-title">Vues enregistrées</h3>
    <div class="mm-view-field"><label for="mm-view-list">Vue</label><select id="mm-view-list"><option value="">Choisir une vue</option></select></div>
    <div class="mm-view-actions">
      <button type="button" id="mm-view-apply">Appliquer</button>
      <button type="button" id="mm-view-delete">Supprimer</button>
    </div>
    <div class="mm-view-field mm-view-field-row"><label for="mm-view-name">Nom de la vue</label><input id="mm-view-name" type="text" placeholder="Ex. Travail"></div>
    <div class="mm-view-actions"><button type="button" class="mm-view-primary" id="mm-view-save">Enregistrer / remplacer</button></div>
    <div class="mm-view-status" id="mm-view-status" aria-live="polite"></div>
  </section>
</section>
<script>
${D3_JS}
</script>
<script>
${RENDERERS_JS}
</script>
<script>
${VIEW_STATE_JS}
</script>
<script>
  // calcul des métriques et copie en markdown : mêmes fonctions que le core
  window.mindmapComputeMetrics = ${computeMetrics.toString()};
  window.mindmapFormatMetrics = ${formatMetricsMarkdown.toString()};
</script>
<script>
  const DATA = ${payload};
  let renderer = null;
  let lineOffset = DATA.lineOffset || 0;
  let latest = DATA;
  let selectedLayout = DATA.layout;
  let selectedDirection = DATA.jsonOptions.direction || 'right';
  let cachedFolds = null;
  let savedViews = DATA.views || [];
  let savingView = false;
  const viewState = { focus: null, keyword: '', checkbox: 'all', priorities: [], due: '', tags: [] };

  function styledFoldKeys(root) {
    const tree = window.mindmapViewState.prepare(root, { focus: null, keyword: '', checkbox: 'all' });
    const keys = [];
    function walk(node) {
      if (node.payload && node.payload.style && node.payload.style.fold) keys.push(node.payload.viewKey);
      (node.children || []).forEach(walk);
    }
    walk(tree);
    return keys;
  }

  // (Re)construit le renderer si la disposition change, puis pousse les données
  function apply(msg) {
    if (msg !== latest && msg.layout && msg.layout !== latest.layout) selectedLayout = msg.layout;
    if (msg !== latest && msg.jsonOptions && latest.jsonOptions &&
        msg.jsonOptions.direction !== latest.jsonOptions.direction) selectedDirection = msg.jsonOptions.direction;
    latest = msg;
    if (msg.lineOffset != null) lineOffset = msg.lineOffset;
    if (msg.views) savedViews = msg.views;
    const layout = selectedLayout || msg.layout || 'tree';
    const options = Object.assign({}, msg.jsonOptions || {}, { direction: selectedDirection });
    if (!renderer || renderer.layout !== layout) {
      if (renderer) {
        if (renderer.getFolds) cachedFolds = renderer.getFolds();
        renderer.destroy();
      }
      renderer = window.createMindmapRenderer(layout, '#mindmap');
      renderer.setData(window.mindmapViewState.prepare(msg.root, viewState), options);
      if (cachedFolds && renderer.setFolds) renderer.setFolds(cachedFolds, styledFoldKeys(msg.root));
    } else {
      renderer.setData(window.mindmapViewState.prepare(msg.root, viewState), options);
    }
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
    // presse-papiers : relayé à l'extension (vscode.env.clipboard)
    window.mindmapCopyText = (text) => vscodeApi.postMessage({ type: 'copy', text });
  }

  // Édition depuis la vue : réécrit le markdown (buffer VSCode via
  // postMessage, ou fichier via POST /edit en mode serve)
  let onAction = null; // reste null en lecture seule (HTML autonome)
  if (vscodeApi || DATA.live) {
    const sendEdit = (msg) => {
      if (savingView) return;
      if (vscodeApi) vscodeApi.postMessage(msg);
      else {
        if (msg.type === 'progress' && JSON.parse(msg.text).cascade &&
            !window.confirm('Appliquer cette progression à toutes les tâches de cette branche ?')) return;
        fetch('/edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(msg),
        }).then((response) => {
          if (!response.ok) throw new Error('Modification impossible (' + response.status + ').');
        }).catch((error) => window.alert(error.message));
      }
    };
    // double-clic -> renommage
    window.mindmapNavigation.attachEditing('#mindmap', (line, text) => {
      sendEdit({ type: 'rename', line: line + lineOffset, text });
    });
    // clic droit -> ajouter un enfant/frère, supprimer la branche
    // (text : patch JSON des attributs pour l'action 'style')
    // (pour 'link', le 3e argument est la ligne du nœud cible)
    onAction = (action, line, text) => {
      if (action === 'link') sendEdit({ type: action, line: line + lineOffset, target: { line: text + lineOffset } });
      else sendEdit({ type: action, line: line + lineOffset, text });
    };
    window.mindmapNavigation.attachActions('#mindmap', onAction);
    // glisser-déposer -> déplacement de la branche ; Alt : copie, Alt+Maj :
    // copie reliée ('copyBranch' : 'copy' est déjà le presse-papiers)
    window.mindmapNavigation.attachMoving('#mindmap', (line, target, position, mode) => {
      sendEdit({ type: mode ? 'copyBranch' : 'move', text: mode, line: line + lineOffset, target: { line: target + lineOffset, position } });
    });
  }

  // Sélection au clic, flèches, recherche (Ctrl+F, /), aide (?) ; touches
  // d'édition (Tab, Entrée, F2, Suppr) seulement si la vue est éditable
  window.mindmapNavigation.attachKeyboard('#mindmap', { getRenderer: () => renderer, onAction });
  const viewPanel = document.getElementById('mm-view-panel');
  const viewStatus = document.getElementById('mm-view-status');
  const focusStatus = document.getElementById('mm-focus-status');
  const viewList = document.getElementById('mm-view-list');
  const viewName = document.getElementById('mm-view-name');
  const viewLayout = document.getElementById('mm-view-layout');
  const viewDirection = document.getElementById('mm-view-direction');
  const keyword = document.getElementById('mm-filter-keyword');
  const checkbox = document.getElementById('mm-filter-checkbox');
  const priorityFilters = Array.from(document.querySelectorAll('input[name="mm-priority-filter"]'));
  const dueFilter = document.getElementById('mm-filter-due');
  const tagFilter = document.getElementById('mm-filter-tags');
  // étiquettes du document, plus celles filtrées qui en ont disparu
  function refreshTagFilter() {
    const tags = new Set(viewState.tags);
    (function walk(node) {
      ((node.payload && node.payload.tags) || []).forEach((tag) => tags.add(tag));
      (node.children || []).forEach(walk);
    })(latest.root);
    tagFilter.querySelectorAll('label').forEach((label) => label.remove());
    tagFilter.hidden = !tags.size;
    Array.from(tags).sort((a, b) => a.localeCompare(b)).forEach((tag) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = tag;
      input.checked = viewState.tags.includes(tag);
      label.append(input, ' ' + tag);
      tagFilter.append(label);
    });
  }
  const saveButton = document.getElementById('mm-view-save');
  const deleteButton = document.getElementById('mm-view-delete');
  function refreshViewControls() {
    const selected = viewList.value;
    viewList.replaceChildren(new Option('Choisir une vue', ''));
    savedViews.forEach((v) => viewList.add(new Option(v.name, v.name)));
    viewList.value = savedViews.some((v) => v.name === selected) ? selected : '';
    viewLayout.value = selectedLayout;
    viewDirection.value = selectedDirection;
    viewDirection.disabled = selectedLayout !== 'tree';
    keyword.value = viewState.keyword;
    checkbox.value = viewState.checkbox;
    priorityFilters.forEach((input) => { input.checked = viewState.priorities.includes(Number(input.value)); });
    dueFilter.value = viewState.due;
    refreshTagFilter();
    focusStatus.textContent = viewState.missingFocus ? 'Nœud focalisé introuvable : focus désactivé.' :
      (viewState.focus ? 'Focus actif' : 'Carte complète');
  }
  function redrawView() { apply(latest); refreshViewControls(); }
  const viewButton = document.getElementById('mm-view-btn');
  function setViewPanelOpen(open) {
    viewPanel.classList.toggle('open', open);
    viewButton.setAttribute('aria-expanded', String(open));
  }
  viewButton.addEventListener('click', () => setViewPanelOpen(!viewPanel.classList.contains('open')));
  document.getElementById('mm-view-close').addEventListener('click', () => {
    setViewPanelOpen(false);
    viewButton.focus();
  });
  viewPanel.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    setViewPanelOpen(false);
    viewButton.focus();
  });
  document.getElementById('mm-focus').addEventListener('click', () => {
    const key = window.mindmapKeys.selectedKey();
    if (key == null) { viewStatus.textContent = 'Sélectionnez un nœud dans la carte.'; return; }
    viewStatus.textContent = '';
    viewState.focus = key;
    viewState.missingFocus = false;
    redrawView();
    renderer.fit();
  });
  document.getElementById('mm-focus-clear').addEventListener('click', () => {
    viewState.focus = null; viewState.missingFocus = false; redrawView(); renderer.fit();
  });
  viewLayout.addEventListener('change', () => { selectedLayout = viewLayout.value; redrawView(); });
  viewDirection.addEventListener('change', () => { selectedDirection = viewDirection.value; redrawView(); renderer.fit(); });
  keyword.addEventListener('input', () => { viewState.keyword = keyword.value; redrawView(); });
  checkbox.addEventListener('change', () => { viewState.checkbox = checkbox.value; redrawView(); });
  priorityFilters.forEach((input) => input.addEventListener('change', () => {
    viewState.priorities = priorityFilters.filter((item) => item.checked).map((item) => Number(item.value));
    redrawView();
  }));
  dueFilter.addEventListener('change', () => { viewState.due = dueFilter.value; redrawView(); });
  // (pas de refreshViewControls : la case garde le focus clavier)
  tagFilter.addEventListener('change', () => {
    viewState.tags = Array.from(tagFilter.querySelectorAll('input:checked')).map((input) => input.value);
    apply(latest);
  });
  document.getElementById('mm-filter-clear').addEventListener('click', () => {
    viewState.keyword = ''; viewState.checkbox = 'all'; viewState.priorities = [];
    viewState.due = ''; viewState.tags = []; redrawView();
  });
  document.getElementById('mm-view-apply').addEventListener('click', () => {
    const v = savedViews.find((item) => item.name === viewList.value);
    if (!v) { viewStatus.textContent = 'Choisissez une vue.'; return; }
    selectedLayout = v.layout;
    selectedDirection = v.direction;
    viewState.focus = v.focus;
    viewState.missingFocus = false;
    viewState.keyword = v.keyword;
    viewState.checkbox = v.checkbox;
    viewState.priorities = (v.priorities || []).slice();
    viewState.due = v.due || '';
    viewState.tags = (v.tags || []).slice();
    redrawView();
    cachedFolds = v.folded.slice();
    if (renderer.setFolds) renderer.setFolds(cachedFolds, styledFoldKeys(latest.root));
    renderer.fit();
    viewStatus.textContent = 'Vue appliquée.';
  });
  function persistView(action, view) {
    if (!vscodeApi) { viewStatus.textContent = 'Enregistrement disponible dans VS Code uniquement.'; return; }
    saveButton.disabled = true;
    deleteButton.disabled = true;
    savingView = true;
    document.getElementById('mindmap').style.pointerEvents = 'none';
    viewStatus.textContent = 'Enregistrement…';
    vscodeApi.postMessage({ type: 'savedView', action, view });
  }
  saveButton.addEventListener('click', () => {
    const name = viewName.value.trim();
    if (!name) { viewStatus.textContent = 'Saisissez un nom de vue.'; return; }
    persistView('save', {
      name, layout: selectedLayout, direction: selectedDirection, focus: viewState.focus, keyword: viewState.keyword,
      checkbox: viewState.checkbox, folded: renderer.getFolds ? renderer.getFolds() : (cachedFolds || []),
      ...(viewState.priorities.length ? { priorities: viewState.priorities.slice() } : {}),
      ...(viewState.due ? { due: viewState.due } : {}),
      ...(viewState.tags.length ? { tags: viewState.tags.slice() } : {}),
    });
  });
  deleteButton.addEventListener('click', () => {
    if (!viewList.value) { viewStatus.textContent = 'Choisissez une vue.'; return; }
    persistView('delete', { name: viewList.value });
  });
  if (!vscodeApi) {
    saveButton.disabled = true;
    deleteButton.disabled = true;
    viewStatus.textContent = 'Enregistrement disponible dans VS Code uniquement.';
  }
  refreshViewControls();
  document.getElementById('mm-search-btn').addEventListener('click', () => window.mindmapSearch.open());
  // N1 / N2 / N3 : déplie jusqu'au niveau, replie le reste, recentre
  document.querySelectorAll('.mm-level').forEach((b) => b.addEventListener('click', () => {
    if (renderer && renderer.expandToLevel) renderer.expandToLevel(Number(b.dataset.level));
  }));
  document.getElementById('mm-metrics-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    window.mindmapMetrics.toggle();
  });
  document.getElementById('mm-keys-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    window.mindmapKeys.toggleHelp();
  });

  // Mises a jour et surlignage pousses par l'extension VSCode
  // (find : Ctrl+F intercepté par VSCode, relayé par la commande mindmark.find)
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (!m) return;
    if (m.type === 'setData') { apply(m); refreshViewControls(); }
    else if (m.type === 'savedViewResult') {
      saveButton.disabled = false;
      deleteButton.disabled = false;
      savingView = false;
      document.getElementById('mindmap').style.pointerEvents = '';
      if (m.views) { savedViews = m.views; latest.views = m.views; }
      refreshViewControls();
      viewStatus.textContent = m.error || 'Vues enregistrées localement dans VS Code.';
    }
    else if (m.type === 'highlight') window.mindmapNavigation.highlight('#mindmap', m.line - lineOffset);
    else if (m.type === 'find') window.mindmapSearch.open();
  });

  // Export SVG/PNG de la carte entière. Navigateur : téléchargement direct.
  // Webview VSCode (téléchargements bloqués) : relayé à l'extension, qui
  // propose un emplacement d'enregistrement.
  function exportAs(format) {
    const name = String(DATA.title || 'mindmap').replace(/[\\\\/:*?"<>|]+/g, '-') /* \\\\ : template literal -> \\ dans la page */.trim() || 'mindmap';
    const deliver = (data) => {
      if (!data) return;
      if (vscodeApi) {
        vscodeApi.postMessage({ type: 'export', format, data, name });
        return;
      }
      const a = document.createElement('a');
      a.href = format === 'svg' ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data) : data;
      a.download = name + '.' + format;
      document.body.appendChild(a);
      a.click();
      a.remove();
    };
    if (format === 'svg') {
      const out = window.mindmapExport.svg('#mindmap');
      deliver(out && out.svg);
    } else {
      window.mindmapExport.png('#mindmap', deliver);
    }
  }
  document.getElementById('mm-export').addEventListener('click', (e) => {
    e.stopPropagation();
    const open = document.querySelector('.mm-menu');
    if (open) open.remove();
    const menu = document.createElement('div');
    menu.className = 'mm-menu';
    [['Exporter en SVG', 'svg'], ['Exporter en PNG', 'png']].forEach(([label, format]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => { menu.remove(); exportAs(format); });
      menu.appendChild(b);
    });
    const r = e.currentTarget.getBoundingClientRect();
    menu.style.top = r.bottom + 4 + 'px';
    menu.style.right = window.innerWidth - r.right + 'px';
    document.body.appendChild(menu);
    setTimeout(() => document.addEventListener('click', () => menu.remove(), { once: true }), 0);
  });

  // Mises a jour poussees par "mindmap serve" (SSE)
  if (DATA.live) {
    const es = new EventSource('/events');
    es.onmessage = (ev) => { apply(JSON.parse(ev.data)); refreshViewControls(); };
  }
</script>
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
