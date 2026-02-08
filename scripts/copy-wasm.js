import { promises as fs } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import https from 'https';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const ROOT = join(__dirname, '..');
const GRAMMARS_DIR = join(ROOT, 'public', 'grammars');

// Pre-built WASM grammars from tree-sitter-wasms npm package via unpkg CDN
// https://www.npmjs.com/package/tree-sitter-wasms
const GRAMMAR_URLS = {
  python: 'https://unpkg.com/tree-sitter-wasms@0.1.11/out/tree-sitter-python.wasm',
  javascript: 'https://unpkg.com/tree-sitter-wasms@0.1.11/out/tree-sitter-javascript.wasm',
  typescript: 'https://unpkg.com/tree-sitter-wasms@0.1.11/out/tree-sitter-typescript.wasm',
  go: 'https://unpkg.com/tree-sitter-wasms@0.1.11/out/tree-sitter-go.wasm',
  rust: 'https://unpkg.com/tree-sitter-wasms@0.1.11/out/tree-sitter-rust.wasm',
  java: 'https://unpkg.com/tree-sitter-wasms@0.1.11/out/tree-sitter-java.wasm',
  cpp: 'https://unpkg.com/tree-sitter-wasms@0.1.11/out/tree-sitter-cpp.wasm',
};

async function ensureDir(dir) {
  try {
    await fs.mkdir(dir, { recursive: true });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
  }
}

function downloadFile(url, destPath) {
  return new Promise((resolve, reject) => {
    const file = [];

    const request = (url) => {
      https.get(url, (response) => {
        // Handle redirects
        if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
          let redirectUrl = response.headers.location;
          // Handle relative redirects
          if (!redirectUrl.startsWith('http')) {
            const urlObj = new URL(url);
            redirectUrl = `${urlObj.protocol}//${urlObj.host}${redirectUrl}`;
          }
          request(redirectUrl);
          return;
        }

        if (response.statusCode !== 200) {
          reject(new Error(`HTTP ${response.statusCode}`));
          return;
        }

        response.on('data', chunk => file.push(chunk));
        response.on('end', async () => {
          try {
            await fs.writeFile(destPath, Buffer.concat(file));
            resolve();
          } catch (e) {
            reject(e);
          }
        });
        response.on('error', reject);
      }).on('error', reject);
    };

    request(url);
  });
}

async function copyTreeSitterWasm() {
  const treeSitterPath = join(ROOT, 'node_modules', 'web-tree-sitter', 'tree-sitter.wasm');
  const destPath = join(GRAMMARS_DIR, 'tree-sitter.wasm');

  try {
    await fs.copyFile(treeSitterPath, destPath);
    console.log('Copied tree-sitter.wasm');
  } catch (e) {
    console.error('Failed to copy tree-sitter.wasm:', e.message);
  }
}

async function downloadGrammars() {
  for (const [lang, url] of Object.entries(GRAMMAR_URLS)) {
    const destPath = join(GRAMMARS_DIR, `tree-sitter-${lang}.wasm`);

    try {
      // Check if already downloaded
      await fs.access(destPath);
      console.log(`Skipping ${lang} (already exists)`);
      continue;
    } catch {
      // File doesn't exist, download it
    }

    try {
      console.log(`Downloading ${lang} grammar...`);
      await downloadFile(url, destPath);
      const stats = await fs.stat(destPath);
      console.log(`Downloaded tree-sitter-${lang}.wasm (${Math.round(stats.size / 1024)} KB)`);
    } catch (e) {
      console.error(`Failed to download ${lang} grammar:`, e.message);
    }
  }
}

async function main() {
  console.log('Setting up Tree-sitter WASM files...\n');

  await ensureDir(GRAMMARS_DIR);
  await copyTreeSitterWasm();
  await downloadGrammars();

  console.log('\nTree-sitter setup complete!');
}

main().catch(console.error);
