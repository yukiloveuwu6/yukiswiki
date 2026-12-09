import {
  articleUrl, DEFAULT_CONFIG, encodeArticle, fold, normalizeArticle, normalizeConfig, pageUrl, repoUrl, validSlug, viewNames,
} from './model.js';
import { action, el, externalLink, renderArticle } from './wiki.js';
import { articleEditor, draftList, isDraftId, newDraftId, themeEditor } from './editor.js';
import { deleteDialog, downloadText } from './publishing.js';
import { toolsPage } from './tools.js';

const main = document.querySelector('main');
const sidebar = document.querySelector('#sidebar');
const searchDialog = document.querySelector('#search-dialog');
const searchInput = document.querySelector('#search-input');
const searchResults = document.querySelector('#search-results');
const params = new URLSearchParams(location.search);
const parameter = (name, legacy) => params.get(name) ?? params.get(legacy);
const view = Object.keys(viewNames).find(key => viewNames[key] === params.get('view')) ?? params.get('vista') ?? 'inicio';
const articleSlug = parameter('page', 'articulo');
const style = document.documentElement.style;
const quantity = (number, one, many) => number + ' ' + (number === 1 ? one : many);
const articleType = article => article.kind === 'calculo' ? 'Calculation' : 'Article';
let catalog = [];
let catalogError = false;

function applyTheme(config) {
  style.setProperty('--accent', config.accent);
  style.setProperty('--background', config.background);
  style.setProperty('--banner-image', config.banner ? 'url("' + config.banner + '")' : 'none');
  document.querySelector('meta[name=theme-color]').content = config.background;
}

async function readJson(path) {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) {
    const error = new Error('The site returned HTTP ' + response.status + '.');
    error.status = response.status;
    throw error;
  }
  return response.json();
}

const articleCache = new Map();
async function fetchArticle(slug) {
  if (!validSlug(slug)) {
    const error = new Error('Invalid article link.');
    error.status = 404;
    throw error;
  }
  if (!articleCache.has(slug)) {
    articleCache.set(slug, readJson('entries/' + slug + '.json')
      .then(source => {
        const article = normalizeArticle(source);
        if (article.slug !== slug) throw new Error('The URL does not match this article.');
        return article;
      })
      .catch(error => {
        articleCache.delete(slug);
        throw error;
      }));
  }
  return articleCache.get(slug);
}

function routeTitle(title) {
  document.title = title ? title + " · Yuki's Wiki" : "Yuki's Wiki";
}

function surface(title, intro) {
  return el('header', { class: 'page-heading' }, el('h1', {}, title), intro ? el('p', { class: 'lede' }, intro) : null);
}

function categoryUrl(label) {
  return pageUrl('categorias', { categoria: label });
}

function categoryTags(labels) {
  return el('div', { class: 'category-tags' },
    labels.map(label => el('a', { href: categoryUrl(label), class: 'tag' }, label)));
}

function categoryIndex() {
  const map = new Map();
  for (const article of catalog) {
    for (const category of article.categories) {
      const key = fold(category);
      const entry = map.get(key) ?? { name: category, size: 0 };
      entry.size += 1;
      map.set(key, entry);
    }
  }
  return [...map.values()].sort((first, second) => first.name.localeCompare(second.name, 'es'));
}

function drawSidebar(draftLinks = null) {
  const tools = el('nav', { class: 'side-nav', 'aria-label': 'Community' },
    el('a', { href: pageUrl('herramientas') }, 'Converters and calculators'),
    el('a', { href: pageUrl('editor') }, 'Create a page'),
    el('a', { href: pageUrl('apariencia') }, 'Wiki appearance'),
    externalLink('GitHub history', repoUrl('commits')));
  sidebar.replaceChildren(el('div', { class: 'side-block' }, el('h2', {}, 'Community'), tools));
  if (draftLinks) {
    sidebar.prepend(el('div', { class: 'side-block' }, el('h2', {}, 'Local drafts'), draftLinks));
  } else {
    const entries = categoryIndex().slice(0, 7);
    if (entries.length) {
      sidebar.prepend(el('nav', { class: 'side-block side-nav', 'aria-label': 'Wiki categories' },
        el('h2', {}, 'Categories'), entries.map(entry =>
          el('a', { href: categoryUrl(entry.name) }, entry.name, el('small', {}, String(entry.size))))));
    }
  }
}

function outlineList(outline) {
  return el('ol', { class: 'outline-list' }, outline.map(item => el('li', { class: 'outline-' + item.depth },
    el('a', { href: '#' + encodeURIComponent(item.id) }, item.title))));
}

function entryCard(article) {
  const heading = el('a', { href: articleUrl(article.slug) }, article.title);
  return el('li', { class: 'entry-card' },
    el('span', { class: 'article-type' }, articleType(article)), el('h3', {}, heading),
    article.summary ? el('p', { class: 'muted' }, article.summary) : null,
    article.categories.length ? categoryTags(article.categories) : null);
}

function listEntries(items, emptyMessage, canCreate = false) {
  if (catalogError) return el('p', { class: 'notice', role: 'alert' }, 'The page index could not load. Refresh to try again.');
  if (!items.length) {
    return el('div', { class: 'empty-state' },
      el('p', {}, emptyMessage),
      canCreate ? el('a', { class: 'button', href: pageUrl('editor') }, 'Create a page') : null);
  }
  return el('ul', { class: 'entries' }, items.map(entryCard));
}

function homePage() {
  routeTitle('');
  const calculations = catalog.filter(article => article.kind === 'calculo');
  const articles = catalog.filter(article => article.kind === 'articulo');
  main.replaceChildren(surface('Main Page', 'Powerscaling calculations, methods, and sources by Yuki.'),
    el('div', { class: 'section-head' }, el('h2', {}, 'Published calculations'),
      calculations.length ? el('a', { href: pageUrl('calculos') }, 'View all') : null),
    listEntries(calculations.slice(0, 6), 'No calculations have been published yet.', true));
  if (articles.length) main.append(el('h2', { class: 'section-title' }, 'Articles'),
    listEntries(articles, 'No articles have been published yet.'));
  const shortcuts = el('section', { class: 'home-tools' },
    el('h2', {}, 'Calculation tools'),
    el('div', { class: 'home-tool-links' },
      el('a', { href: pageUrl('herramientas') + '#conversor' }, el('strong', {}, 'Unit converter'),
        el('small', {}, 'Energy, speed, mass, distance, and time'), el('span', { 'aria-hidden': 'true' }, '→')),
      el('a', { href: pageUrl('herramientas') + '#calculadora' }, el('strong', {}, 'Calculator'),
        el('small', {}, 'Kinetic energy, average speed, mass, and distance'), el('span', { 'aria-hidden': 'true' }, '→'))));
  main.append(shortcuts);
}

function calculationIndex() {
  routeTitle('Calculations');
  const rows = catalog.filter(article => article.kind === 'calculo');
  const list = el('div', {});
  const query = el('input', { type: 'search', placeholder: 'Filter calculations', 'aria-label': 'Filter calculations' });
  const paint = () => {
    const value = fold(query.value.trim());
    const matches = rows.filter(row => searchable(row).includes(value));
    list.replaceChildren(listEntries(matches, value ? 'No matching calculations.' : 'No calculations have been published yet.', !value));
  };
  main.replaceChildren(surface('Calculations', quantity(rows.length, 'published calculation', 'published calculations')),
    rows.length ? el('div', { class: 'index-filter' }, query) : document.createTextNode(''), list);
  query.addEventListener('input', paint);
  paint();
}

function categoriesPage() {
  const label = parameter('category', 'categoria');
  if (label) {
    routeTitle(label);
    const rows = catalog.filter(article => article.categories.some(category => fold(category) === fold(label)));
    main.replaceChildren(el('a', { class: 'back-link', href: pageUrl('categorias') }, '← All categories'),
      surface(label, quantity(rows.length, 'page', 'pages')),
      listEntries(rows, 'This category is empty.'));
    return;
  }
  routeTitle('Categories');
  const all = categoryIndex();
  main.replaceChildren(surface('Categories'),
    all.length ? el('ul', { class: 'category-index' }, all.map(category =>
      el('li', {}, el('a', { href: categoryUrl(category.name) }, category.name),
        el('span', { class: 'muted' }, quantity(category.size, 'page', 'pages')))))
      : el('p', { class: 'notice' }, catalogError ? 'The page index could not load.' : 'No categories have been published yet.'));
}

async function articlePage(slug) {
  const article = await fetchArticle(slug);
  routeTitle(article.title);
  const slugs = new Set(catalog.map(entry => entry.slug));
  slugs.add(article.slug);
  const { body, outline } = renderArticle(article, slugs);
  main.parentElement.classList.add('reading-layout');
  document.querySelector('#reader-title').textContent = article.title;
  document.querySelector('#reader-community').hidden = false;
  const readerEdit = document.querySelector('#reader-edit');
  readerEdit.href = pageUrl('editor', { articulo: slug });
  readerEdit.textContent = 'Edit page';
  document.querySelector('.reader-location').href = articleUrl(slug);
  const info = [];
  if (article.updated) {
    const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'America/Argentina/Buenos_Aires' });
    info.push(el('time', { datetime: article.updated }, 'Updated ' + date.format(new Date(article.updated))));
  }
  const wrapper = el('article', { class: 'wiki-article' },
    el('header', { class: 'article-heading' },
      el('div', { class: 'article-title-row' }, el('h1', {}, article.title), el('div', { class: 'article-actions' },
        el('a', { class: 'button primary small', href: pageUrl('editor', { articulo: slug }) }, 'Edit'),
        externalLink('History', repoUrl('commits', 'entries/' + slug + '.json'), 'button quiet small'))),
      el('div', { class: 'article-byline' },
        article.categories.length ? el('details', { class: 'article-category-menu', id: 'categorias' },
          el('summary', {}, quantity(article.categories.length, 'category', 'categories')),
          categoryTags(article.categories)) : null,
        outline.length ? el('details', { class: 'article-outline' },
          el('summary', {}, 'Contents'), outlineList(outline)) : null,
        el('div', { class: 'article-meta' }, info)),
      article.summary ? el('p', { class: 'lede' }, article.summary) : null),
    body);
  const admin = el('details', { class: 'article-admin' }, el('summary', {}, 'Page management'),
    el('div', { class: 'button-row' }, action('Export', () => downloadText(slug + '.json', encodeArticle(article)), 'button quiet small'),
      action('Delete page', () => deleteDialog(article), 'button danger quiet small')));
  wrapper.append(admin);
  main.replaceChildren(wrapper);
}

async function editorPage() {
  let article = null;
  if (articleSlug) {
    try {
      article = await fetchArticle(articleSlug);
    } catch (error) {
      if (error.status !== 404) throw error;
      routeTitle('Page unavailable');
      main.replaceChildren(surface('Page unavailable', 'The page may have been deleted.'),
        el('a', { href: pageUrl('editor'), class: 'button' }, 'Start a new draft'));
      drawSidebar(await draftList());
      return;
    }
  }
  const id = parameter('draft', 'borrador');
  const draftId = article ? null : (isDraftId(id) ? id : newDraftId());
  routeTitle(article ? 'Editing ' + article.title : 'Editor');
  const editor = await articleEditor({ article, draftId, catalog });
  const links = await draftList();
  drawSidebar(links);
  main.replaceChildren(surface(article ? 'Edit page' : 'Create a page',
    'Drafts are saved in this browser. GitHub checks write permissions when you publish.'),
    el('details', { class: 'mobile-drafts editor-panel' }, el('summary', {}, 'Local drafts'), links.cloneNode(true)),
    editor);
}

function searchable(article) {
  return fold([article.title, article.slug, article.summary, article.categories.join(' '), article.search].join(' '));
}

function drawResults() {
  if (catalogError) {
    searchResults.replaceChildren(el('p', { class: 'muted' }, 'The page index is unavailable.'));
    return;
  }
  const terms = fold(searchInput.value.trim()).split(/\s+/).filter(Boolean);
  if (!terms.length) {
    searchResults.replaceChildren(el('p', { class: 'muted' }, 'Search articles and calculations.'));
    return;
  }
  const matches = catalog.filter(article => {
    const text = searchable(article);
    return terms.every(term => text.includes(term));
  });
  if (!matches.length) {
    searchResults.replaceChildren(el('p', { class: 'muted' }, 'No results.'));
    return;
  }
  searchResults.replaceChildren(el('p', { class: 'muted compact' }, quantity(matches.length, 'result', 'results')),
    el('ul', {}, matches.map(article => el('li', {},
      el('a', { href: articleUrl(article.slug) }, el('strong', {}, article.title),
        el('small', {}, articleType(article) + (article.summary ? ' · ' + article.summary : '')))))));
}

function openSearch() {
  if (searchDialog.open) return;
  drawResults();
  searchDialog.showModal();
  searchInput.focus();
}

document.querySelector('#open-search').addEventListener('click', openSearch);
searchDialog.querySelector('[data-close]').addEventListener('click', () => searchDialog.close());
searchInput.addEventListener('input', drawResults);
document.addEventListener('keydown', event => {
  if (event.key === '/' && !document.querySelector('dialog[open]')
      && !event.target.closest?.('input, textarea, select, [contenteditable]')) {
    event.preventDefault();
    openSearch();
  }
});

function scrollToAnchor() {
  if (!location.hash) return;
  try {
    const id = decodeURIComponent(location.hash.slice(1));
    document.getElementById(id)?.scrollIntoView();
  } catch {
    // Ignore malformed fragments.
  }
}

async function start() {
  const [data, theme] = await Promise.allSettled([readJson('catalog.json'), readJson('config.json')]);
  if (data.status === 'fulfilled' && Array.isArray(data.value)) {
    catalog = data.value;
    const count = document.querySelector('#community-pages');
    count.textContent = quantity(catalog.length, 'page', 'pages');
    count.hidden = false;
  } else {
    catalogError = true;
  }
  const config = theme.status === 'fulfilled' ? normalizeConfig(theme.value) : DEFAULT_CONFIG;
  applyTheme(config);
  drawSidebar();
  const active = view === 'inicio' && articleSlug ? null : view;
  document.querySelectorAll('[data-nav]').forEach(link => {
    if (link.dataset.nav === active) link.setAttribute('aria-current', 'page');
  });
  try {
    if (view === 'editor') {
      await editorPage();
    } else if (view === 'apariencia') {
      routeTitle('Appearance');
      main.replaceChildren(surface('Appearance', 'Customize the wiki colors and community backdrop.'),
        await themeEditor(config, applyTheme));
    } else if (view === 'calculos') {
      calculationIndex();
    } else if (view === 'categorias') {
      categoriesPage();
    } else if (view === 'herramientas') {
      routeTitle('Tools');
      main.replaceChildren(surface('Calculation tools', 'Convert units and calculate results in scientific notation.'), toolsPage());
    } else if (articleSlug) {
      await articlePage(articleSlug);
    } else {
      homePage();
    }
  } catch (error) {
    const missing = error.status === 404;
    routeTitle(missing ? 'Page not found' : 'Page unavailable');
    main.replaceChildren(surface(missing ? 'Page not found' : 'Page unavailable',
      missing ? 'The page is unpublished or its URL has changed.' : 'Refresh this page to try again.'),
    el('a', { class: 'button', href: pageUrl('inicio') }, 'Back to Main Page'));
    console.error(error);
  }
  if (document.fonts?.ready) await document.fonts.ready;
  scrollToAnchor();
}

void start();
