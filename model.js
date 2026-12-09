export const LIMITS = {
  body: 250_000,
  images: 12,
  imageBytes: 1_500_000,
  articleBytes: 22_000_000,
};
export const REPO = 'yukiloveuwu6/yukiswiki';
export const BRANCH = 'main';
export const GITHUB = 'https://github.com/' + REPO;
export const DEFAULT_CONFIG = {
  accent: '#96ddce',
  background: '#151b2b',
  banner: '',
};

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const imageIdPattern = /^[a-z0-9-]{1,60}$/;
const dataImagePattern = /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/;
const colorPattern = /^#[0-9a-f]{6}$/i;
const utf8 = new TextEncoder();

export function fold(value) {
  return String(value).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function makeSlug(value) {
  return fold(value).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 72).replace(/-+$/g, '');
}

export function validSlug(value) {
  return typeof value === 'string' && value.length <= 72 && slugPattern.test(value);
}

export function safeImage(value) {
  return typeof value === 'string' && value.length <= LIMITS.imageBytes * 4 / 3 + 40
    && dataImagePattern.test(value) ? value : '';
}

function bounded(value, length, field) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > length) {
    throw new Error(field + ' must be at most ' + length.toLocaleString('en-US') + ' characters.');
  }
  return value;
}

function array(value, max, field) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > max) {
    throw new Error(field + ' allows up to ' + max + ' items.');
  }
  return value;
}

function normalizeImages(value) {
  const seen = new Set();
  return array(value, LIMITS.images, 'The gallery').map(image => {
    if (!image || !imageIdPattern.test(image.id ?? '') || seen.has(image.id) || !safeImage(image.src)) {
      throw new Error('The gallery contains an invalid or duplicate image.');
    }
    seen.add(image.id);
    return {
      id: image.id,
      src: image.src,
      alt: bounded(image.alt, 200, 'Alt text').trim(),
      caption: bounded(image.caption, 250, 'The image caption').trim(),
    };
  });
}

export function normalizeArticle(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('This file is not a Yuki’s Wiki article.');
  }
  if (value.version !== 1) throw new Error('Unsupported article format version.');
  const title = bounded(value.title, 120, 'The title').trim();
  if (!title) throw new Error('Enter a title.');
  if (!validSlug(value.slug)) throw new Error('Use lowercase letters, numbers, and hyphens in the URL.');
  if (!['calculo', 'articulo'].includes(value.kind)) throw new Error('Choose a page type.');
  const body = bounded(value.body, LIMITS.body, 'Page content').trim();
  if (!body) throw new Error('Enter the page content.');
  const unique = new Map();
  for (const item of array(value.categories, 16, 'The category list')) {
    const label = bounded(item, 50, 'The category').trim();
    if (label && !unique.has(fold(label))) unique.set(fold(label), label);
  }
  const images = normalizeImages(value.images);
  const rows = array(value.infobox?.rows, 24, 'The infobox').map(row => {
    const label = bounded(row?.label, 100, 'The infobox field').trim();
    const content = bounded(row?.value, 400, 'The infobox value').trim();
    if (content && !label) throw new Error('Each infobox value needs a field name.');
    return { label, value: content };
  }).filter(row => row.label || row.value);
  const infobox = {
    title: bounded(value.infobox?.title, 100, 'The infobox title').trim(),
    image: images.some(image => image.id === value.infobox?.image) ? value.infobox.image : '',
    rows,
  };
  let updated = '';
  if (value.updated) {
    if (typeof value.updated !== 'string' || !Number.isFinite(Date.parse(value.updated))) {
      throw new Error('Invalid update date.');
    }
    updated = new Date(value.updated).toISOString();
  }
  return {
    version: 1, title, slug: value.slug, kind: value.kind,
    summary: bounded(value.summary, 300, 'The summary').trim(),
    body, categories: [...unique.values()], infobox, images, updated,
  };
}

export function encodeArticle(value) {
  const source = JSON.stringify(normalizeArticle(value), null, 2) + '\n';
  if (utf8.encode(source).length > LIMITS.articleBytes) {
    throw new Error('The page is too large for the GitHub uploader. Reduce the gallery size.');
  }
  return source;
}

export function normalizeConfig(value = {}) {
  return {
    accent: colorPattern.test(value?.accent ?? '') ? value.accent : DEFAULT_CONFIG.accent,
    background: colorPattern.test(value?.background ?? '') ? value.background : DEFAULT_CONFIG.background,
    banner: safeImage(value?.banner),
  };
}

export const viewNames = { calculos: 'calculations', categorias: 'categories', herramientas: 'tools', apariencia: 'appearance', editor: 'editor' };
const parameterNames = { articulo: 'page', categoria: 'category', borrador: 'draft' };

export function pageUrl(view = 'inicio', options = {}) {
  const query = new URLSearchParams();
  if (view !== 'inicio') query.set('view', viewNames[view] ?? view);
  for (const [name, value] of Object.entries(options)) {
    if (value) query.set(parameterNames[name] ?? name, value);
  }
  return './' + (query.size ? '?' + query : '');
}

export function articleUrl(slug) {
  return pageUrl('inicio', { articulo: slug });
}

export function repoUrl(action, path = '') {
  return [GITHUB, action, BRANCH, ...path.split('/').filter(Boolean).map(encodeURIComponent)].join('/');
}
