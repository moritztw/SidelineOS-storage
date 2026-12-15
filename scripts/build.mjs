import { compile, optimize } from '@tailwindcss/node';
import { Scanner } from '@tailwindcss/oxide';
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const CLEAN_DIST = process.argv.includes('--clean');
const PLUGIN_SCOPE_SELECTOR = '[data-sl-plugin="storage"]';

/** Verbindliche ImportMap-Externals aus SidelineOS-Core (SDK v3.0). */
const CORE_IMPORTMAP_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  'lucide-react',
  '@sidelineos/plugin-sdk',
];

/**
 * Kapselt alle Regeln innerhalb eines `@layer utilities { ... }`-Blocks unter dem
 * Plugin-Root-Selektor `[data-sl-plugin="storage"]`, damit Host-CSS unberuehrt bleibt.
 */
function scopeUtilitiesLayer(css, scopeSelector) {
  const marker = '@layer utilities';
  let cursor = 0;
  let result = '';

  while (cursor < css.length) {
    const idx = css.indexOf(marker, cursor);
    if (idx === -1) {
      result += css.slice(cursor);
      break;
    }

    const openBrace = css.indexOf('{', idx + marker.length);
    const semicolon = css.indexOf(';', idx + marker.length);
    if (openBrace === -1 || (semicolon !== -1 && semicolon < openBrace)) {
      result += css.slice(cursor, idx + marker.length);
      cursor = idx + marker.length;
      continue;
    }

    let depth = 0;
    let endBrace = -1;
    for (let i = openBrace; i < css.length; i += 1) {
      const ch = css[i];
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          endBrace = i;
          break;
        }
      }
    }

    if (endBrace === -1) {
      result += css.slice(cursor);
      break;
    }

    const inner = css.slice(openBrace + 1, endBrace);
    result += css.slice(cursor, openBrace + 1);
    result += `\n${scopeSelector} {\n${inner}\n}\n}`;
    cursor = endBrace + 1;
  }

  return result;
}

/**
 * Verifiziert verbindliche Host-CSS-Schutzregeln fuer SidelineOS Theme Engine 2.0.
 */
function assertPluginCssGuards(css) {
  if (!/\[data-sl-plugin="?storage"?\]/.test(css)) {
    throw new Error(
      `CSS-Guard fehlgeschlagen: dist/client.css enthaelt nicht den erwarteten Scope-Selektor ${PLUGIN_SCOPE_SELECTOR}.`
    );
  }

  if (/@layer\s+base\s*\{/.test(css)) {
    throw new Error(
      'CSS-Guard fehlgeschlagen: dist/client.css enthaelt ein @layer base (Preflight) und wuerde Host-Styles ueberschreiben.'
    );
  }

  const rootBlockRegex = /:root\b[^{]*\{([^}]*)\}/g;
  for (const match of css.matchAll(rootBlockRegex)) {
    if (/--sl-[a-z0-9-]+\s*:/i.test(match[1])) {
      throw new Error(
        'CSS-Guard fehlgeschlagen: dist/client.css ueberschreibt globale --sl-*-Tokens auf :root.'
      );
    }
  }
}

async function buildClientCss() {
  const stylesPath = path.join(ROOT_DIR, 'src/styles.css');
  const cssSource = await fs.readFile(stylesPath, 'utf8');

  const scanner = new Scanner({
    sources: [
      { base: path.join(ROOT_DIR, 'src'), pattern: '**/*.{ts,tsx}', negated: false },
    ],
  });
  const candidates = scanner.scan();

  const compiler = await compile(cssSource, {
    base: ROOT_DIR,
    onDependency() {},
  });

  let output = compiler.build(candidates);

  // Tailwind-v4 Theme-Block und Universal-Property-Initialisierer auf den Plugin-Root kapseln
  output = output
    .replaceAll(':root, :host {', `${PLUGIN_SCOPE_SELECTOR} {`)
    .replaceAll(
      '*, ::before, ::after, ::backdrop {',
      `${PLUGIN_SCOPE_SELECTOR} *, ${PLUGIN_SCOPE_SELECTOR} ::before, ${PLUGIN_SCOPE_SELECTOR} ::after, ${PLUGIN_SCOPE_SELECTOR} ::backdrop {`
    );

  // Alle Utilities innerhalb von `@layer utilities` unter `[data-sl-plugin="storage"]` kapseln
  output = scopeUtilitiesLayer(output, PLUGIN_SCOPE_SELECTOR);

  const optimized = optimize(output, {
    file: 'dist/client.css',
    minify: true,
  });

  assertPluginCssGuards(optimized.code);

  await fs.writeFile(path.join(DIST_DIR, 'client.css'), optimized.code, 'utf8');
  return Buffer.byteLength(optimized.code, 'utf8');
}

async function runBuild() {
  if (CLEAN_DIST) {
    await fs.rm(DIST_DIR, { recursive: true, force: true });
  }
  await fs.mkdir(DIST_DIR, { recursive: true });

  await build({
    entryPoints: [path.join(ROOT_DIR, 'src/client.tsx')],
    outfile: path.join(DIST_DIR, 'client.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: ['es2022'],
    jsx: 'automatic',
    sourcemap: false,
    minify: false,
    external: CORE_IMPORTMAP_EXTERNALS,
  });

  await build({
    entryPoints: [path.join(ROOT_DIR, 'src/server.ts')],
    outfile: path.join(DIST_DIR, 'server.js'),
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: ['node22'],
    sourcemap: false,
    minify: false,
    external: ['@sidelineos/plugin-sdk', 'pg'],
    loader: {
      '.sql': 'text',
    },
    banner: {
      js: "import { createRequire as __slStorageCreateRequire } from 'node:module'; const require = __slStorageCreateRequire(import.meta.url);",
    },
  });

  const serverCode = await fs.readFile(path.join(DIST_DIR, 'server.js'), 'utf8');
  if (/from\s+["']@sidelineos\/plugin-sdk["']/.test(serverCode)) {
    throw new Error(
      'Server-Bundle-Guard fehlgeschlagen: dist/server.js darf keinen Runtime-Import von "@sidelineos/plugin-sdk" enthalten (nur `import type` verwenden).'
    );
  }

  const cssBytes = await buildClientCss();
  const clientStat = await fs.stat(path.join(DIST_DIR, 'client.js'));
  const serverStat = await fs.stat(path.join(DIST_DIR, 'server.js'));

  console.log(
    `Plugin-Build abgeschlossen: dist/client.js (${clientStat.size} Bytes), dist/client.css (${cssBytes} Bytes), dist/server.js (${serverStat.size} Bytes)`
  );
}

runBuild().catch((err) => {
  console.error('Plugin-Build fehlgeschlagen:', err);
  process.exitCode = 1;
});
