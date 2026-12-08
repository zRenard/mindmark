# AGENTS.md

Consignes pour les agents (et les humains) qui travaillent sur Mindmark.
La documentation fonctionnelle est dans [README.md](README.md).

## Publication sur le Visual Studio Marketplace

L'extension (`packages/vscode-extension`, nom `zrenard-mindmark`, titre
« Mindmark (zRenard) », éditeur `zrenard`)
est publiée **uniquement par GitHub Actions**, via Trusted Publishing (OIDC).
Il n'y a **aucun jeton d'accès** (PAT Azure DevOps) : ne pas en créer, ne pas
utiliser `vsce login`, ne pas ajouter de secret `VSCE_PAT`.

Le nom `mindmark` (et le titre « MindMark ») est déjà pris sur le
Marketplace par un autre éditeur : ne pas revenir à ce nom. Le dépôt, la
CLI et le core gardent le nom mindmark.

### Configuration côté Marketplace (déjà faite)

Politique Trusted Publishing du publisher `zrenard`
(<https://marketplace.visualstudio.com/manage>) :

| Champ            | Valeur                 |
|------------------|------------------------|
| Provider         | GitHub Actions         |
| Repository owner | `zRenard`              |
| Repository       | `mindmark`             |
| Workflow         | `publish.yml`          |
| Environment      | *(vide)*               |

Conséquences pour le workflow
[.github/workflows/publish.yml](.github/workflows/publish.yml) :

- ne pas le renommer ni le déplacer, sinon l'échange OIDC est refusé ;
- ne pas lui ajouter d'`environment:` GitHub sans renseigner le même nom
  dans la politique ;
- garder `permissions: id-token: write` sur le job ;
- ne pas utiliser `actions/checkout` : le dépôt est en SHA-256 et
  l'action échoue (« couldn't find remote ref ») ; le workflow fait un
  `git clone --depth 1 --branch "$GITHUB_REF_NAME"` à la place (même
  contrainte pour tout futur workflow CI) ;
- `actions/setup-node@v7` (Node 24) : les versions ≤ v4 tournent sous
  Node 20, déprécié sur les runners GitHub (avertissement à chaque run).
  Avant de monter de version majeure, lire les « Breaking Changes » des
  notes de version (`gh api repos/actions/setup-node/releases/latest`) ;
  le workflow déclare `cache: npm` explicitement (le cache automatique
  est limité à npm depuis la v6) ;
- la commande est `npx vsce publish --no-dependencies --oidc`
  (`@vscode/vsce` ≥ 4.1.1 du projet ; `--oidc` ne se rabat jamais sur un
  PAT : si l'échange échoue, le job échoue).

### Procédure pour une nouvelle version

1. Monter `version` dans
   [packages/vscode-extension/package.json](packages/vscode-extension/package.json)
   (semver : correctif / fonctionnalité / rupture).
2. Dans [packages/vscode-extension/CHANGELOG.md](packages/vscode-extension/CHANGELOG.md)
   (affiché sur la page Marketplace, en français, pour les utilisateurs),
   renommer la section « Non publié » en `## X.Y.Z`. Entre deux
   publications, chaque changement visible y est noté au fil de l'eau.
3. Mettre à jour
   [packages/vscode-extension/README.md](packages/vscode-extension/README.md)
   si des fonctionnalités visibles changent (c'est la page Marketplace).
4. Vérifier en local :

   ```bash
   npm test                       # build complet + tests
   npm run package -w zrenard-mindmark    # -> packages/vscode-extension/zrenard-mindmark-<version>.vsix
   "$LOCALAPPDATA/Programs/Microsoft VS Code/bin/code.cmd" --install-extension packages/vscode-extension/zrenard-mindmark-<version>.vsix --force
   ```

   (`code` du PATH pointe vers `Code.exe` et ne fait rien en silence :
   passer par `code.cmd`.)
5. Commiter, pousser `main`, puis pousser le tag **égal à la version** :

   ```bash
   git tag vX.Y.Z && git push origin vX.Y.Z
   ```

   Le workflow vérifie que le tag correspond à la version, lance `npm ci`
   et `npm test`, puis publie. Il peut aussi être lancé à la main (onglet
   Actions, *Run workflow*) : il publie alors la version du `package.json`.
6. Suivre le run dans l'onglet Actions ; la page Marketplace se met à jour
   quelques minutes après.

Une même version ne peut pas être publiée deux fois : en cas d'échec après
publication, monter la version plutôt que repousser le tag.

## Règles du dépôt

- `examples/revontulet.md` contient des données privées : il est ignoré par
  git et ne doit **jamais** être commité ni publié. Utiliser
  `examples/demo.md` comme exemple.
- Le dépôt git est en SHA-256 (comme le dépôt GitHub).
- Fins de ligne LF (`.gitattributes`).
- `packages/core/src/d3.generated.ts` est généré au build
  (`scripts/embed-d3.mjs`) et ignoré par git.
- Dans `packages/core/src/renderers.ts`, le code client est un gabarit
  `String.raw` : **aucun backtick ni `${`** à l'intérieur, y compris dans
  les commentaires.
- Tests : `npm test` (jsdom, `node --test test/*.test.mjs`) ; ils doivent
  tous passer avant une publication. Le workflow
  [.github/workflows/ci.yml](.github/workflows/ci.yml) les lance à chaque
  push sur `main` et à chaque pull request (sans `actions/checkout`, comme
  publish.yml).
