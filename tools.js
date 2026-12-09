import { el, action, renderWiki } from './wiki.js';

const units = {
  energia: [['J', 1], ['kJ', 1e3], ['MJ', 1e6], ['GJ', 1e9], ['TJ', 1e12], ['PJ', 1e15],
    ['kcal', 4184], ['t de TNT', 4.184e9], ['kt de TNT', 4.184e12], ['Mt de TNT', 4.184e15]],
  velocidad: [['m/s', 1], ['km/h', 1 / 3.6], ['mph', 0.44704], ['Mach', 343], ['c', 299_792_458]],
  masa: [['kg', 1], ['g', 1e-3], ['mg', 1e-6], ['t', 1e3], ['lb', 0.45359237]],
  distancia: [['m', 1], ['mm', 1e-3], ['cm', 1e-2], ['km', 1e3], ['ft', 0.3048], ['mi', 1609.344]],
  tiempo: [['s', 1], ['ms', 1e-3], ['min', 60], ['h', 3600], ['d', 86_400]],
};

const labels = {
  energia: 'Energía', velocidad: 'Velocidad', masa: 'Masa', distancia: 'Distancia', tiempo: 'Tiempo',
};

export function parseNumber(source) {
  const value = source.trim().replace(/−/g, '-').replace(/,/g, '.').replace(/\s+/g, '')
    .replace(/[×x*]10\^/i, 'e');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) {
    throw new Error('Ingresá un número válido, por ejemplo 3,2e8.');
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || (parsed === 0 && /[1-9]/.test(value.split(/e/i)[0]))) {
    throw new Error('El número está fuera del rango de la calculadora.');
  }
  return parsed;
}

const operation = {
  energia: { title: 'Energía cinética', inputs: ['masa', 'velocidad'], tex: 'E_k = \\tfrac{1}{2}mv^2', compute: (m, v) => 0.5 * m * v * v },
  velocidad: { title: 'Velocidad media', inputs: ['distancia', 'tiempo'], tex: 'v = \\tfrac{d}{t}', compute: (d, t) => d / t },
  masa: { title: 'Masa a partir de energía cinética', inputs: ['energia', 'velocidad'], tex: 'm = \\tfrac{2E_k}{v^2}', compute: (e, v) => e / v / v * 2 },
  distancia: { title: 'Distancia a velocidad constante', inputs: ['velocidad', 'tiempo'], tex: 'd = vt', compute: (v, t) => v * t },
};

function selectUnits(kind, label, index = 0) {
  const select = el('select', { 'aria-label': label }, units[kind].map(([name, factor], n) =>
    el('option', { value: factor, selected: n === index ? '' : null }, name)));
  return select;
}

function numericField(label, kind) {
  const input = el('input', { type: 'text', required: '', inputmode: 'text', autocomplete: 'off',
    'aria-label': 'Valor de ' + label.toLowerCase(), placeholder: 'p. ej. 1,5e3' });
  const unit = selectUnits(kind, 'Unidad de ' + label.toLowerCase());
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
  const copy = action('Copiar', async () => {
    try {
      await navigator.clipboard.writeText(valueForClipboard);
      copyStatus.textContent = 'Copiado.';
    } catch {
      copyStatus.textContent = 'Podés seleccionar el resultado para copiarlo.';
    }
  }, 'button quiet small');
  copy.hidden = true;
  const node = el('div', { class: 'result' },
    el('output', { 'aria-live': 'polite' }, number, ' ', unit), copy, copyStatus);
  node.hidden = true;
  return {
    node,
    show(value, label) {
      if (!Number.isFinite(value)) throw new Error('El resultado está fuera del rango de la calculadora.');
      const [mantissa, exponent] = value.toExponential(10).split('e');
      const formatted = new Intl.NumberFormat('es-AR', { maximumSignificantDigits: 9 }).format(Number(mantissa));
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
  const kind = el('select', { 'aria-label': 'Magnitud a convertir' },
    Object.entries(labels).map(([key, label]) => el('option', { value: key }, label)));
  const fields = el('div', { class: 'form-stack' });
  const error = el('p', { class: 'form-error', role: 'status' });
  const result = resultBox();
  const form = el('form', { class: 'tool-card', id: 'conversor' }, el('h2', {}, 'Conversor de unidades'),
    el('label', { class: 'field' }, 'Magnitud', kind), fields, result.node, error);
  let update;
  const rebuild = () => {
    const dimension = kind.value;
    const from = numericField('Origen', dimension);
    const to = selectUnits(dimension, 'Unidad de destino', 1);
    fields.replaceChildren(from.node, el('label', { class: 'field' }, 'Destino', to),
      el('button', { type: 'submit', class: 'button primary' }, 'Convertir'));
    if (dimension === 'velocidad') {
      fields.append(el('p', { class: 'muted compact' }, 'Mach 1 se aproxima a 343 m/s en aire a 20 °C.'));
    }
    update = () => {
      const number = parseNumber(from.input.value);
      const converted = number * (Number(from.unit.value) / Number(to.value));
      if (number && !converted) throw new Error('El resultado está por debajo del rango de la calculadora.');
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
  const kind = el('select', { 'aria-label': 'Cálculo' },
    Object.entries(operation).map(([key, item]) => el('option', { value: key }, item.title)));
  const formula = el('div', { class: 'tool-formula' });
  const fields = el('div', { class: 'form-stack' });
  const result = resultBox();
  const error = el('p', { class: 'form-error', role: 'status' });
  const form = el('form', { class: 'tool-card', id: 'calculadora' }, el('h2', {}, 'Calculadora'),
    el('label', { class: 'field' }, 'Fórmula', kind), formula, fields, result.node, error);
  let update;
  const rebuild = () => {
    const key = kind.value;
    const { inputs, tex, compute } = operation[key];
    formula.replaceChildren(renderWiki('$$' + tex + '$$').root);
    const first = numericField(labels[inputs[0]], inputs[0]);
    const second = numericField(labels[inputs[1]], inputs[1]);
    const outputUnit = selectUnits(key, 'Unidad del resultado');
    fields.replaceChildren(first.node, second.node, el('label', { class: 'field' }, 'Unidad del resultado', outputUnit),
      el('button', { type: 'submit', class: 'button primary' }, 'Calcular'));
    if (key === 'energia' || key === 'masa') {
      fields.append(el('p', { class: 'muted compact' }, 'Modelo clásico. Usalo para velocidades muy inferiores a la de la luz.'));
    }
    update = () => {
      const a = parseNumber(first.input.value) * Number(first.unit.value);
      const b = parseNumber(second.input.value) * Number(second.unit.value);
      if (![a, b].every(Number.isFinite)) throw new Error('Las unidades convierten el valor fuera del rango de cálculo.');
      if (a < 0 || b < 0) throw new Error('Ingresá magnitudes no negativas.');
      if (key === 'velocidad' && b === 0) throw new Error('El tiempo debe ser mayor que cero.');
      if (key === 'masa' && b === 0) throw new Error('La velocidad debe ser mayor que cero.');
      if ((key === 'energia' || key === 'masa') && b >= 299_792_458) {
        throw new Error('La fórmula clásica no admite esta velocidad.');
      }
      const value = compute(a, b) / Number(outputUnit.value);
      if (a && b && !value) throw new Error('El resultado está por debajo del rango de la calculadora.');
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
