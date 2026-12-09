import {
  articleUrl, DEFAULT_CONFIG, encodeArticle, fold, normalizeArticle, normalizeConfig, pageUrl, repoUrl, validSlug,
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
const view = params.get('vista') || 'inicio';
const articleSlug = params.get('articulo');
const style = document.documentElement.style;
const quantity = (number, one, many) => number + ' ' + (number === 1 ? one : many);
const articleType = article => article.kind === 'calculo' ? 'Cálculo' : 'Artículo';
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
    const error = new Error('El sitio devolvió HTTP ' + response.status + '.');
    error.status = response.status;
    throw error;
  }
  return response.json();
}

const articleCache = new Map();
async function fetchArticle(slug) {
  if (!validSlug(slug)) {
    const error = new Error('El enlace del artículo es inválido.');
    error.status = 404;
    throw error;
  }
  if (!articleCache.has(slug)) {
    articleCache.set(slug, readJson('entries/' + slug + '.json')
      .then(source => {
        const article = normalizeArticle(source);
        if (article.slug !== slug) throw new Error('La URL no coincide con el artículo.');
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

function drawSidebar(outline = [], draftLinks = null) {
  const tools = el('nav', { class: 'side-nav', 'aria-label': 'Accesos' },
    el('a', { href: pageUrl('herramientas') }, 'Conversores y calculadoras'),
    el('a', { href: pageUrl('editor') }, 'Nuevo artículo o cálculo'),
    el('a', { href: pageUrl('apariencia') }, 'Apariencia de la wiki'),
    externalLink('Historial del sitio ↗', repoUrl('commits')));
  sidebar.replaceChildren(el('div', { class: 'side-block' }, el('h2', {}, 'Accesos'), tools));
  if (outline.length) {
    sidebar.prepend(el('nav', { class: 'side-block side-outline', 'aria-label': 'Tabla de contenidos' },
      el('h2', {}, 'Contenido'), outlineList(outline)));
  } else if (draftLinks) {
    sidebar.prepend(el('div', { class: 'side-block' }, el('h2', {}, 'Borradores locales'), draftLinks));
  } else {
    const entries = categoryIndex().slice(0, 7);
    if (entries.length) {
      sidebar.prepend(el('nav', { class: 'side-block side-nav', 'aria-label': 'Categorías de la wiki' },
        el('h2', {}, 'Categorías'), entries.map(entry =>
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
  if (catalogError) return el('p', { class: 'notice', role: 'alert' }, 'El catálogo de la wiki no pudo cargarse. Actualizá para volver a intentarlo.');
  if (!items.length) {
    return el('div', { class: 'empty-state' },
      el('div', { class: 'empty-mark', 'aria-hidden': 'true' }, '∑'),
      el('p', {}, emptyMessage),
      canCreate ? el('a', { class: 'button', href: pageUrl('editor') }, 'Abrir el editor') : null);
  }
  return el('ul', { class: 'entries' }, items.map(entryCard));
}

function homePage() {
  routeTitle('');
  const calculations = catalog.filter(article => article.kind === 'calculo');
  const articles = catalog.filter(article => article.kind === 'articulo');
  main.replaceChildren(surface('Cálculos de powerscaling', 'Resultados, fórmulas y fuentes para consultar los cálculos de Yuki.'),
    el('div', { class: 'section-head' }, el('h2', {}, 'Cálculos publicados'),
      calculations.length ? el('a', { href: pageUrl('calculos') }, 'Ver todos') : null),
    listEntries(calculations.slice(0, 6), 'Todavía no hay cálculos publicados.', true));
  if (articles.length) main.append(el('h2', { class: 'section-title' }, 'Artículos'),
    listEntries(articles, 'No hay artículos publicados.'));
  const shortcuts = el('section', { class: 'home-tools' },
    el('h2', {}, 'Herramientas de cálculo'),
    el('div', { class: 'home-tool-links' },
      el('a', { href: pageUrl('herramientas') + '#conversor' }, el('strong', {}, 'Conversor de unidades'),
        el('small', {}, 'Energía, velocidad, masa, distancia y tiempo'), el('span', { 'aria-hidden': 'true' }, '↗')),
      el('a', { href: pageUrl('herramientas') + '#calculadora' }, el('strong', {}, 'Calculadora'),
        el('small', {}, 'Energía cinética, velocidad media, masa y distancia'), el('span', { 'aria-hidden': 'true' }, '↗'))));
  main.append(shortcuts);
}

function calculationIndex() {
  routeTitle('Cálculos');
  const rows = catalog.filter(article => article.kind === 'calculo');
  const list = el('div', {});
  const query = el('input', { type: 'search', placeholder: 'Filtrar cálculos', 'aria-label': 'Filtrar cálculos' });
  const paint = () => {
    const value = fold(query.value.trim());
    const matches = rows.filter(row => searchable(row).includes(value));
    list.replaceChildren(listEntries(matches, value ? 'No hay cálculos que coincidan.' : 'Todavía no hay cálculos publicados.', !value));
  };
  main.replaceChildren(surface('Cálculos', quantity(rows.length, 'cálculo publicado', 'cálculos publicados')),
    rows.length ? el('div', { class: 'index-filter' }, query) : document.createTextNode(''), list);
  query.addEventListener('input', paint);
  paint();
}

function categoriesPage() {
  const label = params.get('categoria');
  if (label) {
    routeTitle(label);
    const rows = catalog.filter(article => article.categories.some(category => fold(category) === fold(label)));
    main.replaceChildren(el('a', { class: 'back-link', href: pageUrl('categorias') }, '← Todas las categorías'),
      surface(label, quantity(rows.length, 'página', 'páginas')),
      listEntries(rows, 'Esta categoría está vacía.'));
    return;
  }
  routeTitle('Categorías');
  const all = categoryIndex();
  main.replaceChildren(surface('Categorías'),
    all.length ? el('ul', { class: 'category-index' }, all.map(category =>
      el('li', {}, el('a', { href: categoryUrl(category.name) }, category.name),
        el('span', { class: 'muted' }, quantity(category.size, 'página', 'páginas')))))
      : el('p', { class: 'notice' }, catalogError ? 'El catálogo no pudo cargarse.' : 'Todavía no hay categorías publicadas.'));
}

async function articlePage(slug) {
  const article = await fetchArticle(slug);
  routeTitle(article.title);
  const slugs = new Set(catalog.map(entry => entry.slug));
  slugs.add(article.slug);
  const { body, outline } = renderArticle(article, slugs);
  drawSidebar(outline);
  const info = [];
  if (article.updated) {
    const date = new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium', timeZone: 'America/Argentina/Buenos_Aires' });
    info.push(el('time', { datetime: article.updated }, 'Actualizado el ' + date.format(new Date(article.updated))));
  }
  const wrapper = el('article', { class: 'wiki-article' },
    el('a', { class: 'back-link', href: pageUrl(article.kind === 'calculo' ? 'calculos' : 'inicio') },
      article.kind === 'calculo' ? '← Cálculos' : '← Inicio'),
    el('header', { class: 'article-heading' },
      el('div', { class: 'article-type' }, articleType(article)), el('h1', {}, article.title),
      article.summary ? el('p', { class: 'lede' }, article.summary) : null,
      el('div', { class: 'article-meta' }, info), el('div', { class: 'article-actions' },
        el('a', { class: 'button small', href: pageUrl('editor', { articulo: slug }) }, 'Editar'),
        externalLink('Historial ↗', repoUrl('commits', 'entries/' + slug + '.json'), 'button quiet small'),
        action('Exportar', () => downloadText(slug + '.json', encodeArticle(article)), 'button quiet small'))),
    outline.length ? el('details', { class: 'article-outline' }, el('summary', {}, 'Contenido'), outlineList(outline)) : null,
    body,
    article.categories.length ? el('section', { class: 'article-categories', id: 'categorias' },
      el('h2', {}, 'Categorías'), categoryTags(article.categories)) : null);
  const admin = el('details', { class: 'article-admin' }, el('summary', {}, 'Administrar en GitHub'),
    action('Eliminar artículo', () => deleteDialog(article), 'button danger quiet small'));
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
      routeTitle('Artículo no disponible');
      main.replaceChildren(surface('Artículo no disponible', 'El artículo pudo haber sido eliminado.'),
        el('a', { href: pageUrl('editor'), class: 'button' }, 'Abrir un borrador nuevo'));
      drawSidebar([], await draftList());
      return;
    }
  }
  const id = params.get('borrador');
  const draftId = article ? null : (isDraftId(id) ? id : newDraftId());
  routeTitle(article ? 'Editar ' + article.title : 'Editor');
  const editor = await articleEditor({ article, draftId, catalog });
  const links = await draftList();
  drawSidebar([], links);
  main.replaceChildren(surface(article ? 'Editar artículo' : 'Nuevo artículo o cálculo',
    'Los borradores se guardan en este navegador. GitHub verifica los permisos al publicar.'),
    el('details', { class: 'mobile-drafts editor-panel' }, el('summary', {}, 'Borradores locales'), links.cloneNode(true)),
    editor);
}

function searchable(article) {
  return fold([article.title, article.slug, article.summary, article.categories.join(' '), article.search].join(' '));
}

function drawResults() {
  if (catalogError) {
    searchResults.replaceChildren(el('p', { class: 'muted' }, 'El catálogo no está disponible.'));
    return;
  }
  const terms = fold(searchInput.value.trim()).split(/\s+/).filter(Boolean);
  if (!terms.length) {
    searchResults.replaceChildren(el('p', { class: 'muted' }, 'Escribí para buscar artículos y cálculos.'));
    return;
  }
  const matches = catalog.filter(article => {
    const text = searchable(article);
    return terms.every(term => text.includes(term));
  });
  if (!matches.length) {
    searchResults.replaceChildren(el('p', { class: 'muted' }, 'Sin resultados.'));
    return;
  }
  searchResults.replaceChildren(el('p', { class: 'muted compact' }, quantity(matches.length, 'resultado', 'resultados')),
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
      routeTitle('Apariencia');
      main.replaceChildren(surface('Apariencia', 'Personalizá los colores y el fondo del encabezado.'),
        await themeEditor(config, applyTheme));
    } else if (view === 'calculos') {
      calculationIndex();
    } else if (view === 'categorias') {
      categoriesPage();
    } else if (view === 'herramientas') {
      routeTitle('Herramientas');
      main.replaceChildren(surface('Herramientas de cálculo', 'Convertí unidades y calculá resultados en notación científica.'), toolsPage());
    } else if (articleSlug) {
      await articlePage(articleSlug);
    } else {
      homePage();
    }
  } catch (error) {
    const missing = error.status === 404;
    routeTitle(missing ? 'Artículo no encontrado' : 'Página no disponible');
    main.replaceChildren(surface(missing ? 'Artículo no encontrado' : 'Página no disponible',
      missing ? 'El artículo todavía no se publicó o cambió de URL.' : 'Actualizá la página para volver a intentar.'),
    el('a', { class: 'button', href: pageUrl('inicio') }, 'Volver al inicio'));
    console.error(error);
  }
  if (document.fonts?.ready) await document.fonts.ready;
  scrollToAnchor();
}

void start();
