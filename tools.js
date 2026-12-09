import { el, action, renderWiki } from './wiki.js';

const units = {
  energia: [['J', 1], ['kJ', 1e3], ['MJ', 1e6], ['GJ', 1e9], ['TJ', 1e12], ['PJ', 1e15],
    ['kcal', 4184], ['t TNT', 4.184e9], ['kt TNT', 4.184e12], ['Mt TNT', 4.184e15]],
  velocidad: [['m/s', 1], ['km/h', 1 / 3.6], ['mph', 0.44704], ['Mach', 343], ['c', 299_792_458]],
  masa: [['kg', 1], ['g', 1e-3], ['mg', 1e-6], ['t', 1e3], ['lb', 0.45359237]],
  distancia: [['m', 1], ['mm', 1e-3], ['cm', 1e-2], ['km', 1e3], ['ft', 0.3048], ['mi', 1609.344]],
  tiempo: [['s', 1], ['ms', 1e-3], ['min', 60], ['h', 3600], ['d', 86_400]],
};

const labels = {
  energia: 'Energy', velocidad: 'Speed', masa: 'Mass', distancia: 'Distance', tiempo: 'Time',
};

export function parseNumber(source) {
  const value = source.trim().replace(/−/g, '-').replace(/,/g, '.').replace(/\s+/g, '')
    .replace(/[×x*]10\^/i, 'e');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) {
    throw new Error('Enter a valid number, such as 3.2e8.');
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || (parsed === 0 && /[1-9]/.test(value.split(/e/i)[0]))) {
    throw new Error('This number is outside the supported range.');
  }
  return parsed;
}

const operation = {
  energia: { title: 'Kinetic energy', inputs: ['masa', 'velocidad'], tex: 'E_k = \\tfrac{1}{2}mv^2', compute: (m, v) => 0.5 * m * v * v },
  velocidad: { title: 'Average speed', inputs: ['distancia', 'tiempo'], tex: 'v = \\tfrac{d}{t}', compute: (d, t) => d / t },
  masa: { title: 'Mass from kinetic energy', inputs: ['energia', 'velocidad'], tex: 'm = \\tfrac{2E_k}{v^2}', compute: (e, v) => e / v / v * 2 },
  distancia: { title: 'Distance at constant speed', inputs: ['velocidad', 'tiempo'], tex: 'd = vt', compute: (v, t) => v * t },
};

function selectUnits(kind, label, index = 0) {
  const select = el('select', { 'aria-label': label }, units[kind].map(([name, factor], n) =>
    el('option', { value: factor, selected: n === index ? '' : null }, name)));
  return select;
}

function numericField(label, kind) {
  const input = el('input', { type: 'text', required: '', inputmode: 'text', autocomplete: 'off',
    'aria-label': 'Value of ' + label.toLowerCase(), placeholder: 'e.g. 1.5e3' });
  const unit = selectUnits(kind, 'Unit of ' + label.toLowerCase());
  return {
    input, unit,
    node: el('div', { class: 'numeric-field' }, el('div', { class: 'field-label' }, label),
      el('div', { class: 'input-group' }, input, unit)),
  };
}

function unitName(select) {
  return select.selectedOptions[0].textContent;
}

function resultBox() {
  const number = el('span');
  const unit = el('span', { class: 'result-unit' });
  const copyStatus = el('small', { role: 'status' });
  let valueForClipboard = '';
  const copy = action('Copy', async () => {
    try {
      await navigator.clipboard.writeText(valueForClipboard);
      copyStatus.textContent = 'Copied.';
    } catch {
      copyStatus.textContent = 'Select the result to copy it.';
    }
  }, 'button quiet small');
  copy.hidden = true;
  const node = el('div', { class: 'result' },
    el('output', { 'aria-live': 'polite' }, number, ' ', unit), copy, copyStatus);
  node.hidden = true;
  return {
    node,
    show(value, label) {
      if (!Number.isFinite(value)) throw new Error('The result is outside the supported range.');
      const [mantissa, exponent] = value.toExponential(8).split('e');
      const formatted = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 9 }).format(Number(mantissa));
      number.replaceChildren(formatted, ' × 10', el('sup', {}, String(Number(exponent))));
      unit.textContent = label;
      valueForClipboard = Number(mantissa) + 'e' + Number(exponent) + ' ' + label;
      copyStatus.textContent = '';
      copy.hidden = false;
      node.hidden = false;
    },
    clear() {
      node.hidden = true;
    },
  };
}

function converter() {
  const kind = el('select', { 'aria-label': 'Quantity to convert' },
    Object.entries(labels).map(([key, label]) => el('option', { value: key }, label)));
  const fields = el('div', { class: 'form-stack' });
  const error = el('p', { class: 'form-error', role: 'status' });
  const result = resultBox();
  const form = el('form', { class: 'tool-card', id: 'conversor' }, el('h2', {}, 'Unit converter'),
    el('label', { class: 'field' }, 'Quantity', kind), fields, result.node, error);
  let update;
  const rebuild = () => {
    const dimension = kind.value;
    const from = numericField('Input', dimension);
    const to = selectUnits(dimension, 'Target unit', 1);
    fields.replaceChildren(from.node, el('label', { class: 'field' }, 'Convert to', to),
      el('button', { type: 'submit', class: 'button primary' }, 'Convert'));
    if (dimension === 'velocidad') {
      fields.append(el('p', { class: 'muted compact' }, 'Mach 1 is approximately 343 m/s in air at 20 °C.'));
    }
    update = () => {
      const number = parseNumber(from.input.value);
      const converted = number * (Number(from.unit.value) / Number(to.value));
      if (number && !converted) throw new Error('The result is below the supported range.');
      result.show(converted, unitName(to));
    };
    error.textContent = '';
    result.clear();
  };
  kind.addEventListener('change', rebuild);
  form.addEventListener('submit', event => {
    event.preventDefault();
    error.textContent = '';
    try {
      update();
    } catch (problem) {
      result.clear();
      error.textContent = problem.message;
    }
  });
  rebuild();
  return form;
}

function calculator() {
  const kind = el('select', { 'aria-label': 'Calculation' },
    Object.entries(operation).map(([key, item]) => el('option', { value: key }, item.title)));
  const formula = el('div', { class: 'tool-formula' });
  const fields = el('div', { class: 'form-stack' });
  const result = resultBox();
  const error = el('p', { class: 'form-error', role: 'status' });
  const form = el('form', { class: 'tool-card', id: 'calculadora' }, el('h2', {}, 'Calculator'),
    el('label', { class: 'field' }, 'Formula', kind), formula, fields, result.node, error);
  let update;
  const rebuild = () => {
    const key = kind.value;
    const { inputs, tex, compute } = operation[key];
    formula.replaceChildren(renderWiki('$$' + tex + '$$').root);
    const first = numericField(labels[inputs[0]], inputs[0]);
    const second = numericField(labels[inputs[1]], inputs[1]);
    const outputUnit = selectUnits(key, 'Result unit');
    fields.replaceChildren(first.node, second.node, el('label', { class: 'field' }, 'Result unit', outputUnit),
      el('button', { type: 'submit', class: 'button primary' }, 'Calculate'));
    if (key === 'energia' || key === 'masa') {
      fields.append(el('p', { class: 'muted compact' }, 'Classical model for speeds well below the speed of light.'));
    }
    update = () => {
      const a = parseNumber(first.input.value) * Number(first.unit.value);
      const b = parseNumber(second.input.value) * Number(second.unit.value);
      if (![a, b].every(Number.isFinite)) throw new Error('The converted inputs are outside the supported range.');
      if (a < 0 || b < 0) throw new Error('Enter non-negative quantities.');
      if (key === 'velocidad' && b === 0) throw new Error('Time must be greater than zero.');
      if (key === 'masa' && b === 0) throw new Error('Speed must be greater than zero.');
      if ((key === 'energia' || key === 'masa') && b >= 299_792_458) {
        throw new Error('This speed is outside the classical model.');
      }
      const value = compute(a, b) / Number(outputUnit.value);
      if (a && b && !value) throw new Error('The result is below the supported range.');
      result.show(value, unitName(outputUnit));
    };
    error.textContent = '';
    result.clear();
  };
  kind.addEventListener('change', rebuild);
  form.addEventListener('submit', event => {
    event.preventDefault();
    error.textContent = '';
    try {
      update();
    } catch (problem) {
      result.clear();
      error.textContent = problem.message;
    }
  });
  rebuild();
  return form;
}

export function toolsPage() {
  return el('div', { class: 'tool-grid' }, converter(), calculator());
}
