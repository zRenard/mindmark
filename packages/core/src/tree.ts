import MarkdownIt from 'markdown-it';

/**
 * Nœud de la carte. Même forme que les nœuds markmap qu'il remplace, pour
 * les renderers : `content` est du HTML (inline), `payload.lines` les
 * lignes source "début,fin" (0-based, fin exclue), `payload.tag` la balise
 * d'origine (h1..h6, li, pre).
 */
export interface MindmapNode {
  content: string;
  children: MindmapNode[];
  payload?: {
    tag: string;
    lines: string;
    notes?: string;
    notesHtml?: string;
    style?: Record<string, unknown>;
    progress?: { value: number; count: number; calculated: boolean; task: boolean };
    cost?: { value: number | null; cumulative: boolean };
    /** Étiquettes du titre (#sujet, @personne), où qu'elles soient */
    tags?: string[];
    /** Celles qui terminent le titre : affichées en badges, hors du texte */
    tailTags?: string[];
  };
}

const md = new MarkdownIt({ html: true, linkify: true });

/**
 * Construit l'arbre de la carte à partir du markdown (sans frontmatter).
 *
 * - titres : hiérarchie par niveau (un titre est enfant du titre de
 *   niveau inférieur qui le précède)
 * - items de liste : enfants du titre (ou de l'item) qui les contient,
 *   imbrication comprise ; contenu = premier paragraphe de l'item
 * - blocs de code : un nœud
 * - paragraphes, tableaux, citations : pas de nœud (signalés comme notes
 *   par parse())
 *
 * Racine : le nœud de premier niveau s'il est unique, sinon un nœud vide
 * qui regroupe tout (comme markmap).
 */
export function buildTree(markdown: string): MindmapNode {
  const tokens = md.parse(markdown, {});
  const top: MindmapNode = { content: '', children: [] };

  // titres ouverts, du plus haut niveau au plus profond
  const headings: { level: number; node: MindmapNode }[] = [];
  // conteneurs de liste : nœud parent des items, et dernier item ouvert
  const lists: { parent: MindmapNode; item: MindmapNode | null }[] = [];

  const headingParent = (): MindmapNode =>
    headings.length ? headings[headings.length - 1].node : top;
  const blockParent = (): MindmapNode => {
    if (!lists.length) return headingParent();
    const l = lists[lists.length - 1];
    return l.item ?? l.parent;
  };
  const lines = (map: [number, number] | null | undefined): string =>
    map ? map[0] + ',' + map[1] : '';

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    switch (t.type) {
      case 'heading_open': {
        const level = Number(t.tag.slice(1));
        const node: MindmapNode = {
          content: md.renderer.renderInline(tokens[i + 1].children ?? [], md.options, {}).trim(),
          children: [],
          payload: { tag: t.tag, lines: lines(t.map) },
        };
        while (headings.length && headings[headings.length - 1].level >= level) headings.pop();
        headingParent().children.push(node);
        headings.push({ level, node });
        lists.length = 0; // un titre ferme toute liste en cours
        break;
      }
      case 'bullet_list_open':
      case 'ordered_list_open':
        lists.push({ parent: blockParent(), item: null });
        break;
      case 'bullet_list_close':
      case 'ordered_list_close':
        lists.pop();
        break;
      case 'list_item_open': {
        const l = lists[lists.length - 1];
        const node: MindmapNode = { content: '', children: [], payload: { tag: 'li', lines: lines(t.map) } };
        l.parent.children.push(node);
        l.item = node;
        // contenu : le premier inline de l'item (son premier paragraphe)
        for (let j = i + 1; j < tokens.length && tokens[j].type !== 'list_item_close'; j++) {
          if (tokens[j].type === 'inline') {
            node.content = md.renderer.renderInline(tokens[j].children ?? [], md.options, {}).trim();
            break;
          }
          if (tokens[j].type === 'bullet_list_open' || tokens[j].type === 'ordered_list_open') break;
        }
        break;
      }
      case 'list_item_close':
        if (lists.length) lists[lists.length - 1].item = null;
        break;
      case 'fence':
      case 'code_block':
        blockParent().children.push({
          content: md.renderer.render([t], md.options, {}).trim(),
          children: [],
          payload: { tag: 'pre', lines: lines(t.map) },
        });
        break;
      default:
        break;
    }
  }

  return top.children.length === 1 ? top.children[0] : top;
}

/**
 * Rendu des notes (texte libre sous un titre) en HTML : gras, listes,
 * liens, images. Instance séparée, sans HTML brut (html: false) : une
 * balise écrite dans une note est affichée comme du texte, jamais
 * exécutée dans la vue. Les liens javascript: & co. sont refusés par
 * markdown-it (validateLink).
 */
const mdNotes = new MarkdownIt({ html: false, linkify: true });

/** Définitions de référence du document ([2]: url), pour ![][2] dans une note */
export function collectReferences(markdown: string): Record<string, unknown> {
  const env: Record<string, unknown> = {};
  mdNotes.parse(markdown, env);
  return env;
}

export function renderNoteHtml(markdown: string, env: Record<string, unknown>): string {
  return mdNotes.render(markdown, { ...env }).trim();
}
