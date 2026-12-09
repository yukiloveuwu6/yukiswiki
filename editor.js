import {
  DEFAULT_CONFIG, LIMITS, articleUrl, encodeArticle, makeSlug, normalizeArticle,
  normalizeConfig, pageUrl, repoUrl, validSlug,
} from './model.js';
import { action, el, externalLink, renderArticle, renderWiki, wikiSource } from './wiki.js';
import {
  deleteDialog, downloadText, drafts, imageFromFile, latestSource, modal, publishDialog,
} from './publishing.js';

function field(label, control) {
  return el('label', { class: 'field' }, el('span', {}, label), control);
}

function input(value, maxlength, options = {}) {
  const node = el('input', { type: 'text', maxlength, ...options });
  node.value = value ?? '';
  return node;
}

function draftTracker(key, status, snapshot) {
  let operation = Promise.resolve();
  let inFlight = false;
  let revision = 0;
  let storedRevision = 0;
  let disabled = false;
  window.addEventListener('beforeunload', event => {
    if (!disabled && revision !== storedRevision) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
  return {
    save() {
      if (disabled) return operation;
      revision += 1;
      status.textContent = 'Saving draft…';
      if (!inFlight) {
        inFlight = true;
        operation = (async () => {
          try {
            while (!disabled && storedRevision !== revision) {
              const savingRevision = revision;
              await drafts.put(key, { ...snapshot(), saved: new Date().toISOString() });
              storedRevision = savingRevision;
            }
            if (!disabled) status.textContent = 'Draft saved in this browser.';
          } catch {
            status.textContent = 'The browser could not save the draft. You can export a copy.';
          } finally {
            inFlight = false;
          }
        })();
      }
      return operation;
    },
    async discard() {
      disabled = true;
      await operation;
      try {
        await drafts.remove(key);
      } catch (error) {
        disabled = false;
        throw error;
      }
    },
  };
}

async function readDraft(key, status) {
  try {
    return await drafts.get(key);
  } catch {
    status.textContent = 'Draft storage is unavailable in this browser.';
    return null;
  }
}

export async function draftList() {
  const list = el('div', { class: 'draft-list' });
  try {
    const stored = (await drafts.list()).filter(entry => entry.key !== 'config')
      .sort((first, second) => second.saved.localeCompare(first.saved));
    if (!stored.length) return el('p', { class: 'muted' }, 'This browser has no saved drafts.');
    for (const entry of stored) {
      const [kind, id] = entry.key.split('/');
      const href = pageUrl('editor', kind === 'article' ? { articulo: id } : { borrador: id });
      list.append(el('a', { href }, entry.data.title || 'Untitled draft'));
    }
  } catch {
    return el('p', { class: 'muted' }, 'Could not load local drafts.');
  }
  return list;
}

function imageInput() {
  return el('input', {
    type: 'file', class: 'file-input',
    accept: 'image/png,image/jpeg,image/webp,image/gif,image/avif',
  });
}

function formatHelp() {
  return el('details', { class: 'wiki-syntax' }, el('summary', {}, 'Supported wikitext'),
    el('dl', {},
      [
        ['Heading', '== Section =='],
        ['Bold / italic', "'''bold''' / ''italic''"],
        ['Internal link', '[[page-title|Link text]]'],
        ['Web source', '[https://example.org Source]'],
        ['Bullets', '* bullet / # numbered item'],
        ['Inline formula', '$v = d/t$'],
        ['Display formula', '$$E = mc^2$$'],
        ['Reference', '<ref>[https://example.org Source]</ref>'],
        ['Reference list placement', '<references />'],
        ['Image', '[[File:id|Caption]]'],
        ['Table', '{| class="wikitable"\n! Field !! Value\n|-\n| A || B\n|}'],
      ].map(([title, text]) => el('div', {}, el('dt', {}, title), el('dd', {}, el('code', {}, text))))));
}

const empty = {
  title: '', slug: '', kind: 'calculo', summary: '', categories: [], body: '',
  infobox: { title: '', image: '', rows: [] }, images: [], updated: '',
};

export async function articleEditor({ article, draftId, catalog }) {
  const key = article ? 'article/' + article.slug : 'draft/' + draftId;
  const status = el('p', { class: 'form-status', role: 'status' });
  const problem = el('p', { class: 'form-error', role: 'alert' });
  let stored = await readDraft(key, status);
  const deployed = article ?? catalog.find(entry => entry.slug === stored?.data.slug);
  if (stored && deployed?.updated && stored.preparedUpdated === deployed.updated) {
    try {
      await drafts.remove(key);
      stored = null;
    } catch {
      // A local storage failure does not prevent editing the published article.
    }
  }
  const current = stored?.data ?? article ?? empty;
  const slugs = new Set(catalog.map(entry => entry.slug));
  const expectedUpdated = stored?.expectedUpdated ?? article?.updated ?? '';
  let preparedUpdated = stored?.preparedUpdated ?? '';
  let slugEdited = Boolean(current.slug);
  let images = structuredClone(current.images);
  let rows = structuredClone(current.infobox.rows);
  let mode = 'visual';
  let visualDirty = false;

  const title = input(current.title, 120, { required: '' });
  const slug = input(current.slug, 72, { required: '', pattern: '[a-z0-9]+(-[a-z0-9]+)*' });
  if (article) slug.readOnly = true;
  const kind = el('select', {}, el('option', { value: 'calculo' }, 'Calculation'), el('option', { value: 'articulo' }, 'Article'));
  kind.value = current.kind;
  const summary = el('textarea', { maxlength: 300, rows: 2 });
  summary.value = current.summary;
  const categories = input(current.categories.join(', '), 816, { placeholder: 'Comma-separated' });
  const boxTitle = input(current.infobox.title, 100, { placeholder: 'Page infobox' });
  const boxImage = el('select');
  const rowsHost = el('div', { class: 'form-stack' });
  const gallery = el('div', { class: 'gallery-editor' });
  const upload = imageInput();
  const source = el('textarea', {
    class: 'source-editor', 'aria-label': 'Source', maxlength: LIMITS.body, spellcheck: false, rows: 15, hidden: '',
  });
  source.value = current.body;
  const visual = el('div', {
    class: 'visual-editor article-body', contenteditable: 'true', role: 'textbox', 'aria-label': 'Visual content',
    'aria-multiline': 'true', spellcheck: 'true',
  });
  const preview = el('div', { class: 'editor-preview', hidden: '' });
  const toolbar = el('div', { class: 'rich-tools', role: 'toolbar', 'aria-label': 'Formatting' });
  const help = formatHelp();
  const form = el('form', { class: 'editor-form' });
  form.addEventListener('submit', event => event.preventDefault());

  function capture() {
    return {
      version: 1, title: title.value, slug: slug.value, kind: kind.value, summary: summary.value,
      categories: categories.value.split(',').map(value => value.trim()).filter(Boolean),
      body: visualDirty && mode === 'visual' ? wikiSource(visual) : source.value,
      infobox: { title: boxTitle.value, image: boxImage.value, rows }, images, updated: article?.updated ?? '',
    };
  }
  const tracker = draftTracker(key, status, () => ({ data: capture(), expectedUpdated, preparedUpdated }));
  function changed() {
    problem.textContent = '';
    preparedUpdated = '';
    void tracker.save();
  }
  function paintVisual() {
    visual.replaceChildren(renderWiki(source.value, { visual: true, images, slugs }).root);
    visualDirty = false;
  }
  function paintRows() {
    rowsHost.replaceChildren(...rows.map((row, index) => {
      const label = input(row.label, 100, { 'aria-label': 'Field ' + (index + 1), placeholder: 'Field' });
      const value = input(row.value, 400, { 'aria-label': 'Value ' + (index + 1), placeholder: 'Value' });
      label.addEventListener('input', () => { row.label = label.value; changed(); });
      value.addEventListener('input', () => { row.value = value.value; changed(); });
      const remove = action('×', () => { rows.splice(index, 1); paintRows(); changed(); }, 'icon-button');
      remove.setAttribute('aria-label', 'Remove field ' + (index + 1));
      return el('div', { class: 'fact-row' }, label, value, remove);
    }));
  }
  function paintGallery(selected = boxImage.value) {
    boxImage.replaceChildren(el('option', { value: '' }, 'No image'), ...images.map((image, index) =>
      el('option', { value: image.id }, image.caption || 'Image ' + (index + 1))));
    boxImage.value = images.some(image => image.id === selected) ? selected : '';
    gallery.replaceChildren(...images.map((image, index) => {
      const alt = input(image.alt, 200);
      const caption = input(image.caption, 250);
      alt.addEventListener('input', () => { image.alt = alt.value; changed(); });
      caption.addEventListener('input', () => {
        image.caption = caption.value;
        boxImage.options[index + 1].textContent = caption.value || 'Image ' + (index + 1);
        changed();
      });
      return el('div', { class: 'gallery-edit-row' },
        el('img', { src: image.src, alt: '', loading: 'lazy' }),
        el('div', { class: 'form-stack' }, field('Alt text', alt), field('Caption', caption),
          el('small', { class: 'muted' }, 'ID: ' + image.id)),
        action('Remove', () => {
          images.splice(index, 1);
          paintGallery();
          changed();
        }, 'button quiet small'));
    }));
  }

  function selectedRange() {
    const selection = window.getSelection();
    return selection?.rangeCount && visual.contains(selection.anchorNode) && visual.contains(selection.focusNode)
      ? selection.getRangeAt(0).cloneRange() : null;
  }
  function restoreRange(range) {
    visual.focus();
    const selection = window.getSelection();
    if (range && visual.contains(range.startContainer)) {
      selection.removeAllRanges();
      selection.addRange(range);
    } else if (!selectedRange()) {
      selection.selectAllChildren(visual);
      selection.collapseToEnd();
    }
  }
  function richCommand(command, value) {
    restoreRange(selectedRange());
    document.execCommand(command, false, value);
    visualDirty = true;
    changed();
  }
  function insertRendered(text, range, block = false) {
    restoreRange(range);
    const fragment = renderWiki(text, { visual: true, images, slugs }).root;
    const wrapper = el('div', {}, fragment);
    const html = !block && wrapper.firstElementChild?.tagName === 'P'
      ? wrapper.firstElementChild.innerHTML : wrapper.innerHTML;
    document.execCommand('insertHTML', false, html);
    visualDirty = true;
    changed();
  }
  function insertDialog(variant) {
    const range = selectedRange();
    const body = el('form', { class: 'form-stack' });
    const submit = el('button', { type: 'submit', class: 'button primary' }, 'Insert');
    const error = el('p', { class: 'form-error', role: 'alert' });
    let text;
    let block = false;
    if (variant === 'Link') {
      const target = input('', 750, { required: '', placeholder: 'Another page or https://…' });
      const label = input(range?.toString() ?? '', 200);
      body.append(field('Page or URL', target), field('Link text', label));
      text = () => {
        const name = target.value.trim();
        const caption = label.value.trim().replace(/[\]|]/g, '');
        if (/^https?:\/\//i.test(name)) {
          const url = new URL(name);
          if (url.username || url.password) throw new Error('Use a public URL.');
          return '[' + url.href.replace(/\]/g, '%5D') + (caption ? ' ' + caption : '') + ']';
        }
        const slug = makeSlug(name);
        if (!slug) throw new Error('Enter a page name.');
        return '[[' + slug + '|' + (caption || name.replace(/[\]|]/g, '')) + ']]';
      };
    } else if (variant === 'Formula') {
      const tex = el('textarea', { rows: 3, required: '', spellcheck: false, placeholder: 'E = mc^2' });
      const display = el('input', { type: 'checkbox', checked: '' });
      body.append(field('LaTeX formula', tex),
        el('label', { class: 'check' }, display, 'Display on a separate line'));
      text = () => {
        block = display.checked;
        if (!tex.value.trim() || /\$\$|<\/math>/i.test(tex.value)) throw new Error('Enter LaTeX without delimiters.');
        return display.checked ? '$$\n' + tex.value.trim() + '\n$$' : '<math>' + tex.value.trim() + '</math>';
      };
    } else if (variant === 'Reference') {
      const details = el('textarea', { rows: 3, required: '', placeholder: '[https://… Source]' });
      body.append(field('Source or citation', details));
      text = () => {
        if (!details.value.trim() || /<\/?ref\b/i.test(details.value)) throw new Error('Enter the citation without reference tags.');
        return '<ref>' + details.value.trim() + '</ref>';
      };
    } else {
      const choice = el('select', {}, images.map((image, index) =>
        el('option', { value: image.id }, image.caption || 'Image ' + (index + 1))));
      body.append(field('Gallery image', choice));
      if (!images.length) {
        body.append(el('p', { class: 'muted' }, 'Upload an image in the Gallery section.'));
        submit.disabled = true;
      }
      text = () => '[[File:' + choice.value + ']]';
    }
    body.append(submit, error);
    const dialog = modal('Insert ' + variant.toLowerCase(), body);
    body.addEventListener('submit', event => {
      event.preventDefault();
      try {
        const markup = text();
        dialog.close();
        insertRendered(markup, range, block);
      } catch (issue) {
        error.textContent = issue.message;
      }
    });
  }

  const buttonVisual = action('Visual', () => switchMode('visual'), 'mode-tab');
  const buttonSource = action('Source', () => switchMode('source'), 'mode-tab');
  const buttonPreview = action('Preview', () => switchMode('preview'), 'mode-tab');

  function switchMode(next) {
    if (mode === 'visual' && visualDirty && next !== 'visual') {
      source.value = wikiSource(visual);
      visualDirty = false;
    }
    if (next === 'visual' && mode !== 'visual') paintVisual();
    mode = next;
    visual.hidden = toolbar.hidden = mode !== 'visual';
    source.hidden = help.hidden = mode !== 'source';
    preview.hidden = mode !== 'preview';
    for (const [value, button] of [['visual', buttonVisual], ['source', buttonSource], ['preview', buttonPreview]]) {
      button.setAttribute('aria-pressed', String(value === mode));
    }
    if (mode === 'preview') {
      try {
        const draft = normalizeArticle(capture());
        const { body } = renderArticle(draft, slugs, { preview: true });
        preview.replaceChildren(el('div', { class: 'article-type' }, draft.kind === 'calculo' ? 'Calculation' : 'Article'),
          el('h2', { class: 'preview-title' }, draft.title),
          draft.summary ? el('p', { class: 'lede' }, draft.summary) : document.createTextNode(''), body);
      } catch (issue) {
        preview.replaceChildren(el('p', { class: 'notice' }, issue.message));
      }
    }
  }

  const commands = [
    ['Bold', () => richCommand('bold')], ['Italic', () => richCommand('italic')],
    ['Paragraph', () => richCommand('formatBlock', 'p')],
    ['Heading', () => richCommand('formatBlock', 'h2')],
    ['Subheading', () => richCommand('formatBlock', 'h3')],
    ['Bullets', () => richCommand('insertUnorderedList')],
    ['Numbering', () => richCommand('insertOrderedList')],
    ['Link', () => insertDialog('Link')], ['Formula', () => insertDialog('Formula')],
    ['Reference', () => insertDialog('Reference')], ['Image', () => insertDialog('Image')],
    ['Table', () => insertRendered('{|\n! Field !! Value\n|-\n| A || B\n|}', selectedRange(), true)],
  ];
  for (const [label, handler] of commands) {
    const button = action(label, handler, 'tool-button');
    button.addEventListener('mousedown', event => event.preventDefault());
    toolbar.append(button);
  }

  title.addEventListener('input', () => {
    if (!article && !slugEdited) slug.value = makeSlug(title.value);
    changed();
  });
  slug.addEventListener('input', () => {
    slugEdited = Boolean(slug.value);
    changed();
  });
  for (const control of [summary, categories, boxTitle, boxImage, kind, source]) {
    control.addEventListener('input', changed);
  }
  visual.addEventListener('input', () => { visualDirty = true; changed(); });
  visual.addEventListener('paste', event => {
    event.preventDefault();
    richCommand('insertText', event.clipboardData.getData('text/plain'));
  });
  visual.addEventListener('drop', event => event.preventDefault());

  upload.addEventListener('change', async () => {
    const file = upload.files[0];
    if (!file) return;
    upload.disabled = true;
    try {
      if (images.length === LIMITS.images) throw new Error('The gallery allows up to ' + LIMITS.images + ' images.');
      const src = await imageFromFile(file);
      images.push({ id: 'image-' + crypto.randomUUID().slice(0, 8), src, alt: '', caption: '' });
      paintGallery();
      changed();
    } catch (issue) {
      problem.textContent = issue.message;
    } finally {
      upload.value = '';
      upload.disabled = false;
    }
  });

  const importer = el('input', { type: 'file', accept: '.json,.wiki,.txt', class: 'file-input' });
  importer.addEventListener('change', async () => {
    const file = importer.files[0];
    if (!file) return;
    try {
      if (file.size > LIMITS.articleBytes) throw new Error('The file exceeds the size limit.');
      const text = await file.text();
      if (/\.json$/i.test(file.name)) {
        const imported = normalizeArticle(JSON.parse(text));
        title.value = imported.title;
        slug.value = article?.slug ?? imported.slug;
        slugEdited = true;
        summary.value = imported.summary;
        kind.value = imported.kind;
        categories.value = imported.categories.join(', ');
        boxTitle.value = imported.infobox.title;
        rows = imported.infobox.rows;
        images = imported.images;
        paintRows();
        paintGallery(imported.infobox.image);
        source.value = imported.body;
      } else {
        if (text.length > LIMITS.body) throw new Error('The text exceeds the size limit.');
        source.value = text;
        if (!title.value) {
          title.value = file.name.replace(/\.[^.]+$/, '').slice(0, 120);
          if (!article) slug.value = makeSlug(title.value);
        }
      }
      paintVisual();
      switchMode('visual');
      changed();
    } catch (issue) {
      problem.textContent = 'Import failed: ' + issue.message;
    } finally {
      importer.value = '';
    }
  });

  const exportJson = action('Export JSON', () => {
    try {
      const data = capture();
      downloadText(data.slug + '.json', encodeArticle(data));
      problem.textContent = '';
    } catch (issue) {
      problem.textContent = issue.message;
    }
  }, 'button quiet');
  const exportWiki = action('Export wikitext', () => {
    downloadText((makeSlug(title.value) || 'articulo') + '.wiki', capture().body, 'text/plain;charset=utf-8');
  }, 'button quiet');
  const discard = action('Discard local draft', () => {
    const confirm = action('Discard', async () => {
      confirm.disabled = true;
      try {
        await tracker.discard();
        location.replace(article ? articleUrl(article.slug) : pageUrl('editor'));
      } catch {
        confirm.disabled = false;
        problem.textContent = 'The browser could not discard the draft.';
        dialog.close();
      }
    }, 'button danger');
    const dialog = modal('Discard local draft', el('div', { class: 'form-stack' },
      el('p', {}, 'This removes the copy saved in this browser.'), confirm));
  }, 'button quiet');
  const publish = action('Publish on GitHub', async () => {
    publish.disabled = true;
    problem.textContent = '';
    try {
      const data = normalizeArticle({ ...capture(), updated: new Date().toISOString() });
      if (!article && slugs.has(data.slug)) throw new Error('A page already uses this URL. Open the published page to edit it.');
      const file = data.slug + '.json';
      const content = encodeArticle(data);
      let info = '';
      status.textContent = 'Checking the version on GitHub…';
      let remote;
      try {
        remote = await latestSource('entries/' + file);
      } catch {
        info = 'The latest version could not be checked. Review the existing file on GitHub before committing.';
      }
      const changedOnGitHub = article ? !remote || (remote.updated ?? '') !== expectedUpdated : Boolean(remote);
      if (remote !== undefined && changedOnGitHub) {
        throw new Error('The GitHub version changed. Keep a copy of your draft and review the published page before replacing it.');
      }
      status.textContent = '';
      publishDialog({ filename: file, folder: 'entries', source: content, info, onPrepare: () => {
        try {
          if (encodeArticle({ ...capture(), updated: data.updated }) === content) preparedUpdated = data.updated;
        } catch {
          // Preserve further changes if the editor changed while the version check was in progress.
        }
        void tracker.save();
      } });
    } catch (issue) {
      status.textContent = '';
      problem.textContent = issue.message;
    } finally {
      publish.disabled = false;
    }
  }, 'button primary');

  const box = el('details', { class: 'editor-panel' }, el('summary', {}, 'Infobox'),
    el('div', { class: 'form-stack' }, field('Infobox title', boxTitle), field('Infobox image', boxImage), rowsHost,
      action('Add field', () => {
        if (rows.length >= 24) {
          problem.textContent = 'The infobox allows up to 24 fields.';
          return;
        }
        rows.push({ label: '', value: '' });
        paintRows();
        rowsHost.lastElementChild.firstElementChild.focus();
        changed();
      }, 'button quiet')));
  const galleryPanel = el('details', { class: 'editor-panel' }, el('summary', {}, 'Gallery'),
    el('div', { class: 'form-stack' }, field('Upload image', upload), gallery));
  if (rows.length || boxTitle.value || current.infobox.image) box.open = true;
  if (images.length) galleryPanel.open = true;

  form.append(
    el('div', { class: 'field-grid' }, field('Title', title), field('Page URL', slug), field('Type', kind),
      field('Categories', categories)),
    field('Summary', summary),
    el('section', { class: 'composer', 'aria-label': 'Page editor' },
      el('div', { class: 'mode-tabs', role: 'group', 'aria-label': 'Editor mode' }, buttonVisual, buttonSource, buttonPreview),
      toolbar, visual, source, preview, help),
    box, galleryPanel,
    el('details', { class: 'editor-panel' }, el('summary', {}, 'Import and export'),
      el('div', { class: 'form-stack' }, field('Import JSON or wikitext', importer),
        el('div', { class: 'button-row' }, exportJson, exportWiki))),
    status, problem,
    el('div', { class: 'button-row editor-actions' }, publish,
      action('Save draft', () => void tracker.save(), 'button'), discard,
      article ? action('Delete page', () => deleteDialog(article), 'button danger quiet') : null),
  );

  form.prepend(el('div', { class: 'editor-links' },
    article ? el('a', { href: articleUrl(article.slug) }, 'View page') : null,
    article ? externalLink('GitHub history', repoUrl('commits', 'entries/' + article.slug + '.json')) : null,
    el('a', { href: pageUrl('apariencia') }, 'Wiki appearance')));
  if (stored) {
    status.textContent = article && article.updated !== expectedUpdated
      ? 'Draft restored. A newer published version is available.'
      : 'Draft restored from this browser.';
  }
  paintRows();
  paintGallery(current.infobox.image);
  paintVisual();
  switchMode('visual');
  return form;
}

export async function themeEditor(config, applyTheme) {
  const key = 'config';
  const status = el('p', { class: 'form-status', role: 'status' });
  const problem = el('p', { class: 'form-error', role: 'alert' });
  const stored = await readDraft(key, status);
  const current = normalizeConfig(stored?.data ?? config);
  const background = el('input', { type: 'color', value: current.background });
  const accent = el('input', { type: 'color', value: current.accent });
  const file = imageInput();
  let banner = current.banner;
  const capture = () => normalizeConfig({ accent: accent.value, background: background.value, banner });
  const tracker = draftTracker(key, status, () => ({ data: capture() }));
  const thumbnail = el('img', { class: 'theme-thumbnail', alt: 'Community backdrop' });
  function preview() {
    thumbnail.hidden = !banner;
    if (banner) thumbnail.src = banner;
    else thumbnail.removeAttribute('src');
    applyTheme(capture());
  }
  function change() {
    preview();
    void tracker.save();
  }
  for (const input of [background, accent]) input.addEventListener('input', change);
  file.addEventListener('change', async () => {
    if (!file.files.length) return;
    file.disabled = true;
    try {
      banner = await imageFromFile(file.files[0], 2000);
      problem.textContent = '';
      change();
    } catch (issue) {
      problem.textContent = issue.message;
    } finally {
      file.disabled = false;
      file.value = '';
    }
  });
  if (stored) status.textContent = 'Previewing your appearance draft.';
  preview();
  return el('div', { class: 'form-stack theme-editor' },
    el('div', { class: 'field-grid' }, field('Accent color', accent), field('Background color', background)),
    field('Community backdrop', file), thumbnail,
    el('div', { class: 'button-row' },
      action('Remove image', () => { banner = ''; change(); }, 'button quiet'),
      action('Restore defaults', () => {
        accent.value = DEFAULT_CONFIG.accent;
        background.value = DEFAULT_CONFIG.background;
        banner = '';
        change();
      }, 'button quiet')),
    status, problem,
    action('Publish appearance on GitHub', () => {
      publishDialog({ filename: 'config.json', source: JSON.stringify(capture(), null, 2) + '\n' });
    }, 'button primary'));
}

export function newDraftId() {
  const id = crypto.randomUUID();
  history.replaceState(null, '', pageUrl('editor', { borrador: id }));
  return id;
}

export function isDraftId(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}
