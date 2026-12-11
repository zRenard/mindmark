import type { MindmapNode } from './tree';

/** Nœud remarquable d'une métrique (cliquable dans la vue) */
export interface MetricsRef {
  /** Libellé du nœud, en texte brut */
  label: string;
  /** Ligne du titre (relative au contenu, comme payload.lines), null pour une racine virtuelle */
  line: number | null;
}

/** Une branche de premier niveau du sous-arbre mesuré */
export interface BranchMetrics extends MetricsRef {
  nodes: number;
  leaves: number;
  /** Profondeur max de la branche, relative à sa propre tête (0 = tête seule) */
  depth: number;
  words: number;
}

export interface MindmapMetrics {
  /** Racine du sous-arbre mesuré */
  root: MetricsRef;
  // structure
  nodes: number;
  leaves: number;
  /** Nœuds qui ont au moins un enfant */
  internal: number;
  /** Profondeur max (racine = 0) */
  maxDepth: number;
  /** Profondeur moyenne des feuilles */
  avgLeafDepth: number;
  /** Nombre moyen d'enfants des nœuds internes */
  avgBranching: number;
  /** Nœud qui a le plus d'enfants */
  maxBranching: (MetricsRef & { count: number }) | null;
  /** Branches de premier niveau (enfants directs de la racine) */
  branches: number;
  // texte (libellés des nœuds, blocs de code exclus)
  words: number;
  avgWordsPerNode: number;
  avgWordsPerLeaf: number;
  /** Nœud au libellé le plus long (en mots) */
  longest: (MetricsRef & { words: number }) | null;
  // notes, comptées à part
  notes: number;
  noteWords: number;
  avgWordsPerNote: number;
  // contenu
  links: number;
  images: number;
  codeBlocks: number;
  /** Nœuds avec une couleur (<!-- {"color": ...} -->) */
  colored: number;
  /** Nœuds repliés à l'ouverture (<!-- {"fold": true} -->) */
  folded: number;
  // répartition
  /** Nombre de nœuds par profondeur (index = profondeur) */
  levels: number[];
  branchStats: BranchMetrics[];
}

/**
 * Métriques d'une carte ou d'un sous-arbre. La racine compte comme un
 * nœud de profondeur 0, sauf la racine virtuelle (sans contenu ni
 * payload) que buildTree crée quand le document a plusieurs titres de
 * premier niveau : elle n'est pas comptée, ses enfants restent au niveau 1.
 *
 * Fonction autonome (aucune référence extérieure) : son code source est
 * aussi embarqué tel quel dans la page HTML (renderHtml) pour le panneau
 * de métriques de la vue.
 */
export function computeMetrics(root: MindmapNode): MindmapMetrics {
  const decode = (s: string): string =>
    s
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#0*39;/g, "'")
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&');
  const text = (html: string): string => decode(String(html || '').replace(/<[^>]*>/g, ' '));
  const label = (n: MindmapNode): string => text(n.content).replace(/\s+/g, ' ').trim();
  // mot : suite de caractères sans espace contenant une lettre ou un chiffre
  // (un emoji seul ou une ponctuation isolée ne compte pas)
  const countWords = (s: string): number =>
    s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  const lineOf = (n: MindmapNode): number | null => {
    const l = n.payload && n.payload.lines;
    if (!l) return null;
    const v = Number(String(l).split(',')[0]);
    return Number.isFinite(v) ? v : null;
  };
  const count = (html: string | undefined, re: RegExp): number => (String(html || '').match(re) || []).length;
  const round = (v: number): number => Math.round(v * 100) / 100;
  const avg = (sum: number, n: number): number => (n ? round(sum / n) : 0);
  const isVirtual = (n: MindmapNode): boolean => !n.payload && !n.content;

  const m: MindmapMetrics = {
    root: { label: label(root), line: lineOf(root) },
    nodes: 0, leaves: 0, internal: 0, maxDepth: 0, avgLeafDepth: 0, avgBranching: 0,
    maxBranching: null, branches: (root.children || []).length,
    words: 0, avgWordsPerNode: 0, avgWordsPerLeaf: 0, longest: null,
    notes: 0, noteWords: 0, avgWordsPerNote: 0,
    links: 0, images: 0, codeBlocks: 0, colored: 0, folded: 0,
    levels: [], branchStats: [],
  };
  let leafDepthSum = 0;
  let childSum = 0;
  let textNodes = 0; // nœuds hors blocs de code (base des moyennes de mots)
  let leafWords = 0;
  let textLeaves = 0;

  // parcours : retourne { nodes, leaves, depth, words } du sous-arbre
  const walk = (n: MindmapNode, depth: number): { nodes: number; leaves: number; depth: number; words: number } => {
    const kids = n.children || [];
    const out = { nodes: 0, leaves: 0, depth: 0, words: 0 };
    if (!isVirtual(n)) {
      out.nodes = 1;
      m.nodes++;
      m.levels[depth] = (m.levels[depth] || 0) + 1;
      if (depth > m.maxDepth) m.maxDepth = depth;
      const p = n.payload;
      const code = !!p && p.tag === 'pre';
      if (code) m.codeBlocks++;
      else {
        const w = countWords(label(n));
        out.words = w;
        m.words += w;
        textNodes++;
        if (!kids.length) { leafWords += w; textLeaves++; }
        if (w && (!m.longest || w > m.longest.words)) m.longest = { label: label(n), line: lineOf(n), words: w };
        m.links += count(n.content, /<a\s/gi);
        m.images += count(n.content, /<img\s/gi);
      }
      if (kids.length) {
        m.internal++;
        childSum += kids.length;
        if (!m.maxBranching || kids.length > m.maxBranching.count) {
          m.maxBranching = { label: label(n), line: lineOf(n), count: kids.length };
        }
      } else {
        out.leaves = 1;
        m.leaves++;
        leafDepthSum += depth;
      }
      if (p && p.notes) {
        m.notes++;
        m.noteWords += countWords(text(p.notesHtml || p.notes));
        m.links += count(p.notesHtml, /<a\s/gi);
        m.images += count(p.notesHtml, /<img\s/gi);
      }
      const style = p && (p.style as { color?: unknown; fold?: unknown } | undefined);
      if (style && style.color) m.colored++;
      if (style && style.fold) m.folded++;
    }
    kids.forEach((c) => {
      const s = walk(c, depth + 1);
      out.nodes += s.nodes;
      out.leaves += s.leaves;
      out.words += s.words;
      if (s.depth + 1 > out.depth) out.depth = s.depth + 1;
      if (n === root) {
        m.branchStats.push({ label: label(c), line: lineOf(c), nodes: s.nodes, leaves: s.leaves, depth: s.depth, words: s.words });
      }
    });
    return out;
  };
  walk(root, 0);

  m.levels = Array.from(m.levels, (v) => v || 0);
  m.avgLeafDepth = avg(leafDepthSum, m.leaves);
  m.avgBranching = avg(childSum, m.internal);
  m.avgWordsPerNode = avg(m.words, textNodes);
  m.avgWordsPerLeaf = avg(leafWords, textLeaves);
  m.avgWordsPerNote = avg(m.noteWords, m.notes);
  return m;
}

/**
 * Métriques en markdown (bouton « Copier » de la vue, commande CLI
 * `stats`). Fonction autonome, embarquée dans la page comme computeMetrics.
 */
export function formatMetricsMarkdown(m: MindmapMetrics, title?: string): string {
  const fmt = (v: number): string => (Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, '').replace('.', ','));
  const ref = (r: { label: string } | null, extra: string): string => (r ? r.label + ' (' + extra + ')' : '—');
  const cell = (s: string): string => s.replace(/\|/g, '\\|');
  const rows: [string, string][] = [
    ['Nœuds', fmt(m.nodes)],
    ['Feuilles', fmt(m.leaves)],
    ['Nœuds internes', fmt(m.internal)],
    ['Branches de 1er niveau', fmt(m.branches)],
    ['Profondeur max', fmt(m.maxDepth)],
    ['Profondeur moyenne des feuilles', fmt(m.avgLeafDepth)],
    ['Enfants par nœud interne (moyenne)', fmt(m.avgBranching)],
    ['Le plus d\'enfants', ref(m.maxBranching, m.maxBranching ? m.maxBranching.count + ' enfants' : '')],
    ['Mots (libellés)', fmt(m.words)],
    ['Mots par nœud (moyenne)', fmt(m.avgWordsPerNode)],
    ['Mots par feuille (moyenne)', fmt(m.avgWordsPerLeaf)],
    ['Libellé le plus long', ref(m.longest, m.longest ? m.longest.words + ' mots' : '')],
    ['Notes', fmt(m.notes)],
    ['Mots des notes', fmt(m.noteWords)],
    ['Mots par note (moyenne)', fmt(m.avgWordsPerNote)],
    ['Liens', fmt(m.links)],
    ['Images', fmt(m.images)],
    ['Blocs de code', fmt(m.codeBlocks)],
    ['Nœuds colorés', fmt(m.colored)],
    ['Nœuds repliés à l\'ouverture', fmt(m.folded)],
  ];
  const out: string[] = [];
  out.push('## Métriques' + (title ? ' : ' + title : ''), '');
  out.push('| Métrique | Valeur |', '|---|---:|');
  rows.forEach((r) => out.push('| ' + cell(r[0]) + ' | ' + cell(r[1]) + ' |'));
  out.push('', '### Nœuds par niveau', '', '| Niveau | Nœuds |', '|---:|---:|');
  m.levels.forEach((v, i) => out.push('| ' + i + ' | ' + v + ' |'));
  if (m.branchStats.length) {
    out.push('', '### Branches', '', '| Branche | Nœuds | Feuilles | Profondeur | Mots |', '|---|---:|---:|---:|---:|');
    m.branchStats.forEach((b) =>
      out.push('| ' + cell(b.label || '—') + ' | ' + b.nodes + ' | ' + b.leaves + ' | ' + b.depth + ' | ' + b.words + ' |'),
    );
  }
  return out.join('\n') + '\n';
}
