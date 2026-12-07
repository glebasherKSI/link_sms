'use strict';

const $ = (s, el = document) => el.querySelector(s);
function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter((k) => k != null));
  return e;
}

const form = $('#form');
const IMAGES = [
  ['background', 'Фон страницы'],
  ['logo', 'Логотип'],
  ['wheelFrame', 'Колесо: рамка/обод — PNG с прозрачной серединой, квадрат (вместо встроенной рамки с огоньками)'],
  ['wheelPointer', 'Колесо: указатель — PNG, остриём вниз'],
  ['wheelCenter', 'Колесо: центр — логотип или кнопка в центре'],
  ['boxImage', 'Закрытый сундук (для механики «Сундуки»)'],
];
let campaigns = [];
let current = null; // slug being edited; null = new campaign

function imageField(container, name, title, value = '') {
  const img = el('img', { alt: '' });
  img.setAttribute('src', value);
  const row = el('div', { className: 'img' });
  row.dataset.img = name;
  row.dataset.value = value;
  const url = el('input', { type: 'text', placeholder: 'https://… или загрузите файл', value: value.startsWith('data:') ? '(загруженный файл)' : value });
  const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif' });
  const set = (v, shown) => { row.dataset.value = v; img.setAttribute('src', v); url.value = shown ?? v; };
  url.addEventListener('input', () => set(url.value.trim(), url.value));
  file.addEventListener('change', () => {
    const f = file.files[0];
    if (!f) return;
    if (f.size > 1_100_000) { alert('Файл больше 1 МБ: сожмите картинку'); file.value = ''; return; }
    const r = new FileReader();
    r.onload = () => set(r.result, '(загруженный файл)');
    r.readAsDataURL(f);
  });
  const clear = el('button', { type: 'button', className: 'secondary', textContent: 'Убрать' });
  clear.addEventListener('click', () => { set(''); file.value = ''; });
  row.append(img, url, file, clear);
  container.append(el('div', { className: 'field' }, el('span', { textContent: title }), row));
}

const imageValue = (scope, name) => $(`[data-img="${name}"]`, scope).dataset.value;

function shortLink(text, url, visits) {
  if (!url) return el('div', { textContent: `${text}: Shlink не подключён, ссылка не создана` });
  return el('div', {}, `${text}: `, el('a', { href: url, target: '_blank', rel: 'noopener', textContent: url }),
    visits != null ? ` · переходов: ${visits}` : '');
}

function addBonus(b = {}) {
  const node = $('#bonusTpl').content.firstElementChild.cloneNode(true);
  for (const f of ['code', 'label', 'url', 'weight', 'color']) if (b[f] != null) $(`[data-f="${f}"]`, node).value = b[f];
  const text = $('[data-f="color"]', node);
  const picker = $('[data-picker]', node);
  if (b.color) picker.value = b.color;
  picker.addEventListener('input', () => { text.value = picker.value; });
  imageField($('.img-slot', node), 'image', 'Картинка бонуса (карточка / открытый сундук)', b.image || '');
  if (b.code) $('[data-links]', node).append(shortLink('Короткая ссылка бонуса', b.shortUrl, b.visits));
  $('[data-remove]', node).addEventListener('click', () => { node.remove(); renumber(); });
  $('#bonuses').append(node);
  renumber();
}

function renumber() {
  document.querySelectorAll('#bonuses .bonus .n').forEach((n, i) => { n.textContent = `Бонус ${i + 1}`; });
}

function edit(c) {
  current = c ? c.slug : null;
  form.reset();
  form.hidden = false;
  $('#empty').hidden = true;
  $('#errors').textContent = '';
  $('#status').textContent = '';
  const v = c || { active: true, mechanic: 'choice', accent: '#ffb800', bg: '#14101f', bonuses: [{ weight: 1 }, { weight: 1 }, { weight: 1 }] };
  for (const f of ['slug', 'mechanic', 'title', 'subtitle', 'spinText', 'buttonText', 'terms', 'accent', 'bg', 'labelFont']) {
    if (v[f] != null) form.elements[f].value = v[f];
  }
  form.elements.active.checked = v.active !== false;
  form.elements.slug.readOnly = !!c; // slug is the Shlink address, changing it would break sent links
  $('#images').replaceChildren();
  IMAGES.forEach(([name, title]) => imageField($('#images'), name, title, v[name] || ''));
  $('#bonuses').replaceChildren();
  v.bonuses.forEach(addBonus);
  $('#campaignLinks').replaceChildren(c ? shortLink('Ссылка для рассылки', c.shortUrl, c.visits) : '');
  $('#delete').hidden = !c;
  $('#preview').hidden = !c;
  renderList();
}

function collect() {
  const e = form.elements;
  const data = {
    active: e.active.checked,
    mechanic: e.mechanic.value,
    title: e.title.value,
    subtitle: e.subtitle.value,
    spinText: e.spinText.value,
    buttonText: e.buttonText.value,
    terms: e.terms.value,
    accent: e.accent.value,
    bg: e.bg.value,
    labelFont: e.labelFont.value,
    bonuses: [...document.querySelectorAll('#bonuses .bonus')].map((n) => ({
      code: $('[data-f="code"]', n).value,
      label: $('[data-f="label"]', n).value,
      url: $('[data-f="url"]', n).value,
      weight: Number($('[data-f="weight"]', n).value),
      color: $('[data-f="color"]', n).value.trim(),
      image: imageValue(n, 'image'),
    })),
  };
  IMAGES.forEach(([name]) => { data[name] = imageValue($('#images'), name); });
  return data;
}

function renderList() {
  $('#list').replaceChildren(...campaigns.map((c) => {
    const b = el('button', { type: 'button' }, c.title,
      el('small', { textContent: `${c.slug} · ${c.active ? 'активна' : 'выключена'}${c.visits != null ? ` · ${c.visits} перех.` : ''}` }));
    b.setAttribute('aria-current', String(c.slug === current));
    b.addEventListener('click', () => edit(c));
    return el('li', {}, b);
  }));
}

async function load() {
  const r = await fetch('/api/campaigns');
  campaigns = r.ok ? await r.json() : [];
  campaigns.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  renderList();
}

form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const slug = form.elements.slug.value.trim();
  $('#errors').textContent = '';
  $('#status').textContent = 'Сохраняю…';
  const r = await fetch(`/api/campaigns/${encodeURIComponent(slug)}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(collect()),
  });
  const body = await r.json().catch(() => ({ errors: [`Ошибка ${r.status}`] }));
  if (!r.ok) {
    $('#status').textContent = '';
    $('#errors').textContent = (body.errors || [`Ошибка ${r.status}`]).join('\n');
    return;
  }
  await load();
  edit(campaigns.find((c) => c.slug === slug));
  $('#status').textContent = 'Сохранено';
});

$('#new').addEventListener('click', () => edit(null));
$('#addBonus').addEventListener('click', () => addBonus({ weight: 1 }));
$('#preview').addEventListener('click', () => window.open(`/c/${current}`, '_blank', 'noopener'));
$('#delete').addEventListener('click', async () => {
  if (!confirm(`Удалить кампанию «${current}»? Лендинг перестанет открываться. Ссылки и статистика в Shlink останутся.`)) return;
  await fetch(`/api/campaigns/${encodeURIComponent(current)}`, { method: 'DELETE' });
  current = null;
  form.hidden = true;
  $('#empty').hidden = false;
  load();
});

load();
