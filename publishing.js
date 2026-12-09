import { BRANCH, LIMITS, REPO, repoUrl } from './model.js';
import { action, el, externalLink } from './wiki.js';

let storagePromise;
function database() {
  if (!storagePromise) {
    storagePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open('yukiswiki-drafts-v1', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('drafts');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(error => {
      storagePromise = null;
      throw error;
    });
  }
  return storagePromise;
}

async function storage(mode, callback) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('drafts', mode);
    const request = callback(tx.objectStore('drafts'));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('El guardado se interrumpió.'));
  });
}

export const drafts = {
  get: key => storage('readonly', store => store.get(key)),
  list: () => storage('readonly', store => store.getAll()),
  put: (key, data) => storage('readwrite', store => store.put({ ...data, key }, key)),
  remove: key => storage('readwrite', store => store.delete(key)),
};

export async function imageFromFile(file, maxSide = 1800) {
  if (!/^image\/(png|jpeg|webp|gif|avif)$/i.test(file.type)) {
    throw new Error('Elegí una imagen PNG, JPG, WebP, GIF o AVIF.');
  }
  if (file.size > 20_000_000) throw new Error('La imagen original debe pesar menos de 20 MB.');
  // Re-encode to constrain size and keep script, file metadata and remote URLs out of articles.
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('No se pudo leer la imagen.');
  });
  const canvas = document.createElement('canvas');
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Tu navegador no pudo preparar la imagen.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.86, 0.68, 0.48]) {
      const image = canvas.toDataURL('image/webp', quality);
      if (image.length <= LIMITS.imageBytes * 4 / 3) return image;
    }
    throw new Error('La imagen supera el límite después de comprimirla.');
  } finally {
    bitmap.close();
  }
}

export function downloadText(name, text, type = 'application/json;charset=utf-8') {
  const href = URL.createObjectURL(new Blob([text], { type }));
  const link = el('a', { href, download: name, hidden: '' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30_000);
}

export function modal(title, content) {
  const dialog = el('dialog', { class: 'workflow-dialog' });
  const close = action('×', () => dialog.close(), 'icon-button');
  close.setAttribute('aria-label', 'Cerrar');
  const headingId = 'dialog-' + crypto.randomUUID();
  dialog.setAttribute('aria-labelledby', headingId);
  dialog.append(el('div', { class: 'dialog-head' }, el('h2', { id: headingId }, title), close), content);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

export async function latestSource(path) {
  const file = path.split('/').map(encodeURIComponent).join('/');
  const url = 'https://raw.githubusercontent.com/' + REPO + '/' + BRANCH + '/' + file;
  const response = await fetch(url + '?wiki=' + Date.now(), {
    cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(6000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('GitHub no respondió a la comprobación.');
  return response.json();
}

export function publishDialog({ filename, folder = '', source, info = '', onPrepare }) {
  const help = el('p', {}, 'GitHub abrirá la carga de archivos. Adjuntá ', el('code', {}, filename),
    ' y confirmá el commit en ', el('code', {}, BRANCH), '.');
  const uploadUrl = repoUrl('upload', folder);
  const status = el('p', { class: 'form-status', role: 'status' });
  const retry = el('div', { class: 'button-row', hidden: '' },
    action('Volver a descargar', () => downloadText(filename, source), 'button quiet'),
    externalLink('Abrir la carga en GitHub ↗', uploadUrl, 'button quiet'));
  const prepare = action('Descargar y abrir GitHub', () => {
    onPrepare?.();
    downloadText(filename, source);
    window.open(uploadUrl, '_blank', 'noopener,noreferrer');
    retry.hidden = false;
    status.textContent = 'Archivo preparado. La publicación empieza tras confirmar el commit en GitHub.';
  }, 'button primary');
  modal('Publicar en GitHub', el('div', { class: 'form-stack' },
    help, info ? el('p', { class: 'notice' }, info) : null,
    el('p', { class: 'muted' }, 'Tu cuenta de GitHub confirma el cambio. GitHub Pages actualizará la wiki después del despliegue.'),
    el('div', { class: 'button-row' }, prepare), retry, status));
}

export function deleteDialog(article) {
  modal('Eliminar «' + article.title + '»', el('div', { class: 'form-stack' },
    el('p', {}, 'Confirmá la eliminación del archivo en GitHub. El artículo saldrá de la wiki después del despliegue y sus versiones seguirán en el historial público.'),
    externalLink('Revisar eliminación en GitHub ↗', repoUrl('delete', 'entries/' + article.slug + '.json'), 'button danger')));
}
