# tinynote setup: what a fresh clone needs, and what docs/setup.md misses

## Answer

From a fresh clone a user needs only: Node installed, then `npm start` from the repo root. `npm install` is not needed. `config.json` is optional and only matters if the port must change. The port comes from the `port` key in `config.json`, default 3000. There is no environment variable or flag for it.

Minimum working sequence (*inferred* from reading the code; I did not run it):

```
git clone <repo> && cd <repo>
node --version        # must be 18 or newer (see below)
npm start             # prints: tinynote on http://localhost:3000
```

Optional, to change the port:

```
cp config.example.json config.json   # then edit "port"
```

## Node version

- The code is an ES module: `"type": "module"` (`package.json:4`) and `import` statements (`src/server.js:1-2`).
- It imports `node:http` and `node:fs` with the `node:` prefix (`src/server.js:1-2`). Support for that prefix in `import` arrived in Node 14.18 / 16 *(inferred from my knowledge of Node, not from the repo)*.
- It uses the nullish coalescing operator `??` (`src/server.js:5`), which needs Node 14 or newer.
- Nothing else in `src/server.js` or `scripts/check-links.js` needs a newer feature. The checker uses `matchAll`, which needs Node 12 or newer.
- So the hard floor is about Node 14.18, and Node 16 is the first clean one. The repo declares nothing: no `engines` field in `package.json`, and I found no `.nvmrc` or `.node-version` file. I would recommend documenting "Node 18 or newer" because older lines are end-of-life. That is a recommendation, not something the code requires.

## Is `npm install` needed?

No.

- `package.json` has no `dependencies` or `devDependencies` (`package.json:1-9`).
- The server imports only Node built-ins (`src/server.js:1-2`), and so does the link checker (`scripts/check-links.js:2-3`).
- There is no lockfile in the repo. I listed the tree and found no `package-lock.json`.
- Step 3 of `docs/setup.md` is therefore a harmless no-op that creates nothing useful. It misleads readers into thinking there are dependencies. It also needs npm, which ships with Node but is not named in the doc.

## How the port is configured

- `src/server.js:4` reads `config.json` only if it exists in the current working directory. The path is relative, so it depends on where the user runs `node`, not where the file lives. Starting from another directory silently ignores the config and uses the default.
- `src/server.js:5`: `port = config.port ?? 3000`. The default is 3000.
- There is no `PORT` environment variable and no command-line flag. Setting `PORT=4000 npm start` does nothing *(inferred from the absence of any `process.env` or `process.argv` use in `src/server.js`)*.
- `config.example.json` is the template: `{ "port": 3000 }` (`config.example.json:1`).
- `config.json` is not in `.gitignore` (`.gitignore:1-3` lists only `node_modules/`, `.hero-factory/`, `/missions/`). A user's local config would show up as untracked or could be committed by accident.
- Malformed JSON in `config.json` makes `JSON.parse` throw at startup (`src/server.js:4`). There is no error handling around it.
- A port already in use fails with a Node `EADDRINUSE` error. `docs/faq.md:3` mentions the problem but does not say how to change the port.

## What `docs/setup.md` leaves out or leaves vague

Current text (`docs/setup.md:3-7`): install Node, clone, `npm install`, "configure it as usual", `npm start`.

| Step | Problem | Kind |
|---|---|---|
| 1. "Install Node." | No version. The code needs 14.18 or newer; 18 or newer is advisable. It does not say how to check (`node --version`). | vague |
| 2. "Clone the repo." | No URL and no instruction to `cd` into the repo. This matters because config loading is relative to the working directory. | vague |
| 3. "Run `npm install`." | Not needed. There are no dependencies. | wrong or redundant |
| 4. "Then configure it as usual." | "As usual" has no referent. The only configuration is the optional `port` in `config.json`. The doc never mentions `config.example.json`, never says to copy it, never says the file is optional, and never says the key is `port`. | vague, missing |
| 5. "`npm start`." | Correct (`package.json:6` runs `node src/server.js`). It does not say what success looks like (the line `tinynote on http://localhost:3000`) or which URL to open. | incomplete |

Missing entirely:

- How to change the port, and that there is no environment variable.
- That the command must run from the repo root.
- How to use the app. `GET` returns all notes, one per line, and `POST` with a body saves a note (`src/server.js:9-18`). For example, `curl -d 'hello' localhost:3000` saves a note and `curl localhost:3000` lists them. This is *inferred* from the code and not run. A new user starting the server and opening it will see a blank page.
- That notes live in memory only (`const notes = []`, `src/server.js:6`). They are lost on every restart.
- A pointer to a fix for port conflicts: the FAQ says "Pick another port" but not how (`docs/faq.md:3`).
- Link check: `setup.md:9` links to `faq.md`, which exists in `docs/`, so the link is fine.

## Suggested corrected steps (for the writer)

1. Install Node 18 or newer. Check with `node --version`.
2. Clone the repo and `cd` into it.
3. Skip `npm install`: there are no dependencies.
4. Optional: `cp config.example.json config.json` and change `port` (default 3000).
5. `npm start`, then expect `tinynote on http://localhost:<port>`.
6. Try it: `curl -d 'my first note' localhost:3000`, then `curl localhost:3000`.

## Open points I could not settle from the repo

- Which Node version the maintainers intend to support. Nothing declares it, so "18 or newer" is my recommendation.
- The clone URL, since no remote or homepage is declared in `package.json` or `README.md`.
- I did not run the app, as my orders forbid running anything that changes state, so every behaviour above comes from reading the code.

## Sources

- `package.json`
- `src/server.js`
- `config.example.json`
- `.gitignore`
- `docs/setup.md`
- `docs/faq.md`
- `README.md`
- `scripts/check-links.js`
