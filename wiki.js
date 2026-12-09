import { articleUrl, makeSlug, safeImage } from './model.js';

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value !== undefined && value !== null) node.setAttribute(name, String(value));
  }
  node.append(...children.flat().filter(child => child != null));
  return node;
}

export function action(text, callback, className = 'button') {
  const button = el('button', { type: 'button', class: className }, text);
  button.addEventListener('click', callback);
  return button;
}

export function externalLink(text, url, className) {
  return el('a', { href: url, class: className, target: '_blank', rel: 'noopener noreferrer' }, text);
}

const headingPattern = /^(={2,5})\s*(.*?)\s*\1\s*$/;
const standaloneFormula = /^(?:\$\$(.+)\$\$|<math\s+display=["']?block["']?\s*>(.+)<\/math>)$/i;
const refListPattern = /^<references\s*\/\s*>$/i;
const listPattern = /^([*#])\s+(.+)$/;
const tokenPattern = /<nowiki>([\s\S]*?)<\/nowiki>|<ref>([\s\S]*?)<\/ref>|\[\[([^\]\n]+)\]\]|\[(https?:\/\/[^\s\]]+)(?:[ \t]+([^\]\n]+))?\]|<math>([\s\S]*?)<\/math>|\$(?!\$)([^\n$]+)\$|'''(.+?)'''|''(.+?)''/gi;

function listTable(lines) {
  const rows = [];
  let row = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('|-')) {
      if (row.length) rows.push(row);
      row = [];
    } else if (line.startsWith('!') || line.startsWith('|')) {
      const head = line[0] === '!';
      for (const text of line.slice(1).split(head ? '!!' : '||')) {
        row.push({ head, text: text.trim() });
      }
    }
  }
  if (row.length) rows.push(row);
  return rows;
}

function blocksFrom(source) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let paragraph = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: 'p', text: paragraph.join('\n') });
    paragraph = [];
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    const heading = headingPattern.exec(line);
    const formula = standaloneFormula.exec(line);
    const list = listPattern.exec(line);
    if (!line) {
      flush();
    } else if (heading && heading[2]) {
      flush();
      blocks.push({ kind: 'heading', depth: heading[1].length, text: heading[2] });
    } else if (formula || (line === '$$' && lines.slice(index + 1).some(next => next.trim() === '$$'))) {
      flush();
      const tex = [];
      if (formula) {
        tex.push(formula[1] ?? formula[2]);
      } else {
        index += 1;
        while (lines[index].trim() !== '$$') {
          tex.push(lines[index]);
          index += 1;
        }
      }
      blocks.push({ kind: 'math', text: tex.join('\n') });
    } else if (line.startsWith('{|')) {
      const end = lines.findIndex((next, nextIndex) => nextIndex > index && next.trim() === '|}');
      if (end < 0) {
        paragraph.push(lines[index]);
        continue;
      }
      flush();
      blocks.push({ kind: 'table', rows: listTable(lines.slice(index + 1, end)) });
      index = end;
    } else if (list) {
      flush();
      const items = [list[2]];
      while (lines[index + 1]?.trim().startsWith(list[1] + ' ')) {
        items.push(lines[index + 1].trim().slice(2));
        index += 1;
      }
      blocks.push({ kind: list[1] === '*' ? 'ul' : 'ol', items });
    } else if (refListPattern.test(line)) {
      flush();
      blocks.push({ kind: 'references' });
    } else {
      paragraph.push(lines[index]);
    }
  }
  flush();
  return blocks;
}

function safeHttpUrl(value) {
  try {
    const url = new URL(value);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    return '';
  }
  return '';
}

function atom(tag, node, source, className) {
  return el(tag, {
    class: className || 'wiki-atom', 'data-wiki-source': source, contenteditable: false,
  }, node);
}

function formulaNode(tex, block, visual, source) {
  const tag = block ? 'div' : 'span';
  const node = el(tag, { class: block ? 'math-display' : 'math-inline' });
  try {
    if (!globalThis.katex) throw new Error('KaTeX no cargó');
    globalThis.katex.render(tex, node, { output: 'mathml', displayMode: block, trust: false, maxExpand: 300, maxSize: 12 });
  } catch {
    node.classList.add('math-error');
    node.title = 'No se pudo interpretar esta fórmula.';
    node.append(el('code', {}, tex));
  }
  return visual ? atom(tag, node, source, block ? 'wiki-atom math-block' : 'wiki-atom') : node;
}

export function imageFigure(image, caption = image.caption, interactive = true) {
  const src = safeImage(image.src);
  if (!src) return el('span', { class: 'muted' }, 'Imagen no disponible');
  const img = el('img', { src, alt: image.alt || caption || '', loading: 'lazy', decoding: 'async' });
  const figure = el('figure', {});
  if (interactive) {
    const link = action('', () => {
      const dialog = el('dialog', { class: 'lightbox' });
      const close = action('×', () => dialog.close(), 'icon-button');
      close.setAttribute('aria-label', 'Cerrar imagen');
      dialog.append(close, el('img', { src, alt: img.alt }));
      if (caption) dialog.append(el('p', {}, caption));
      dialog.addEventListener('close', () => dialog.remove(), { once: true });
      document.body.append(dialog);
      dialog.showModal();
    }, 'image-button');
    link.setAttribute('aria-label', 'Ampliar imagen' + (img.alt ? ' — ' + img.alt : ''));
    link.append(img);
    figure.append(link);
  } else {
    figure.append(img);
  }
  if (caption) figure.append(el('figcaption', {}, caption));
  return figure;
}

function inlineImage(target, label, context, source) {
  const image = context.images.find(entry => entry.id === target);
  if (context.visual) {
    return atom('span', el('span', {}, 'Imagen: ' + (label || image?.caption || target)), source);
  }
  if (!image) return el('span', { class: 'muted' }, 'Imagen no disponible: ' + target);
  return el('span', { class: 'embedded-image' },
    el('img', { src: safeImage(image.src), alt: image.alt || label || '', loading: 'lazy' }),
    label ? el('small', {}, label) : null);
}

function reference(source, text, context) {
  const index = context.references.push(text);
  if (context.visual) return atom('sup', el('span', {}, '[' + index + ']'), source);
  const anchor = el('a', {
    href: '#' + context.prefix + 'ref-' + index,
    'aria-label': 'Ir a referencia ' + index,
  }, '[' + index + ']');
  return el('sup', { id: context.prefix + 'cite-' + index, class: 'citation' }, anchor);
}

function inline(source, context, depth = 0) {
  if (depth > 6) return [document.createTextNode(source)];
  const nodes = [];
  let last = 0;
  for (const match of source.matchAll(tokenPattern)) {
    if (match.index > last) nodes.push(document.createTextNode(source.slice(last, match.index)));
    const [raw, literal, cite, wikiLink, external, label, mathTag, mathDollar, strong, emphasis] = match;
    if (literal !== undefined) {
      nodes.push(context.visual ? atom('span', el('span', {}, literal), raw) : document.createTextNode(literal));
    } else if (cite !== undefined) {
      nodes.push(context.inReference ? document.createTextNode(cite) : reference(raw, cite, context));
    } else if (wikiLink) {
      const [target, ...parts] = wikiLink.split('|');
      const caption = parts.join('|').trim();
      const imageMatch = /^(?:Archivo|File):(.+)$/i.exec(target.trim());
      if (imageMatch) {
        nodes.push(inlineImage(imageMatch[1], caption, context, raw));
      } else {
        const slug = makeSlug(target);
        const text = caption || target.trim();
        if (context.visual) nodes.push(atom('span', el('span', { class: 'wiki-link' }, text), raw));
        else if (slug) nodes.push(el('a', {
          href: articleUrl(slug), class: context.slugs.has(slug) ? 'wiki-link' : 'wiki-link missing-link',
        }, text));
        else nodes.push(document.createTextNode(text));
      }
    } else if (external) {
      const url = safeHttpUrl(external);
      const text = label || external;
      if (context.visual) nodes.push(atom('span', el('span', { class: 'wiki-link' }, text), raw));
      else nodes.push(url ? externalLink(text, url) : document.createTextNode(text));
    } else if (mathTag || mathDollar) {
      nodes.push(formulaNode(mathTag || mathDollar, false, context.visual, raw));
    } else {
      nodes.push(el(strong !== undefined ? 'strong' : 'em', {}, inline(strong ?? emphasis, context, depth + 1)));
    }
    last = match.index + raw.length;
  }
  if (last < source.length) nodes.push(document.createTextNode(source.slice(last)));
  return nodes;
}

function referenceList(context) {
  if (!context.references.length) return null;
  const items = context.references.map((text, index) => {
    const number = index + 1;
    const backlink = el('a', {
      class: 'citation-back', href: '#' + context.prefix + 'cite-' + number,
      'aria-label': 'Volver a la cita ' + number,
    }, '↑');
    return el('li', { id: context.prefix + 'ref-' + number }, backlink, ' ',
      inline(text, { ...context, inReference: true }));
  });
  return el('section', { class: 'references', id: context.prefix + 'referencias' },
    el('h2', {}, 'Referencias'), el('ol', {}, items));
}

export function renderWiki(source, options = {}) {
  const context = {
    references: [], images: options.images ?? [], visual: options.visual ?? false,
    slugs: options.slugs ?? new Set(), prefix: options.prefix ?? '',
  };
  const outline = [];
  const ids = new Set(['referencias', 'galeria', 'categorias']);
  const root = document.createDocumentFragment();
  let referenceMarker;
  for (const block of blocksFrom(source)) {
    if (block.kind === 'heading') {
      const title = block.text.replace(/'{2,3}/g, '');
      const base = makeSlug(title) || 'seccion';
      let id = base;
      let suffix = 2;
      while (ids.has(id)) id = base + '-' + suffix++;
      ids.add(id);
      outline.push({ title, id: context.prefix + id, depth: block.depth });
      root.append(el('h' + block.depth, context.visual ? {} : { id: context.prefix + id }, inline(block.text, context)));
    } else if (block.kind === 'math') {
      root.append(formulaNode(block.text, true, context.visual, '$$\n' + block.text + '\n$$'));
    } else if (block.kind === 'ul' || block.kind === 'ol') {
      root.append(el(block.kind, {}, block.items.map(text => el('li', {}, inline(text, context)))));
    } else if (block.kind === 'table') {
      const table = el('table', { class: 'wiki-table' }, el('tbody', {},
        block.rows.map(row => el('tr', {},
          row.map(cell => el(cell.head ? 'th' : 'td', {}, inline(cell.text, context)))))));
      root.append(el('div', { class: 'table-scroll' }, table));
    } else if (block.kind === 'references') {
      if (context.visual) root.append(atom('div', el('span', {}, 'Referencias'), '<references />'));
      else if (!referenceMarker) {
        referenceMarker = el('div', { hidden: '' });
        root.append(referenceMarker);
      }
    } else {
      root.append(el('p', {}, inline(block.text, context)));
    }
  }
  if (!context.visual) {
    const section = referenceList(context);
    if (referenceMarker) {
      if (section) referenceMarker.replaceWith(section);
      else referenceMarker.remove();
    } else if (section) root.append(section);
    if (section) outline.push({ title: 'Referencias', id: section.id, depth: 2 });
  }
  return { root, outline };
}

function serializeTable(table) {
  const rows = Array.from(table.rows, row => Array.from(row.cells, cell =>
    (cell.tagName === 'TH' ? '! ' : '| ') + serializeChildren(cell).trim().replace(/\n+/g, ' ')).join('\n'));
  return '\n\n{| class="wikitable"\n' + rows.join('\n|-\n') + '\n|}\n\n';
}

function serializeChildren(node) {
  return Array.from(node.childNodes, serializeNode).join('');
}

function serializeNode(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent.replace(/\u00a0/g, ' ');
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const tag = node.tagName;
  const source = node.dataset.wikiSource;
  if (source) return tag === 'DIV' ? '\n\n' + source + '\n\n' : source;
  if (tag === 'BR') return '\n';
  if (tag === 'TABLE') return serializeTable(node);
  if (tag === 'UL' || tag === 'OL') {
    const marker = tag === 'UL' ? '* ' : '# ';
    return '\n\n' + Array.from(node.children, child =>
      marker + serializeChildren(child).trim().replace(/\n+/g, ' ')).join('\n') + '\n\n';
  }
  const text = serializeChildren(node);
  if (tag === 'B' || tag === 'STRONG' || node.style.fontWeight === 'bold') return "'''" + text + "'''";
  if (tag === 'I' || tag === 'EM' || node.style.fontStyle === 'italic') return "''" + text + "''";
  if (/^H[2-5]$/.test(tag)) {
    const eq = '='.repeat(Number(tag[1]));
    return '\n\n' + eq + ' ' + text.trim() + ' ' + eq + '\n\n';
  }
  if (tag === 'P' || (tag === 'DIV' && !node.classList.contains('table-scroll'))) return '\n\n' + text + '\n\n';
  return text;
}

export function wikiSource(editor) {
  return serializeChildren(editor).replace(/\n{3,}/g, '\n\n').trim();
}

export function renderArticle(article, slugs, { preview = false } = {}) {
  const body = el('div', { class: 'article-body' });
  const prefix = preview ? 'preview-' : '';
  const box = article.infobox;
  const photo = article.images.find(image => image.id === box.image);
  if (box.title || box.rows.length || photo) {
    const info = el('aside', { class: 'infobox', 'aria-label': 'Ficha' });
    info.append(el('h2', {}, box.title || 'Ficha'));
    if (photo) info.append(imageFigure(photo, photo.caption, !preview));
    if (box.rows.length) {
      info.append(el('dl', {}, box.rows.map(row => el('div', {},
        el('dt', {}, row.label),
        el('dd', {}, inline(row.value, { visual: false, images: article.images, slugs, inReference: true }))))));
    }
    body.append(info);
  }
  const rendered = renderWiki(article.body, { images: article.images, slugs, prefix });
  body.append(rendered.root);
  if (article.images.length) {
    const galleryId = prefix + 'galeria';
    rendered.outline.push({ title: 'Galería', id: galleryId, depth: 2 });
    body.append(el('section', { class: 'gallery-section', id: galleryId },
      el('h2', {}, 'Galería'),
      el('div', { class: 'gallery' }, article.images.map(image => imageFigure(image, image.caption, !preview)))));
  }
  return { body, outline: rendered.outline };
}
