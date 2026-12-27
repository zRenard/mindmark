/**
 * View transformations shared by all layouts. Node keys are computed before
 * pruning so filtering cannot change their identity.
 */
export const VIEW_STATE_JS: string = String.raw`
(function () {
  'use strict';
  function text(html) {
    var div = document.createElement('div');
    div.innerHTML = html || '';
    return (div.textContent || '').trim();
  }
  function normalize(value) {
    return value.toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  function prepare(root, state) {
    var byKey = {};
    function clone(node, path, seen) {
      var label = text(node.content), count = seen[label] || 0;
      seen[label] = count + 1;
      var nodePath = path.concat([[label, count]]);
      var key = JSON.stringify(nodePath);
      var copy = Object.assign({}, node, { payload: Object.assign({}, node.payload, { viewKey: key }) });
      var priorities = state.priorities || [];
      copy.payload.priorityDim = priorities.length > 0 &&
        priorities.indexOf(copy.payload.style && copy.payload.style.priority) < 0;
      var childSeen = Object.create(null);
      copy.children = (node.children || []).map(function (child) { return clone(child, nodePath, childSeen); });
      byKey[key] = copy;
      return copy;
    }
    var tree = clone(root, [], Object.create(null));
    var focus = state.focus && byKey[state.focus];
    if (state.focus && !focus) { state.focus = null; state.missingFocus = true; }
    var withinFocus = Object.create(null);
    if (focus) {
      (function mark(node) {
        withinFocus[node.payload.viewKey] = true;
        node.children.forEach(mark);
      })(focus);
      function ancestors(node) {
        if (withinFocus[node.payload.viewKey]) return true;
        var contains = node.children.map(ancestors).some(Boolean);
        if (contains) withinFocus[node.payload.viewKey] = true;
        return contains;
      }
      ancestors(tree);
    }
    var query = normalize((state.keyword || '').trim());
    var checkbox = state.checkbox || 'all';
    var due = state.due || '';
    // étiquettes : une des personnes choisies ET un des sujets choisis
    var tagGroups = ['@', '#'].map(function (kind) {
      return (state.tags || []).filter(function (tag) { return tag[0] === kind; });
    }).filter(function (group) { return group.length; });
    var active = !!query || checkbox !== 'all' || !!due || tagGroups.length > 0;
    function matchesDue(node) {
      if (!due) return true;
      var when = window.mindmapDueState(node);
      return due === 'any' ? !!when : when === due;
    }
    function matchesTags(node) {
      var tags = node.payload.tags || [];
      return tagGroups.every(function (group) {
        return group.some(function (tag) { return tags.indexOf(tag) >= 0; });
      });
    }
    function prune(node, matchedAncestor) {
      var key = node.payload.viewKey;
      if (focus && !withinFocus[key]) return null;
      var label = text(node.content);
      var task = /^\s*\[([ xX])\](?:\s|$)/.exec(label);
      var progress = node.payload.progress;
      var done = progress && progress.task ? progress.value === 100 : task && task[1].toLowerCase() === 'x';
      var match = (!query || normalize(label + '\n' + (node.payload.notes || '')).includes(query)) &&
        matchesDue(node) && matchesTags(node) &&
        (checkbox === 'all' || (task && (checkbox === 'done' ? done : !done)));
      var keepDescendants = matchedAncestor || (active && match);
      node.children = node.children.map(function (child) { return prune(child, keepDescendants); }).filter(Boolean);
      return !active || match || matchedAncestor || node.children.length ? node : null;
    }
    return prune(tree, false) || Object.assign({}, tree, { children: [] });
  }
  window.mindmapViewState = { prepare: prepare };
})();
`;
