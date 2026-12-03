// Extracts every Mermaid block preceded by <!-- source: path.mmd --> from the diagram documents.
// Usage (from azure-local/): node docs/diagrams/extract-mmd.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const documents = ['architecture-diagrams.md', 'sequence-diagrams.md'];
const block = /<!-- source: ([^\s]+\.mmd) -->\s*```mermaid\r?\n([\s\S]*?)```/g;

let count = 0;
for (const document of documents) {
  const text = readFileSync(join(here, document), 'utf8');
  for (const [, target, body] of text.matchAll(block)) {
    const path = join(here, target);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
    count += 1;
    console.log(`${document} → ${target}`);
  }
}
console.log(`${count} diagram(s) extracted`);
