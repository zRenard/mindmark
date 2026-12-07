#!/usr/bin/env node
import { Command } from 'commander';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer, ServerResponse } from 'node:http';
import { resolve, basename } from 'node:path';
import chokidar from 'chokidar';
import { parse, renderHtml, nodeEdit } from '@mindmark/core';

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
    writeFileSync(out, renderHtml(result));
    console.log(`Mindmap generee : ${out}`);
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
        })}\n\n`;
        for (const c of clients) c.write(msg);
        console.log(`[${new Date().toLocaleTimeString()}] ${basename(src)} mis a jour (${clients.size} client(s))`);
      } catch (err) {
        console.error('Erreur de parsing :', err);
      }
    });

    server.listen(port, () => {
      console.log(`Mindmap servie sur http://localhost:${port} (Ctrl+C pour arreter)`);
    });
  });

program.parse();
