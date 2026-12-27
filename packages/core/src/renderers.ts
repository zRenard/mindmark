/**
 * Code client (navigateur) des dispositions de mindmap.
 * Injecté tel quel dans la page générée par renderHtml() — s'appuie sur
 * d3 (seule dépendance externe) déjà chargé. Écrit sans template literals
 * ni `${` pour pouvoir vivre dans une chaîne TypeScript sans échappement.
 *
 * Expose window.createMindmapRenderer(layout, selector) qui retourne
 * { layout, setData(root, jsonOptions), destroy() }.
 */
export const RENDERERS_JS: string = String.raw`
(function () {
  'use strict';

  var measureCtx = document.createElement('canvas').getContext('2d');
  function textWidth(text, font) {
    measureCtx.font = font;
    return measureCtx.measureText(text).width;
  }

  // Le contenu des nœuds markmap est du HTML : on n'en garde que le texte
  function stripHtml(html) {
    var div = document.createElement('div');
    div.innerHTML = html == null ? '' : String(html);
    return (div.textContent || '').trim();
  }

  // Échéance du nœud : null, 'done' (terminé), 'overdue', 'week' (d'ici
  // 7 jours, aujourd'hui compris) ou 'later'. Dates ISO en heure locale.
  function dueState(node) {
    var p = node.payload || {};
    var due = p.style && p.style.due;
    if (!due) return null;
    if (p.progress ? p.progress.value === 100 : /^\[[xX]\]/.test(stripHtml(node.content))) return 'done';
    function iso(days) {
      var d = new Date();
      d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    return due < iso(0) ? 'overdue' : due <= iso(7) ? 'week' : 'later';
  }
  window.mindmapDueState = dueState; // filtre d'échéance (view-state)
  var DUE_COLORS = { overdue: '#b91c1c', week: '#b45309', later: '#475569', done: '#475569' };
  var DUE_TEXT = { overdue: 'en retard', week: 'dans les 7 jours', later: '', done: 'terminé' };
  function dueLabel(due) { return due.split('-').reverse().join('/'); }

  // Même couleur pour une étiquette partout dans la carte
  var TAG_COLORS = ['#0f766e', '#6d28d9', '#be185d', '#1d4ed8', '#3f6212', '#9a3412'];
  function tagColor(tag) {
    var h = 0;
    for (var i = 0; i < tag.length; i++) h = (h * 31 + tag.charCodeAt(i)) >>> 0;
    return TAG_COLORS[h % TAG_COLORS.length];
  }

  function displayLabel(node) {
    var progress = node.payload && node.payload.progress;
    var text = stripHtml(node.content);
    // les étiquettes de fin de titre sont affichées en badges
    ((node.payload && node.payload.tailTags) || []).slice().reverse().forEach(function (tag) {
      if (text.endsWith(tag)) text = text.slice(0, -tag.length).trimEnd();
    });
    return text.replace(/^\[([ xX])\]\s*/, function (_, checked) {
      var value = progress ? progress.value : checked.toLowerCase() === 'x' ? 100 : 0;
      return (value === 100 ? '☑' : value === 0 ? '☐' : '◩') + ' ';
    });
  }

  function metadataLabel(node) {
    var progress = node.payload && node.payload.progress;
    var style = node.payload && node.payload.style;
    var cost = node.payload && node.payload.cost;
    var parts = [];
    if (progress) {
      var progressIcon = progress.value === 0 ? '○' : progress.value < 35 ? '◔' :
        progress.value < 65 ? '◑' : progress.value < 100 ? '◕' : '●';
      parts.push(progressIcon + ' ' + progress.value + ' %');
    }
    if (cost && cost.value !== null) parts.push('¤ ' + String(cost.value).replace('.', ','));
    var badges = [];
    function badge(cls, text, fill, width) {
      badges.push({ cls: cls, text: text, fill: fill, width: width || Math.ceil(textWidth(text, '600 11px sans-serif')) + 12 });
    }
    if (style && style.priority) {
      badge('mm-priority', '⚑ ' + style.priority, PRIORITY_COLORS[style.priority - 1], PRIORITY_W);
    }
    if (style && style.due) {
      var state = dueState(node);
      badge('mm-due mm-due-' + state, '⏲ ' + dueLabel(style.due), DUE_COLORS[state]);
    }
    ((node.payload && node.payload.tailTags) || []).forEach(function (tag) { badge('mm-tag', tag, tagColor(tag)); });
    if (!parts.length && !badges.length) return null;
    var width = badges.reduce(function (sum, b) { return sum + b.width + 4; }, 0);
    return { text: parts.join('   '), badges: badges, badgesWidth: width };
  }

  function accessibleLabel(node) {
    var label = stripHtml(node.content);
    var progress = node.payload && node.payload.progress;
    var style = node.payload && node.payload.style;
    var cost = node.payload && node.payload.cost;
    if (progress) label += ', progression ' + progress.value + ' %';
    if (style && style.priority) label += ', priorité ' + style.priority;
    if (style && style.due) {
      var due = DUE_TEXT[dueState(node)];
      label += ', échéance ' + dueLabel(style.due) + (due ? ' (' + due + ')' : '');
    }
    if (cost && cost.value !== null) label += ', coût ' + String(cost.value).replace('.', ',');
    return label;
  }

  function paletteFrom(jsonOptions) {
    var c = jsonOptions && jsonOptions.color;
    return c && c.length ? c : d3.schemeTableau10;
  }

  /* ------------------------------------------------------------------ */
  /* Style commun des boîtes de nœud (mêmes règles dans les 4 layouts)   */
  /* ------------------------------------------------------------------ */
  var ROOT_FILL = '#4a72a8'; // couleur neutre de la boîte racine
  var PAD_X = 12;            // marge interne horizontale d'une boîte
  var META_H = 24;
  var META_FONT = '11px sans-serif';
  var PRIORITY_W = 30;
  var PRIORITY_COLORS = ['#b91c1c', '#b45309', '#786000', '#1d4ed8', '#475569'];

  function nodeWidth(label, metadata, font) {
    var metaWidth = metadata ? textWidth(metadata.text, META_FONT) +
      (metadata.badges.length ? metadata.badgesWidth + (metadata.text ? 2 : -4) : 0) : 0;
    return Math.ceil(Math.max(textWidth(label, font), metaWidth)) + 2 * PAD_X;
  }
  function nodeHeight(base, metadata) { return base + (metadata ? META_H : 0); }
  function drawMetadata(group, metadata, x, y, width, fill) {
    if (!metadata) return;
    var lighter = d3.interpolateRgb(fill, '#ffffff')(0.72);
    group.append('rect')
      .attr('class', 'mm-metadata-panel')
      .attr('x', x + 3).attr('y', y + 1)
      .attr('width', width - 6).attr('height', META_H - 4)
      .attr('rx', 5).attr('fill', lighter);
    var left = x + 5;
    metadata.badges.forEach(function (b) {
      var badge = group.append('g').attr('class', b.cls)
        .attr('aria-hidden', 'true').attr('pointer-events', 'none');
      badge.append('rect')
        .attr('x', left).attr('y', y + 3)
        .attr('width', b.width).attr('height', META_H - 8)
        .attr('rx', 6).attr('fill', b.fill);
      badge.append('text')
        .attr('x', left + b.width / 2).attr('y', y + (META_H - 2) / 2)
        .attr('dy', '0.33em').attr('text-anchor', 'middle')
        .attr('font-family', 'sans-serif').attr('font-size', 11)
        .attr('font-weight', 600).attr('fill', '#ffffff')
        .text(b.text);
      left += b.width + 4;
    });
    if (metadata.text) {
      group.append('text')
        .attr('class', 'mm-metadata')
        .attr('x', x + width / 2 + metadata.badgesWidth / 2)
        .attr('y', y + (META_H - 2) / 2)
        .attr('dy', '0.33em').attr('text-anchor', 'middle')
        .attr('font-family', 'sans-serif').attr('font-size', 11)
        .attr('fill', textColorFor(lighter)).text(metadata.text);
    }
  }

  function fontForDepth(depth) {
    if (depth === 0) return '600 16px sans-serif';
    return depth === 1 ? '600 13px sans-serif' : '12px sans-serif';
  }
  function boxHForDepth(depth) {
    return depth === 0 ? 38 : depth === 1 ? 30 : 26;
  }
  // texte sombre sur fond clair, blanc sur fond saturé
  function textColorFor(fill) {
    var c = d3.rgb(fill);
    return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b > 145 ? '#1b1b1b' : '#ffffff';
  }

  var NOTE_ICON = '📝'; // 📝 : le nœud a du texte libre (note)

  // Texte libre de la section du nœud (payload.notes posé par parse()),
  // pour un datum d3.hierarchy ou un nœud markmap brut
  function noteOf(datum) {
    var n = datum && datum.payload ? datum : datum && datum.data ? datum.data : null;
    return n && n.payload && n.payload.notes ? n.payload.notes : null;
  }

  // Attributs de style du nœud (commentaire <!-- {...} --> en fin de
  // titre, lus par parse() dans payload.style) : { color?, fold? }
  function styleOf(datum) {
    var n = datum && datum.payload ? datum : datum && datum.data ? datum.data : null;
    return (n && n.payload && n.payload.style) || {};
  }

  // Couleurs proposées dans le menu contextuel pour l'attribut color
  var STYLE_COLORS = ['#4c6ef5', '#37b24d', '#f59f00', '#f03e3e', '#7048e8', '#0ca678', '#e64980', '#868e96'];

  // Couleur de la boîte d'un nœud d3.hierarchy (parents traités avant les
  // enfants) : couleur propre (attribut color), sinon racine neutre, palette
  // pour le niveau 1, couleur du parent au-delà. Une couleur propre est
  // donc héritée par toute sa branche.
  function fillFor(d, palette) {
    var own = styleOf(d).color;
    if (own) return own;
    if (d.depth === 0) return ROOT_FILL;
    if (d.depth === 1) return palette[d.parent.children.indexOf(d) % palette.length];
    return d.parent.fill;
  }

  // Note mise en forme (HTML produit par parse(), images comprises) ;
  // à défaut, le texte brut échappé
  function noteHtmlOf(datum) {
    var n = datum && datum.payload ? datum : datum && datum.data ? datum.data : null;
    if (!n || !n.payload) return null;
    if (n.payload.notesHtml) return n.payload.notesHtml;
    if (!n.payload.notes) return null;
    var div = document.createElement('div');
    div.textContent = n.payload.notes;
    return '<p>' + div.innerHTML.split('\n').join('<br>') + '</p>';
  }

  /* Survol de l'icône de note : aperçu réduit (texte compact, images en  */
  /* vignettes, tronqué). Clic : fenêtre modale avec la note complète.    */
  var noteTip = null;
  function hideNoteTip() {
    if (noteTip) { noteTip.remove(); noteTip = null; }
  }
  function moveNoteTip(e) {
    if (!noteTip) return;
    var w = noteTip.offsetWidth || 320, h = noteTip.offsetHeight || 200;
    var x = e.clientX + 14, y = e.clientY + 14;
    if (x + w > window.innerWidth - 8) x = Math.max(8, e.clientX - w - 14);
    if (y + h > window.innerHeight - 8) y = Math.max(8, e.clientY - h - 14);
    noteTip.style.left = x + 'px';
    noteTip.style.top = y + 'px';
  }
  function showNoteTip(datum, e, clickable) {
    hideNoteTip();
    var html = noteHtmlOf(datum);
    if (!html) return;
    noteTip = document.createElement('div');
    noteTip.className = 'mm-note-tip';
    var body = document.createElement('div');
    body.className = 'mm-note-tip-body';
    body.innerHTML = html;
    noteTip.appendChild(body);
    if (clickable) {
      var hint = document.createElement('div');
      hint.className = 'mm-note-tip-hint';
      hint.textContent = 'Cliquer pour ouvrir la note';
      noteTip.appendChild(hint);
    }
    document.body.appendChild(noteTip);
    moveNoteTip(e);
  }

  function closeNoteModal() {
    var open = document.querySelector('.mm-note-modal');
    if (open) open.remove();
    document.removeEventListener('keydown', noteModalKey, true);
  }
  function noteModalKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); closeNoteModal(); }
  }
  function openNoteModal(datum) {
    closeNoteModal();
    hideNoteTip();
    var html = noteHtmlOf(datum);
    if (!html) return;
    var n = datum.payload ? datum : datum.data;
    var overlay = document.createElement('div');
    overlay.className = 'mm-note-modal';
    var panel = document.createElement('div');
    panel.className = 'mm-note-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    var head = document.createElement('div');
    head.className = 'mm-note-head';
    var title = document.createElement('span');
    title.className = 'mm-note-title';
    title.textContent = stripHtml(n.content);
    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'mm-note-close';
    close.title = 'Fermer (Échap)';
    close.textContent = '×';
    close.addEventListener('click', closeNoteModal);
    head.appendChild(title);
    head.appendChild(close);
    var body = document.createElement('div');
    body.className = 'mm-note-body';
    body.innerHTML = html;
    // liens de la note : ouverts comme ceux des nœuds (webview : relayés)
    body.addEventListener('click', function (e) {
      var a = e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      e.preventDefault();
      openExternal(a.getAttribute('href'));
    });
    panel.appendChild(head);
    panel.appendChild(body);
    overlay.appendChild(panel);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) closeNoteModal(); });
    document.addEventListener('keydown', noteModalKey, true);
    document.body.appendChild(overlay);
    close.focus();
  }

  // Branche l'aperçu au survol et (si clickable) la modale au clic sur une
  // sélection d3 dont le datum est le nœud. stopPropagation : le clic ne
  // plie pas la branche.
  function bindNote(sel, clickable) {
    if (clickable === undefined) clickable = true;
    sel.on('mouseenter.note', function (e, d) { showNoteTip(d, e, clickable); })
      .on('mousemove.note', moveNoteTip)
      .on('mouseleave.note', hideNoteTip);
    if (clickable) {
      sel.style('cursor', 'pointer')
        .on('click.note', function (e, d) {
          e.stopPropagation();
          openNoteModal(d);
        });
    }
  }

  var LINK_ICON = '🔗'; // 🔗 : le titre contient un lien markdown [texte](url)

  // Premier lien du contenu HTML du nœud (markmap convertit déjà
  // [texte](url) en <a href="url">), pour un datum d3.hierarchy ou un
  // nœud markmap brut
  function linkOf(datum) {
    var n = datum && datum.payload ? datum : datum && datum.data ? datum.data : null;
    if (!n || !n.content) return null;
    var div = document.createElement('div');
    div.innerHTML = String(n.content);
    var a = div.querySelector('a[href]');
    return a ? a.getAttribute('href') : null;
  }

  // Ouvre un lien cliqué dans la vue. window.open() est bloqué dans une
  // webview VSCode (sandbox) : index.ts y pose window.mindmapOpenLink,
  // qui relaie l'ouverture à l'extension via postMessage. En navigateur
  // (mode serve, ou HTML statique), on retombe sur window.open normal.
  function openExternal(href) {
    if (typeof window.mindmapOpenLink === 'function') window.mindmapOpenLink(href);
    else window.open(href, '_blank', 'noopener');
  }
  // exposée pour l'attribut onclick inline du renderer tree, qui n'a pas
  // accès aux fonctions déclarées dans cette fermeture
  window.mindmapOpenExternal = openExternal;

  function makeZoomable(svg, g) {
    var zoom = d3.zoom().scaleExtent([0.1, 4]).on('zoom', function (e) {
      g.attr('transform', e.transform);
    });
    svg.call(zoom).on('dblclick.zoom', null);
    svg.node().__mmZoom = zoom; // centrage sur un nœud (clavier, recherche)
    return zoom;
  }

  // Cadre la vue sur le dessin complet (rendu initial uniquement :
  // ensuite le zoom de l'utilisateur est conservé entre deux mises à jour)
  function fitToView(svgNode, g, zoom) {
    var bbox = g.node().getBBox();
    if (!bbox.width || !bbox.height) return;
    var w = svgNode.clientWidth || 800;
    var h = svgNode.clientHeight || 600;
    var scale = Math.min(w / (bbox.width + 60), h / (bbox.height + 60), 1.5);
    var tx = w / 2 - (bbox.x + bbox.width / 2) * scale;
    var ty = h / 2 - (bbox.y + bbox.height / 2) * scale;
    d3.select(svgNode).call(zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(scale));
  }

  // Pliage au clic sans gêner le double-clic (renommage). Un double-clic
  // commence par deux clics, et plier une branche recalcule toute la
  // disposition : le nœud se déplace, le second clic tomberait ailleurs.
  //  - le pliage d'un clic simple attend FOLD_DELAY ; un second clic
  //    (e.detail >= 2) arrivé entre-temps l'annule : rien ne bouge
  //  - double-clic plus lent : le pliage a eu lieu, le second clic l'annule
  //    après coup (après le dblclick, qui vise le nœud du premier clic :
  //    voir attachEditing)
  // Un clic sans detail (déclenché par script) plie immédiatement.
  // Un « foldClicker » par renderer : l'état est commun à tous ses nœuds.
  // Le second clic est capté sur le svg entier (il peut tomber sur une
  // feuille, la racine ou le fond une fois la disposition recalculée).
  var FOLD_DELAY = 250;
  // Ctrl/Cmd + clic sur un bouton +/− : déplie toute la branche (ailleurs
  // sur le nœud, Ctrl + clic mène au titre : voir mindmapNavigation.attach)
  function isBranchClick(e) {
    return !!(e && (e.ctrlKey || e.metaKey) && e.target && e.target.closest && e.target.closest('.mm-fold'));
  }
  function foldClicker(svg) {
    var pending = null; // pliage en attente
    var done = null;    // dernier pliage appliqué : { apply, time }
    svg.on('click.foldcancel', function (e) {
      if (isBranchClick(e)) {
        // remplace le pliage d'un clic simple qui précède, sans l'annuler
        if (pending) { clearTimeout(pending); pending = null; }
        done = null;
        return;
      }
      if (e.detail < 2) return;
      if (pending) { clearTimeout(pending); pending = null; return; }
      if (done && Date.now() - done.time < 1000) {
        var undo = done.apply;
        done = null;
        setTimeout(undo, 0); // après le dblclick
      }
    }, true);
    return function (e, apply) {
      if (!e || !e.detail) { apply(); return; }
      if (e.detail >= 2) return; // traité par click.foldcancel
      if (pending) clearTimeout(pending);
      pending = setTimeout(function () {
        pending = null;
        apply();
        done = { apply: apply, time: Date.now() };
      }, FOLD_DELAY);
    };
  }

  // Position horizontale en colonnes : une colonne par profondeur et par
  // côté (d.side : 1 à droite, -1 à gauche), aussi large que sa plus large
  // boîte. Chaîner chaque enfant au bord de son propre parent faisait
  // chevaucher ses enfants avec un frère plus large du parent, à la même
  // hauteur. Pose d.bx (bord gauche de la boîte) ; root.bx doit être posé.
  function layoutColumns(root, gap) {
    var maxW = {}; // 'côté:profondeur' -> largeur de la plus large boîte
    root.each(function (d) {
      if (!d.parent) return;
      var k = d.side + ':' + d.depth;
      maxW[k] = Math.max(maxW[k] || 0, d.w);
    });
    var edge = {}; // 'côté:profondeur' -> bord de la colonne côté racine
    root.each(function (d) { // parcours en largeur : colonne parente déjà posée
      if (!d.parent) return;
      var k = d.side + ':' + d.depth;
      if (edge[k] == null) {
        var pk = d.side + ':' + (d.depth - 1);
        if (d.depth === 1) edge[k] = d.side === 1 ? root.bx + root.w + gap : root.bx - gap;
        else edge[k] = d.side === 1 ? edge[pk] + maxW[pk] + gap : edge[pk] - maxW[pk] - gap;
      }
      // à droite, boîte alignée sur le bord gauche de la colonne ; à gauche,
      // sur son bord droit (toujours côté parent)
      d.bx = d.side === 1 ? edge[k] : edge[k] - d.w;
    });
  }

  function destroyer(svg) {
    return function () {
      svg.on('.zoom', null);
      svg.on('.foldcancel', null);
      hideNoteTip();
      svg.attr('data-sibling-axis', null);
      svg.selectAll('*').remove();
    };
  }

  // Clé stable par nœud : chemin des textes depuis la racine
  // (les doublons entre frères sont suffixés #1, #2, ...).
  // Sert à conserver l'état de pliage pendant l'édition live.
  function assignKeys(all) {
    all.forEach(function (d) {
      if (d.data.payload && typeof d.data.payload.viewKey === 'string') {
        d.key = d.data.payload.viewKey;
        return;
      }
      var t = stripHtml(d.data.content);
      if (!d.parent) { d.key = t; return; }
      d.parent.seen = d.parent.seen || {};
      var n = d.parent.seen[t] || 0;
      d.parent.seen[t] = n + 1;
      d.key = d.parent.key + '/' + t + (n ? '#' + n : '');
    });
  }

  // Applique expandLevel du frontmatter (premier rendu), puis masque
  // les sous-arbres repliés avant le calcul de la disposition
  // Attribut de style "fold": true -> nœud replié. Appliqué une seule fois
  // par nœud (foldSeen) : l'utilisateur peut ensuite le déplier, et un
  // attribut ajouté pendant l'édition live prend effet immédiatement.
  function applyFolds(all, folded, jsonOptions, isFirst, foldSeen) {
    if (isFirst && jsonOptions && jsonOptions.initialExpandLevel != null) {
      var lvl = jsonOptions.initialExpandLevel;
      all.forEach(function (d) {
        if (d.depth >= lvl && d.children) folded[d.key] = true;
      });
    }
    all.forEach(function (d) {
      var wantsFold = !!styleOf(d).fold;
      if (wantsFold && !foldSeen[d.key] && d.children && d.depth > 0) folded[d.key] = true;
      if (wantsFold) foldSeen[d.key] = true;
      else delete foldSeen[d.key];
    });
    all.forEach(function (d) {
      if (folded[d.key]) d.children = undefined;
    });
  }

  // Pliage piloté par le clavier et la recherche : index ligne du titre ->
  // clé du nœud et clés de ses ancêtres, calculé avant le pliage (tous les
  // nœuds, y compris ceux cachés dans une branche repliée)
  function foldIndex(all) {
    var idx = {};
    all.forEach(function (d) {
      var l = nodeLines(d);
      if (!l) return;
      var anc = [];
      for (var p = d.parent; p; p = p.parent) anc.push(p.key);
      idx[l[0]] = { key: d.key, ancestors: anc, kids: !!(d.data.children && d.data.children.length) };
    });
    return idx;
  }
  function foldControls(folded, foldSeen, getIndex, rerender, fit) {
    return {
      getFolds: function () { return Object.keys(folded).filter(function (key) { return folded[key]; }); },
      setFolds: function (keys, seenKeys) {
        Object.keys(folded).forEach(function (key) { delete folded[key]; });
        keys.forEach(function (key) { folded[key] = true; });
        if (seenKeys) {
          Object.keys(foldSeen).forEach(function (key) { delete foldSeen[key]; });
          seenKeys.forEach(function (key) { foldSeen[key] = true; });
        }
        rerender();
      },
      // n premiers niveaux dépliés, le reste replié (racine = niveau 0),
      // puis la carte est recentrée sur l'ensemble visible
      expandToLevel: function (n) {
        var idx = getIndex();
        Object.keys(idx).forEach(function (line) {
          var it = idx[line];
          if (!it.kids || !it.ancestors.length) return;
          if (it.ancestors.length >= n) folded[it.key] = true;
          else delete folded[it.key];
        });
        rerender();
        fit();
        return true;
      },
      // déplie les ancêtres de ces nœuds (une ligne ou une liste), un seul
      // rendu ; true si la carte a été redessinée
      reveal: function (lines) {
        var idx = getIndex(), changed = false;
        [].concat(lines).forEach(function (line) {
          var it = idx[line];
          if (!it) return;
          it.ancestors.forEach(function (k) {
            if (folded[k]) { delete folded[k]; changed = true; }
          });
        });
        if (changed) rerender();
        return changed;
      },
      // déplie le nœud et tous ses descendants
      expandBranch: function (key) {
        var idx = getIndex();
        delete folded[key];
        Object.keys(idx).forEach(function (line) {
          if (idx[line].ancestors.indexOf(key) >= 0) delete folded[idx[line].key];
        });
        rerender();
      },
      // plie/déplie le nœud (pas la racine, pas une feuille)
      toggleFold: function (line) {
        var it = getIndex()[line];
        if (!it || !it.kids || !it.ancestors.length) return false;
        if (folded[it.key]) delete folded[it.key];
        else folded[it.key] = true;
        rerender();
        return true;
      },
    };
  }

  /* ------------------------------------------------------------------ */
  /* tree : arbre à sens unique, orienté par jsonOptions.direction,       */
  /* rendu en boîtes colorées (même style que map) chaînées depuis le     */
  /* bord extérieur du parent :                                           */
  /*   right (défaut) / left : chaînage horizontal (bord droit/gauche)    */
  /*   up / down             : chaînage vertical (bord bas/haut),         */
  /*                           frères espacés selon la largeur des boîtes */
  /* Clic sur un nœud : replie/déplie sa branche (racine exclue), état    */
  /* conservé entre deux mises à jour live, comme radial/map.             */
  /* ------------------------------------------------------------------ */
  function treeRenderer(selector) {
    var svg = d3.select(selector);
    var g = svg.append('g');
    var zoom = makeZoomable(svg, g);
    var first = true;
    var folded = {};
    var foldSeen = {}; // nœuds dont l'attribut fold a déjà été appliqué
    var onFoldClick = foldClicker(svg);
    var last = null;
    var index = {}; // voir foldIndex

    var ROW = 38;      // pas fixe entre deux frères en horizontal (right/left)
    var GAP_X = 44;     // marge horizontale entre le bord d'une boîte et la suivante
    var GAP_Y = 40;      // marge verticale entre le bord d'une boîte et la suivante
    var SIB_PAD = 24;     // marge entre deux boîtes voisines en vertical

    function render() {
      var direction = (last.jsonOptions && last.jsonOptions.direction) || 'right';
      var horizontal = direction === 'right' || direction === 'left';
      var palette = paletteFrom(last.jsonOptions);
      // axe le long duquel les frères sont alignés (glisser-déposer)
      svg.attr('data-sibling-axis', horizontal ? 'y' : 'x');

      var h = d3.hierarchy(last.root, function (d) { return d.children; });
      var all = h.descendants();
      assignKeys(all);
      index = foldIndex(all);
      applyFolds(all, folded, last.jsonOptions, first, foldSeen);

      // dimensions des boîtes et couleur par branche de niveau 1
      h.each(function (d) {
        d.label = displayLabel(d.data);
        d.metadata = metadataLabel(d.data);
        d.w = nodeWidth(d.label, d.metadata, fontForDepth(d.depth));
        d.h = nodeHeight(boxHForDepth(d.depth), d.metadata);
        d.fill = fillFor(d, palette);
      });
      function fillOf(d) {
        return d.fill;
      }
      function hasKids(d) {
        return !!(d.data.children && d.data.children.length);
      }
      function isFolded(d) {
        return hasKids(d) && !d.children;
      }
      function toggle(e, d) {
        if (!hasKids(d) || d.depth === 0) return;
        if (isBranchClick(e)) { fc.expandBranch(d.key); return; }
        onFoldClick(e, function () {
          if (folded[d.key]) delete folded[d.key];
          else folded[d.key] = true;
          render();
        });
      }

      var tree = horizontal
        ? d3.tree().nodeSize([ROW, 1]).separation(function (a, b) {
            return (a.h / 2 + b.h / 2 + (a.parent === b.parent ? 8 : 18)) / ROW;
          })
        : d3.tree().nodeSize([1, 1]).separation(function (a, b) {
            return Math.max(a.parent === b.parent ? 40 : 60, a.w / 2 + b.w / 2 + SIB_PAD);
          });
      tree(h);

      // position des boîtes, chaînées depuis le bord extérieur du parent :
      // horizontal -> bx = bord gauche, ry = centre vertical (comme map)
      // vertical   -> cx = centre horizontal, by = bord haut
      if (horizontal) {
        h.bx = -h.w / 2;
        h.each(function (d) { d.ry = d.x; d.side = direction === 'right' ? 1 : -1; });
        layoutColumns(h, GAP_X);
      } else {
        h.by = -h.h / 2;
        h.each(function (d) { d.cx = d.x; });
        h.each(function (d) {
          if (!d.parent) return;
          d.by = direction === 'down'
            ? d.parent.by + d.parent.h + GAP_Y
            : d.parent.by - GAP_Y - d.h;
        });
      }

      g.selectAll('*').remove();

      var linkGen = horizontal
        ? d3.linkHorizontal().x(function (p) { return p[0]; }).y(function (p) { return p[1]; })
        : d3.linkVertical().x(function (p) { return p[0]; }).y(function (p) { return p[1]; });

      g.append('g')
        .selectAll('path')
        .data(h.links())
        .join('path')
        .attr('fill', 'none')
        .attr('stroke', function (l) { return fillOf(l.target); })
        .attr('stroke-opacity', 0.9)
        .attr('stroke-width', function (l) { return l.target.depth === 1 ? 2.5 : 1.6; })
        .attr('d', function (l) {
          var p = l.source, c = l.target;
          if (horizontal) {
            return direction === 'right'
              ? linkGen({ source: [p.bx + p.w, p.ry], target: [c.bx, c.ry] })
              : linkGen({ source: [p.bx, p.ry], target: [c.bx + c.w, c.ry] });
          }
          return direction === 'down'
            ? linkGen({ source: [p.cx, p.by + p.h], target: [c.cx, c.by] })
            : linkGen({ source: [p.cx, p.by], target: [c.cx, c.by + c.h] });
        });

      var node = g.append('g')
        .selectAll('g')
        .data(h.descendants())
        .join('g')
        .classed('mm-priority-dim', function (d) { return !!(d.data.payload && d.data.payload.priorityDim); })
        .attr('transform', function (d) {
          return horizontal
            ? 'translate(' + d.bx + ',' + d.ry + ')'
            : 'translate(' + d.cx + ',' + d.by + ')';
        })
        .style('cursor', function (d) { return hasKids(d) && d.depth !== 0 ? 'pointer' : 'default'; })
        .on('click', toggle);

      node.append('rect')
        .attr('x', function (d) { return horizontal ? 0 : -d.w / 2; })
        .attr('y', function (d) { return horizontal ? -d.h / 2 : 0; })
        .attr('width', function (d) { return d.w; })
        .attr('height', function (d) { return d.h; })
        .attr('rx', function (d) { return d.depth === 0 ? 10 : 8; })
        .attr('fill', fillOf);

      node.append('text')
        .attr('x', function (d) { return horizontal ? PAD_X : 0; })
        .attr('y', function (d) { return (horizontal ? 0 : d.h / 2) - (d.metadata ? META_H / 2 : 0); })
        .attr('dy', '0.33em')
        .attr('text-anchor', function () { return horizontal ? 'start' : 'middle'; })
        .attr('font-family', 'sans-serif')
        .attr('font-size', function (d) { return d.depth === 0 ? 16 : d.depth === 1 ? 13 : 12; })
        .attr('font-weight', function (d) { return d.depth <= 1 ? 600 : 400; })
        .attr('fill', function (d) { return textColorFor(fillOf(d)); })
        .attr('aria-label', function (d) { return accessibleLabel(d.data); })
        .text(function (d) { return d.label; });

      node.each(function (d) {
        drawMetadata(d3.select(this), d.metadata, horizontal ? 0 : -d.w / 2,
          (horizontal ? -d.h / 2 : 0) + boxHForDepth(d.depth), d.w, d.fill);
      });

      // icône de note sous le coin de la boîte, texte en infobulle
      var noted = node.filter(function (d) { return !!noteOf(d); });
      noted.append('text')
        .attr('x', function (d) { return horizontal ? 3 : -d.w / 2 + 3; })
        .attr('y', function (d) { return (horizontal ? d.h / 2 : d.h) + 12; })
        .attr('font-size', 11)
        .text(NOTE_ICON)
        .call(bindNote);

      // icône de lien cliquable (titre contenant [texte](url)) ; décalée
      // à droite de l'icône de note si les deux sont présentes.
      // stopPropagation : évite de déclencher aussi le pliage du nœud.
      var linked = node.filter(function (d) { return !!linkOf(d); });
      linked.append('text')
        .attr('x', function (d) { return (horizontal ? 0 : -d.w / 2) + (noteOf(d) ? 20 : 3); })
        .attr('y', function (d) { return (horizontal ? d.h / 2 : d.h) + 12; })
        .attr('font-size', 11)
        .attr('fill', '#1971c2')
        .style('cursor', 'pointer')
        .text(LINK_ICON)
        .on('click', function (e, d) {
          e.stopPropagation();
          openExternal(linkOf(d));
        })
        .append('title').text(function (d) { return linkOf(d); });

      // bouton +/− au bord extérieur des nœuds pliables (côté où la
      // branche continue, selon la direction choisie)
      var btn = node.filter(function (d) { return hasKids(d) && d.depth !== 0; })
        .append('g')
        .attr('class', 'mm-fold')
        .attr('transform', function (d) {
          if (horizontal) return 'translate(' + (direction === 'right' ? d.w + 9 : -9) + ',0)';
          return 'translate(0,' + (direction === 'down' ? d.h + 9 : -9) + ')';
        });
      btn.append('circle')
        .attr('r', 7)
        .attr('fill', fillOf);
      btn.append('text')
        .attr('dy', '0.34em')
        .attr('text-anchor', 'middle')
        .attr('font-family', 'sans-serif')
        .attr('font-size', 11)
        .attr('font-weight', 700)
        .attr('fill', function (d) { return textColorFor(fillOf(d)); })
        .text(function (d) { return isFolded(d) ? '+' : '−'; });

      if (first) { fitToView(svg.node(), g, zoom); first = false; }
      notifyRendered(svg.node(), last.root);
    }

    var fc = foldControls(folded, foldSeen, function () { return index; }, function () { render(); },
      function () { fitToView(svg.node(), g, zoom); });
    return {
      layout: 'tree',
      setData: function (root, jsonOptions) {
        last = { root: root, jsonOptions: jsonOptions };
        render();
      },
      reveal: fc.reveal,
      toggleFold: fc.toggleFold,
      expandToLevel: fc.expandToLevel,
      getFolds: fc.getFolds,
      setFolds: fc.setFolds,
      fit: function () { fitToView(svg.node(), g, zoom); },
      destroy: destroyer(svg),
    };
  }

  /* ------------------------------------------------------------------ */
  /* radial : arbre en étoile autour de la racine, nœuds en boîtes        */
  /* colorées (même style que map). Les liens suivent une courbe radiale  */
  /* classique, mais les boîtes restent verticales (non tournées) pour    */
  /* rester lisibles à n'importe quel angle — seule leur position         */
  /* (centre) est calculée en coordonnées polaires.                       */
  /* Clic sur un nœud : replie/déplie sa branche. L'état de pliage est   */
  /* conservé entre deux mises à jour live (clé = chemin des titres).    */
  /* ------------------------------------------------------------------ */
  function radialRenderer(selector) {
    var svg = d3.select(selector);
    var g = svg.append('g');
    var zoom = makeZoomable(svg, g);
    var first = true;
    var folded = {}; // clés des nœuds repliés
    var foldSeen = {}; // nœuds dont l'attribut fold a déjà été appliqué
    var onFoldClick = foldClicker(svg);
    var last = null; // dernières données reçues, pour re-rendre au clic
    var index = {}; // voir foldIndex

    function render() {
      var palette = paletteFrom(last.jsonOptions);
      var h = d3.hierarchy(last.root, function (d) { return d.children; });
      var all = h.descendants();
      assignKeys(all);
      index = foldIndex(all);
      applyFolds(all, folded, last.jsonOptions, first, foldSeen);

      h.each(function (d) {
        d.label = displayLabel(d.data);
        d.metadata = metadataLabel(d.data);
        d.w = nodeWidth(d.label, d.metadata, fontForDepth(d.depth));
        d.h = nodeHeight(boxHForDepth(d.depth), d.metadata);
        d.fill = fillFor(d, palette);
      });
      function fillOf(d) {
        return d.fill;
      }
      function hasKids(d) {
        return !!(d.data.children && d.data.children.length);
      }
      function isFolded(d) {
        return hasKids(d) && !d.children;
      }
      function toggle(e, d) {
        if (!hasKids(d)) return;
        if (isBranchClick(e)) { fc.expandBranch(d.key); return; }
        onFoldClick(e, function () {
          if (folded[d.key]) delete folded[d.key];
          else folded[d.key] = true;
          render(); // le zoom est conservé : on ne redessine que le contenu de g
        });
      }

      var maxDepth = 0;
      h.each(function (d) { maxDepth = Math.max(maxDepth, d.depth); });
      var radius = Math.max(260, maxDepth * 190);
      d3.tree()
        .size([2 * Math.PI, radius])
        .separation(function (a, b) {
          return (a.parent === b.parent ? 1.6 : 2.6) / a.depth;
        })(h);

      // centre de chaque boîte en coordonnées cartésiennes (même origine
      // angulaire que l'ancien tracé : -90° pour partir du haut)
      h.each(function (d) {
        if (!d.parent) { d.cx = 0; d.cy = 0; return; }
        var a = d.x - Math.PI / 2;
        d.cx = Math.cos(a) * d.y;
        d.cy = Math.sin(a) * d.y;
      });

      g.selectAll('*').remove();

      g.append('g')
        .selectAll('path')
        .data(h.links())
        .join('path')
        .attr('fill', 'none')
        .attr('stroke', function (l) { return fillOf(l.target); })
        .attr('stroke-opacity', 0.55)
        .attr('stroke-width', 1.6)
        .attr('d', d3.linkRadial()
          .angle(function (d) { return d.x; })
          .radius(function (d) { return d.y; }));

      var node = g.append('g')
        .selectAll('g')
        .data(h.descendants())
        .join('g')
        .classed('mm-priority-dim', function (d) { return !!(d.data.payload && d.data.payload.priorityDim); })
        .attr('transform', function (d) { return 'translate(' + d.cx + ',' + d.cy + ')'; })
        .style('cursor', function (d) { return hasKids(d) ? 'pointer' : 'default'; })
        .on('click', toggle);

      node.append('rect')
        .attr('x', function (d) { return -d.w / 2; })
        .attr('y', function (d) { return -d.h / 2; })
        .attr('width', function (d) { return d.w; })
        .attr('height', function (d) { return d.h; })
        .attr('rx', function (d) { return d.depth === 0 ? 10 : 8; })
        .attr('fill', fillOf);

      node.append('text')
        .attr('text-anchor', 'middle')
        .attr('y', function (d) { return d.metadata ? -META_H / 2 : 0; })
        .attr('dy', '0.33em')
        .attr('font-family', 'sans-serif')
        .attr('font-size', function (d) { return d.depth === 0 ? 16 : d.depth === 1 ? 13 : 12; })
        .attr('font-weight', function (d) { return d.depth <= 1 ? 600 : 400; })
        .attr('fill', function (d) { return textColorFor(fillOf(d)); })
        .attr('aria-label', function (d) { return accessibleLabel(d.data); })
        .text(function (d) { return d.label; });

      node.each(function (d) {
        drawMetadata(d3.select(this), d.metadata, -d.w / 2,
          -d.h / 2 + boxHForDepth(d.depth), d.w, d.fill);
      });

      // icône de note sous le coin de la boîte, texte en infobulle
      var noted = node.filter(function (d) { return !!noteOf(d); });
      noted.append('text')
        .attr('x', function (d) { return -d.w / 2 + 3; })
        .attr('y', function (d) { return d.h / 2 + 12; })
        .attr('font-size', 11)
        .text(NOTE_ICON)
        .call(bindNote);

      // icône de lien cliquable ; stopPropagation évite de déclencher
      // aussi le pliage du nœud
      var linked = node.filter(function (d) { return !!linkOf(d); });
      linked.append('text')
        .attr('x', function (d) { return -d.w / 2 + (noteOf(d) ? 20 : 3); })
        .attr('y', function (d) { return d.h / 2 + 12; })
        .attr('font-size', 11)
        .attr('fill', '#1971c2')
        .style('cursor', 'pointer')
        .text(LINK_ICON)
        .on('click', function (e, d) {
          e.stopPropagation();
          openExternal(linkOf(d));
        })
        .append('title').text(function (d) { return linkOf(d); });

      // bouton +/− au coin inférieur droit de la boîte (position fixe :
      // un point universel "extérieur" n'existe pas dans un rayonnement
      // à 360°, contrairement à tree/map qui ne poussent que d'un côté)
      var btn = node.filter(function (d) { return hasKids(d); })
        .append('g')
        .attr('class', 'mm-fold')
        .attr('transform', function (d) { return 'translate(' + (d.w / 2 + 9) + ',0)'; });
      btn.append('circle')
        .attr('r', 7)
        .attr('fill', fillOf);
      btn.append('text')
        .attr('dy', '0.34em')
        .attr('text-anchor', 'middle')
        .attr('font-family', 'sans-serif')
        .attr('font-size', 11)
        .attr('font-weight', 700)
        .attr('fill', function (d) { return textColorFor(fillOf(d)); })
        .text(function (d) { return isFolded(d) ? '+' : '−'; });

      if (first) { fitToView(svg.node(), g, zoom); first = false; }
      notifyRendered(svg.node(), last.root);
    }

    var fc = foldControls(folded, foldSeen, function () { return index; }, function () { render(); },
      function () { fitToView(svg.node(), g, zoom); });
    return {
      layout: 'radial',
      setData: function (root, jsonOptions) {
        last = { root: root, jsonOptions: jsonOptions };
        render();
      },
      reveal: fc.reveal,
      toggleFold: fc.toggleFold,
      expandToLevel: fc.expandToLevel,
      getFolds: fc.getFolds,
      setFolds: fc.setFolds,
      fit: function () { fitToView(svg.node(), g, zoom); },
      destroy: destroyer(svg),
    };
  }

  /* ------------------------------------------------------------------ */
  /* map : carte mentale classique — racine au centre, branches des      */
  /* deux côtés, nœuds en boîtes arrondies colorées, boutons +/−.        */
  /* Clic sur un nœud : replie/déplie sa branche (état conservé pendant  */
  /* l'édition live, comme en radial).                                   */
  /* ------------------------------------------------------------------ */
  function mapRenderer(selector) {
    var svg = d3.select(selector);
    var g = svg.append('g');
    var zoom = makeZoomable(svg, g);
    var first = true;
    var folded = {};
    var foldSeen = {}; // nœuds dont l'attribut fold a déjà été appliqué
    var onFoldClick = foldClicker(svg);
    var last = null;
    var index = {}; // voir foldIndex

    var GAP_X = 44; // espace horizontal entre un nœud et ses enfants
    var ROW = 38;   // hauteur de rangée

    function render() {
      var palette = paletteFrom(last.jsonOptions);
      var h = d3.hierarchy(last.root, function (d) { return d.children; });
      var all = h.descendants();
      assignKeys(all);
      index = foldIndex(all);
      applyFolds(all, folded, last.jsonOptions, first, foldSeen);

      // dimensions des boîtes et couleur par branche de niveau 1
      h.each(function (d) {
        d.label = displayLabel(d.data);
        d.metadata = metadataLabel(d.data);
        d.w = nodeWidth(d.label, d.metadata, fontForDepth(d.depth));
        d.h = nodeHeight(boxHForDepth(d.depth), d.metadata);
        d.fill = fillFor(d, palette);
      });
      function fillOf(d) {
        return d.fill;
      }
      function hasKids(d) {
        return !!(d.data.children && d.data.children.length);
      }
      function isFolded(d) {
        return hasKids(d) && !d.children;
      }
      function toggle(e, d) {
        if (!hasKids(d) || d.depth === 0) return;
        if (isBranchClick(e)) { fc.expandBranch(d.key); return; }
        onFoldClick(e, function () {
          if (folded[d.key]) delete folded[d.key];
          else folded[d.key] = true;
          render();
        });
      }

      // répartition des branches : à droite jusqu'à la moitié du poids
      // total (nb de nœuds visibles), le reste à gauche
      var kids = h.children || [];
      kids.forEach(function (c) {
        var n = 0;
        c.each(function () { n++; });
        c.weight = n;
      });
      var total = kids.reduce(function (s, c) { return s + c.weight; }, 0);
      var rightKids = [];
      var leftKids = [];
      var acc = 0;
      kids.forEach(function (c) {
        if (acc < total / 2) { rightKids.push(c); acc += c.weight; }
        else leftKids.push(c);
      });

      // position verticale : un d3.tree par côté, centré sur la racine
      var tree = d3.tree().nodeSize([ROW, 1]).separation(function (a, b) {
        return (a.h / 2 + b.h / 2 + (a.parent === b.parent ? 8 : 18)) / ROW;
      });
      [rightKids, leftKids].forEach(function (sideKids, si) {
        if (!sideKids.length) return;
        h.children = sideKids;
        tree(h);
        var side = si === 0 ? 1 : -1;
        sideKids.forEach(function (c) {
          c.each(function (d) { d.side = side; d.ry = d.x; });
        });
      });
      h.children = kids;
      h.side = 0;
      h.ry = 0;

      // position horizontale : colonnes par profondeur, de chaque côté
      h.bx = -h.w / 2; // bx = bord gauche de la boîte
      layoutColumns(h, GAP_X);

      g.selectAll('*').remove();

      var linkGen = d3.linkHorizontal()
        .x(function (p) { return p[0]; })
        .y(function (p) { return p[1]; });

      g.append('g')
        .selectAll('path')
        .data(h.links())
        .join('path')
        .attr('fill', 'none')
        .attr('stroke', function (l) { return fillOf(l.target); })
        .attr('stroke-opacity', 0.9)
        .attr('stroke-width', function (l) { return l.target.depth === 1 ? 2.5 : 1.6; })
        .attr('d', function (l) {
          var p = l.source;
          var c = l.target;
          return c.side === 1
            ? linkGen({ source: [p.bx + p.w, p.ry], target: [c.bx, c.ry] })
            : linkGen({ source: [p.bx, p.ry], target: [c.bx + c.w, c.ry] });
        });

      var node = g.append('g')
        .selectAll('g')
        .data(h.descendants())
        .join('g')
        .classed('mm-priority-dim', function (d) { return !!(d.data.payload && d.data.payload.priorityDim); })
        .attr('transform', function (d) {
          return 'translate(' + d.bx + ',' + d.ry + ')';
        })
        .style('cursor', function (d) {
          return hasKids(d) && d.depth !== 0 ? 'pointer' : 'default';
        })
        .on('click', toggle);

      node.append('rect')
        .attr('x', 0)
        .attr('y', function (d) { return -d.h / 2; })
        .attr('width', function (d) { return d.w; })
        .attr('height', function (d) { return d.h; })
        .attr('rx', function (d) { return d.depth === 0 ? 10 : 8; })
        .attr('fill', fillOf);

      node.append('text')
        .attr('x', PAD_X)
        .attr('y', function (d) { return d.metadata ? -META_H / 2 : 0; })
        .attr('dy', '0.33em')
        .attr('font-family', 'sans-serif')
        .attr('font-size', function (d) { return d.depth === 0 ? 16 : d.depth === 1 ? 13 : 12; })
        .attr('font-weight', function (d) { return d.depth <= 1 ? 600 : 400; })
        .attr('fill', function (d) { return textColorFor(fillOf(d)); })
        .attr('aria-label', function (d) { return accessibleLabel(d.data); })
        .text(function (d) { return d.label; });

      node.each(function (d) {
        drawMetadata(d3.select(this), d.metadata, 0,
          -d.h / 2 + boxHForDepth(d.depth), d.w, d.fill);
      });

      // icône de note sous le coin de la boîte, texte en infobulle
      var noted = node.filter(function (d) { return !!noteOf(d); });
      noted.append('text')
        .attr('x', 3)
        .attr('y', function (d) { return d.h / 2 + 12; })
        .attr('font-size', 11)
        .text(NOTE_ICON)
        .call(bindNote);

      // icône de lien cliquable (titre contenant [texte](url)) ; décalée
      // à droite de l'icône de note si les deux sont présentes.
      // stopPropagation : évite de déclencher aussi le pliage du nœud.
      var linked = node.filter(function (d) { return !!linkOf(d); });
      linked.append('text')
        .attr('x', function (d) { return noteOf(d) ? 20 : 3; })
        .attr('y', function (d) { return d.h / 2 + 12; })
        .attr('font-size', 11)
        .attr('fill', '#1971c2')
        .style('cursor', 'pointer')
        .text(LINK_ICON)
        .on('click', function (e, d) {
          e.stopPropagation();
          openExternal(linkOf(d));
        })
        .append('title').text(function (d) { return linkOf(d); });

      // bouton +/− au bord extérieur des nœuds pliables
      var btn = node.filter(function (d) { return hasKids(d) && d.depth !== 0; })
        .append('g')
        .attr('class', 'mm-fold')
        .attr('transform', function (d) {
          return 'translate(' + (d.side === 1 ? d.w + 9 : -9) + ',0)';
        });
      btn.append('circle')
        .attr('r', 7)
        .attr('fill', fillOf);
      btn.append('text')
        .attr('dy', '0.34em')
        .attr('text-anchor', 'middle')
        .attr('font-family', 'sans-serif')
        .attr('font-size', 11)
        .attr('font-weight', 700)
        .attr('fill', function (d) { return textColorFor(fillOf(d)); })
        .text(function (d) { return isFolded(d) ? '+' : '−'; });

      if (first) { fitToView(svg.node(), g, zoom); first = false; }
      notifyRendered(svg.node(), last.root);
    }

    var fc = foldControls(folded, foldSeen, function () { return index; }, function () { render(); },
      function () { fitToView(svg.node(), g, zoom); });
    return {
      layout: 'map',
      setData: function (root, jsonOptions) {
        last = { root: root, jsonOptions: jsonOptions };
        render();
      },
      reveal: fc.reveal,
      toggleFold: fc.toggleFold,
      expandToLevel: fc.expandToLevel,
      getFolds: fc.getFolds,
      setFolds: fc.setFolds,
      fit: function () { fitToView(svg.node(), g, zoom); },
      destroy: destroyer(svg),
    };
  }

  /* ------------------------------------------------------------------ */
  /* fishbone : diagramme d'Ishikawa                                     */
  /*   niveau 1 = grandes arêtes alternées haut/bas                      */
  /*   niveau 2 = lignes horizontales le long de l'arête                 */
  /*   niveau 3 = sous-détails empilés sous chaque ligne                 */
  /*   (au-delà : non affiché — un fishbone se lit sur 3 niveaux)        */
  /* ------------------------------------------------------------------ */
  function fishboneRenderer(selector) {
    var svg = d3.select(selector);
    var g = svg.append('g');
    var zoom = makeZoomable(svg, g);
    var first = true;

    var FONT_LEAF = '12px sans-serif';
    var FONT_SUB = '11px sans-serif';
    var FONT_CAT = '600 13px sans-serif';
    var FONT_ROOT = '600 15px sans-serif';
    var LEAF_DY = 30; // espace vertical entre deux arêtes secondaires
    var TAN = Math.tan(62 * Math.PI / 180); // pente des grandes arêtes

    return {
      layout: 'fishbone',
      setData: function (root, jsonOptions) {
        var palette = paletteFrom(jsonOptions);
        var title = displayLabel(root) || 'Mindmap';
        var rootMetadata = metadataLabel(root);
        var titleLink = linkOf(root);
        var titleDisplay = title + (titleLink ? ' ' + LINK_ICON : '');

        var cats = (root.children || []).map(function (cat, i) {
          var leaves = (cat.children || []).map(function (leaf) {
            return {
              label: displayLabel(leaf) + (noteOf(leaf) ? ' ' + NOTE_ICON : '') +
                (linkOf(leaf) ? ' ' + LINK_ICON : ''),
              metadata: metadataLabel(leaf),
              notes: noteOf(leaf),
              link: linkOf(leaf),
              node: leaf,
              subs: (leaf.children || []).map(function (s) {
                return {
                  node: s,
                  label: displayLabel(s) + (noteOf(s) ? ' ' + NOTE_ICON : '') +
                    (linkOf(s) ? ' ' + LINK_ICON : ''),
                  metadata: metadataLabel(s),
                  link: linkOf(s),
                };
              }),
            };
          });
          // position de chaque feuille le long de l'arête, en réservant
          // la place de ses sous-détails avant la feuille suivante
          var acc = 0;
          var pos = [];
          leaves.forEach(function (lf) {
            var leafHeight = nodeHeight(boxHForDepth(2), lf.metadata);
            acc += leafHeight / 2 + 4;
            pos.push(acc);
            var end = acc + leafHeight / 2;
            lf.subs.forEach(function (sub) {
              var subHeight = nodeHeight(22, sub.metadata);
              sub.offset = end + 4 + subHeight / 2 - acc;
              end += 4 + subHeight;
            });
            acc = end;
          });
          return {
            node: cat,
            label: displayLabel(cat) + (noteOf(cat) ? ' ' + NOTE_ICON : '') +
              (linkOf(cat) ? ' ' + LINK_ICON : ''),
            metadata: metadataLabel(cat),
            notes: noteOf(cat),
            link: linkOf(cat),
            color: styleOf(cat).color || palette[i % palette.length],
            side: i % 2 === 0 ? -1 : 1, // -1 : au-dessus de la colonne
            pair: Math.floor(i / 2),
            leaves: leaves,
            pos: pos,
            dyTotal: Math.max(acc + LEAF_DY, 2 * LEAF_DY),
          };
        });

        // espacement entre paires d'arêtes : assez large pour que les
        // textes d'une catégorie n'empiètent pas sur la voisine
        var step = 140;
        cats.forEach(function (c) {
          c.leaves.forEach(function (lf) {
            step = Math.max(step, nodeWidth(lf.label, lf.metadata, FONT_LEAF) + 42);
            lf.subs.forEach(function (s) {
              step = Math.max(step, nodeWidth(s.label, s.metadata, FONT_SUB) + 46);
            });
          });
          step = Math.max(step, nodeWidth(c.label, c.metadata, FONT_CAT) + 16);
        });

        g.selectAll('*').remove();

        var pairs = Math.max(1, Math.ceil(cats.length / 2));
        var headX = 40;
        var tailX = -(pairs - 1) * step - step * 0.75;

        // colonne vertébrale et pointe de flèche vers la tête
        g.append('line')
          .attr('x1', tailX).attr('y1', 0)
          .attr('x2', headX).attr('y2', 0)
          .attr('stroke', '#999999').attr('stroke-width', 2.5);
        g.append('path')
          .attr('d', 'M ' + headX + ' 0 L ' + (headX - 12) + ' -6 L ' + (headX - 12) + ' 6 Z')
          .attr('fill', '#999999');

        // tête : le sujet, en boîte colorée comme la racine des autres layouts
        var rootFill = styleOf(root).color || ROOT_FILL;
        var rootW = nodeWidth(titleDisplay, rootMetadata, FONT_ROOT);
        var rootH = nodeHeight(boxHForDepth(0), rootMetadata);
        // chaque nœud (boîte + texte) dans un <g> portant son nœud markmap :
        // navigation, renommage, menu et glisser-déposer le retrouvent
        var rootG = g.append('g').datum(root).classed('mm-priority-dim', !!(root.payload && root.payload.priorityDim));
        rootG.append('rect')
          .attr('x', headX + 10).attr('y', -rootH / 2)
          .attr('width', rootW).attr('height', rootH).attr('rx', 10)
          .attr('fill', rootFill);
        var titleText = rootG.append('text')
          .attr('x', headX + 10 + rootW / 2).attr('y', rootMetadata ? -META_H / 2 : 0)
          .attr('dy', '0.33em').attr('text-anchor', 'middle')
          .attr('font-family', 'sans-serif').attr('font-size', 15).attr('font-weight', 600)
          .attr('fill', textColorFor(rootFill))
          .attr('aria-label', accessibleLabel(root))
          .text(titleDisplay);
        drawMetadata(rootG, rootMetadata, headX + 10, -rootH / 2 + boxHForDepth(0), rootW, rootFill);
        if (titleLink) {
          titleText.style('cursor', 'pointer')
            .on('click', function () { openExternal(titleLink); })
            .append('title').text(titleLink);
        }

        var SUB_H = 22; // boîte des sous-détails, plus petite que celle des causes

        cats.forEach(function (c) {
          var x0 = -c.pair * step;
          var s = c.side;
          var tipX = x0 - c.dyTotal / TAN;
          var tipY = s * c.dyTotal;
          var cg = g.append('g');
          var textColor = textColorFor(c.color);

          cg.append('line')
            .attr('x1', x0).attr('y1', 0)
            .attr('x2', tipX).attr('y2', tipY)
            .attr('stroke', c.color).attr('stroke-width', 2);

          // boîte de catégorie, centrée sur la pointe de l'arête
          var catW = nodeWidth(c.label, c.metadata, FONT_CAT);
          var catH = nodeHeight(boxHForDepth(1), c.metadata);
          var catCy = tipY + s * (catH / 2 + 1);
          var catG = cg.append('g').datum(c.node).classed('mm-priority-dim', !!(c.node.payload && c.node.payload.priorityDim));
          catG.append('rect')
            .attr('x', tipX - catW / 2).attr('y', catCy - catH / 2)
            .attr('width', catW).attr('height', catH).attr('rx', 8)
            .attr('fill', c.color);
          var catText = catG.append('text')
            .attr('x', tipX).attr('y', catCy - (c.metadata ? META_H / 2 : 0))
            .attr('dy', '0.33em').attr('text-anchor', 'middle')
            .attr('font-family', 'sans-serif').attr('font-size', 13).attr('font-weight', 600)
            .attr('fill', textColor)
            .attr('aria-label', accessibleLabel(c.node))
            .text(c.label);
          drawMetadata(catG, c.metadata, tipX - catW / 2, catCy - catH / 2 + boxHForDepth(1), catW, c.color);
          if (c.notes) bindNote(catText, !c.link);
          if (c.link) {
            catText.style('cursor', 'pointer')
              .on('click', function () { openExternal(c.link); });
          }

          c.leaves.forEach(function (lf, k) {
            var bx = x0 - c.pos[k] / TAN;
            var by = s * c.pos[k];
            var leafW = nodeWidth(lf.label, lf.metadata, FONT_LEAF);
            var leafH = nodeHeight(boxHForDepth(2), lf.metadata);
            var lineEnd = bx - 6; // où le trait rencontre la boîte
            var boxLeft = lineEnd - leafW;
            var leafColor = styleOf(lf.node).color || c.color;

            cg.append('line')
              .attr('x1', bx).attr('y1', by)
              .attr('x2', lineEnd).attr('y2', by)
              .attr('stroke', leafColor).attr('stroke-width', 1.3).attr('stroke-opacity', 0.85);

            var leafG = cg.append('g').datum(lf.node).classed('mm-priority-dim', !!(lf.node.payload && lf.node.payload.priorityDim));
            leafG.append('rect')
              .attr('x', boxLeft).attr('y', by - leafH / 2)
              .attr('width', leafW).attr('height', leafH).attr('rx', 6)
              .attr('fill', leafColor);
            var leafText = leafG.append('text')
              .attr('x', boxLeft + leafW / 2).attr('y', by - (lf.metadata ? META_H / 2 : 0))
              .attr('dy', '0.33em').attr('text-anchor', 'middle')
              .attr('font-family', 'sans-serif').attr('font-size', 12)
              .attr('fill', textColorFor(leafColor))
              .attr('aria-label', accessibleLabel(lf.node))
              .text(lf.label);
            drawMetadata(leafG, lf.metadata, boxLeft, by - leafH / 2 + boxHForDepth(2), leafW, leafColor);
            if (lf.notes) bindNote(leafText, !lf.link);
            if (lf.link) {
              leafText.style('cursor', 'pointer')
                .on('click', function () { openExternal(lf.link); });
            }

            // sous-détails empilés du côté extérieur de la ligne
            lf.subs.forEach(function (sub, j) {
              var subW = nodeWidth(sub.label, sub.metadata, FONT_SUB);
              var subH = nodeHeight(SUB_H, sub.metadata);
              var subCy = by + s * sub.offset;
              var subLeft = lineEnd - subW;
              var subColor = styleOf(sub.node).color || leafColor;
              var subG = cg.append('g').datum(sub.node).classed('mm-priority-dim', !!(sub.node.payload && sub.node.payload.priorityDim));
              subG.append('rect')
                .attr('x', subLeft).attr('y', subCy - subH / 2)
                .attr('width', subW).attr('height', subH).attr('rx', 5)
                .attr('fill', subColor).attr('fill-opacity', 0.6);
              var subText = subG.append('text')
                .attr('x', subLeft + subW / 2).attr('y', subCy - (sub.metadata ? META_H / 2 : 0))
                .attr('dy', '0.32em').attr('text-anchor', 'middle')
                .attr('font-family', 'sans-serif').attr('font-size', 11)
                .attr('fill', textColorFor(subColor))
                .attr('aria-label', accessibleLabel(sub.node))
                .text(sub.label);
              drawMetadata(subG, sub.metadata, subLeft, subCy - subH / 2 + SUB_H, subW, subColor);
              if (noteOf(sub.node)) bindNote(subText, !sub.link);
              if (sub.link) {
                subText.style('cursor', 'pointer')
                  .on('click', function () { openExternal(sub.link); });
              }
            });
          });
        });

        if (first) { fitToView(svg.node(), g, zoom); first = false; }
        notifyRendered(svg.node(), root);
      },
      // pas de pliage en fishbone (tout est affiché, sur 3 niveaux)
      reveal: function () { return false; },
      toggleFold: function () { return false; },
      expandToLevel: function () { fitToView(svg.node(), g, zoom); return false; },
      fit: function () { fitToView(svg.node(), g, zoom); },
      destroy: destroyer(svg),
    };
  }

  /* ------------------------------------------------------------------ */
  /* Navigation nœud <-> lignes source                                   */
  /* Chaque nœud markmap porte payload.lines ("début,fin", 0-based,      */
  /* relatif au contenu après frontmatter). Les éléments SVG créés par   */
  /* d3 gardent leur datum dans __data__ : on s'en sert pour retrouver   */
  /* le nœud sous un clic, ou celui qui correspond à une ligne.          */
  /* ------------------------------------------------------------------ */
  function nodeLines(datum) {
    var n = null;
    if (datum && datum.payload) n = datum; // markmap (tree) : INode direct
    else if (datum && datum.data && datum.data.payload) n = datum.data; // d3.hierarchy
    if (!n || n.payload.lines == null) return null;
    var l = n.payload.lines;
    if (typeof l === 'string') l = l.split(',').map(Number);
    return l;
  }

  // Remonte du DOM cliqué vers l'élément porteur d'un datum de nœud
  function findNode(target) {
    var el = target;
    while (el && el.nodeType === 1) {
      var lines = nodeLines(el.__data__);
      if (lines) return { el: el, lines: lines, datum: el.__data__ };
      el = el.parentNode;
    }
    return null;
  }

  // Texte du nœud pour le champ de renommage : sans les icônes de note
  // et de lien ajoutées au contenu par le renderer tree (.mm-note, .mm-link).
  // Si le titre contient un lien markdown, seul le texte du lien est
  // renvoyé (renameLine ne renomme alors que ce texte, en préservant
  // l'URL et tout texte autour, ex. un emoji en préfixe).
  function labelOf(datum) {
    var div = document.createElement('div');
    div.innerHTML = datum.payload ? datum.content : datum.data.content;
    div.querySelectorAll('.mm-note, .mm-link').forEach(function (el) { el.remove(); });
    var a = div.querySelector('a[href]');
    if (a) return (a.textContent || '').trim();
    return (div.textContent || '').trim();
  }

  // Élément <g> actuel du nœud dont le titre est à la ligne line (la carte a pu
  // être redessinée depuis : pliage, mise à jour live)
  function currentElementFor(svgEl, line) {
    var found = null;
    svgEl.querySelectorAll('g').forEach(function (el) {
      var l = nodeLines(el.__data__);
      if (!found && l && l[0] === line && el.querySelector('rect')) found = el;
    });
    return found;
  }

  // Champ de renommage par-dessus le nœud, puis onRename(ligne du titre,
  // nouveau texte). Entrée/clic ailleurs valide, Échap annule. Utilisé par
  // le double-clic et par « Renommer » du menu contextuel.
  var renameHandler = null; // posé par attachEditing
  function openRename(hit, onRename) {
    var prev = document.querySelector('.mm-edit');
    if (prev) prev.remove();

    var initial = labelOf(hit.datum);
    var rect = hit.el.getBoundingClientRect();
    var input = document.createElement('input');
    input.className = 'mm-edit';
    input.type = 'text';
    input.value = initial;
    input.style.position = 'fixed';
    input.style.left = Math.max(4, rect.left - 2) + 'px';
    input.style.top = Math.max(4, rect.top + rect.height / 2 - 15) + 'px';
    input.style.width = Math.max(160, rect.width + 24) + 'px';
    input.style.font = '13px sans-serif';
    input.style.padding = '5px 8px';
    input.style.border = '2px solid #ff9800';
    input.style.borderRadius = '6px';
    input.style.zIndex = '10';

    var done = false;
    function commit() {
      if (done) return;
      done = true;
      var v = input.value.trim();
      input.remove();
      if (v && v !== initial) onRename(hit.lines[0], v);
    }
    input.addEventListener('keydown', function (ke) {
      ke.stopPropagation();
      if (ke.key === 'Enter') commit();
      else if (ke.key === 'Escape') { done = true; input.remove(); }
    });
    input.addEventListener('blur', commit);
    document.body.appendChild(input);
    input.focus();
    input.select();
  }

  /* ------------------------------------------------------------------ */
  /* Sélection, raccourcis clavier et recherche                          */
  /* Une seule carte par page : l'état est celui du dernier rendu.       */
  /* Les renderers appellent notifyRendered à la fin de chaque dessin    */
  /* (mise à jour live, pliage...) : sélection et résultats de recherche */
  /* sont alors repeints sur les nouveaux éléments.                      */
  /* ------------------------------------------------------------------ */
  var view = { svg: null, root: null, index: {} };
  var afterRender = [];
  var keyOpts = {};
  var selectedLine = null;
  var pendingNew = null; // nœud ajouté attendu (sélection + renommage)
  var NEW_NODE_LABEL = 'Nouveau nœud'; // texte inséré par nodeEdit

  // ligne du titre -> { node, parent } sur l'arbre complet (branches
  // repliées comprises)
  function rawIndex(root) {
    var idx = {};
    (function walk(n, parent) {
      var l = nodeLines(n);
      if (l) idx[l[0]] = { node: n, parent: parent };
      (n.children || []).forEach(function (c) { walk(c, n); });
    })(root, null);
    return idx;
  }

  // Boîte d'un nœud dans le repère de la carte (attributs posés par les
  // renderers : fonctionne aussi avant toute mise en page)
  function nodeBox(el) {
    var rect = el.querySelector('rect');
    var t = /translate\(([^,)]+),([^)]+)\)/.exec(el.getAttribute('transform') || '');
    var w = +rect.getAttribute('width'), h = +rect.getAttribute('height');
    return {
      x: +rect.getAttribute('x') + (t ? +t[1] : 0) + w / 2,
      y: +rect.getAttribute('y') + (t ? +t[2] : 0) + h / 2, w: w, h: h,
    };
  }
  // Point du bord de la boîte en allant de son centre vers p
  function boxEdge(box, p) {
    var dx = p.x - box.x, dy = p.y - box.y;
    var k = Math.min(dx ? box.w / 2 / Math.abs(dx) : Infinity, dy ? box.h / 2 / Math.abs(dy) : Infinity, 1);
    return { x: box.x + dx * k, y: box.y + dy * k };
  }

  // Relations (attributs links -> id) : flèches par-dessus la carte, dans
  // toutes les dispositions. Une extrémité cachée (branche repliée) est
  // remplacée par son plus proche ancêtre visible, en trait plus léger ;
  // une cible absente ou filtrée est ignorée.
  function relationTargets() {
    var byId = {};
    Object.keys(view.index).forEach(function (line) {
      var id = styleOf(view.index[line].node).id;
      if (id && !byId[id]) byId[id] = view.index[line].node;
    });
    return byId;
  }
  function drawRelations() {
    var layer = view.svg.querySelector('g');
    var sources = Object.keys(view.index).filter(function (line) { return styleOf(view.index[line].node).links; });
    if (!layer || !sources.length) return;
    var byId = relationTargets(), shown = {};
    layer.querySelectorAll('g').forEach(function (el) {
      var l = nodeLines(el.__data__);
      if (l && !shown[l[0]] && el.querySelector('rect')) shown[l[0]] = el;
    });
    function visible(node) {
      while (node) {
        var el = shown[lineOf(node)];
        if (el) return el;
        var entry = view.index[lineOf(node)];
        node = entry && entry.parent;
      }
      return null;
    }
    var group = d3.select(layer).append('g').attr('class', 'mm-relations').attr('pointer-events', 'none');
    sources.forEach(function (line) {
      var node = view.index[line].node;
      styleOf(node).links.forEach(function (id) {
        var target = byId[id];
        var from = visible(node), to = target && visible(target);
        if (!from || !to || from === to) return;
        var exact = from === shown[line] && to === shown[lineOf(target)];
        var a = nodeBox(from), b = nodeBox(to);
        // courbe : point de contrôle décalé sur le côté du segment
        var dx = b.x - a.x, dy = b.y - a.y;
        var c = { x: (a.x + b.x) / 2 - dy * 0.25, y: (a.y + b.y) / 2 + dx * 0.25 };
        var p = boxEdge(a, c), q = boxEdge(b, c);
        // voisins presque collés : la courbe contourne les boîtes par le côté
        // (à droite s'ils sont empilés, en dessous s'ils sont côte à côte)
        var gapX = Math.abs(dx) - (a.w + b.w) / 2, gapY = Math.abs(dy) - (a.h + b.h) / 2;
        if (gapX < 0 && gapY < 40) {
          var sy = dy < 0 ? -1 : 1;
          p = { x: a.x + a.w / 2, y: a.y + sy * a.h * 0.35 };
          q = { x: b.x + b.w / 2, y: b.y - sy * b.h * 0.35 };
          c = { x: Math.max(p.x, q.x) + 50, y: (p.y + q.y) / 2 };
        } else if (gapY < 0 && gapX < 40) {
          var sx = dx < 0 ? -1 : 1;
          p = { x: a.x + sx * a.w * 0.35, y: a.y + a.h / 2 };
          q = { x: b.x - sx * b.w * 0.35, y: b.y + b.h / 2 };
          c = { x: (p.x + q.x) / 2, y: Math.max(p.y, q.y) + 50 };
        }
        var angle = Math.atan2(q.y - c.y, q.x - c.x);
        function wing(side) {
          return (q.x - 10 * Math.cos(angle + side * 0.45)) + ' ' + (q.y - 10 * Math.sin(angle + side * 0.45));
        }
        var arrow = group.append('g').attr('class', 'mm-relation').attr('opacity', exact ? 0.9 : 0.45);
        arrow.append('path')
          .attr('d', 'M ' + p.x + ' ' + p.y + ' Q ' + c.x + ' ' + c.y + ' ' + q.x + ' ' + q.y)
          .attr('fill', 'none').attr('stroke', '#e8590c').attr('stroke-width', 2)
          .attr('stroke-dasharray', '7 4');
        arrow.append('path')
          .attr('d', 'M ' + q.x + ' ' + q.y + ' L ' + wing(1) + ' L ' + wing(-1) + ' Z')
          .attr('fill', '#e8590c');
      });
    });
  }

  // « Relier à un autre nœud » : le prochain nœud cliqué est la cible.
  // Écoute en capture sur le document, avant pliage, sélection et glisser.
  var stopLinking = null;
  function startLinking(svgEl, line, onAction) {
    if (stopLinking) stopLinking();
    var source = view.index[line];
    if (!source) return;
    var hint = document.createElement('div');
    hint.className = 'mm-link-hint';
    hint.setAttribute('role', 'status');
    hint.textContent = 'Cliquez sur le nœud à relier à « ' + displayLabel(source.node) + ' » (Échap : annuler)';
    document.body.appendChild(hint);
    svgEl.classList.add('mm-linking');
    function hitOf(e) { return svgEl.contains(e.target) ? findNode(e.target) : null; }
    function onDown(e) { if (hitOf(e)) e.stopPropagation(); }
    function onClick(e) {
      var hit = hitOf(e);
      if (!hit) return;
      e.stopPropagation();
      e.preventDefault();
      stopLinking();
      // le document a pu changer entre-temps : la ligne doit être le même nœud
      var now = view.index[line];
      if (!now || now.node.content !== source.node.content || hit.lines[0] === line) return;
      onAction('link', line, hit.lines[0]);
    }
    function onKey(e) {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      stopLinking();
    }
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
    stopLinking = function () {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
      svgEl.classList.remove('mm-linking');
      hint.remove();
      stopLinking = null;
    };
  }

  function notifyRendered(svgNode, root) {
    view.svg = svgNode;
    view.root = root;
    view.index = rawIndex(root);
    drawRelations();
    afterRender.forEach(function (f) { f(); });
  }

  function renderer() {
    return keyOpts.getRenderer ? keyOpts.getRenderer() : null;
  }
  function elementFor(line) {
    return view.svg && line != null ? currentElementFor(view.svg, line) : null;
  }
  function lineOf(n) {
    var l = n ? nodeLines(n) : null;
    return l ? l[0] : null;
  }
  function isRootEntry(info) {
    return !info.parent || (info.node.payload && info.node.payload.tag === 'h1');
  }

  // Centre la vue sur le nœud (sans changer le zoom). onlyIfHidden : ne
  // bouge pas si le nœud est déjà bien visible. instant : sans animation
  // (un champ de renommage va être posé sur le nœud).
  function centerOn(line, onlyIfHidden, instant) {
    var svgEl = view.svg, el = elementFor(line);
    if (!el || !svgEl.__mmZoom) return;
    var r = (el.querySelector('rect') || el).getBoundingClientRect();
    var s = svgEl.getBoundingClientRect();
    if (!s.width || !s.height) return; // pas de mise en page (tests headless)
    var M = 30;
    if (onlyIfHidden && r.left >= s.left + M && r.right <= s.right - M &&
        r.top >= s.top + M && r.bottom <= s.bottom - M) return;
    var k = d3.zoomTransform(svgEl).k;
    var dx = (s.left + s.width / 2 - (r.left + r.width / 2)) / k;
    var dy = (s.top + s.height / 2 - (r.top + r.height / 2)) / k;
    var target = d3.select(svgEl);
    if (!instant) target = target.transition().duration(250);
    target.call(svgEl.__mmZoom.translateBy, dx, dy);
  }

  function paintSelection() {
    if (!view.svg) return;
    view.svg.querySelectorAll('.mm-selected').forEach(function (el) {
      el.classList.remove('mm-selected');
    });
    var el = elementFor(selectedLine);
    if (el) el.classList.add('mm-selected');
  }
  // center : true (toujours), 'ifHidden', ou absent
  function select(line, center) {
    var changed = line !== selectedLine;
    selectedLine = line;
    paintSelection();
    if (changed) paintMetrics();
    if (line != null && center) centerOn(line, center === 'ifHidden');
  }
  afterRender.push(paintSelection);

  // Nœud de départ quand rien n'est sélectionné : celui surligné depuis
  // l'éditeur (curseur), sinon la racine
  function defaultLine() {
    var active = view.svg && view.svg.querySelector('.mm-active');
    var l = active ? nodeLines(active.__data__) : null;
    if (l) return l[0];
    var r = lineOf(view.root);
    if (r != null) return r;
    var first = view.root && view.root.children && view.root.children[0];
    return lineOf(first);
  }

  // Nœud voisin dans la direction d'une flèche, d'après la position des
  // boîtes à l'écran : marche pour toutes les dispositions. Sans mise en
  // page (rien de mesurable), repli sur la logique de l'arbre : droite =
  // premier enfant, gauche = parent, haut/bas = frère précédent/suivant.
  function boxCenter(el) {
    var r = (el.querySelector('rect') || el).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width };
  }
  function neighbour(line, dir) {
    var from = elementFor(line);
    if (!from) return null;
    var a = boxCenter(from);
    if (a.w) {
      var best = null, bestScore = Infinity, seen = {};
      view.svg.querySelectorAll('g').forEach(function (el) {
        var l = nodeLines(el.__data__);
        if (!l || l[0] === line || seen[l[0]] || !el.querySelector('rect')) return;
        seen[l[0]] = true;
        var b = boxCenter(el);
        var dx = b.x - a.x, dy = b.y - a.y;
        var main = dir === 'right' ? dx : dir === 'left' ? -dx : dir === 'down' ? dy : -dy;
        var side = dir === 'right' || dir === 'left' ? Math.abs(dy) : Math.abs(dx);
        if (main <= 4 || side > main * 2.5) return; // derrière, ou trop de biais
        var score = main + side * 2;
        if (score < bestScore) { bestScore = score; best = l[0]; }
      });
      return best;
    }
    var info = view.index[line];
    if (!info) return null;
    var visible = function (n) { return n && elementFor(lineOf(n)) ? lineOf(n) : null; };
    if (dir === 'right') return visible((info.node.children || [])[0]);
    if (dir === 'left') return visible(info.parent);
    var sibs = info.parent ? info.parent.children : [];
    var i = sibs.indexOf(info.node) + (dir === 'down' ? 1 : -1);
    return visible(sibs[i]);
  }

  // Ajout d'un nœud (clavier ou menu) : une fois la carte mise à jour, le
  // nouveau nœud est sélectionné et son renommage ouvert. Il est reconnu à
  // sa place (dernier enfant, ou frère suivant), au nombre d'enfants passé
  // à +1 et à son texte par défaut.
  function expectNewNode(type, line) {
    var info = view.index[line];
    if (!info) return;
    var parent = type === 'addChild' ? info.node : info.parent;
    if (!parent) return;
    pendingNew = { type: type, line: line, count: (parent.children || []).length, time: Date.now() };
  }
  function resolveNewNode() {
    if (!pendingNew) return;
    if (Date.now() - pendingNew.time > 5000) { pendingNew = null; return; }
    var info = view.index[pendingNew.line];
    if (!info) return;
    var parent = pendingNew.type === 'addChild' ? info.node : info.parent;
    var kids = (parent && parent.children) || [];
    if (kids.length !== pendingNew.count + 1) return;
    var created = pendingNew.type === 'addChild'
      ? kids[kids.length - 1]
      : kids[kids.indexOf(info.node) + 1];
    var line = lineOf(created);
    if (line == null || stripHtml(created.content) !== NEW_NODE_LABEL) return;
    pendingNew = null;
    var r = renderer();
    if (r && r.reveal) r.reveal(line); // parent replié : on le déplie
    select(line);
    centerOn(line, true, true);
    var el = elementFor(line);
    if (el && renameHandler) openRename({ el: el, lines: nodeLines(el.__data__), datum: el.__data__ }, renameHandler);
  }
  afterRender.push(resolveNewNode);

  function renameSelected() {
    var el = elementFor(selectedLine);
    if (!el || !renameHandler) return;
    centerOn(selectedLine, true, true);
    openRename({ el: el, lines: nodeLines(el.__data__), datum: el.__data__ }, renameHandler);
  }

  /* Aide des raccourcis (touche ? ou bouton de la barre d'outils) */
  var KEY_HELP = [
    ['Clic', 'sélectionner un nœud'],
    ['← ↑ → ↓', 'passer au nœud voisin'],
    ['Début', 'revenir à la racine'],
    ['Espace', 'plier / déplier la branche'],
    ['Ctrl+clic sur +', 'déplier toute la branche'],
    ['1  2  3', 'déplier jusqu’au niveau 1, 2 ou 3 et recentrer'],
    ['Ctrl+F ou /', 'rechercher (Entrée : suivant, Maj+Entrée : précédent)'],
    ['M', 'métriques de la carte (ou du nœud sélectionné)'],
    ['Échap', 'désélectionner, fermer'],
  ];
  var KEY_HELP_EDIT = [
    ['Tab', 'ajouter un nœud enfant'],
    ['Entrée', 'ajouter un nœud frère'],
    ['F2', 'renommer'],
    ['Suppr', 'supprimer la branche'],
    ['Alt+glisser', 'copier la branche (Alt+Maj : et la relier à l’original)'],
  ];
  function closeHelp() {
    var open = document.querySelector('.mm-help');
    if (open) { open.remove(); return true; }
    return false;
  }
  function toggleHelp() {
    if (closeHelp()) return;
    var box = document.createElement('div');
    box.className = 'mm-help';
    var title = document.createElement('div');
    title.className = 'mm-help-title';
    title.textContent = 'Raccourcis clavier';
    box.appendChild(title);
    var rows = KEY_HELP.concat(keyOpts.onAction ? KEY_HELP_EDIT : []).concat([['?', 'afficher / masquer cette aide']]);
    rows.forEach(function (row) {
      var line = document.createElement('div');
      var k = document.createElement('kbd');
      k.textContent = row[0];
      var t = document.createElement('span');
      t.textContent = row[1];
      line.appendChild(k);
      line.appendChild(t);
      box.appendChild(line);
    });
    box.addEventListener('click', closeHelp);
    document.body.appendChild(box);
  }

  /* Métriques (touche M ou bouton 📊) : carte entière, ou sous-arbre du */
  /* nœud sélectionné. Recalculées à chaque dessin (édition live, pliage) */
  /* et à chaque changement de sélection. Le calcul (computeMetrics) et   */
  /* la copie en markdown viennent du core, embarqués par renderHtml.     */
  var metrics = { box: null };
  function fmtNum(v) {
    return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, '').replace('.', ',');
  }
  function metricsRoot() {
    var info = selectedLine != null ? view.index[selectedLine] : null;
    return info ? info.node : view.root;
  }
  function closeMetrics() {
    if (!metrics.box) return false;
    metrics.box.remove();
    metrics.box = null;
    return true;
  }
  function copyText(text, done) {
    if (window.mindmapCopyText) { window.mindmapCopyText(text); done(true); return; }
    var fallback = function () {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      ta.remove();
      done(ok);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, fallback);
    } else fallback();
  }
  function paintMetrics() {
    var box = metrics.box;
    var compute = window.mindmapComputeMetrics;
    if (!box) return;
    box.textContent = '';
    var root = metricsRoot();
    if (!root || !compute) {
      box.textContent = 'Métriques indisponibles';
      return;
    }
    var m = compute(root);
    var whole = root === view.root;
    var el = function (tag, cls, text) {
      var e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    };
    // nœud remarquable : cliquable, sélectionne et centre le nœud
    var refEl = function (r, extra) {
      if (!r) return el('span', null, '—');
      var a = el('span', r.line != null ? 'mm-metrics-ref' : null, (r.label || '(sans titre)') + (extra ? ' (' + extra + ')' : ''));
      a.title = r.label;
      if (r.line != null) {
        a.addEventListener('click', function () {
          var rr = renderer();
          if (rr && rr.reveal) rr.reveal(r.line);
          select(r.line, true);
        });
      }
      return a;
    };

    var head = el('div', 'mm-metrics-head');
    head.appendChild(el('span', 'mm-metrics-title', 'Métriques'));
    var copy = el('button', null, 'Copier');
    copy.type = 'button';
    copy.title = 'Copier les métriques en markdown';
    copy.addEventListener('click', function () {
      var fmt = window.mindmapFormatMetrics;
      if (!fmt) return;
      var title = whole ? (m.root.label || document.title) : m.root.label;
      copyText(fmt(m, title), function (ok) {
        copy.textContent = ok ? 'Copié ✓' : 'Échec';
        setTimeout(function () { copy.textContent = 'Copier'; }, 1500);
      });
    });
    head.appendChild(copy);
    var close = el('button', 'mm-metrics-close', '×');
    close.type = 'button';
    close.title = 'Fermer (Échap)';
    close.addEventListener('click', closeMetrics);
    head.appendChild(close);
    box.appendChild(head);

    var scope = el('div', 'mm-metrics-scope');
    if (whole) scope.textContent = 'Carte entière';
    else {
      scope.appendChild(document.createTextNode('Sous-arbre : '));
      scope.appendChild(refEl(m.root));
    }
    box.appendChild(scope);

    var section = function (title, rows) {
      box.appendChild(el('div', 'mm-metrics-section', title));
      var table = el('table', 'mm-metrics-table');
      rows.forEach(function (row) {
        var tr = el('tr');
        tr.appendChild(el('td', null, row[0]));
        var td = el('td', 'mm-metrics-value');
        if (typeof row[1] === 'object') td.appendChild(row[1]);
        else td.textContent = fmtNum(row[1]);
        tr.appendChild(td);
        table.appendChild(tr);
      });
      box.appendChild(table);
    };
    section('Structure', [
      ['Nœuds', m.nodes],
      ['Feuilles', m.leaves],
      ['Nœuds internes', m.internal],
      ['Branches de 1er niveau', m.branches],
      ['Profondeur max', m.maxDepth],
      ['Profondeur moy. des feuilles', m.avgLeafDepth],
      ['Enfants par nœud interne', m.avgBranching],
      ['Le plus d’enfants', refEl(m.maxBranching, m.maxBranching ? m.maxBranching.count : '')],
    ]);
    section('Texte', [
      ['Mots (libellés)', m.words],
      ['Mots par nœud', m.avgWordsPerNode],
      ['Mots par feuille', m.avgWordsPerLeaf],
      ['Libellé le plus long', refEl(m.longest, m.longest ? m.longest.words + ' mots' : '')],
      ['Notes', m.notes],
      ['Mots des notes', m.noteWords],
      ['Mots par note', m.avgWordsPerNote],
    ]);
    section('Contenu', [
      ['Liens', m.links],
      ['Images', m.images],
      ['Blocs de code', m.codeBlocks],
      ['Nœuds colorés', m.colored],
      ['Repliés à l’ouverture', m.folded],
    ]);

    // nœuds par niveau : mini-histogramme
    box.appendChild(el('div', 'mm-metrics-section', 'Nœuds par niveau'));
    var levels = el('table', 'mm-metrics-table mm-metrics-levels');
    var maxLevel = Math.max.apply(null, m.levels.concat([1]));
    m.levels.forEach(function (v, i) {
      var tr = el('tr');
      tr.appendChild(el('td', 'mm-metrics-level', 'N' + i));
      var barCell = el('td', 'mm-metrics-barcell');
      var bar = el('div', 'mm-metrics-bar');
      bar.style.width = Math.max(2, Math.round(v / maxLevel * 100)) + '%';
      barCell.appendChild(bar);
      tr.appendChild(barCell);
      tr.appendChild(el('td', 'mm-metrics-value', String(v)));
      levels.appendChild(tr);
    });
    box.appendChild(levels);

    // branches de premier niveau
    if (m.branchStats.length) {
      box.appendChild(el('div', 'mm-metrics-section', 'Branches'));
      var bt = el('table', 'mm-metrics-table mm-metrics-branches');
      var hr = el('tr');
      ['Branche', 'Nœuds', 'Feuilles', 'Prof.', 'Mots'].forEach(function (h) { hr.appendChild(el('th', null, h)); });
      bt.appendChild(hr);
      m.branchStats.forEach(function (b) {
        var tr = el('tr');
        var name = el('td', 'mm-metrics-branch');
        name.appendChild(refEl(b));
        tr.appendChild(name);
        [b.nodes, b.leaves, b.depth, b.words].forEach(function (v) {
          tr.appendChild(el('td', 'mm-metrics-value', String(v)));
        });
        bt.appendChild(tr);
      });
      box.appendChild(bt);
    }
  }
  afterRender.push(paintMetrics);
  function toggleMetrics() {
    if (closeMetrics()) return;
    metrics.box = document.createElement('div');
    metrics.box.className = 'mm-metrics';
    document.body.appendChild(metrics.box);
    paintMetrics();
  }

  /* Recherche : titres et notes, sans tenir compte de la casse ni des   */
  /* accents. Les branches repliées qui contiennent un résultat sont     */
  /* dépliées, les autres nœuds estompés ; Entrée passe au suivant.      */
  var search = { box: null, input: null, count: null, matches: [], pos: -1, ran: '' };
  function norm(t) {
    return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }
  function searchQuery() {
    return search.input ? norm(search.input.value.trim()) : '';
  }
  function findMatches(q) {
    if (!q) return [];
    var out = [];
    Object.keys(view.index).forEach(function (k) {
      var n = view.index[k].node;
      var text = stripHtml(n.content) + ' ' + ((n.payload && n.payload.notes) || '');
      if (norm(text).indexOf(q) >= 0) out.push(Number(k));
    });
    return out.sort(function (a, b) { return a - b; });
  }
  function paintSearch() {
    if (!view.svg) return;
    var svgEl = view.svg;
    svgEl.querySelectorAll('.mm-match, .mm-match-current, .mm-dim').forEach(function (el) {
      el.classList.remove('mm-match', 'mm-match-current', 'mm-dim');
    });
    var q = searchQuery();
    if (!search.box || !q) {
      if (search.count) search.count.textContent = '';
      return;
    }
    var set = {};
    search.matches.forEach(function (l) { set[l] = true; });
    var current = search.matches[search.pos];
    var seen = {};
    svgEl.querySelectorAll('g').forEach(function (el) {
      var l = nodeLines(el.__data__);
      if (!l || seen[l[0]] || !el.querySelector('rect')) return;
      seen[l[0]] = true;
      el.classList.add(set[l[0]] ? 'mm-match' : 'mm-dim');
      if (l[0] === current) el.classList.add('mm-match-current');
    });
    search.count.textContent = search.matches.length
      ? (search.pos + 1) + ' / ' + search.matches.length
      : 'Aucun résultat';
  }
  // données mises à jour (édition live) : résultats recalculés
  afterRender.push(function () {
    if (!search.box) return;
    var cur = search.matches[search.pos];
    search.matches = findMatches(searchQuery());
    var i = search.matches.indexOf(cur);
    search.pos = i >= 0 ? i : search.matches.length ? 0 : -1;
    paintSearch();
  });
  function runSearch() {
    search.ran = searchQuery(); // requête des résultats affichés
    search.matches = findMatches(search.ran);
    search.pos = search.matches.length ? 0 : -1;
    var r = renderer();
    if (search.matches.length && r && r.reveal) r.reveal(search.matches);
    paintSearch();
    if (search.pos >= 0) select(search.matches[0], 'ifHidden');
  }
  function stepSearch(delta) {
    var n = search.matches.length;
    if (!n) return;
    search.pos = (search.pos + delta + n) % n;
    paintSearch();
    select(search.matches[search.pos], true);
  }
  function closeSearch() {
    if (!search.box) return;
    search.box.remove();
    search.box = search.input = search.count = null;
    search.matches = [];
    search.pos = -1;
    search.ran = '';
    paintSearch();
  }
  function openSearch() {
    if (search.box) { search.input.focus(); search.input.select(); return; }
    var box = document.createElement('div');
    box.className = 'mm-search';
    var input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'Rechercher dans la carte';
    input.setAttribute('aria-label', 'Rechercher dans la carte');
    var count = document.createElement('span');
    count.className = 'mm-search-count';
    box.appendChild(input);
    box.appendChild(count);
    [['↑', 'Précédent (Maj+Entrée)', -1], ['↓', 'Suivant (Entrée)', 1], ['×', 'Fermer (Échap)', 0]].forEach(function (b) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = b[0];
      btn.title = b[1];
      btn.addEventListener('click', function () {
        if (b[2]) stepSearch(b[2]);
        else closeSearch();
      });
      box.appendChild(btn);
    });
    var timer = null;
    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(runSearch, 120);
    });
    input.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        clearTimeout(timer);
        // texte modifié depuis la dernière recherche : on la relance
        if (searchQuery() !== search.ran) runSearch();
        else stepSearch(e.shiftKey ? -1 : 1);
      } else if (e.key === 'ArrowDown') { e.preventDefault(); stepSearch(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); stepSearch(-1); }
      else if (e.key === 'Escape') { e.preventDefault(); closeSearch(); }
    });
    search.box = box;
    search.input = input;
    search.count = count;
    document.body.appendChild(box);
    input.focus();
  }

  function isTyping(e) {
    var t = e.target;
    return !!(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' ||
      t.tagName === 'SELECT' || t.tagName === 'BUTTON' || t.isContentEditable));
  }
  function onKeyDown(e) {
    if (isTyping(e) || document.querySelector('.mm-note-modal')) return;
    var mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && !e.shiftKey && (e.key === 'f' || e.key === 'F')) {
      e.preventDefault();
      openSearch();
      return;
    }
    if (mod || e.altKey) return;
    if (e.key === '/') { e.preventDefault(); openSearch(); return; }
    if (e.key === '?') { e.preventDefault(); toggleHelp(); return; }
    if (e.key === 'm' || e.key === 'M') { e.preventDefault(); toggleMetrics(); return; }
    if (e.key === '1' || e.key === '2' || e.key === '3') {
      e.preventDefault();
      var lr = renderer();
      if (lr && lr.expandToLevel) lr.expandToLevel(+e.key);
      return;
    }
    if (e.key === 'Escape') {
      var menu = document.querySelector('.mm-menu');
      if (menu) menu.remove();
      else if (!closeHelp() && !closeMetrics()) {
        if (search.box) closeSearch();
        else select(null);
      }
      return;
    }

    var DIRS = { ArrowRight: 'right', ArrowLeft: 'left', ArrowUp: 'up', ArrowDown: 'down' };
    var cur = selectedLine != null && view.index[selectedLine] && elementFor(selectedLine) ? selectedLine : null;
    if (DIRS[e.key]) {
      e.preventDefault();
      if (cur == null) { select(defaultLine(), 'ifHidden'); return; }
      var next = neighbour(cur, DIRS[e.key]);
      if (next != null) select(next, 'ifHidden');
      return;
    }
    if (e.key === 'Home') {
      e.preventDefault();
      var rl = lineOf(view.root);
      select(rl != null ? rl : defaultLine(), true);
      return;
    }
    if (cur == null) return;
    var info = view.index[cur];

    if (e.key === ' ') {
      e.preventDefault();
      var r = renderer();
      if (r && r.toggleFold) r.toggleFold(cur);
      return;
    }
    if (!keyOpts.onAction) return; // lecture seule
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) return;
      expectNewNode('addChild', cur);
      keyOpts.onAction('addChild', cur);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      var type = isRootEntry(info) ? 'addChild' : 'addSibling';
      expectNewNode(type, cur);
      keyOpts.onAction(type, cur);
    } else if (e.key === 'F2') {
      e.preventDefault();
      renameSelected();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (isRootEntry(info)) return;
      e.preventDefault();
      // la sélection passe au parent (sa ligne, au-dessus, ne bouge pas)
      var parentLine = lineOf(info.parent);
      keyOpts.onAction('delete', cur);
      select(parentLine);
    }
  }

  window.mindmapNavigation = {
    // Ctrl/Cmd + clic sur un nœud -> onReveal(ligne de son titre).
    // Phase capture : passe avant les gestionnaires de pliage.
    attach: function (selector, onReveal) {
      document.querySelector(selector).addEventListener('click', function (e) {
        if (!e.ctrlKey && !e.metaKey) return;
        if (isBranchClick(e)) return; // bouton +/− : déplie toute la branche
        var hit = findNode(e.target);
        if (hit) {
          e.stopPropagation();
          onReveal(hit.lines[0]);
        }
      }, true);
    },

    // Double-clic sur un nœud -> champ d'édition par-dessus, puis
    // onRename(ligne du titre, nouveau texte). Entrée/clic ailleurs
    // valide, Échap annule.
    attachEditing: function (selector, onRename) {
      var svgEl = document.querySelector(selector);
      // Nœud sous le premier appui d'un double-clic : si ce premier clic a
      // replié/déplié une branche, la disposition a bougé et le dblclick
      // peut tomber sur un autre élément. C'est ce nœud-là qu'on renomme.
      var firstDown = null;
      svgEl.addEventListener('mousedown', function (e) {
        if (e.detail > 1) return;
        var h = findNode(e.target);
        firstDown = h ? { line: h.lines[0], time: Date.now() } : null;
      }, true);
      renameHandler = onRename;

      svgEl.addEventListener('dblclick', function (e) {
        var hit = findNode(e.target);
        if (firstDown && Date.now() - firstDown.time < 1500 && (!hit || hit.lines[0] !== firstDown.line)) {
          var el = currentElementFor(svgEl, firstDown.line);
          if (el) hit = { el: el, lines: nodeLines(el.__data__), datum: el.__data__ };
        }
        firstDown = null;
        if (!hit) return;
        e.preventDefault();
        e.stopPropagation();

        openRename(hit, onRename);
      }, true);
    },

    // Clic droit sur un nœud -> menu d'actions (ajouter un enfant/frère,
    // supprimer la branche), puis onAction(action, ligne du titre)
    attachActions: function (selector, onAction) {
      var svgEl = document.querySelector(selector);
      function closeMenu() {
        var open = document.querySelector('.mm-menu');
        if (open) open.remove();
      }
      document.querySelector(selector).addEventListener('contextmenu', function (e) {
        var hit = findNode(e.target);
        if (!hit) return;
        e.preventDefault();
        e.stopPropagation();
        closeMenu();

        var n = hit.datum.payload ? hit.datum : hit.datum.data;
        var isRoot = n.payload && n.payload.tag === 'h1';
        var items = [];
        if (renameHandler) items.push(['Renommer', 'rename']);
        items.push(['Ajouter un nœud enfant', 'addChild']);
        if (!isRoot) {
          items.push(['Ajouter un nœud frère', 'addSibling']);
          items.push(['Supprimer la branche', 'delete']);
        }

        // attributs de style (commentaire <!-- {...} --> du titre) :
        // repli à l'ouverture pour les nœuds qui ont des enfants
        var style = styleOf(hit.datum);
        if (!isRoot && n.children && n.children.length) {
          items.push(style.fold
            ? ['Ne plus replier à l\'ouverture', 'style', '{"fold":null}']
            : ['Replier à l\'ouverture', 'style', '{"fold":true}']);
        }

        // relations : en ajouter une, retirer celles qui partent ou arrivent
        if (n.payload && n.payload.tag !== 'pre') {
          items.push(['Relier à un autre nœud…', 'startLink']);
          var targets = relationTargets();
          (style.links || []).forEach(function (id) {
            items.push(['Retirer la relation → ' + (targets[id] ? displayLabel(targets[id]) : id), 'style',
              unlinkPatch(style.links, id)]);
          });
          if (style.id && lineOf(targets[style.id]) === hit.lines[0]) {
            Object.keys(view.index).forEach(function (line) {
              var other = view.index[line].node, links = styleOf(other).links;
              if (!links || links.indexOf(style.id) < 0) return;
              items.push(['Retirer la relation ← ' + displayLabel(other), 'style', unlinkPatch(links, style.id), +line]);
            });
          }
        }
        function unlinkPatch(links, id) {
          var rest = links.filter(function (l) { return l !== id; });
          return JSON.stringify({ links: rest.length ? rest : null });
        }

        var menu = document.createElement('div');
        menu.className = 'mm-menu';
        items.forEach(function (it) {
          var b = document.createElement('button');
          b.type = 'button';
          b.textContent = it[0];
          b.addEventListener('click', function () {
            closeMenu();
            if (it[1] === 'rename') {
              // champ ouvert sur l'élément actuel du nœud (carte peut-être redessinée)
              var el = currentElementFor(svgEl, hit.lines[0]) || hit.el;
              openRename({ el: el, lines: hit.lines, datum: el.__data__ || hit.datum }, renameHandler);
              return;
            }
            if (it[1] === 'startLink') { startLinking(svgEl, hit.lines[0], onAction); return; }
            if (it[1] === 'addChild' || it[1] === 'addSibling') expectNewNode(it[1], hit.lines[0]);
            onAction(it[1], it[3] != null ? it[3] : hit.lines[0], it[2]);
          });
          menu.appendChild(b);
        });

        var progress = n.payload && n.payload.progress;
        if (progress) {
          var group = document.createElement('div');
          group.className = 'mm-progress-control';
          var label = document.createElement('label');
          label.textContent = progress.calculated ? 'Progression des tâches' : 'Progression';
          var choices = document.createElement('select');
          choices.setAttribute('aria-label', label.textContent);
          var placeholder = document.createElement('option');
          placeholder.value = '';
          placeholder.textContent = progress.calculated ? 'Appliquer aux descendants…' : 'Choisir une progression…';
          choices.appendChild(placeholder);
          (progress.calculated ? [0, 100] : [0, 10, 25, 35, 50, 65, 75, 90, 100]).forEach(function (value) {
            var option = document.createElement('option');
            option.value = String(value);
            option.textContent = value + ' %';
            choices.appendChild(option);
          });
          choices.addEventListener('change', function () {
            if (choices.value === '') return;
            var value = Number(choices.value);
            closeMenu();
            onAction('progress', hit.lines[0], JSON.stringify({ value: value, cascade: progress.calculated }));
          });
          label.appendChild(choices);
          group.appendChild(label);
          menu.appendChild(group);
        }

        if (n.payload && n.payload.tag !== 'pre') {
          var metadata = document.createElement('div');
          metadata.className = 'mm-progress-control mm-metadata-control';
          var priorityLabel = document.createElement('label');
          priorityLabel.textContent = 'Priorité';
          var priority = document.createElement('select');
          priority.setAttribute('aria-label', 'Priorité');
          var none = document.createElement('option');
          none.value = '';
          none.textContent = 'Non définie';
          priority.appendChild(none);
          [1, 2, 3, 4, 5].forEach(function (value) {
            var option = document.createElement('option');
            option.value = String(value);
            option.textContent = 'Priorité ' + value;
            priority.appendChild(option);
          });
          priority.value = style.priority ? String(style.priority) : '';
          priority.addEventListener('change', function () {
            onAction('style', hit.lines[0], JSON.stringify({ priority: priority.value ? Number(priority.value) : null }));
            closeMenu();
          });
          priorityLabel.appendChild(priority);
          metadata.appendChild(priorityLabel);

          var costLabel = document.createElement('label');
          costLabel.textContent = 'Coût';
          var costInput = document.createElement('input');
          costInput.type = 'number';
          costInput.min = '0';
          costInput.step = 'any';
          costInput.placeholder = 'Non défini';
          costInput.setAttribute('aria-label', 'Coût');
          costInput.value = typeof style.cost === 'number' ? String(style.cost) : '';
          costLabel.appendChild(costInput);
          metadata.appendChild(costLabel);
          var modeLabel = document.createElement('label');
          modeLabel.className = 'mm-cost-mode';
          var cumulative = document.createElement('input');
          cumulative.type = 'checkbox';
          cumulative.checked = !!(n.payload.cost && n.payload.cost.cumulative);
          modeLabel.appendChild(cumulative);
          modeLabel.appendChild(document.createTextNode(' Cumul des enfants'));
          metadata.appendChild(modeLabel);
          function updateCostMode() { costInput.disabled = cumulative.checked; }
          cumulative.addEventListener('change', updateCostMode);
          updateCostMode();
          var saveCost = document.createElement('button');
          saveCost.type = 'button';
          saveCost.textContent = 'Appliquer le coût';
          saveCost.addEventListener('click', function () {
            if (!cumulative.checked && (!costInput.validity.valid ||
                (costInput.value !== '' && (!Number.isFinite(Number(costInput.value)) || Number(costInput.value) < 0)))) {
              costInput.setCustomValidity('Saisissez un coût positif ou nul.');
              costInput.reportValidity();
              return;
            }
            costInput.setCustomValidity('');
            var patch;
            if (cumulative.checked) {
              patch = { costCumulative: typeof style.cost === 'number' ? true : null };
            } else {
              patch = { costCumulative: costInput.value === '' ? false : null,
                cost: costInput.value === '' ? null : Number(costInput.value) };
            }
            onAction('style', hit.lines[0], JSON.stringify(patch));
            closeMenu();
          });
          costInput.addEventListener('input', function () { costInput.setCustomValidity(''); });
          metadata.appendChild(saveCost);
          menu.appendChild(metadata);

          // échéance et étiquettes : un champ et son bouton (Entrée aussi)
          var planning = document.createElement('div');
          planning.className = 'mm-progress-control mm-metadata-control mm-planning-control';
          var field = function (title, type, value, buttonText, apply) {
            var label = document.createElement('label');
            label.textContent = title;
            var input = document.createElement('input');
            input.type = type;
            input.value = value;
            input.setAttribute('aria-label', title);
            label.appendChild(input);
            var button = document.createElement('button');
            button.type = 'button';
            button.textContent = buttonText;
            var submit = function () {
              var error = apply(input);
              input.setCustomValidity(error || '');
              if (error) input.reportValidity();
              else closeMenu();
            };
            button.addEventListener('click', submit);
            input.addEventListener('input', function () { input.setCustomValidity(''); });
            input.addEventListener('keydown', function (ke) {
              if (ke.key === 'Enter') { ke.preventDefault(); submit(); }
            });
            planning.appendChild(label);
            planning.appendChild(button);
            return input;
          };
          field('Échéance', 'date', style.due || '', 'Appliquer l’échéance', function (input) {
            if (input.validity.badInput) return 'Date incomplète.';
            if (input.value !== (style.due || '')) {
              onAction('style', hit.lines[0], JSON.stringify({ due: input.value || null }));
            }
          }).max = '9999-12-31';
          var tail = (n.payload.tailTags || []).join(' ');
          field('Étiquettes', 'text', tail, 'Appliquer les étiquettes', function (input) {
            var tags = input.value.split(/[\s,]+/).filter(Boolean);
            if (!tags.every(function (t) { return /^[#@]\p{L}[\p{L}\p{N}_-]*(?:\.[\p{L}\p{N}_-]+)*$/u.test(t); })) {
              return 'Format : #sujet ou @personne, séparés par des espaces.';
            }
            if (tags.join(' ') !== tail) onAction('tags', hit.lines[0], tags.join(' '));
          }).placeholder = '#bug @marie';
          menu.appendChild(planning);
        }

        // couleur du nœud (héritée par sa branche) : pastilles + défaut
        var swatches = document.createElement('div');
        swatches.className = 'mm-swatches';
        STYLE_COLORS.concat(style.color ? [null] : []).forEach(function (color) {
          var sw = document.createElement('button');
          sw.type = 'button';
          sw.className = 'mm-swatch' + (color === null ? ' mm-swatch-reset' : '') +
            (color && color === style.color ? ' mm-swatch-current' : '');
          sw.title = color === null ? 'Couleur par défaut' : color;
          if (color === null) sw.textContent = '×';
          else sw.style.background = color;
          sw.addEventListener('click', function () {
            closeMenu();
            onAction('style', hit.lines[0], JSON.stringify({ color: color }));
          });
          swatches.appendChild(sw);
        });
        menu.appendChild(swatches);
        menu.style.left = e.clientX + 'px';
        menu.style.top = e.clientY + 'px';
        document.body.appendChild(menu);
        menu.style.left = Math.max(8, Math.min(e.clientX, window.innerWidth - menu.offsetWidth - 8)) + 'px';
        menu.style.top = Math.max(8, Math.min(e.clientY, window.innerHeight - menu.offsetHeight - 8)) + 'px';
        // tout clic ailleurs referme le menu (au tick suivant, sinon
        // le contextmenu en cours le fermerait immédiatement)
        setTimeout(function () {
          function outside(event) {
            if (!menu.isConnected) { document.removeEventListener('click', outside); return; }
            if (!menu.contains(event.target)) { closeMenu(); document.removeEventListener('click', outside); }
          }
          document.addEventListener('click', outside);
        }, 0);
      }, true);
    },

    // Glisser-déposer d'un nœud sur un autre -> onMove(ligne du nœud,
    // ligne de la cible, position). Position selon l'endroit du dépôt sur
    // la boîte cible, le long de l'axe où les frères sont alignés
    // (data-sibling-axis du svg, posé par le renderer ; vertical par défaut) :
    // premier quart -> 'before', dernier quart -> 'after', sinon 'child'.
    // La racine ne se déplace pas et n'accepte que des enfants.
    // 4e argument de onMove : 'copy' si Alt est tenu au moment du dépôt,
    // 'link' avec Alt+Maj (copie reliée à l'original), sinon null.
    attachMoving: function (selector, onMove) {
      var svgEl = document.querySelector(selector);
      var THRESHOLD = 5; // px avant qu'un appui devienne un glisser

      function rawOf(datum) { return datum.payload ? datum : datum.data; }
      function isRootNode(n) { return !!(n.payload && n.payload.tag === 'h1'); }
      function contains(n, other) {
        if (n === other) return true;
        return (n.children || []).some(function (c) { return contains(c, other); });
      }
      function boxOf(el) {
        var g = el.closest ? el.closest('g') : null;
        var shape = g && g.querySelector('rect');
        return (shape || g || el).getBoundingClientRect();
      }
      var HINTS = { child: 'enfant de', before: 'avant', after: 'après' };

      svgEl.addEventListener('mousedown', function (e) {
        if (e.button !== 0 || e.ctrlKey || e.metaKey) return;
        var src = findNode(e.target);
        if (!src) return;
        var srcNode = rawOf(src.datum);
        if (isRootNode(srcNode)) return;
        // pas de déplacement de la vue (d3-zoom) en partant d'un nœud
        e.stopPropagation();

        var x0 = e.clientX, y0 = e.clientY;
        var dragging = false, ghost = null, drop = null, mode = null;
        var srcG = src.el.closest ? src.el.closest('g') : src.el;

        function clearDrop() {
          if (drop && drop.g) drop.g.classList.remove('mm-drop-target');
          drop = null;
        }
        function setMode(ev) {
          mode = ev.altKey ? (ev.shiftKey ? 'link' : 'copy') : null;
          if (!dragging) return;
          // l'original n'est estompé que s'il va partir
          if (srcG) srcG.classList.toggle('mm-dragging', !mode);
          ghost.textContent = (mode === 'link' ? 'Copier et relier : ' : mode ? 'Copier : ' : '') +
            labelOf(src.datum) + (drop ? '  →  ' + drop.hint : '');
        }
        function onMoveEvt(me) {
          if (!dragging) {
            if (Math.abs(me.clientX - x0) + Math.abs(me.clientY - y0) < THRESHOLD) return;
            dragging = true;
            ghost = document.createElement('div');
            ghost.className = 'mm-drag-ghost';
            document.body.appendChild(ghost);
          }
          ghost.style.left = me.clientX + 12 + 'px';
          ghost.style.top = me.clientY + 12 + 'px';

          clearDrop();
          var hit = findNode(me.target);
          if (hit) {
            var tNode = rawOf(hit.datum);
            if (!contains(srcNode, tNode)) {
              var position = 'child';
              if (!isRootNode(tNode)) {
                var r = boxOf(hit.el);
                var axisX = svgEl.getAttribute('data-sibling-axis') === 'x';
                var size = axisX ? r.width : r.height;
                if (size > 0) {
                  var frac = axisX ? (me.clientX - r.left) / size : (me.clientY - r.top) / size;
                  if (frac < 0.25) position = 'before';
                  else if (frac > 0.75) position = 'after';
                }
              }
              var tg = hit.el.closest ? hit.el.closest('g') : hit.el;
              if (tg) tg.classList.add('mm-drop-target');
              drop = {
                line: hit.lines[0], position: position, g: tg,
                hint: HINTS[position] + ' « ' + labelOf(hit.datum) + ' »',
              };
            }
          }
          setMode(me);
        }
        function cleanup() {
          document.removeEventListener('mousemove', onMoveEvt, true);
          document.removeEventListener('mouseup', onUp, true);
          document.removeEventListener('keydown', onKey, true);
          document.removeEventListener('keyup', onKey, true);
          clearDrop();
          if (ghost) ghost.remove();
          if (srcG) srcG.classList.remove('mm-dragging');
        }
        function onUp(ue) {
          var target = drop;
          setMode(ue);
          cleanup();
          if (!dragging) return; // simple clic : pliage, double-clic...
          // le clic qui suit un glisser ne doit pas plier/déplier un nœud
          // (retiré au tick suivant si aucun clic ne vient, ex. relâché
          // hors de la vue, pour ne pas avaler un clic ultérieur)
          var swallow = function (ce) {
            ce.stopPropagation();
            ce.preventDefault();
          };
          svgEl.addEventListener('click', swallow, { capture: true, once: true });
          setTimeout(function () { svgEl.removeEventListener('click', swallow, true); }, 0);
          if (target) onMove(src.lines[0], target.line, target.position, mode);
        }
        function onKey(ke) {
          if (ke.key === 'Escape') { dragging = false; cleanup(); return; }
          if (ke.key !== 'Alt' && ke.key !== 'Shift') return;
          // Alt seul ouvrirait la barre de menus (VS Code, navigateur)
          ke.preventDefault();
          ke.stopPropagation();
          setMode(ke);
        }
        document.addEventListener('mousemove', onMoveEvt, true);
        document.addEventListener('mouseup', onUp, true);
        document.addEventListener('keydown', onKey, true);
        document.addEventListener('keyup', onKey, true);
      }, true);
    },

    // Sélection au clic et raccourcis clavier (voir KEY_HELP).
    // opts.getRenderer() : renderer courant (pliage) ;
    // opts.onAction(action, ligne) : édition, absent en lecture seule
    attachKeyboard: function (selector, opts) {
      var svgEl = document.querySelector(selector);
      keyOpts = opts || {};
      svgEl.addEventListener('mousedown', function (e) {
        if (e.button !== 0) return;
        var hit = findNode(e.target);
        if (hit) select(hit.lines[0]);
      }, true);
      document.addEventListener('keydown', onKeyDown);
    },

    // Surligne le nœud dont le titre est à cette ligne, ou à défaut le
    // plus proche au-dessus (curseur dans le corps d'une section)
    highlight: function (selector, line) {
      var svg = document.querySelector(selector);
      var best = null;
      var bestStart = -1;
      svg.querySelectorAll('g').forEach(function (el) {
        var lines = nodeLines(el.__data__);
        if (lines && lines[0] <= line && lines[0] > bestStart) {
          best = el;
          bestStart = lines[0];
        }
      });
      svg.querySelectorAll('.mm-active').forEach(function (el) {
        el.classList.remove('mm-active');
      });
      if (best) best.classList.add('mm-active');
    },
  };

  /* ------------------------------------------------------------------ */
  /* Export : la carte entière (indépendamment du zoom courant) en SVG    */
  /* autonome, ou en PNG via un canvas. Tous les styles des nœuds sont    */
  /* posés en attributs par les renderers : la copie se suffit à elle-même.*/
  /* ------------------------------------------------------------------ */
  var EXPORT_PAD = 20;

  function exportSvgString(selector, background) {
    var svgEl = document.querySelector(selector);
    var g = svgEl.querySelector('g');
    if (!g) return null;
    var bbox = g.getBBox(); // repère propre du <g>, hors transformation de zoom
    var x = bbox.x - EXPORT_PAD, y = bbox.y - EXPORT_PAD;
    var w = Math.ceil(bbox.width + 2 * EXPORT_PAD);
    var h = Math.ceil(bbox.height + 2 * EXPORT_PAD);

    var clone = svgEl.cloneNode(true);
    clone.removeAttribute('id');
    clone.removeAttribute('style');
    clone.removeAttribute('data-sibling-axis');
    // (pas de setAttribute('xmlns') : XMLSerializer déclare déjà l'espace
    // de noms SVG, un second xmlns rendrait le fichier invalide)
    clone.setAttribute('viewBox', [x, y, w, h].join(' '));
    clone.setAttribute('width', String(w));
    clone.setAttribute('height', String(h));
    var cg = clone.querySelector('g');
    cg.removeAttribute('transform');
    // états d'interaction : sans objet dans un export
    clone.querySelectorAll('.mm-active, .mm-dragging, .mm-drop-target, .mm-priority-dim').forEach(function (el) {
      el.classList.remove('mm-active', 'mm-dragging', 'mm-drop-target', 'mm-priority-dim');
    });
    if (background) {
      var bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      bg.setAttribute('x', String(x));
      bg.setAttribute('y', String(y));
      bg.setAttribute('width', String(w));
      bg.setAttribute('height', String(h));
      bg.setAttribute('fill', background);
      clone.insertBefore(bg, clone.firstChild);
    }
    return {
      svg: '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone),
      width: w,
      height: h,
    };
  }

  window.mindmapExport = {
    // { svg, width, height } ou null si rien n'est dessiné
    svg: function (selector) { return exportSvgString(selector, null); },

    // PNG (fond blanc, échelle 2 par défaut) -> callback(dataUrl | null)
    png: function (selector, callback, scale) {
      var out = exportSvgString(selector, '#ffffff');
      if (!out) { callback(null); return; }
      var k = scale || 2;
      var img = new Image();
      img.onload = function () {
        var canvas = document.createElement('canvas');
        canvas.width = out.width * k;
        canvas.height = out.height * k;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        callback(canvas.toDataURL('image/png'));
      };
      img.onerror = function () { callback(null); };
      // data: (et non blob:) : autorisé par la CSP de la webview (img-src data:)
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(out.svg);
    },
  };

  window.mindmapSearch = { open: openSearch, close: closeSearch };
  window.mindmapKeys = {
    toggleHelp: toggleHelp,
    select: function (line) { select(line, true); },
    selectedKey: function () {
      var entry = selectedLine != null && view.index[selectedLine];
      return entry && entry.node.payload ? entry.node.payload.viewKey : null;
    },
  };
  window.mindmapMetrics = { toggle: toggleMetrics, close: closeMetrics };

  window.createMindmapRenderer = function (layout, selector) {
    if (layout === 'map') return mapRenderer(selector);
    if (layout === 'radial') return radialRenderer(selector);
    if (layout === 'fishbone') return fishboneRenderer(selector);
    return treeRenderer(selector);
  };
})();
`;
