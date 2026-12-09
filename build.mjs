import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { normalizeArticle, encodeArticle, normalizeConfig } from './model.js';

const root = new URL('./', import.meta.url);
const output = new URL('./dist/', root);
const articlesDir = new URL('entries/', root);
const staticFiles = [
  'index.html', 'styles.css', 'favicon.svg', 'app.js', 'wiki.js', 'model.js',
  'editor.js', 'publishing.js', 'tools.js', 'katex.min.js', 'KaTeX-LICENSE.txt',
];
const files = await readdir(articlesDir, { withFileTypes: true });
const config = normalizeConfig(JSON.parse(await readFile(new URL('config.json', root), 'utf8')));
const entries = [];
for (const file of files) {
  if (!file.isFile() || !file.name.endsWith('.json')) continue;
  try {
    const article = normalizeArticle(JSON.parse(await readFile(new URL(file.name, articlesDir), 'utf8')));
    if (file.name !== article.slug + '.json') throw new Error('El nombre debe coincidir con la URL del artículo.');
    entries.push({ article, source: encodeArticle(article) });
  } catch (error) {
    throw new Error('entries/' + file.name + ': ' + error.message, { cause: error });
  }
}
entries.sort((a, b) => b.article.updated.localeCompare(a.article.updated) || a.article.title.localeCompare(b.article.title, 'es'));

await rm(output, { recursive: true, force: true });
await mkdir(new URL('entries/', output), { recursive: true });
await Promise.all(staticFiles.map(file => cp(new URL(file, root), new URL(file, output))));
const catalog = entries.map(({ article }) => ({
  slug: article.slug, kind: article.kind, title: article.title, summary: article.summary,
  categories: article.categories, updated: article.updated,
  search: article.body.replace(/<[^>]+>|\[\[|\]\]|'{2,3}|^={2,5}|={2,5}$/gm, ' ').replace(/\s+/g, ' '),
}));
await Promise.all([
  writeFile(new URL('config.json', output), JSON.stringify(config)),
  writeFile(new URL('catalog.json', output), JSON.stringify(catalog)),
  ...entries.map(({ article, source }) => writeFile(new URL('entries/' + article.slug + '.json', output), source)),
]);
console.log('Wiki compilada con ' + entries.length + ' páginas.');
