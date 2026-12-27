import * as vscode from 'vscode';
import { parse, renderHtml, nodeEdit, NodeEditType, isSavedView, SavedView } from '@mindmark/core';

const EDIT_TYPES: NodeEditType[] = ['rename', 'addChild', 'addSibling', 'delete', 'move', 'style', 'progress', 'tags', 'link', 'copyBranch'];

const DEBOUNCE_MS = 300;

export function activate(context: vscode.ExtensionContext) {
  // Un panneau par document markdown
  const panels = new Map<string, vscode.WebviewPanel>();

  context.subscriptions.push(
    // Ctrl+F dans la carte : VSCode intercepte le raccourci avant la
    // webview, on transmet la demande au panneau actif
    vscode.commands.registerCommand('mindmark.find', () => {
      for (const panel of panels.values()) {
        if (panel.active) panel.webview.postMessage({ type: 'find' });
      }
    }),
    vscode.commands.registerCommand('mindmark.showPreview', () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== 'markdown') {
        vscode.window.showInformationMessage('Ouvre un fichier markdown pour afficher sa mindmap.');
        return;
      }

      const doc = editor.document;
      const key = doc.uri.toString();
      const viewsKey = 'mindmark.savedViews:' + key;
      function savedViews(fallback: SavedView[]): SavedView[] {
        const stored = context.workspaceState.get<unknown>(viewsKey);
        if (stored === undefined) return fallback;
        if (!Array.isArray(stored) || !stored.every(isSavedView) ||
            new Set(stored.map((view) => view.name)).size !== stored.length) {
          throw new Error('Les vues locales enregistrées sont invalides.');
        }
        return stored;
      }

      const existing = panels.get(key);
      if (existing) {
        existing.reveal(vscode.ViewColumn.Beside, true);
        return;
      }

      const panel = vscode.window.createWebviewPanel(
        'mindmapPreview',
        `Mindmap : ${doc.fileName.split(/[\\/]/).pop()}`,
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
        {
          enableScripts: true,
          retainContextWhenHidden: true,
          // images des notes : dossier du fichier (et dossiers du workspace)
          localResourceRoots: [
            vscode.Uri.joinPath(doc.uri, '..'),
            ...(vscode.workspace.workspaceFolders ?? []).map((f) => f.uri),
          ],
        }
      );
      panels.set(key, panel);

      // Rendu initial : page complete
      const result = parse(doc.getText());
      // les URL relatives (images des notes) se résolvent depuis le dossier
      // du fichier, converti en URI de webview
      const baseHref = panel.webview.asWebviewUri(vscode.Uri.joinPath(doc.uri, '..')).toString() + '/';
      let views: SavedView[];
      try {
        views = savedViews(result.views);
      } catch (error) {
        vscode.window.showErrorMessage('Mindmark : ' + (error instanceof Error ? error.message : String(error)));
        panel.dispose();
        panels.delete(key);
        return;
      }
      panel.webview.html = renderHtml({ ...result, views }, {
        webview: true,
        baseHref,
        imgSources: panel.webview.cspSource,
      });

      // Rafraichissement live : on pousse seulement les donnees,
      // la webview conserve zoom et etat de pliage
      let timer: ReturnType<typeof setTimeout> | undefined;
      const sub = vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document.uri.toString() !== key) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          try {
            const r = parse(e.document.getText());
            panel.webview.postMessage({
              type: 'setData',
              root: r.root,
              jsonOptions: r.jsonOptions,
              layout: r.layout,
              lineOffset: r.lineOffset,
              views: savedViews(r.views),
            });
          } catch {
            // frontmatter YAML momentanement invalide pendant la frappe : on ignore
          }
        }, DEBOUNCE_MS);
      });

      // Messages venant de la vue : navigation, renommage, ouverture de lien
      const msgSub = panel.webview.onDidReceiveMessage(async (msg) => {
        if (!msg) return;

        if (msg.type === 'savedView') {
          try {
            if ((msg.action !== 'save' && msg.action !== 'delete') ||
                !msg.view || typeof msg.view.name !== 'string' || !msg.view.name.trim() ||
                (msg.action === 'save' && !isSavedView(msg.view))) {
              throw new Error('Données de vue invalides.');
            }
            const views = savedViews(parse(doc.getText()).views).filter((view) => view.name !== msg.view.name);
            if (msg.action === 'save') views.push(msg.view);
            await context.workspaceState.update(viewsKey, views);
            panel.webview.postMessage({ type: 'savedViewResult', views });
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            vscode.window.showErrorMessage('Mindmark : ' + message);
            panel.webview.postMessage({ type: 'savedViewResult', error: message });
          }
          return;
        }

        // Bouton « Copier » du panneau de métriques : presse-papiers système
        if (msg.type === 'copy' && typeof msg.text === 'string') {
          await vscode.env.clipboard.writeText(msg.text);
          vscode.window.setStatusBarMessage('Mindmark : métriques copiées', 2000);
          return;
        }

        // Clic sur l'icône de lien d'un nœud -> window.open() est bloqué
        // dans une webview, on ouvre nous-mêmes (navigateur pour une URL
        // absolue, éditeur VSCode pour un fichier relatif au document)
        if (msg.type === 'openLink' && typeof msg.href === 'string') {
          if (/^[a-z][a-z0-9+.-]*:/i.test(msg.href)) {
            try {
              await vscode.env.openExternal(vscode.Uri.parse(msg.href));
            } catch {
              // URL malformée : on ignore silencieusement
            }
          } else {
            const target = vscode.Uri.joinPath(doc.uri, '..', msg.href);
            try {
              const targetDoc = await vscode.workspace.openTextDocument(target);
              await vscode.window.showTextDocument(targetDoc, { preview: false });
            } catch {
              // pas un fichier ouvrable par VSCode (image, dossier...) :
              // on délègue à l'application par défaut du système
              try {
                await vscode.env.openExternal(target);
              } catch {
                // chemin introuvable : on ignore silencieusement
              }
            }
          }
          return;
        }

        // Export SVG/PNG : les téléchargements sont bloqués dans une webview,
        // on propose un emplacement (par défaut à côté du fichier markdown)
        if (msg.type === 'export' && (msg.format === 'svg' || msg.format === 'png') && typeof msg.data === 'string') {
          const name = (typeof msg.name === 'string' && msg.name) || 'mindmap';
          const target = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.joinPath(doc.uri, '..', name + '.' + msg.format),
            filters: msg.format === 'svg' ? { 'Image SVG': ['svg'] } : { 'Image PNG': ['png'] },
          });
          if (!target) return;
          const bytes =
            msg.format === 'svg'
              ? Buffer.from(msg.data, 'utf8')
              : Buffer.from(msg.data.slice(msg.data.indexOf(',') + 1), 'base64');
          await vscode.workspace.fs.writeFile(target, bytes);
          vscode.window.showInformationMessage('Mindmap exportée : ' + vscode.workspace.asRelativePath(target));
          return;
        }

        if (typeof msg.line !== 'number') return;

        // Ctrl/Cmd+clic sur un nœud -> curseur sur le titre
        if (msg.type === 'reveal') {
          const ed = vscode.window.visibleTextEditors.find(
            (e) => e.document.uri.toString() === key
          );
          if (!ed) return;
          const line = Math.max(0, Math.min(msg.line, ed.document.lineCount - 1));
          const pos = new vscode.Position(line, 0);
          ed.selection = new vscode.Selection(pos, pos);
          ed.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
          return;
        }

        // Éditions venant de la vue : renommage (double-clic) et
        // ajout/suppression (menu contextuel), déplacement (glisser-déposer)
        if (EDIT_TYPES.includes(msg.type)) {
          const document = await vscode.workspace.openTextDocument(doc.uri);
          if (msg.type === 'progress') {
            let request: unknown;
            try {
              request = typeof msg.text === 'string' ? JSON.parse(msg.text) : null;
            } catch {
              vscode.window.showErrorMessage('Mindmark : progression invalide.');
              return;
            }
            if (!request || typeof request !== 'object' || Array.isArray(request)) {
              vscode.window.showErrorMessage('Mindmark : progression invalide.');
              return;
            }
            const progress = request as Record<string, unknown>;
            if (progress.cascade === true) {
              const version = document.version;
              const choice = await vscode.window.showWarningMessage(
                'Appliquer cette progression à toutes les tâches de cette branche ?',
                { modal: true }, 'Appliquer'
              );
              if (choice !== 'Appliquer') return;
              if (document.version !== version) {
                vscode.window.showWarningMessage('Mindmark : le document a changé ; recommencez l’opération.');
                return;
              }
            }
          }
          const lines = document.getText().split(/\r?\n/);
          const edit = nodeEdit(lines, msg.type, msg.line, msg.text, msg.target);
          if (!edit) {
            if (['progress', 'style', 'tags', 'link', 'copyBranch'].includes(msg.type)) {
              vscode.window.showWarningMessage('Mindmark : modification inchangée ou non valide.');
            }
            return;
          }

          const we = new vscode.WorkspaceEdit();
          if (edit.start === edit.end) {
            // insertion pure (addChild / addSibling)
            if (edit.start >= document.lineCount) {
              const eof = document.lineAt(document.lineCount - 1).range.end;
              we.insert(doc.uri, eof, '\n' + edit.insert.join('\n'));
            } else {
              we.insert(doc.uri, new vscode.Position(edit.start, 0), edit.insert.join('\n') + '\n');
            }
          } else {
            // remplacement (rename, move) ou suppression (delete)
            const atEof = edit.end >= document.lineCount;
            const endPos = atEof
              ? document.lineAt(document.lineCount - 1).range.end
              : new vscode.Position(edit.end, 0);
            let text = edit.insert.length ? edit.insert.join('\n') + (atEof ? '' : '\n') : '';
            let startPos = new vscode.Position(edit.start, 0);
            if (!edit.insert.length && atEof && edit.start > 0) {
              // suppression en fin de fichier : retire aussi le saut de ligne précédent
              startPos = document.lineAt(edit.start - 1).range.end;
            }
            we.replace(doc.uri, new vscode.Range(startPos, endPos), text);
          }
          const applied = await vscode.workspace.applyEdit(we);
          if (!applied && msg.type === 'progress') {
            vscode.window.showErrorMessage('Mindmark : la modification de la progression a échoué.');
            return;
          }

          // après un ajout : sélectionne le texte du nouveau nœud, prêt à taper
          if (msg.type === 'addChild' || msg.type === 'addSibling') {
            const ed = vscode.window.visibleTextEditors.find(
              (e) => e.document.uri.toString() === key
            );
            if (!ed) return;
            const insLine = Math.min(edit.start, ed.document.lineCount - 1);
            const lineText = ed.document.lineAt(insLine).text;
            const from = new vscode.Position(insLine, lineText.indexOf(' ') + 1);
            const to = new vscode.Position(insLine, lineText.length);
            ed.selection = new vscode.Selection(from, to);
            ed.revealRange(new vscode.Range(from, to), vscode.TextEditorRevealType.InCenter);
          }
        }
      });

      // Curseur dans l'éditeur -> surlignage du nœud correspondant
      let selTimer: ReturnType<typeof setTimeout> | undefined;
      const selSub = vscode.window.onDidChangeTextEditorSelection((e) => {
        if (e.textEditor.document.uri.toString() !== key) return;
        if (selTimer) clearTimeout(selTimer);
        const line = e.selections[0].active.line;
        selTimer = setTimeout(() => {
          panel.webview.postMessage({ type: 'highlight', line });
        }, 120);
      });

      panel.onDidDispose(() => {
        sub.dispose();
        msgSub.dispose();
        selSub.dispose();
        if (timer) clearTimeout(timer);
        if (selTimer) clearTimeout(selTimer);
        panels.delete(key);
      });
    })
  );
}

export function deactivate() {}
