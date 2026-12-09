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
  accent: '#b2a3ff',
  background: '#101019',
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
    throw new Error(field + ' debe tener como máximo ' + length.toLocaleString('es-AR') + ' caracteres.');
  }
  return value;
}

function array(value, max, field) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > max) {
    throw new Error(field + ' admite hasta ' + max + ' elementos.');
  }
  return value;
}

function normalizeImages(value) {
  const seen = new Set();
  return array(value, LIMITS.images, 'La galería').map(image => {
    if (!image || !imageIdPattern.test(image.id ?? '') || seen.has(image.id) || !safeImage(image.src)) {
      throw new Error('La galería contiene una imagen inválida o duplicada.');
    }
    seen.add(image.id);
    return {
      id: image.id,
      src: image.src,
      alt: bounded(image.alt, 200, 'El texto alternativo').trim(),
      caption: bounded(image.caption, 250, 'El pie de imagen').trim(),
    };
  });
}

export function normalizeArticle(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('El archivo no contiene un artículo de Yuki’s Wiki.');
  }
  if (value.version !== 1) throw new Error('Versión de artículo desconocida.');
  const title = bounded(value.title, 120, 'El título').trim();
  if (!title) throw new Error('Ingresá un título.');
  if (!validSlug(value.slug)) throw new Error('La URL debe usar palabras en minúscula, números y guiones.');
  if (!['calculo', 'articulo'].includes(value.kind)) throw new Error('Elegí un tipo de página.');
  const body = bounded(value.body, LIMITS.body, 'El contenido').trim();
  if (!body) throw new Error('Escribí el contenido del artículo.');
  const unique = new Map();
  for (const item of array(value.categories, 16, 'La lista de categorías')) {
    const label = bounded(item, 50, 'La categoría').trim();
    if (label && !unique.has(fold(label))) unique.set(fold(label), label);
  }
  const images = normalizeImages(value.images);
  const rows = array(value.infobox?.rows, 24, 'La ficha').map(row => {
    const label = bounded(row?.label, 100, 'El campo de la ficha').trim();
    const content = bounded(row?.value, 400, 'El valor de la ficha').trim();
    if (content && !label) throw new Error('Cada valor de la ficha necesita un campo.');
    return { label, value: content };
  }).filter(row => row.label || row.value);
  const infobox = {
    title: bounded(value.infobox?.title, 100, 'El título de la ficha').trim(),
    image: images.some(image => image.id === value.infobox?.image) ? value.infobox.image : '',
    rows,
  };
  let updated = '';
  if (value.updated) {
    if (typeof value.updated !== 'string' || !Number.isFinite(Date.parse(value.updated))) {
      throw new Error('La fecha de actualización es inválida.');
    }
    updated = new Date(value.updated).toISOString();
  }
  return {
    version: 1, title, slug: value.slug, kind: value.kind,
    summary: bounded(value.summary, 300, 'El resumen').trim(),
    body, categories: [...unique.values()], infobox, images, updated,
  };
}

export function encodeArticle(value) {
  const source = JSON.stringify(normalizeArticle(value), null, 2) + '\n';
  if (utf8.encode(source).length > LIMITS.articleBytes) {
    throw new Error('El artículo es demasiado grande para el cargador de GitHub. Reducí la galería.');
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

export function pageUrl(view = 'inicio', options = {}) {
  const query = new URLSearchParams();
  if (view !== 'inicio') query.set('vista', view);
  for (const [name, value] of Object.entries(options)) {
    if (value) query.set(name, value);
  }
  return './' + (query.size ? '?' + query : '');
}

export function articleUrl(slug) {
  return pageUrl('inicio', { articulo: slug });
}

export function repoUrl(action, path = '') {
  return [GITHUB, action, BRANCH, ...path.split('/').filter(Boolean).map(encodeURIComponent)].join('/');
}
