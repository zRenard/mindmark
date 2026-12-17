#!/usr/bin/env node
import { Command } from 'commander';
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { createServer, ServerResponse } from 'node:http';
import { resolve, basename, dirname, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import chokidar from 'chokidar';
import { parse, renderHtml, nodeEdit, computeMetrics, formatMetricsMarkdown } from '@mindmark/core';

/** Types des images servies par `serve` (notes : ![](images/x.png)) */
const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
};

/**
 * Chemin d'une image demandée, résolu dans `root` (dossier du markdown).
 * null si le chemin sort du dossier, n'est pas une image ou n'existe pas.
 */
function imagePath(root: string, urlPath: string): string | null {
  let rel: string;
  try {
    rel = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return null;
  }
  const file = resolve(root, '.' + rel);
  if (!file.startsWith(root + sep)) return null; // ../ : hors du dossier
  if (!IMAGE_TYPES[extname(file).toLowerCase()]) return null;
  try {
    return statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

const program = new Command();

program
  .name('mindmark')
  .description('Visualise un fichier markdown en mindmap')
  .version('0.1.0');

program
  .command('render')
  .argument('<fichier>', 'fichier markdown source')
  .option('-o, --output <sortie>', 'fichier HTML de sortie')
  .description('Genere un fichier HTML autonome')
  .action((fichier: string, opts: { output?: string }) => {
    const src = resolve(fichier);
    const out = resolve(opts.output ?? src.replace(/\.md$/i, '') + '.html');
    const result = parse(readFileSync(src, 'utf8'));
    // HTML écrit ailleurs que le markdown : les images relatives des notes
    // restent résolues depuis le dossier du markdown
    const baseHref = dirname(out) === dirname(src) ? undefined : pathToFileURL(dirname(src)).href + '/';
    writeFileSync(out, renderHtml(result, { baseHref }));
    console.log(`Mindmap generee : ${out}`);
  });

program
  .command('stats')
  .argument('<fichier>', 'fichier markdown source')
  .option('--json', 'sortie JSON au lieu du markdown')
  .description('Affiche les metriques de la carte (noeuds, feuilles, profondeur, mots...)')
  .action((fichier: string, opts: { json?: boolean }) => {
    const result = parse(readFileSync(resolve(fichier), 'utf8'));
    const metrics = computeMetrics(result.root);
    process.stdout.write(
      opts.json ? JSON.stringify(metrics, null, 2) + '\n' : formatMetricsMarkdown(metrics, result.title),
    );
  });

program
  .command('serve')
  .argument('<fichier>', 'fichier markdown source')
  .option('-p, --port <port>', 'port du serveur local', '8137')
  .description('Serveur local avec rechargement a chaque sauvegarde')
  .action((fichier: string, opts: { port: string }) => {
    const src = resolve(fichier);
    const port = parseInt(opts.port, 10);
    const clients = new Set<ServerResponse>();

    const server = createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/edit') {
        // Édition depuis la vue (double-clic sur un nœud) : réécrit le
        // fichier ; chokidar diffusera la mise à jour à tous les clients
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          try {
            const msg = JSON.parse(body);
            if (typeof msg.type !== 'string' || typeof msg.line !== 'number') {
              res.writeHead(400).end();
              return;
            }
            const content = readFileSync(src, 'utf8');
            const eol = content.includes('\r\n') ? '\r\n' : '\n';
            const lines = content.split(/\r?\n/);
            const edit = nodeEdit(lines, msg.type, msg.line, msg.text, msg.target);
            if (edit == null) {
              res.writeHead(422).end(); // action invalide à cet endroit
              return;
            }
            lines.splice(edit.start, edit.end - edit.start, ...edit.insert);
            writeFileSync(src, lines.join(eol));
            res.writeHead(204).end();
          } catch {
            res.writeHead(400).end();
          }
        });
        return;
      }
      if (req.url === '/events') {
        // Flux SSE : un client par onglet ouvert
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      const urlPath = (req.url ?? '/').split('?')[0];
      if (req.method === 'GET' && urlPath !== '/' && urlPath !== '/index.html') {
        // images des notes, relatives au dossier du markdown ; jamais de
        // script (une image SVG ouverte directement ne s'exécute pas)
        const file = imagePath(dirname(src), urlPath);
        if (!file) {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, {
          'Content-Type': IMAGE_TYPES[extname(file).toLowerCase()],
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(readFileSync(file));
        return;
      }
      const result = parse(readFileSync(src, 'utf8'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderHtml(result, { live: true }));
    });

    chokidar.watch(src, { ignoreInitial: true }).on('change', () => {
      try {
        const result = parse(readFileSync(src, 'utf8'));
        const msg = `data: ${JSON.stringify({
          root: result.root,
          jsonOptions: result.jsonOptions,
          layout: result.layout,
          lineOffset: result.lineOffset,
          views: result.views,
        })}\n\n`;
        for (const c of clients) c.write(msg);
        console.log(`[${new Date().toLocaleTimeString()}] ${basename(src)} mis a jour (${clients.size} client(s))`);
      } catch (err) {
        console.error('Erreur de parsing :', err);
      }
    });

    // localhost uniquement : /edit réécrit le fichier, il ne doit pas être
    // joignable depuis le réseau
    server.listen(port, '127.0.0.1', () => {
      console.log(`Mindmap servie sur http://localhost:${port} (Ctrl+C pour arreter)`);
    });
  });

program.parse();
