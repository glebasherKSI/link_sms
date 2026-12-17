'use strict';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter((k) => k != null && k !== false));
  return e;
}
const svgEl = (tag, attrs = {}) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const fmt = (n) => n.toLocaleString('ru-RU');
const regionName = new Intl.DisplayNames(['ru'], { type: 'region' });
const pct = (x) => (x == null ? '—' : `${(x * 100).toFixed(1).replace(/\.0$/, '')}%`);

const form = $('#form');
const IMAGES = [
  ['logo', 'Логотип проекта'],
  ['background', 'Фон страницы (по умолчанию — градиент из цветов выше)'],
];
// mirror of LANG_DEFAULTS in lib.js: button texts that follow the campaign language
const LANGS = {
  ru: { name: 'русский', openText: 'Открыть сундук', buttonText: 'Забрать бонус' },
  en: { name: 'английский', openText: 'Open the chest', buttonText: 'Claim bonus' },
  pt: { name: 'португальский', openText: 'Abrir o baú', buttonText: 'Resgatar bônus' },
  de: { name: 'немецкий', openText: 'Truhe öffnen', buttonText: 'Bonus holen' },
};
const groupOf = (c) => c.group || c.slug;
let campaigns = [];
let projects = [];
let templates = []; // reusable texts (kind text) and prizes (kind bonus)
let current = null; // slug being edited; null = new campaign
let pendingTextTpl = null; // text template picked in a new campaign: goes to all languages on its first save
let statsDays = 30;

// ---------- shared bits ----------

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
  const upload = el('button', { type: 'button', className: 'btn sm', textContent: 'Файл…' });
  upload.addEventListener('click', () => file.click());
  const clear = el('button', { type: 'button', className: 'btn ghost sm', textContent: '✕', title: 'Убрать картинку' });
  clear.addEventListener('click', () => { set(''); file.value = ''; });
  row.append(img, url, upload, clear, file);
  container.append(el('div', { className: 'field' }, title, row));
}

const imageValue = (scope, name) => $(`[data-img="${name}"]`, scope).dataset.value;

function copyButton(text) {
  const b = el('button', { type: 'button', className: 'btn sm', textContent: 'Копировать' });
  b.addEventListener('click', async () => {
    await navigator.clipboard.writeText(text);
    b.textContent = 'Скопировано ✓';
    setTimeout(() => { b.textContent = 'Копировать'; }, 1500);
  });
  return b;
}

// ---------- campaigns: bonuses ----------

function addBonus(b = {}) {
  const node = $('#bonusTpl').content.firstElementChild.cloneNode(true);
  for (const f of ['code', 'label', 'note', 'url', 'color', 'weight']) if (b[f] != null) $(`[data-f="${f}"]`, node).value = b[f];
  const color = $('[data-f="color"]', node);
  const picker = $('[data-picker]', node);
  // same default order as the landing (landing.js PALETTE), so "auto" shows the colour it will get
  picker.value = b.color || ['#8b5cf6', '#06b6d4', '#f59e0b', '#ec4899', '#22c55e', '#3b82f6'][$$('#bonuses .bonus').length % 6];
  picker.addEventListener('input', () => { color.value = picker.value; });
  if (b.url) $('details', node).open = true;
  imageField($('.img-slot', node), 'image', 'Иконка приза (пусто — подберётся по названию: фриспины, %, кэшбэк, подарок)', b.image || '');
  if (b.visits != null) {
    const v = $('[data-visits]', node);
    v.hidden = false;
    v.textContent = `${fmt(b.visits)} перех.`;
  }
  if (b.shortUrl) {
    $('[data-links]', node).append(el('span', {}, 'Короткая ссылка бонуса: ',
      el('a', { href: b.shortUrl, target: '_blank', rel: 'noopener', textContent: b.shortUrl })));
  }
  $('[data-remove]', node).addEventListener('click', () => { node.remove(); renumber(); });
  $('#bonuses').append(node);
  renumber();
}

// numbering and the drop chance of every prize, recomputed whenever a weight or the prize list changes
function renumber() {
  const rows = $$('#bonuses .bonus');
  const weights = rows.map((n) => Math.max(0, Number($('[data-f="weight"]', n).value) || 0));
  const total = weights.reduce((s, w) => s + w, 0);
  rows.forEach((n, i) => {
    $('.n', n).textContent = `Приз ${i + 1}`;
    $('[data-chance]', n).textContent = total ? `шанс ${Math.round((weights[i] / total) * 100)}%` : 'шанс —';
  });
}
form.addEventListener('input', (ev) => { if (ev.target.matches('[data-f="weight"]')) renumber(); });

// Live link under each bonus: own link if set, otherwise built by the server from the project template.
let previewTimer;
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(updatePreview, 200);
}
async function updatePreview() {
  const e = form.elements;
  const rows = $$('#bonuses .bonus');
  const codes = rows.map((n) => $('[data-f="code"]', n).value.trim());
  let targets = codes.map(() => '');
  if (e.project.value) {
    const r = await fetch('/api/preview', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project: e.project.value, utmSource: e.utmSource.value, utmMedium: e.utmMedium.value, utmCampaign: e.utmCampaign.value, codes }),
    });
    if (r.ok) ({ targets } = await r.json());
  }
  rows.forEach((n, i) => {
    const own = $('[data-f="url"]', n).value.trim();
    const link = own || targets[i];
    const out = $('[data-target]', n);
    if (link) out.replaceChildren(el('a', { href: link, target: '_blank', rel: 'noopener', textContent: link }), own ? ' (своя)' : '');
    else if (!e.project.value) out.replaceChildren(el('span', { className: 'warn', textContent: 'выберите проект кампании или укажите свою ссылку' }));
    else out.replaceChildren(el('span', { className: 'warn', textContent: codes[i] ? 'промокод: только латиница, цифры и _' : 'введите промокод' }));
  });
}
form.addEventListener('input', (ev) => {
  if (ev.target.matches('[data-f="code"], [data-f="url"], [name^="utm"]')) schedulePreview();
});
form.addEventListener('change', (ev) => { if (ev.target.name === 'project') schedulePreview(); });

// ---------- campaigns: form ----------

function fillProjectSelect() {
  form.elements.project.replaceChildren(el('option', { value: '', textContent: '— без проекта (свои ссылки) —' }),
    ...projects.map((p) => el('option', { value: p.id, textContent: p.name })));
}

function edit(c) {
  current = c ? c.slug : null;
  pendingTextTpl = null;
  form.reset();
  form.hidden = false;
  form.dataset.open = '1';
  $('#empty').hidden = true;
  $('#bulk').hidden = true;
  $('#tplView').hidden = true;
  $('#errors').textContent = '';
  $('#status').textContent = '';
  const v = c || {
    active: true, accent: '#8b5cf6', bg: '#0d0b1a',
    project: '', utmSource: 'tm', utmMedium: 'sms', utmCampaign: 'freespins',
    bonuses: [{}, {}, {}],
  };
  fillProjectSelect();
  form.elements.lang.value = v.lang || 'ru';
  fillTemplatePickers();
  for (const f of ['slug', 'project', 'utmSource', 'utmMedium', 'utmCampaign', 'title', 'subtitle', 'openText', 'buttonText', 'terms', 'accent', 'bg']) {
    if (v[f] != null) form.elements[f].value = v[f];
  }
  form.elements.active.checked = v.active !== false;
  form.elements.slug.readOnly = !!c; // slug is the Shlink address, changing it would break sent links
  $('#images').replaceChildren();
  IMAGES.forEach(([name, title]) => imageField($('#images'), name, title, v[name] || ''));
  $('#bonuses').replaceChildren();
  v.bonuses.forEach(addBonus);

  $('#formTitle').textContent = c ? c.title : 'Новая кампания';
  const projectName = projects.find((p) => p.id === v.project)?.name;
  $('#formSub').replaceChildren(...(c ? [
    el('span', { className: `pill${c.active ? ' on' : ''}`, textContent: c.active ? '● активна' : 'выключена' }),
    projectName ? el('span', { className: 'pill', textContent: projectName }) : null,
    c.visits != null ? el('span', { textContent: `${fmt(c.visits)} переходов за всё время` }) : null,
  ] : [el('span', { textContent: 'заполните поля и сохраните' })]).filter(Boolean));
  // the mailing link is the lead version's: it serves every language
  const link = c && (campaigns.find((x) => x.slug === groupOf(c)) || c).shortUrl;
  $('#campaignLinks').replaceChildren(link
    ? el('div', { className: 'shortlink' }, 'Ссылка для рассылки (одна на все языки):',
      el('a', { href: link, target: '_blank', rel: 'noopener', textContent: link }), copyButton(link))
    : el('p', { className: 'hint', textContent: c ? 'Shlink не подключён: короткая ссылка не создана.' : 'Короткая ссылка появится после сохранения.' }));
  renderVersions(c);
  $('#delete').hidden = !c;
  $('#preview').hidden = !c;
  $('#statsTab').hidden = !c;
  showView('settings');
  renderList();
  updatePreview();
}

function collect() {
  const e = form.elements;
  const data = {
    active: e.active.checked,
    lang: e.lang.value,
    group: campaigns.find((c) => c.slug === current)?.group || '',
    project: e.project.value,
    utmSource: e.utmSource.value,
    utmMedium: e.utmMedium.value,
    utmCampaign: e.utmCampaign.value,
    title: e.title.value,
    subtitle: e.subtitle.value,
    openText: e.openText.value,
    buttonText: e.buttonText.value,
    terms: e.terms.value,
    accent: e.accent.value,
    bg: e.bg.value,
    bonuses: $$('#bonuses .bonus').map((n) => ({
      code: $('[data-f="code"]', n).value,
      label: $('[data-f="label"]', n).value,
      note: $('[data-f="note"]', n).value,
      weight: Number($('[data-f="weight"]', n).value),
      url: $('[data-f="url"]', n).value,
      color: $('[data-f="color"]', n).value.trim(),
      image: imageValue(n, 'image'),
    })),
  };
  IMAGES.forEach(([name]) => { data[name] = imageValue($('#images'), name); });
  return data;
}

// Language versions: switch to an existing one, or tick missing languages and create copies.
function renderVersions(c) {
  const box = $('#versions');
  if (!c) {
    box.replaceChildren(el('p', { className: 'hint', textContent: 'Сохраните кампанию — после этого здесь можно одним нажатием создать версии на других языках.' }));
    return;
  }
  const family = campaigns.filter((x) => groupOf(x) === groupOf(c));
  const byLang = Object.fromEntries(family.map((x) => [x.lang || 'ru', x]));
  const missing = [];
  const items = Object.keys(LANGS).map((lang) => {
    const v = byLang[lang];
    if (v) {
      const b = el('button', { type: 'button', className: `ver${v.slug === c.slug ? ' current' : ''}` },
        el('span', { className: 'lang', textContent: lang.toUpperCase() }), v.slug);
      if (v.slug !== c.slug) b.addEventListener('click', () => edit(v));
      return b;
    }
    const tick = el('input', { type: 'checkbox', value: lang, checked: true });
    missing.push(tick);
    return el('label', { className: 'ver missing' }, tick, el('span', { className: 'lang', textContent: lang.toUpperCase() }), `создать (${LANGS[lang].name})`);
  });
  const make = el('button', { type: 'button', className: 'btn primary sm', textContent: 'Создать копии' });
  make.addEventListener('click', async () => {
    const langs = missing.filter((x) => x.checked).map((x) => x.value);
    if (!langs.length) return;
    make.disabled = true;
    make.textContent = 'Создаю…';
    const r = await fetch(`/api/campaigns/${encodeURIComponent(c.slug)}/translations`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ langs }),
    });
    const body = await r.json().catch(() => ({ failed: [`Ошибка ${r.status}`] }));
    await load();
    edit(campaigns.find((x) => x.slug === c.slug));
    const msg = [];
    if (body.created?.length) msg.push(`Созданы: ${body.created.join(', ')}. Откройте каждую и переведите заголовок, бонусы, описания и условия.`);
    if (body.failed?.length) msg.push(`Не удалось: ${body.failed.join('; ')}`);
    $('#versions').append(el('p', { className: 'hint', style: `margin-top:10px;color:${body.failed?.length ? 'var(--err)' : 'var(--ok)'}`, textContent: msg.join(' ') }));
  });
  box.replaceChildren(el('div', { className: 'versions' }, ...items, missing.length ? make : null));
}

// switching the language swaps button texts that are still the defaults of the previous language
form.elements.lang.addEventListener('change', () => {
  fillTemplatePickers();
  const to = LANGS[form.elements.lang.value];
  for (const f of ['openText', 'buttonText']) {
    const input = form.elements[f];
    if (!input.value || Object.values(LANGS).some((l) => l[f] === input.value)) input.value = to[f];
  }
});

let listPage = 0;
const listPicked = new Set(); // groups ticked for deletion
function renderList() {
  const q = $('#search').value.trim().toLowerCase();
  const projectName = (id) => projects.find((p) => p.id === id)?.name || '';
  // one row per campaign: its language versions share one link, the lead version stands for them
  const families = new Map();
  for (const c of campaigns) families.set(groupOf(c), [...(families.get(groupOf(c)) || []), c]);
  const found = [...families.values()]
    .filter((vs) => !q || vs.some((c) => [c.title, c.slug, projectName(c.project)].some((s) => s.toLowerCase().includes(q))))
    .map((vs) => ({ ...(vs.find((c) => c.slug === groupOf(c)) || vs[0]), versions: vs }));
  const size = Number($('#listPageSize').value);
  const pages = Math.max(1, Math.ceil(found.length / size));
  listPage = Math.min(listPage, pages - 1);
  const shown = found.slice(listPage * size, (listPage + 1) * size);
  $('#listRange').textContent = found.length ? `${listPage * size + 1}–${listPage * size + shown.length} из ${found.length}` : '';
  $('#listPrev').disabled = listPage === 0;
  $('#listNext').disabled = listPage >= pages - 1;
  $('#list').replaceChildren(...shown.map((c) => {
    const visits = c.versions.some((v) => v.visits != null) ? c.versions.reduce((s, v) => s + (v.visits || 0), 0) : null;
    const b = el('button', { type: 'button' },
      el('span', { className: 't' }, el('span', { className: `dot${c.active ? '' : ' off'}` }), c.title),
      el('span', { className: 'm' }, ...c.versions.map((v) => el('span', { className: 'lang', textContent: (v.lang || 'ru').toUpperCase() })),
        ' ', [c.slug, projectName(c.project), visits != null ? `${fmt(visits)} перех.` : ''].filter(Boolean).join(' · ')));
    b.setAttribute('aria-current', String(c.versions.some((v) => v.slug === current)));
    b.addEventListener('click', () => edit(campaigns.find((v) => v.slug === c.slug)));
    const tick = el('input', { type: 'checkbox', checked: listPicked.has(groupOf(c)), ariaLabel: `Выбрать «${c.title}»` });
    tick.addEventListener('change', () => { (tick.checked ? listPicked.add(groupOf(c)) : listPicked.delete(groupOf(c))); renderListTools(shown); });
    return el('li', {}, tick, b);
  }));
  renderListTools(shown);
  if (!shown.length) $('#list').append(el('li', { className: 'none', textContent: q ? 'Ничего не найдено' : 'Кампаний пока нет' }));
}

async function load() {
  const [rc, rp, rt] = await Promise.all([fetch('/api/campaigns'), fetch('/api/projects'), fetch('/api/templates')]);
  campaigns = rc.ok ? await rc.json() : [];
  projects = rp.ok ? await rp.json() : [];
  templates = rt.ok ? await rt.json() : [];
  fillTemplatePickers();
  // language versions stay next to each other: groups by their latest change, then RU, EN, PT, DE
  const latest = {};
  for (const c of campaigns) latest[groupOf(c)] = [latest[groupOf(c)] || '', c.updatedAt || ''].sort().pop();
  const order = Object.keys(LANGS);
  campaigns.sort((a, b) => latest[groupOf(b)].localeCompare(latest[groupOf(a)]) || groupOf(a).localeCompare(groupOf(b))
    || order.indexOf(a.lang || 'ru') - order.indexOf(b.lang || 'ru'));
  projects.sort((a, b) => a.name.localeCompare(b.name));
  renderList();
  renderProjects();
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
    $('#errors').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  listPage = 0; // the saved campaign moves to the top of the list
  const tpl = pendingTextTpl;
  let made = '';
  if (tpl) {
    const rt = await fetch(`/api/campaigns/${encodeURIComponent(slug)}/text-template`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: tpl, keepOwn: true }),
    });
    const tb = await rt.json().catch(() => ({}));
    made = tb.created?.length ? ` Созданы версии: ${tb.created.join(', ')}.` : '';
    if (tb.failed?.length || tb.errors?.length) made += ` Не удалось: ${[...(tb.failed || []), ...(tb.errors || [])].join('; ')}`;
  }
  await load();
  edit(campaigns.find((c) => c.slug === slug));
  $('#status').textContent = `Сохранено ✓${made}`;
});

$('#new').addEventListener('click', () => edit(null));

// ---------- campaigns for many projects at once ----------

const bulkPicked = new Set();
const bulkBase = (pid) => [pid, $('#bulkSuffix').value.trim().toLowerCase()].filter(Boolean).join('-');

function openBulk() {
  current = null;
  delete form.dataset.open;
  form.hidden = true;
  $('#empty').hidden = true;
  $('#tplView').hidden = true;
  $('#bulk').hidden = false;
  $('#bulkErrors').hidden = true;
  $('#bulkResult').replaceChildren();
  const leads = campaigns.filter((c) => groupOf(c) === c.slug);
  const was = $('#bulkFrom').value;
  $('#bulkFrom').replaceChildren(...leads.map((c) => el('option', { value: c.slug, textContent: `${c.title} (${c.slug})` })));
  if (leads.some((c) => c.slug === was)) $('#bulkFrom').value = was;
  renderList();
  renderBulk();
}

function renderBulk() {
  const from = campaigns.find((c) => c.slug === $('#bulkFrom').value);
  const have = from ? campaigns.filter((x) => groupOf(x) === from.slug).map((x) => (x.lang || 'ru').toUpperCase()) : [];
  $('#bulkFromHint').textContent = !from ? 'Сначала создайте и настройте одну кампанию: она станет образцом.'
    : `У каждого проекта будет одна ссылка на все языки образца: ${have.join(', ')}. Лендинг покажет язык браузера (если его нет — RU), посетитель может переключить язык. Нужен ещё язык — сначала добавьте его образцу в «Языковых версиях».`;
  const q = $('#bulkSearch').value.trim().toLowerCase();
  const existing = (pid) => campaigns.filter((c) => c.project === pid && groupOf(c) === c.slug).map((c) => c.slug);
  $('#bulkProjects').replaceChildren(...projects.filter((p) => !q || `${p.name} ${p.id}`.toLowerCase().includes(q)).map((p) => {
    const box = el('input', { type: 'checkbox', checked: bulkPicked.has(p.id) });
    box.addEventListener('change', () => { (box.checked ? bulkPicked.add(p.id) : bulkPicked.delete(p.id)); renderBulk(); });
    const has = existing(p.id);
    return el('label', {}, box, p.name,
      el('span', { className: 'n', textContent: [has.length ? `есть: ${has.join(', ')}` : '', `→ ${bulkBase(p.id)}`].filter(Boolean).join(' · ') }));
  }));
  const n = bulkPicked.size;
  $('#bulkCount').textContent = `отмечено ${n}; будет создано ссылок: ${n}`;
  $('#bulkCreate').disabled = !from || !n;
}

$('#bulkOpen').addEventListener('click', openBulk);

// ---------- templates: landing texts and prizes set up once, used in any campaign ----------

const TEXT_FIELDS = [['title', 'Заголовок', 100, true], ['subtitle', 'Подзаголовок', 300, true], ['openText', 'Кнопка открытия сундука', 30],
  ['buttonText', 'Кнопка перехода', 40], ['terms', 'Условия акции', 2000, true]];
const BONUS_FIELDS = [['label', 'Название приза', 40], ['note', 'Описание', 80], ['code', 'Промокод', 30], ['weight', 'Вес (шанс)', 4], ['color', 'Цвет #rrggbb', 7]];
let tplEditing = null; // { id, kind }

// Pickers in the campaign form: the campaign's language first, then the others.
function fillTemplatePickers() {
  const lang = form.elements.lang.value || 'ru';
  const fill = (select, kind, first) => {
    const has = (t) => (t.langs ? !!t.langs[lang] : t.lang === lang);
    const list = templates.filter((t) => t.kind === kind).sort((a, b) => has(b) - has(a));
    select.replaceChildren(el('option', { value: '', textContent: list.length ? first : `${first} — шаблонов пока нет` }),
      ...list.map((t) => el('option', { value: t.id, textContent: `${tplLangs(t)} · ${t.name}` })));
  };
  fill($('#textTplPick'), 'text', 'Заполнить тексты из шаблона…');
  fill($('#bonusTplPick'), 'bonus', '+ Приз из шаблона…');
}

const tplLangs = (t) => (t.langs ? Object.keys(t.langs) : [t.lang]).join(' ').toUpperCase();

// A saved campaign gets the template in all its language versions (missing ones are created) on the server;
// a new one only gets the texts of its language in the form.
$('#textTplPick').addEventListener('change', async (ev) => {
  const t = templates.find((x) => x.id === ev.target.value);
  ev.target.value = '';
  if (!t) return;
  const lang = form.elements.lang.value;
  if (!current) {
    const texts = t.langs[lang];
    if (!texts) { $('#status').textContent = `В шаблоне нет текстов на ${lang.toUpperCase()}`; return; }
    for (const [f] of TEXT_FIELDS) if (texts[f]) form.elements[f].value = texts[f];
    pendingTextTpl = t.id;
    updatePreview();
    $('#status').textContent = `После сохранения создадутся версии на языках шаблона: ${tplLangs(t)}`;
    return;
  }
  if (!confirm(`Заполнить тексты из шаблона «${t.name}» на языках ${tplLangs(t)}?\n\nНедостающие языковые версии будут созданы, все версии сохранятся сразу. Несохранённые правки в форме пропадут.`)) return;
  $('#status').textContent = 'Применяю шаблон…';
  const r = await fetch(`/api/campaigns/${encodeURIComponent(current)}/text-template`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: t.id }),
  });
  const body = await r.json().catch(() => ({ errors: [`Ошибка ${r.status}`] }));
  const slug = current;
  await load();
  edit(campaigns.find((c) => c.slug === slug));
  const msg = [];
  if (body.updated?.length) msg.push(`Тексты обновлены: ${body.updated.join(', ').toUpperCase()}.`);
  if (body.created?.length) msg.push(`Созданы версии: ${body.created.join(', ')}.`);
  $('#status').textContent = msg.join(' ');
  const fail = [...(body.failed || []), ...(body.errors || [])];
  $('#errors').textContent = fail.length ? `Не удалось: ${fail.join('\n')}` : '';
});
$('#bonusTplPick').addEventListener('change', (ev) => {
  const t = templates.find((x) => x.id === ev.target.value);
  ev.target.value = '';
  if (!t) return;
  if ($$('#bonuses .bonus').length >= 6) { alert('В сундуке уже 6 призов — это максимум'); return; }
  addBonus({ code: t.code, label: t.label, note: t.note, weight: t.weight, color: t.color, image: t.image });
  updatePreview();
});
$('#textTplSave').addEventListener('click', () => {
  // the form for this language, the saved texts of the other language versions
  const e = form.elements;
  const own = campaigns.find((c) => c.slug === current);
  const pick = (src) => Object.fromEntries(TEXT_FIELDS.map(([f]) => [f, src[f] || '']));
  const langs = Object.fromEntries(own ? campaigns.filter((c) => groupOf(c) === groupOf(own)).map((c) => [c.lang || 'ru', pick(c)]) : []);
  langs[e.lang.value] = pick(Object.fromEntries(TEXT_FIELDS.map(([f]) => [f, e[f].value])));
  openTemplates('text');
  editTemplate({ kind: 'text', name: e.title.value.slice(0, 60), langs });
});

let tplKind = 'text'; // which template page is open
const TPL_PAGES = {
  text: ['Шаблоны текста', 'Заголовок, подзаголовок, кнопки и условия лендинга — сразу на всех нужных языках. В кампании: блок «Тексты» → «Заполнить тексты из шаблона…»: тексты разойдутся по всем языковым версиям.', '+ Шаблон текста'],
  bonus: ['Шаблоны бонусов', 'Приз сундука: промокод, название, описание, вес, цвет и иконка; ссылка строится из проекта кампании. В кампании: «+ Приз из шаблона…»', '+ Бонус'],
};
function openTemplates(kind) {
  tplKind = kind;
  showTab(`tpl-${kind}`);
  const [title, sub, add] = TPL_PAGES[kind];
  $('#tplTitle').textContent = title;
  $('#tplSub').textContent = sub;
  $('#tplNew').textContent = add;
  $('#tplTextCard').hidden = kind !== 'text';
  $('#tplBonusCard').hidden = kind !== 'bonus';
  $('#tplEditor').hidden = true;
  renderTemplates();
}

function renderTemplates() {
  const row = (t, cells) => {
    const edit = el('button', { type: 'button', className: 'btn sm', textContent: 'Изменить' });
    edit.addEventListener('click', () => editTemplate(t));
    const del = el('button', { type: 'button', className: 'btn ghost sm', textContent: 'Удалить' });
    del.addEventListener('click', async () => {
      if (!confirm(`Удалить шаблон «${t.name}»? Кампании, где он уже использован, не изменятся.`)) return;
      await fetch(`/api/templates/${t.id}`, { method: 'DELETE' });
      await load();
      renderTemplates();
    });
    return el('tr', {}, el('td', { textContent: t.name }), el('td', {}, el('span', { className: 'lang', textContent: tplLangs(t) })),
      ...cells, el('td', {}, edit, ' ', del));
  };
  const none = (text) => el('tr', {}, el('td', { colSpan: 5, className: 'hint', textContent: text }));
  const texts = templates.filter((t) => t.kind === 'text');
  const bonuses = templates.filter((t) => t.kind === 'bonus');
  $('#tplTextRows').replaceChildren(...(texts.length ? texts.map((t) => row(t, [el('td', { textContent: (t.langs.ru || Object.values(t.langs)[0])?.title || '—' }), el('td')]))
    : [none('Шаблонов текста пока нет')]));
  $('#tplBonusRows').replaceChildren(...(bonuses.length ? bonuses.map((t) => row(t, [
    el('td', {}, t.color ? el('span', { style: `display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;background:${t.color}` }) : '', t.label, t.note ? el('span', { className: 'hint', textContent: ` · ${t.note}` }) : ''),
    el('td', { textContent: [t.code || 'без промокода', `вес ${t.weight}`].join(' · ') }),
  ])) : [none('Бонусов пока нет')]));
}

function editTemplate(t) {
  tplEditing = { id: t.id || crypto.randomUUID(), kind: t.kind };
  const bonus = t.kind === 'bonus';
  $('#tplEditorTitle').textContent = `${t.id ? 'Шаблон' : 'Новый шаблон'} ${bonus ? 'бонуса' : 'текста'}`;
  const field = (src, prefix = '') => ([name, label, max, wide]) => el('label', { className: wide ? 'span-all' : '' }, label,
    name === 'terms' ? el('textarea', { name: prefix + name, maxLength: max, value: src[name] || '' })
      : el('input', { name: prefix + name, maxLength: max, value: src[name] ?? (name === 'weight' ? '1' : ''), ...(name === 'weight' ? { type: 'number', min: 1, max: 1000 } : {}) }));
  const nameField = el('label', {}, 'Название шаблона', el('input', { name: 'name', maxLength: 60, value: t.name || '' }));
  if (bonus) {
    const langSelect = el('select', { name: 'lang' }, ...Object.entries(LANGS).map(([k, l]) => el('option', { value: k, textContent: `${k.toUpperCase()} — ${l.name}` })));
    langSelect.value = t.lang || 'ru';
    $('#tplFields').replaceChildren(nameField, el('label', {}, 'Язык', langSelect), ...BONUS_FIELDS.map(field(t)));
  } else {
    // one block per language; a language left empty is not in the template
    const langs = t.langs || {};
    $('#tplFields').replaceChildren(nameField, el('p', { className: 'hint span-all', textContent: 'Заполните языки, которые нужны. Пустой язык в шаблон не попадёт.' }),
      ...Object.entries(LANGS).map(([k, l]) => el('details', { className: 'span-all tpl-lang', open: !!langs[k] || (k === 'ru' && !t.langs) },
        el('summary', {}, el('span', { className: 'lang', textContent: k.toUpperCase() }), ` ${l.name}`),
        el('div', { className: 'grid' }, ...TEXT_FIELDS.map(field(langs[k] || {}, `${k}.`))))));
  }
  if (bonus) imageField($('#tplFields'), 'image', 'Иконка приза (пусто — подберётся по названию)', t.image || '');
  $('#tplErrors').hidden = true;
  $('#tplEditor').hidden = false;
  $('#tplEditor').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$('#tplSave').addEventListener('click', async () => {
  const data = { kind: tplEditing.kind };
  for (const x of $$('#tplFields [name]')) {
    const [lang, f] = x.name.split('.');
    if (f) (data.langs ||= {})[lang] = { ...data.langs?.[lang], [f]: x.value };
    else data[x.name] = x.value;
  }
  if (tplEditing.kind === 'bonus') data.image = imageValue($('#tplFields'), 'image');
  else data.langs ||= {};
  const r = await fetch(`/api/templates/${tplEditing.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const body = await r.json().catch(() => ({ errors: [`Ошибка ${r.status}`] }));
  if (!r.ok) {
    $('#tplErrors').hidden = false;
    $('#tplErrors').textContent = (body.errors || []).join('\n');
    return;
  }
  $('#tplEditor').hidden = true;
  await load();
  renderTemplates();
});
$('#tplCancel').addEventListener('click', () => { $('#tplEditor').hidden = true; });
$('#tplNew').addEventListener('click', () => editTemplate({ kind: tplKind }));
$('#bulkFrom').addEventListener('change', renderBulk);
for (const id of ['#bulkSuffix', '#bulkSearch']) $(id).addEventListener('input', renderBulk);
$('#bulkFree').addEventListener('click', () => {
  for (const p of projects) if (!campaigns.some((c) => c.project === p.id)) bulkPicked.add(p.id);
  renderBulk();
});
$('#bulkNone').addEventListener('click', () => { bulkPicked.clear(); renderBulk(); });
$('#bulkCreate').addEventListener('click', async () => {
  const btn = $('#bulkCreate');
  btn.disabled = true;
  btn.textContent = 'Создаю…';
  const r = await fetch('/api/campaigns/for-projects', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: $('#bulkFrom').value, suffix: $('#bulkSuffix').value, projects: [...bulkPicked] }),
  });
  const body = await r.json().catch(() => ({ errors: [`Ошибка ${r.status}`] }));
  btn.textContent = 'Создать';
  $('#bulkErrors').hidden = !body.errors;
  $('#bulkErrors').textContent = (body.errors || []).join('\n');
  if (r.ok) {
    bulkPicked.clear();
    await load();
    openBulk();
    $('#bulkResult').replaceChildren(...[
      body.links.length && el('p', { className: 'ok-box', style: 'white-space:pre-line', textContent: `Создано кампаний: ${body.links.length}. Ссылки для рассылки (одна на все языки):\n${body.links.join('\n')}` }),
      body.failed.length && el('div', { className: 'errors-box', style: 'margin-top:10px', textContent: `Не создано:\n${body.failed.join('\n')}` }),
    ].filter(Boolean));
  } else renderBulk();
});
$('#search').addEventListener('input', () => { listPage = 0; renderList(); });
$('#listPageSize').addEventListener('change', () => { listPage = 0; renderList(); });
$('#listPrev').addEventListener('click', () => { listPage -= 1; renderList(); $('#list').scrollTop = 0; });
$('#listNext').addEventListener('click', () => { listPage += 1; renderList(); $('#list').scrollTop = 0; });
$('#addBonus').addEventListener('click', () => { addBonus(); updatePreview(); });
$('#preview').addEventListener('click', () => window.open(`/c/${current}?lang=${form.elements.lang.value}`, '_blank', 'noopener'));
// A campaign is deleted with all its language versions: they share one link.
async function deleteGroups(groups) {
  const slugs = campaigns.filter((c) => groups.has(groupOf(c))).map((c) => c.slug);
  const failed = [];
  for (const s of slugs) {
    const r = await fetch(`/api/campaigns/${encodeURIComponent(s)}`, { method: 'DELETE' });
    if (!r.ok) failed.push(s);
  }
  if (slugs.includes(current)) {
    current = null;
    delete form.dataset.open;
    form.hidden = true;
    $('#empty').hidden = false;
  }
  for (const g of groups) listPicked.delete(g);
  await load();
  if (failed.length) alert(`Не удалось удалить: ${failed.join(', ')}`);
}

$('#delete').addEventListener('click', async () => {
  const c = campaigns.find((x) => x.slug === current);
  const n = campaigns.filter((x) => groupOf(x) === groupOf(c)).length;
  if (!confirm(`Удалить кампанию «${c.title}» на всех языках (${n} шт.)? Лендинг перестанет открываться. Ссылки и статистика в Shlink останутся.`)) return;
  await deleteGroups(new Set([groupOf(c)]));
});

function renderListTools(shown) {
  const n = listPicked.size;
  $('#listPicked').textContent = n ? `выбрано: ${n}` : '';
  $('#listDelete').disabled = !n;
  $('#listAll').checked = shown.length > 0 && shown.every((c) => listPicked.has(groupOf(c)));
}
$('#listAll').addEventListener('change', (ev) => {
  for (const li of $$('#list li')) {
    const tick = $('input', li);
    if (tick && tick.checked !== ev.target.checked) { tick.checked = ev.target.checked; tick.dispatchEvent(new Event('change')); }
  }
});
$('#listDelete').addEventListener('click', async () => {
  const groups = new Set(listPicked);
  const titles = [...groups].map((g) => `${(campaigns.find((c) => c.slug === g) || campaigns.find((c) => groupOf(c) === g))?.title || ''} (${g})`);
  const n = campaigns.filter((c) => groups.has(groupOf(c))).length;
  const list = titles.slice(0, 15).join('\n') + (titles.length > 15 ? `\n… и ещё ${titles.length - 15}` : '');
  if (!confirm(`Удалить ${groups.size} кампаний на всех языках (${n} версий)?\n\n${list}\n\nЛендинги перестанут открываться. Ссылки и статистика в Shlink останутся.`)) return;
  $('#listDelete').disabled = true;
  $('#listDelete').textContent = 'Удаляю…';
  await deleteGroups(groups);
  $('#listDelete').textContent = 'Удалить';
});

// ---------- analytics ----------

function showView(view) {
  $$('.subtabs button').forEach((b) => b.setAttribute('aria-current', String(b.dataset.view === view)));
  $('#settingsView').hidden = view !== 'settings';
  $('#statsView').hidden = view !== 'stats';
  if (view === 'stats') loadStats();
}
$$('.subtabs button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
$$('#statsView .seg button').forEach((b) => b.addEventListener('click', () => {
  statsDays = Number(b.dataset.days);
  $$('#statsView .seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  loadStats();
}));
$('#refreshStats').addEventListener('click', () => loadStats());

async function loadStats() {
  if (!current) return;
  const body = $('#statsBody');
  body.replaceChildren(el('div', { className: 'muted-box', textContent: 'Загружаю статистику из Shlink…' }));
  const slug = current;
  const r = await fetch(`/api/campaigns/${encodeURIComponent(slug)}/stats?days=${statsDays}`);
  if (slug !== current) return;
  const s = await r.json().catch(() => ({ errors: [`Ошибка ${r.status}`] }));
  if (!r.ok) return body.replaceChildren(el('div', { className: 'muted-box', textContent: (s.errors || []).join('; ') }));
  $('#statsNote').textContent = `Боты отсеяны: ${fmt(s.totals.bots)}. Обновлено ${new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
  body.replaceChildren(
    el('div', { className: 'kpis' },
      kpi('Переходы из рассылки', fmt(s.totals.landing), 'открыли лендинг'),
      kpi('Забрали бонус', fmt(s.totals.bonus), 'нажали «Забрать бонус» и перешли на проект'),
      kpi('Конверсия', pct(s.totals.conversion), 'забрали / открыли лендинг'),
      kpi('Чаще всего забирают', s.bonuses[0]?.count ? s.bonuses[0].name : '—', s.bonuses[0]?.count ? `${fmt(s.bonuses[0].count)} раз` : 'пока никто')),
    el('section', { className: 'card' },
      el('h3', { textContent: 'По дням' }),
      el('div', { className: 'legend' },
        el('span', {}, el('i', { style: 'background:var(--s1)' }), 'Переходы из рассылки'),
        el('span', {}, el('i', { style: 'background:var(--s2)' }), 'Забрали бонус')),
      lineChart(s.daily)),
    el('div', { className: 'cols' },
      barCard('Страны', s.countries.map((c) => ({ ...c, name: c.code ? regionName.of(c.code) : c.name })), s.totals.landing),
      barCard('Устройства (ОС)', s.os, s.totals.landing),
      barCard('Забранные призы', s.bonuses, s.totals.bonus)),
  );
}

function kpi(label, value, note) {
  return el('div', { className: 'kpi' }, el('div', { className: 'label', textContent: label }),
    el('div', { className: 'value', textContent: value }), el('div', { className: 'note', textContent: note }));
}

function barCard(title, rows, total) {
  const top = rows.slice(0, 8);
  const rest = rows.slice(8).reduce((sum, r) => sum + r.count, 0);
  if (rest) top.push({ name: 'Остальные', count: rest });
  const max = Math.max(1, ...top.map((r) => r.count));
  const list = top.length && total
    ? el('div', { className: 'bars' }, ...top.map((r) => {
      const share = total ? r.count / total : 0;
      const row = el('div', { className: 'bar-row', title: `${r.name}: ${fmt(r.count)} (${pct(share)})` },
        el('span', { className: 'name', textContent: r.name }),
        el('span', { className: 'val' }, el('b', { textContent: fmt(r.count) }), ` · ${pct(share)}`),
        el('div', { className: 'bar-track' }, el('div', { className: 'bar-fill', style: `width:${(r.count / max) * 100}%` })));
      return row;
    }))
    : el('div', { className: 'muted-box', textContent: 'Нет данных за период' });
  return el('section', { className: 'card' }, el('h3', { textContent: title }), list);
}

const CAMPAIGN_SERIES = [['landing', 'var(--s1)', 'Переходы'], ['bonus', 'var(--s2)', 'Выбрали бонус']];

// Series share one axis (all are visit counts), crosshair tooltip on hover.
function lineChart(daily, series = CAMPAIGN_SERIES, box = $('#statsBody')) {
  // drawn at the real pixel width so axis text stays 11px instead of being scaled down
  const W = Math.max(420, box.clientWidth - 42); const H = 260; const L = 40; const R = 16; const T = 12; const B = 28;
  const max = Math.max(4, ...daily.flatMap((d) => series.map(([k]) => d[k])));
  const step = Math.pow(10, Math.floor(Math.log10(max / 4)));
  const tick = [1, 2, 5, 10].map((m) => m * step).find((t) => max / t <= 5);
  const top = Math.ceil(max / tick) * tick;
  const x = (i) => L + (daily.length === 1 ? 0 : (i / (daily.length - 1)) * (W - L - R));
  const y = (v) => T + (1 - v / top) * (H - T - B);
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Переходы и выбор бонусов по дням' });

  for (let v = 0; v <= top; v += tick) {
    svg.append(svgEl('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: v ? 'var(--grid)' : 'var(--axis)', 'stroke-width': 1 }));
    const t = svgEl('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' });
    t.textContent = fmt(v);
    svg.append(t);
  }
  const every = Math.ceil(daily.length / 8);
  daily.forEach((d, i) => {
    const last = daily.length - 1;
    // regular ticks plus the last day, skipping a tick that would collide with the last label
    if ((i % every || last - i < every * 0.6) && i !== last) return;
    const t = svgEl('text', { x: x(i), y: H - 8, 'text-anchor': i === 0 ? 'start' : i === daily.length - 1 ? 'end' : 'middle' });
    t.textContent = new Date(`${d.date}T00:00:00Z`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    svg.append(t);
  });
  for (const [key, color] of series) {
    svg.append(svgEl('polyline', {
      points: daily.map((d, i) => `${x(i)},${y(d[key])}`).join(' '),
      fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
    }));
  }

  const cross = svgEl('line', { y1: T, y2: H - B, stroke: 'var(--axis)', 'stroke-width': 1, visibility: 'hidden' });
  const dots = series.map(([, c]) => svgEl('circle', { r: 4.5, fill: c, stroke: '#fff', 'stroke-width': 2, visibility: 'hidden' }));
  const hit = svgEl('rect', { x: L, y: T, width: W - L - R, height: H - T - B, fill: 'transparent' });
  svg.append(cross, ...dots, hit);

  const wrap = el('div', { className: 'chart' }, svg);
  const tip = el('div', { className: 'tip', hidden: true });
  wrap.append(tip);
  const hide = () => { tip.hidden = true; [cross, ...dots].forEach((n) => n.setAttribute('visibility', 'hidden')); };
  hit.addEventListener('mouseleave', hide);
  hit.addEventListener('mousemove', (ev) => {
    const box = svg.getBoundingClientRect();
    const sx = ((ev.clientX - box.left) / box.width) * W;
    const i = Math.max(0, Math.min(daily.length - 1, Math.round(((sx - L) / (W - L - R)) * (daily.length - 1))));
    const d = daily[i];
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i));
    series.forEach(([k], j) => { dots[j].setAttribute('cx', x(i)); dots[j].setAttribute('cy', y(d[k])); });
    [cross, ...dots].forEach((n) => n.setAttribute('visibility', 'visible'));
    tip.hidden = false;
    tip.style.left = `${(x(i) / W) * 100}%`;
    tip.style.top = `${(Math.min(...series.map(([k]) => y(d[k]))) / H) * 100}%`;
    tip.replaceChildren(
      el('b', { textContent: new Date(`${d.date}T00:00:00Z`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', weekday: 'short', timeZone: 'UTC' }) }),
      ...series.map(([k, c, label]) => el('div', {}, el('i', { style: `background:${c}` }), `${label}: ${fmt(d[k])}`)));
  });
  return wrap;
}

// ---------- projects ----------

function projectRow(p = {}) {
  const id = el('input', { value: p.id || '', placeholder: 'rox', readOnly: !!p.id, ariaLabel: 'id проекта' });
  const name = el('input', { value: p.name || '', placeholder: 'Rox', ariaLabel: 'Название проекта' });
  const template = el('input', { value: p.template || '', placeholder: 'https://…/promo?promo_code={code}', ariaLabel: 'Шаблон ссылки' });
  const save = el('button', { type: 'button', className: 'btn sm', textContent: 'Сохранить' });
  const del = el('button', { type: 'button', className: 'btn ghost sm', textContent: 'Удалить', hidden: !p.id });
  // landing theme of the project: a colour is used only when its box is ticked, otherwise the standard one
  const colour = (field, label, def) => {
    const on = el('input', { type: 'checkbox', checked: !!p[field] });
    const pick = el('input', { type: 'color', value: p[field] || def, ariaLabel: label });
    pick.addEventListener('input', () => { on.checked = true; });
    return { get: () => (on.checked ? pick.value : ''), node: el('label', { className: 'theme-colour' }, on, label, pick) };
  };
  const accent = colour('accent', 'Акцент', '#8b5cf6');
  const bg = colour('bg', 'Фон', '#0d0b1a');
  const themeBox = el('div', { className: 'theme-box' }, accent.node, bg.node);
  imageField(themeBox, 'logo', 'Логотип', p.logo || '');
  const themeRow = el('tr', { className: 'theme-row', hidden: true }, el('td', { colSpan: 5 }, themeBox,
    el('p', { className: 'hint', textContent: 'Лендинги кампаний проекта возьмут эти цвета и логотип, если в кампании оставлены стандартные цвета и нет своего логотипа. Ничего не задано — стандартная тема.' })));
  const themeBtn = el('button', { type: 'button', className: 'btn ghost sm', textContent: p.accent || p.bg || p.logo ? 'Тема ●' : 'Тема' });
  themeBtn.addEventListener('click', () => { themeRow.hidden = !themeRow.hidden; });
  save.addEventListener('click', async () => {
    const pid = id.value.trim();
    const r = await fetch(`/api/projects/${encodeURIComponent(pid)}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.value, template: template.value, accent: accent.get(), bg: bg.get(), logo: imageValue(themeBox, 'logo') }),
    });
    const body = await r.json().catch(() => ({ errors: [`Ошибка ${r.status}`] }));
    if (!r.ok && r.status !== 207) return projectStatus((body.errors || [`Ошибка ${r.status}`]).join('\n'), true);
    const lines = [`Проект «${name.value}» сохранён.`];
    if (body.resynced?.length) lines.push(`Ссылки обновлены в кампаниях: ${body.resynced.join(', ')}`);
    if (body.failed?.length) lines.push(`Не удалось обновить: ${body.failed.join('\n')}`);
    await load();
    projectStatus(lines.join('\n'), !!body.failed?.length);
  });
  del.addEventListener('click', async () => {
    if (!confirm(`Удалить проект «${p.name}»?`)) return;
    const r = await fetch(`/api/projects/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) return projectStatus((body.errors || [`Ошибка ${r.status}`]).join('\n'), true);
    await load();
    projectStatus(`Проект «${p.name}» удалён.`);
  });
  const td = (...k) => el('td', {}, ...k);
  return [el('tr', {}, td(id), td(name), td(template), td(p.id ? String(p.campaigns ?? 0) : ''), td(themeBtn, ' ', save, ' ', del)), themeRow];
}

function renderProjects() {
  $('#projectRows').replaceChildren(...projects.flatMap((p) => projectRow(p)));
}

function projectStatus(text, isError = false) {
  const s = $('#projectStatus');
  s.textContent = text;
  s.style.color = isError ? 'var(--err)' : 'var(--ok)';
}

function showTab(name) {
  const full = name !== 'campaigns';
  // template pages live under the Campaigns tab (its hover menu)
  const tab = name.startsWith('tpl-') ? 'campaigns' : name;
  for (const t of ['Links', 'Analytics', 'Projects', 'Campaigns', 'Mailings', 'Segments']) $(`#tab${t}`).setAttribute('aria-current', String(tab === t.toLowerCase()));
  $('#shell').classList.toggle('full', full);
  $('#tplView').hidden = !name.startsWith('tpl-');
  $('#bulk').hidden ||= full;
  $('#projectsView').hidden = name !== 'projects';
  $('#linksView').hidden = name !== 'links';
  $('#analyticsView').hidden = name !== 'analytics';
  $('#mailingsView').hidden = name !== 'mailings';
  $('#segmentsView').hidden = name !== 'segments';
  form.hidden = full || !form.dataset.open;
  $('#empty').hidden = full || !!form.dataset.open;
  if (name === 'mailings') renderWave();
}

$('#tabProjects').addEventListener('click', () => showTab('projects'));
$('#tabLinks').addEventListener('click', () => { showTab('links'); loadLinks(); });
$('#tabAnalytics').addEventListener('click', () => { showTab('analytics'); openAnalytics(); });
$('#tabCampaigns').addEventListener('click', () => showTab('campaigns'));
// a click closes the hover menu: it stays open while focus is inside it
const fromMenu = (fn) => () => { document.activeElement.blur(); fn(); };
$('#menuCampaigns').addEventListener('click', fromMenu(() => showTab('campaigns')));
$('#menuTplText').addEventListener('click', fromMenu(() => openTemplates('text')));
$('#menuTplBonus').addEventListener('click', fromMenu(() => openTemplates('bonus')));
$('#tabMailings').addEventListener('click', () => { showTab('mailings'); loadMailings(); loadSegments(); });
$('#tabSegments').addEventListener('click', () => { showTab('segments'); loadSegments(); });

// ---------- links: short link straight to a project, no landing ----------

const linkForm = $('#linkForm');
let links = [];
const projectName = (id) => projects.find((p) => p.id === id)?.name || id;
// the last UTM typed in either form come back next time: they rarely change between links
const UTM_KEY = 'linkUtm';
const savedUtm = () => { try { return JSON.parse(localStorage.getItem(UTM_KEY)) || {}; } catch { return {}; } };

async function loadLinks() {
  const r = await fetch('/api/links');
  links = r.ok ? await r.json() : [];
  links.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  const pick = linkForm.elements.project;
  const keep = pick.value;
  pick.replaceChildren(el('option', { value: '', textContent: '— своя ссылка —' }), ...projects.map((p) => el('option', { value: p.id, textContent: p.name })));
  pick.value = keep;
  renderLinks();
}

function renderLinks() {
  const q = $('#linkSearch').value.trim().toLowerCase();
  const shown = links.filter((l) => !q || [l.slug, l.title, l.code, l.project && projectName(l.project), l.target].some((v) => v && v.toLowerCase().includes(q)));
  $('#linkTotal').textContent = q ? `${shown.length} из ${links.length}` : `${links.length} ссылок`;
  $('#linkRows').replaceChildren(...(shown.length ? shown.map(linkRow)
    : [el('tr', {}, el('td', { colSpan: 4, className: 'muted-box', textContent: links.length ? 'Ничего не найдено' : 'Ссылок пока нет' }))]));
}
$('#linkSearch').addEventListener('input', renderLinks);

function linkRow(l) {
  const short = (l.shortUrl || l.slug).replace(/^https?:\/\//, '');
  const edit = el('button', { type: 'button', className: 'btn ghost sm', textContent: 'Изменить' });
  edit.addEventListener('click', () => openLinkForm(l));
  const stats = el('button', { type: 'button', className: 'btn sm', textContent: 'Статистика' });
  stats.addEventListener('click', () => { linkStatsSlug = l.slug; loadLinkStats(); });
  const del = el('button', { type: 'button', className: 'btn ghost sm', textContent: 'Удалить' });
  del.addEventListener('click', async () => {
    if (!confirm(`Удалить ссылку «${l.slug}» из списка?`)) return;
    const r = await fetch(`/api/links/${encodeURIComponent(l.slug)}`, { method: 'DELETE' });
    if (r.ok) loadLinks();
  });
  const meta = [l.project ? projectName(l.project) : 'своя ссылка', l.code, [l.utmSource, l.utmMedium, l.utmCampaign, l.utmContent].filter(Boolean).join(' / ')].filter(Boolean).join(' · ');
  return el('tr', {},
    el('td', {}, el('div', { className: 'short' },
      el('a', { href: l.shortUrl || '#', target: '_blank', rel: 'noopener', textContent: short, title: l.shortUrl || '' }), l.shortUrl ? copyButton(l.shortUrl) : null)),
    el('td', {}, el('div', { textContent: l.title || l.slug }), el('div', { className: 'meta', textContent: meta }),
      el('div', { className: 'to', textContent: l.target, title: l.target })),
    el('td', { textContent: l.visits == null ? '—' : fmt(l.visits) }),
    el('td', {}, stats, ' ', edit, ' ', del));
}

function openLinkForm(l = null) {
  $('#linkBulk').hidden = true;
  linkForm.reset();
  const f = linkForm.elements;
  const v = l || { ...savedUtm() };
  for (const k of ['slug', 'title', 'project', 'code', 'url', 'utmSource', 'utmMedium', 'utmCampaign', 'utmContent']) f[k].value = v[k] || '';
  f.slug.readOnly = !!l;
  linkForm.querySelector('details').open = !!(l && l.url);
  $('#linkFormTitle').textContent = l ? `Ссылка ${l.slug}` : 'Новая ссылка';
  $('#linkSave').textContent = l ? 'Сохранить' : 'Создать';
  $('#linkStatus').textContent = '';
  linkForm.hidden = false;
  linkForm.scrollIntoView({ behavior: 'smooth' });
}
$('#linkNew').addEventListener('click', () => openLinkForm());
$('#linkCancel').addEventListener('click', () => { linkForm.hidden = true; });

linkForm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = linkForm.elements;
  const status = $('#linkStatus');
  status.style.color = '';
  status.textContent = 'Сохраняю…';
  const data = Object.fromEntries(['title', 'project', 'code', 'url', 'utmSource', 'utmMedium', 'utmCampaign', 'utmContent'].map((k) => [k, f[k].value]));
  const r = await fetch(`/api/links/${encodeURIComponent(f.slug.value.trim())}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  const body = await r.json().catch(() => ({ errors: [`Ошибка ${r.status}`] }));
  if (!r.ok) {
    status.style.color = 'var(--err)';
    status.textContent = (body.errors || [`Ошибка ${r.status}`]).join('\n');
    return;
  }
  localStorage.setItem(UTM_KEY, JSON.stringify({ utmSource: data.utmSource, utmMedium: data.utmMedium, utmCampaign: data.utmCampaign, utmContent: data.utmContent }));
  linkForm.hidden = true;
  $('#linkSearch').value = '';
  await loadLinks();
});

// ---------- links for many projects at once ----------

function openLinkBulk() {
  linkForm.hidden = true;
  const u = savedUtm();
  $('#lbSource').value = u.utmSource || '';
  $('#lbMedium').value = u.utmMedium || '';
  $('#lbCampaign').value = u.utmCampaign || '';
  $('#lbContent').value = u.utmContent || '';
  $('#lbResult').replaceChildren();
  $('#lbProjects').replaceChildren(...projects.map((p) => {
    const box = el('input', { type: 'checkbox', value: p.id });
    const code = el('input', { placeholder: 'промокод', ariaLabel: `Промокод ${p.name}` });
    code.addEventListener('input', () => { if (code.value.trim()) box.checked = true; lbCount(); });
    box.addEventListener('change', lbCount);
    const row = el('label', {}, box, el('span', { textContent: p.name, title: p.name }), code);
    row.dataset.name = p.name.toLowerCase();
    return row;
  }));
  $('#lbSearch').value = '';
  $('#lbPaste').value = '';
  $('#lbPasteNote').textContent = '';
  lbCount();
  $('#linkBulk').hidden = false;
  $('#linkBulk').scrollIntoView({ behavior: 'smooth' });
}
const lbRows = () => $$('#lbProjects label');
const lbBox = (r) => $('input[type=checkbox]', r);
const lbCode = (r) => $('input:not([type])', r);
const lbPicked = () => lbRows().filter((r) => lbBox(r).checked);
function lbCount() { $('#lbCount').textContent = `Отмечено проектов: ${lbPicked().length}`; }
$('#linkBulkOpen').addEventListener('click', openLinkBulk);
$('#lbClose').addEventListener('click', () => { $('#linkBulk').hidden = true; });
$('#lbSearch').addEventListener('input', () => {
  const q = $('#lbSearch').value.trim().toLowerCase();
  for (const r of lbRows()) r.hidden = !!q && !r.dataset.name.includes(q);
});
// "all" means all visible, so a search narrows it down
$('#lbAll').addEventListener('click', () => { for (const r of lbRows()) if (!r.hidden) lbBox(r).checked = true; lbCount(); });
$('#lbNone').addEventListener('click', () => { for (const r of lbRows()) lbBox(r).checked = false; lbCount(); });
// Rows copied from a sheet: "project<TAB>code" (also ; , or spaces). Projects match by name or id, any case.
// A header row ("№ Промокод") has no valid code and is skipped.
$('#lbPaste').addEventListener('input', () => {
  const byName = new Map(lbRows().flatMap((r) => [[r.dataset.name, r], [lbBox(r).value, r]]));
  let filled = 0;
  const missing = [];
  for (const line of $('#lbPaste').value.split(/\r?\n/)) {
    const cells = line.trim().split(/\t|;|,|\s{2,}/).map((c) => c.trim()).filter(Boolean);
    const code = cells[cells.length - 1] || '';
    if (cells.length < 2 || !/^[A-Za-z0-9_]{1,30}$/.test(code)) continue;
    const name = cells.slice(0, -1).join(' ');
    const row = byName.get(name.toLowerCase());
    if (!row) { missing.push(name); continue; }
    lbBox(row).checked = true;
    lbCode(row).value = code;
    filled++;
  }
  lbCount();
  $('#lbPasteNote').textContent = [filled ? `Подставлено промокодов: ${filled}` : '',
    missing.length ? `нет в справочнике проектов: ${missing.join(', ')}` : ''].filter(Boolean).join('; ');
  $('#lbPasteNote').style.color = missing.length ? 'var(--err)' : 'var(--ok)';
});
$('#lbFill').addEventListener('click', () => { for (const r of lbPicked()) lbCode(r).value = $('#lbCode').value.trim(); });

$('#lbCreate').addEventListener('click', async () => {
  const rows = lbPicked().map((r) => ({ id: lbBox(r).value, code: lbCode(r).value.trim() }));
  const out = $('#lbResult');
  if (!rows.length) return out.replaceChildren(el('div', { className: 'errors-box', textContent: 'Отметьте хотя бы один проект' }));
  const utm = { utmSource: $('#lbSource').value, utmMedium: $('#lbMedium').value, utmCampaign: $('#lbCampaign').value, utmContent: $('#lbContent').value };
  $('#lbCreate').disabled = true;
  out.replaceChildren(el('div', { className: 'hint', textContent: `Создаю ${rows.length} ссылок…` }));
  const r = await fetch('/api/links/bulk', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: $('#lbTitle').value.trim(), ...utm, projects: rows }),
  });
  $('#lbCreate').disabled = false;
  const body = await r.json().catch(() => ({ errors: [`Ошибка ${r.status}`] }));
  if (!r.ok) return out.replaceChildren(el('div', { className: 'errors-box', textContent: (body.errors || [`Ошибка ${r.status}`]).join('\n') }));
  localStorage.setItem(UTM_KEY, JSON.stringify(utm));
  // tab-separated, so it pastes into Excel / Google Sheets as columns
  const tsv = body.created.map((c) => [c.project, c.code, c.shortUrl].join('\t')).join('\n');
  out.replaceChildren(
    body.failed.length ? el('div', { className: 'errors-box', textContent: `Не создано:\n${body.failed.join('\n')}` }) : '',
    el('div', { className: 'versions', style: 'margin-bottom:8px' },
      el('b', { textContent: `Создано: ${body.created.length}` }), body.created.length ? copyButton(tsv) : null,
      el('span', { className: 'hint', textContent: 'копируется таблицей: проект, промокод, ссылка' })),
    el('table', { className: 'links' },
      el('tbody', {}, ...body.created.map((c) => el('tr', {},
        el('td', {}, el('div', { className: 'short' },
          el('a', { href: c.shortUrl, target: '_blank', rel: 'noopener', textContent: c.shortUrl.replace(/^https?:\/\//, '') }), copyButton(c.shortUrl))),
        el('td', { colSpan: 3 }, el('div', { textContent: `${c.project}${c.code ? ` · ${c.code}` : ''}` }), el('div', { className: 'to', textContent: c.target, title: c.target })))))),
  );
  loadLinks();
});

let linkStatsSlug = null;
async function loadLinkStats() {
  const slug = linkStatsSlug;
  const box = $('#linkStats');
  const body = $('#linkStatsBody');
  box.hidden = false;
  $('#linkStatsTitle').textContent = `Статистика: ${slug}`;
  body.replaceChildren(el('div', { className: 'muted-box', textContent: 'Загружаю статистику из Shlink…' }));
  box.scrollIntoView({ behavior: 'smooth' });
  const r = await fetch(`/api/links/${encodeURIComponent(slug)}/stats?days=${$('#linkStatsDays').value}`);
  if (slug !== linkStatsSlug) return;
  const s = await r.json().catch(() => ({ errors: [`Ошибка ${r.status}`] }));
  if (!r.ok) return body.replaceChildren(el('div', { className: 'muted-box', textContent: (s.errors || []).join('; ') }));
  const top = s.countries[0];
  body.replaceChildren(
    el('div', { className: 'kpis' },
      kpi('Переходы', fmt(s.totals.landing), 'люди, без ботов'),
      kpi('Боты', fmt(s.totals.bots), 'отсеяны Shlink'),
      kpi('Главная страна', top ? (top.code ? regionName.of(top.code) : top.name) : '—', top ? `${fmt(top.count)} переходов` : 'пока никого'),
      kpi('Устройства', s.os[0]?.name || '—', s.os[0] ? `${fmt(s.os[0].count)} переходов` : 'пока никого')),
    el('section', { className: 'card' }, el('h3', { textContent: 'По дням' }), lineChart(s.daily, [['landing', 'var(--s1)', 'Переходы']], body)),
    el('div', { className: 'cols' },
      barCard('Страны', s.countries.map((c) => ({ ...c, name: c.code ? regionName.of(c.code) : c.name })), s.totals.landing),
      barCard('Устройства (ОС)', s.os, s.totals.landing)),
  );
}
$('#linkStatsDays').addEventListener('change', () => loadLinkStats());
$('#linkStatsClose').addEventListener('click', () => { $('#linkStats').hidden = true; linkStatsSlug = null; });

// ---------- analytics: links or campaigns, one report, printable to PDF ----------

let anSource = 'links'; // links | campaigns: different reports, campaigns have a funnel
let anMode = 'all';
let anLast = null; // last built report, so "PDF" prints what is on screen

function anItems() {
  if (anSource === 'campaigns') {
    return campaigns.map((c) => ({ slug: c.slug, title: `${c.title || c.slug}${c.lang ? ` · ${c.lang.toUpperCase()}` : ''}`, project: c.project, code: '', short: c.shortUrl || c.slug }));
  }
  return links.map((l) => ({ slug: l.slug, title: l.title || l.slug, project: l.project, code: l.code, short: l.shortUrl || l.slug }));
}

function anPicked() {
  const items = anItems();
  if (anMode === 'projects') {
    const ids = new Set($$('#anProjects input:checked').map((i) => i.value));
    return items.filter((i) => ids.has(i.project));
  }
  if (anMode === 'links') {
    const slugs = new Set($$('#anLinks input:checked').map((i) => i.value));
    return items.filter((i) => slugs.has(i.slug));
  }
  return items;
}

const anNoun = () => (anSource === 'campaigns' ? 'кампании' : 'ссылки');
function anFilterText() {
  if (anMode === 'projects') return `${anNoun()} проектов: ${$$('#anProjects input:checked').map((i) => projectName(i.value)).join(', ') || '—'}`;
  if (anMode === 'links') return `выбранные ${anNoun()}`;
  return `все ${anNoun()}`;
}

function anUpdatePicked() {
  $('#anPicked').textContent = `В отчёт попадёт ${anSource === 'campaigns' ? 'кампаний (с языками)' : 'ссылок'}: ${anPicked().length}`;
}

function anRenderLinks() {
  const keep = new Set($$('#anLinks input:checked').map((i) => i.value));
  const q = $('#anLinkSearch').value.trim().toLowerCase();
  const rows = anItems().filter((i) => !q || [i.title, i.slug, i.code, i.project && projectName(i.project)].some((v) => v && v.toLowerCase().includes(q)));
  $('#anLinks').replaceChildren(...(rows.length ? rows.map((i) => {
    const box = el('input', { type: 'checkbox', value: i.slug, checked: keep.has(i.slug) });
    box.addEventListener('change', anUpdatePicked);
    return el('label', {}, box, el('span', { textContent: i.title }),
      el('span', { className: 'n', textContent: [i.project && projectName(i.project), i.code, i.slug].filter(Boolean).join(' · ') }));
  }) : [el('div', { className: 'none hint', textContent: 'Ничего не найдено' })]));
  // checked ones hidden by the search stay picked
  for (const s of keep) if (!rows.some((r) => r.slug === s)) $('#anLinks').append(el('input', { type: 'checkbox', value: s, checked: true, hidden: true }));
  anUpdatePicked();
}

async function openAnalytics() {
  await loadLinks();
  const keep = new Set($$('#anProjects input:checked').map((i) => i.value));
  $('#anProjects').replaceChildren(...projects.map((p) => {
    const box = el('input', { type: 'checkbox', value: p.id, checked: keep.has(p.id) });
    box.addEventListener('change', anUpdatePicked);
    return el('label', {}, box, p.name);
  }));
  anRenderLinks();
}

const anPress = (group, attr, value) => $$(`${group} button`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[attr] === value)));
function anSetMode(mode) {
  anMode = mode;
  anPress('#anMode', 'an', mode);
  $('#anProjectsBox').hidden = mode !== 'projects';
  $('#anLinksBox').hidden = mode !== 'links';
  anUpdatePicked();
}
function anSetSource(src) {
  anSource = src;
  anPress('#anSource', 'src', src);
  $('#anLinks').replaceChildren(); // picked links and picked campaigns are different lists
  anRenderLinks();
  anLast = null;
  $('#anReport').replaceChildren();
}
$$('#anMode button').forEach((b) => b.addEventListener('click', () => anSetMode(b.dataset.an)));
$$('#anSource button').forEach((b) => b.addEventListener('click', () => anSetSource(b.dataset.src)));
$('#anLinkSearch').addEventListener('input', anRenderLinks);
$('#anProjAll').addEventListener('click', () => { $$('#anProjects input').forEach((i) => { i.checked = true; }); anUpdatePicked(); });
$('#anProjNone').addEventListener('click', () => { $$('#anProjects input').forEach((i) => { i.checked = false; }); anUpdatePicked(); });
$('#anLinkAll').addEventListener('click', () => { $$('#anLinks label input').forEach((i) => { i.checked = true; }); anUpdatePicked(); });
$('#anLinkNone').addEventListener('click', () => { $$('#anLinks input').forEach((i) => { i.checked = false; }); anRenderLinks(); });

// columns from numFrom on hold numbers: right-aligned
function anTable(heads, rows, numFrom) {
  const num = (i) => (i >= numFrom ? { className: 'num' } : {});
  return el('table', { className: 'an' },
    el('thead', {}, el('tr', {}, ...heads.map((h, i) => el('th', { ...num(i), textContent: h })))),
    el('tbody', {}, ...rows.map((cells) => el('tr', {}, ...cells.map((c, i) => el('td', num(i), ...[].concat(c)))))));
}

async function anBuild() {
  const items = anPicked();
  const out = $('#anReport');
  const camp = anSource === 'campaigns';
  if (!items.length) { anLast = null; return out.replaceChildren(el('div', { className: 'errors-box', textContent: `Нечего показать: выберите ${anNoun()} или проекты` })); }
  const days = Number($('#anDays').value);
  out.replaceChildren(el('div', { className: 'muted-box', textContent: `Собираю переходы из Shlink (${items.length})…` }));
  $('#anShow').disabled = true;
  const r = await fetch(`/api/analytics?days=${days}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: anSource, slugs: items.map((i) => i.slug) }),
  });
  $('#anShow').disabled = false;
  const s = await r.json().catch(() => ({ errors: [`Ошибка ${r.status}`] }));
  if (!r.ok) { anLast = null; return out.replaceChildren(el('div', { className: 'errors-box', textContent: (s.errors || []).join('\n') })); }
  anLast = s;

  const total = s.totals.landing;
  const rows = items.map((i) => {
    const v = s.bySlug[i.slug];
    return camp ? { ...i, count: v?.landing || 0, bonus: v?.bonus || 0 } : { ...i, count: v || 0 };
  }).sort((a, b) => b.count - a.count || (b.bonus || 0) - (a.bonus || 0));
  const byProject = {};
  for (const i of rows) {
    const name = i.project ? projectName(i.project) : 'Без проекта';
    byProject[name] = (byProject[name] || 0) + i.count;
  }
  const projectRows = Object.entries(byProject).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  const countries = s.countries.map((c) => ({ ...c, name: c.code ? regionName.of(c.code) : c.name }));
  const day = (d) => new Date(d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const top = countries[0];
  const topKpi = kpi('Главная страна', top ? top.name : '—', top ? `${fmt(top.count)} · ${pct(total ? top.count / total : null)}` : 'пока никого');
  const shortCell = (i) => [i.title, el('small', { textContent: String(i.short).replace(/^https?:\/\//, '') })];

  const kpis = camp
    ? [kpi('Переходы на лендинг', fmt(total), 'люди, боты отсеяны'),
      kpi('Забрали бонус', fmt(s.totals.bonus), 'перешли на проект'),
      kpi('Конверсия', pct(s.totals.conversion), 'забрали / открыли лендинг'),
      topKpi]
    : [kpi('Переходы', fmt(total), 'люди, боты отсеяны'),
      kpi('Ссылок с переходами', `${fmt(rows.filter((i) => i.count).length)} из ${fmt(rows.length)}`, 'за период'),
      topKpi,
      kpi('Боты', fmt(s.totals.bots), 'отсеяны, в цифры не входят')];
  const chart = camp
    ? lineChart(s.daily, [['landing', 'var(--s1)', 'Переходы на лендинг'], ['bonus', 'var(--s2)', 'Забрали бонус']], out)
    : lineChart(s.daily, [['landing', 'var(--s1)', 'Переходы']], out);
  const table = camp
    ? anTable(['Кампания', 'Проект', 'Переходы', 'Забрали', 'Конверсия'], rows.map((i) => [
      shortCell(i), i.project ? projectName(i.project) : '—', fmt(i.count), fmt(i.bonus), pct(i.count ? i.bonus / i.count : null)]), 2)
    : anTable(['Ссылка', 'Проект', 'Промокод', 'Переходы', 'Доля'], rows.map((i) => [
      shortCell(i), i.project ? projectName(i.project) : '—', i.code || '—', fmt(i.count), pct(total ? i.count / total : null)]), 3);

  out.replaceChildren(
    el('div', { className: 'an-head' },
      el('div', {}, el('h2', { textContent: camp ? 'Отчёт по кампаниям' : 'Отчёт по ссылкам' }),
        el('div', { className: 'hint', style: 'text-align:left', textContent: `gotzy.link · ${anFilterText()}` })),
      el('div', { className: 'hint' },
        el('div', { textContent: `${day(s.from)} — ${day(s.daily[s.daily.length - 1].date)}` }),
        el('div', { textContent: `Сформирован ${new Date().toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}` }))),
    el('div', { className: 'kpis' }, ...kpis),
    el('section', { className: 'card' }, el('h3', { textContent: 'По дням' }),
      camp ? el('div', { className: 'legend' },
        el('span', {}, el('i', { style: 'background:var(--s1)' }), 'Переходы на лендинг'),
        el('span', {}, el('i', { style: 'background:var(--s2)' }), 'Забрали бонус')) : null,
      chart),
    el('div', { className: 'cols' },
      barCard(camp ? 'Проекты (переходы)' : 'Проекты', projectRows, total),
      barCard('Страны', countries, total),
      barCard('Устройства (ОС)', s.os, total)),
    camp ? el('div', { className: 'cols', style: 'margin-top:16px' }, barCard('Призы: что забирают', s.bonuses, s.totals.bonus)) : '',
    el('section', { className: 'card', style: 'margin-top:16px' },
      el('h3', { textContent: `${camp ? 'Кампании' : 'Ссылки'} (${rows.length})` }), table),
  );
}
$('#anShow').addEventListener('click', anBuild);
$('#anDays').addEventListener('change', () => { if (anLast) anBuild(); });

// the browser's own "Save as PDF"; the file name comes from the page title
$('#anPdf').addEventListener('click', async () => {
  if (!anLast) await anBuild();
  if (!anLast) return;
  const title = document.title;
  document.title = `${anSource === 'campaigns' ? 'Кампании' : 'Ссылки'} gotzy.link ${new Date().toISOString().slice(0, 10)}`;
  window.print();
  document.title = title;
});

// ---------- segments ----------

let datasetsList = [];
let segmentsList = [];
let editingSegment = null; // id of the segment in the editor
const OP_LABELS = {
  eq: 'равно', neq: 'не равно', in: 'одно из', nin: 'ни одно из', contains: 'содержит', empty: 'пусто', notempty: 'не пусто',
  gt: 'больше', gte: 'не меньше', lt: 'меньше', lte: 'не больше', between: 'между',
  before: 'раньше даты', after: 'начиная с даты', lastdays: 'за последние N дней', olderdays: 'больше N дней назад',
};
const OPS_BY_TYPE = {
  text: ['eq', 'neq', 'in', 'nin', 'contains', 'empty', 'notempty'],
  number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'notempty'],
  date: ['lastdays', 'olderdays', 'before', 'after', 'empty', 'notempty'],
};
const TYPE_MARK = { text: 'Aa', number: '123', date: 'дата' };
const dsById = (id) => datasetsList.find((d) => d.id === id);
const fmtDay = (ms) => new Date(ms).toISOString().slice(0, 10);

async function loadSegments() {
  const [d, s] = await Promise.all([fetch('/api/datasets').then((r) => r.json()), fetch('/api/segments').then((r) => r.json())]);
  datasetsList = Array.isArray(d) ? d : [];
  segmentsList = Array.isArray(s) ? s : [];
  renderDatasets();
  renderSegments();
  // the mailing wave takes one or more segments instead of a file
  for (const id of [...waveSegIds]) if (!segmentsList.some((x) => x.id === id)) waveSegIds.delete(id);
  renderWaveSegments();
}

const waveSegIds = new Set();
function renderWaveSegments() {
  const q = $('#waveSegSearch').value.trim().toLowerCase();
  // chosen ones stay visible whatever the search says
  const shown = segmentsList.filter((s) => waveSegIds.has(s.id) || !q || s.name.toLowerCase().includes(q));
  $('#waveSegments').replaceChildren(...shown.map((s) => {
    const tick = el('input', { type: 'checkbox', checked: waveSegIds.has(s.id) });
    tick.addEventListener('change', () => {
      if (tick.checked) waveSegIds.add(s.id); else waveSegIds.delete(s.id);
      waveSegSummary();
    });
    return el('label', {}, tick, s.name, el('span', { className: 'n', textContent: s.count == null ? '?' : fmt(s.count) }));
  }));
  if (!shown.length) $('#waveSegments').append(el('div', { className: 'hint none', textContent: segmentsList.length ? 'Ничего не найдено' : 'Сегментов нет — загрузите базу в разделе «Сегменты»' }));
  waveSegSummary();
}
function waveSegSummary() {
  const chosen = segmentsList.filter((s) => waveSegIds.has(s.id));
  const sum = chosen.reduce((a, s) => a + (s.count || 0), 0);
  $('#waveSegSummary').textContent = chosen.length
    ? `Выбрано: ${chosen.length} · до ${fmt(sum)} игроков (пересечения и исключения уберутся при проверке)`
    : 'Сегменты не выбраны — будет использован файл с компьютера';
}
$('#waveSegSearch').addEventListener('input', renderWaveSegments);

function datasetOptions(select, selected) {
  select.replaceChildren(...datasetsList.map((d) => el('option', { value: d.id, textContent: `${d.name} · ${fmt(d.rows)}` })));
  if (selected && dsById(selected)) select.value = selected;
}

function renderDatasets() {
  $('#datasetRows').replaceChildren(...datasetsList.map((d) => {
    const del = el('button', { type: 'button', className: 'btn ghost sm', textContent: 'Удалить' });
    del.addEventListener('click', async () => {
      const own = segmentsList.filter((s) => s.datasetId === d.id).length;
      if (!confirm(`Удалить базу «${d.name}» с сервера${own ? ` вместе с её сегментами (${own})` : ''}?`)) return;
      const r = await fetch(`/api/datasets/${d.id}`, { method: 'DELETE' });
      if (!r.ok) alert(((await r.json().catch(() => ({}))).errors || [`Ошибка ${r.status}`]).join('; '));
      loadSegments();
    });
    const when = new Date(d.uploadedAt).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
    return el('li', {}, el('b', { textContent: d.name }),
      el('span', { className: 'meta', textContent: `${fmt(d.rows)} игроков · ${d.columns.length} колонок · ${when}` }), del);
  }));
  if (!datasetsList.length) $('#datasetRows').append(el('li', { className: 'hint', textContent: 'Баз пока нет — загрузите выгрузку' }));
  datasetOptions($('#splitDataset'), $('#splitDataset').value);
  splitColumns();
  if (!$('#segEditor').hidden) datasetOptions($('#segDataset'), $('#segDataset').value);
}

function splitColumns() {
  const d = dsById($('#splitDataset').value);
  $('#splitColumn').replaceChildren(...(d?.columns || []).filter((c) => c.values)
    .map((c) => el('option', { value: c.name, textContent: `${c.name} (${c.values.length})` })));
}
$('#splitDataset').addEventListener('change', splitColumns);

$('#splitRun').addEventListener('click', async () => {
  const body = { datasetId: $('#splitDataset').value, column: $('#splitColumn').value, prefix: $('#splitPrefix').value };
  if (!body.datasetId || !body.column) return;
  if (!confirm(`Создать по сегменту на каждое значение колонки «${body.column}»?`)) return;
  const r = await fetch('/api/segments/split', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const out = await r.json().catch(() => ({}));
  $('#splitStatus').textContent = r.ok ? ` Создано сегментов: ${out.created.length}` : ` ${(out.errors || []).join('; ')}`;
  loadSegments();
});

$('#dsUpload').addEventListener('click', () => {
  const f = $('#dsFile').files[0];
  if (!f) { $('#dsStatus').textContent = 'Выберите файл'; return; }
  const status = $('#dsStatus');
  const xhr = new XMLHttpRequest(); // XHR for upload progress: the file is ~100 MB
  xhr.open('POST', `/api/datasets?name=${encodeURIComponent($('#dsName').value || f.name)}`);
  xhr.setRequestHeader('Content-Type', 'text/csv');
  xhr.upload.onprogress = (e) => { if (e.lengthComputable) status.textContent = `Загрузка ${Math.round((e.loaded / e.total) * 100)}%…`; };
  xhr.upload.onload = () => { status.textContent = 'Файл загружен, разбираю на сервере (до минуты)…'; };
  xhr.onload = () => {
    const out = (() => { try { return JSON.parse(xhr.responseText); } catch { return {}; } })();
    status.textContent = xhr.status === 200
      ? `Готово: ${fmt(out.rows)} игроков, ${out.columns.length} колонок; создано сегментов «проект · страна»: ${out.autoSegments}`
      : `Ошибка: ${(out.errors || [xhr.status]).join('; ')}`;
    $('#dsFile').value = '';
    loadSegments();
  };
  xhr.onerror = () => { status.textContent = 'Сеть оборвалась, попробуйте ещё раз'; };
  xhr.send(f);
});

const ruleText = (r) => `${r.column} ${OP_LABELS[r.op] || r.op}${['empty', 'notempty'].includes(r.op) ? '' : ` ${Array.isArray(r.value) ? r.value.join(r.op === 'between' ? '…' : ', ') : r.value}`}`;

let segPage = 0;
function renderSegments() {
  const q = $('#segSearch').value.trim().toLowerCase();
  const found = segmentsList.filter((s) => !q || s.name.toLowerCase().includes(q));
  const size = Number($('#segPageSize').value);
  const pages = Math.max(1, Math.ceil(found.length / size));
  segPage = Math.min(segPage, pages - 1);
  const shown = found.slice(segPage * size, (segPage + 1) * size);
  $('#segRange').textContent = found.length ? `${fmt(segPage * size + 1)}–${fmt(segPage * size + shown.length)} из ${fmt(found.length)}` : '';
  $('#segPage').textContent = `${segPage + 1} / ${pages}`;
  $('#segPrev').disabled = segPage === 0;
  $('#segNext').disabled = segPage >= pages - 1;
  $('#segScroll').scrollTop = 0;
  $('#segmentRows').replaceChildren(...shown.map((s) => {
    const edit = el('button', { type: 'button', className: 'btn sm', textContent: 'Изменить' });
    edit.addEventListener('click', () => openSegment(s));
    const del = el('button', { type: 'button', className: 'btn ghost sm', textContent: 'Удалить' });
    del.addEventListener('click', async () => {
      if (!confirm(`Удалить сегмент «${s.name}»?`)) return;
      await fetch(`/api/segments/${s.id}`, { method: 'DELETE' });
      loadSegments();
    });
    return el('tr', {}, el('td', {}, s.name, s.auto ? el('span', { className: 'pill', style: 'margin-left:6px', textContent: 'авто' }) : null),
      el('td', { textContent: dsById(s.datasetId)?.name || 'база удалена' }),
      el('td', { textContent: s.count == null ? '—' : fmt(s.count) }),
      el('td', { className: 'hint', textContent: s.rules.length ? s.rules.map(ruleText).join(' · ') : 'все игроки базы' }),
      el('td', {}, edit, ' ', del));
  }));
  if (!shown.length) $('#segmentRows').append(el('tr', {}, el('td', { colSpan: 5, className: 'hint', textContent: q ? 'Ничего не найдено' : 'Сегментов пока нет' })));
}
$('#segSearch').addEventListener('input', () => { segPage = 0; renderSegments(); });
$('#segPageSize').addEventListener('change', () => { segPage = 0; renderSegments(); });
$('#segPrev').addEventListener('click', () => { segPage -= 1; renderSegments(); });
$('#segNext').addEventListener('click', () => { segPage += 1; renderSegments(); });

// One condition row: column, operator for its type, value control for operator + column values.
function ruleRow(rule = {}) {
  const d = dsById($('#segDataset').value);
  const cols = d?.columns || [];
  const colSel = el('select', {}, ...cols.map((c) => el('option', { value: c.name, textContent: `${c.name} · ${TYPE_MARK[c.type]}` })));
  if (rule.column) colSel.value = rule.column;
  const opSel = el('select');
  const valBox = el('div');
  const hint = el('div', { className: 'hint' });
  const remove = el('button', { type: 'button', className: 'btn ghost sm', textContent: '✕', title: 'Убрать условие' });
  const row = el('div', { className: 'rule' }, colSel, opSel, valBox, remove, hint);
  const col = () => cols.find((c) => c.name === colSel.value);

  const fillOps = (keep) => {
    const ops = OPS_BY_TYPE[col()?.type || 'text'];
    opSel.replaceChildren(...ops.map((o) => el('option', { value: o, textContent: OP_LABELS[o] })));
    opSel.value = ops.includes(keep) ? keep : ops[0];
  };
  const fillValue = (value) => {
    const c = col();
    const op = opSel.value;
    let ctl = null;
    if (['empty', 'notempty'].includes(op)) ctl = null;
    else if (c?.values && ['eq', 'neq'].includes(op)) {
      ctl = el('select', {}, ...c.values.map(([v, n]) => el('option', { value: v, textContent: `${v} (${fmt(n)})` })));
      if (value != null) ctl.value = value;
    } else if (c?.values && ['in', 'nin'].includes(op)) {
      const chosen = new Set(Array.isArray(value) ? value : []);
      ctl = el('select', { multiple: true }, ...c.values.map(([v, n]) => el('option', { value: v, textContent: `${v} (${fmt(n)})`, selected: chosen.has(v) })));
    } else if (op === 'between') {
      const [a, b] = Array.isArray(value) ? value : ['', ''];
      ctl = el('span', { className: 'pair' }, el('input', { type: 'number', step: 'any', value: a, placeholder: 'от' }), el('input', { type: 'number', step: 'any', value: b, placeholder: 'до' }));
    } else if (['lastdays', 'olderdays'].includes(op)) ctl = el('input', { type: 'number', min: '0', step: '1', value: value ?? '30', placeholder: 'дней' });
    else if (['before', 'after'].includes(op)) ctl = el('input', { type: 'date', value: value ?? '' });
    else ctl = el('input', { type: c?.type === 'number' ? 'number' : 'text', step: 'any', value: Array.isArray(value) ? value.join(', ') : value ?? '', placeholder: ['in', 'nin'].includes(op) ? 'через запятую' : '' });
    valBox.replaceChildren(...(ctl ? [ctl] : []));
    hint.textContent = c ? `заполнено ${fmt(c.filled)} · разных значений ${fmt(c.distinct)}${c.min != null ? ` · от ${c.type === 'date' ? fmtDay(c.min) : fmt(c.min)} до ${c.type === 'date' ? fmtDay(c.max) : fmt(c.max)}` : ''}` : '';
  };
  row.read = () => {
    const op = opSel.value;
    const ctl = valBox.firstElementChild;
    let value = null;
    if (ctl?.tagName === 'SELECT' && ctl.multiple) value = [...ctl.selectedOptions].map((o) => o.value);
    else if (ctl?.classList.contains('pair')) value = [...ctl.querySelectorAll('input')].map((i) => i.value);
    else if (ctl) value = ctl.value;
    return { column: colSel.value, op, value };
  };
  colSel.addEventListener('change', () => { fillOps(); fillValue(); previewSegment(); });
  opSel.addEventListener('change', () => { fillValue(); previewSegment(); });
  valBox.addEventListener('input', previewSegment);
  valBox.addEventListener('change', previewSegment);
  remove.addEventListener('click', () => { row.remove(); previewSegment(); });
  fillOps(rule.op);
  fillValue(rule.value);
  return row;
}

function openSegment(s) {
  editingSegment = s?.id || null;
  $('#segEditor').hidden = false;
  $('#segEditorTitle').textContent = s ? `Сегмент «${s.name}»` : 'Новый сегмент';
  $('#segName').value = s?.name || '';
  datasetOptions($('#segDataset'), s?.datasetId || datasetsList[0]?.id);
  $('#segRules').replaceChildren(...(s?.rules || []).map(ruleRow));
  $('#segStatus').textContent = '';
  $('#segEditor').scrollIntoView({ behavior: 'smooth', block: 'start' });
  previewSegment();
}

let previewTimerSeg;
function previewSegment() {
  clearTimeout(previewTimerSeg);
  previewTimerSeg = setTimeout(async () => {
    const box = $('#segResult');
    if (!$('#segDataset').value) { box.replaceChildren(el('span', { className: 'hint', textContent: 'Сначала загрузите базу ниже' })); return; }
    const rules = $$('#segRules .rule').map((r) => r.read());
    const res = await fetch('/api/segments/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ datasetId: $('#segDataset').value, rules }) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { box.replaceChildren(el('span', { className: 'warn', textContent: (out.errors || []).join('; ') })); return; }
    const list = (title, pairs) => el('div', {}, el('b', { textContent: title }), el('ul', {}, ...pairs.slice(0, 12).map(([k, n]) => el('li', { textContent: `${k}: ${fmt(n)}` }))));
    box.replaceChildren(el('div', {}, el('div', { className: 'big', textContent: fmt(out.count) }), el('span', { className: 'hint', textContent: 'игроков подходит' })),
      list('По проектам', out.byProject), list('По странам (код номера)', out.byCountry));
  }, 250);
}

$('#segNew').addEventListener('click', () => {
  if (!datasetsList.length) { alert('Сначала загрузите базу игроков в блоке «Базы игроков» ниже'); return; }
  openSegment(null);
});
$('#segAddRule').addEventListener('click', () => { $('#segRules').append(ruleRow()); previewSegment(); });
$('#segDataset').addEventListener('change', () => { $('#segRules').replaceChildren(); previewSegment(); });
$('#segCancel').addEventListener('click', () => { $('#segEditor').hidden = true; });
$('#segSave').addEventListener('click', async () => {
  const id = editingSegment || crypto.randomUUID();
  const body = { name: $('#segName').value, datasetId: $('#segDataset').value, rules: $$('#segRules .rule').map((r) => r.read()) };
  const r = await fetch(`/api/segments/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) { $('#segStatus').textContent = (out.errors || [`Ошибка ${r.status}`]).join('; '); $('#segStatus').className = 'warn'; return; }
  $('#segEditor').hidden = true;
  loadSegments();
});

// ---------- mailings ----------

// The player CSV is parsed here in the browser; only project, phone and the exclusion flags go to the server.
let baseRows = [];
let wavePicks = []; // lead campaign slugs in priority order
const LANG_ORDER = ['ru', 'en', 'pt', 'de'];

// Minimal RFC 4180 reader for ";" CSV with quotes; calls onRow(fields) per record.
function parseCsv(text, onRow, sep = ';') {
  let field = '';
  let row = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      onRow(row); row = [];
    } else field += ch;
  }
  if (field || row.length) { row.push(field); onRow(row); }
}

$('#baseFile').addEventListener('change', async () => {
  const f = $('#baseFile').files[0];
  if (!f) return;
  const status = $('#baseStatus');
  status.textContent = 'Читаю файл…';
  const text = (await f.text()).replace(/^﻿/, '');
  const sep = (text.slice(0, text.indexOf('\n')).match(/;/g) || []).length >= (text.slice(0, text.indexOf('\n')).match(/,/g) || []).length ? ';' : ',';
  let idx = null;
  const rows = [];
  parseCsv(text, (r) => {
    if (!idx) {
      const at = (name) => r.findIndex((h) => h.trim().toLowerCase() === name);
      idx = { project: at('проект'), phone: at('телефон'), disabled: at('отключен'), attrs: at('аттрибуты') };
      return;
    }
    if (r.length > 1) rows.push([r[idx.project] || '', r[idx.phone] || '', idx.disabled >= 0 ? r[idx.disabled] : '', idx.attrs >= 0 ? r[idx.attrs] : '']);
  }, sep);
  if (!idx || idx.project < 0 || idx.phone < 0) {
    baseRows = [];
    status.textContent = 'Не нашёл колонки «Проект» и «Телефон» в первой строке файла';
    status.style.color = 'var(--err)';
    return;
  }
  baseRows = rows;
  status.style.color = 'var(--ok)';
  status.textContent = `Загружено ${fmt(rows.length)} строк из «${f.name}». Файл остался в браузере, на сервер уйдут только проект, телефон и признаки исключения.`;
});

const leadsList = () => campaigns.filter((c) => (c.group || c.slug) === c.slug);

function renderWave() {
  const box = $('#waveCampaigns');
  box.replaceChildren(...leadsList().map((c) => {
    const langs = campaigns.filter((x) => (x.group || x.slug) === c.slug && x.active).map((x) => (x.lang || 'ru').toUpperCase()).join(' ');
    const tick = el('input', { type: 'checkbox', checked: wavePicks.includes(c.slug) });
    tick.addEventListener('change', () => {
      wavePicks = tick.checked ? [...wavePicks, c.slug] : wavePicks.filter((s) => s !== c.slug);
      renderWave();
    });
    const project = projects.find((p) => p.id === c.project)?.name;
    return el('label', { className: 'pick' }, tick, el('span', { className: 'pick-t', textContent: c.title }),
      el('span', { className: 'hint', textContent: `${c.slug} · ${project || 'без проекта'} · ${langs || 'нет активных версий'}` }));
  }));
  $('#wavePriority').textContent = wavePicks.length
    ? `Приоритет при дублях номеров (порядок выбора): ${wavePicks.map((s) => campaigns.find((c) => c.slug === s)?.title || s).join(' → ')}`
    : 'Отметьте кампании волны. Номер, который есть в нескольких проектах, получит SMS от кампании, отмеченной раньше.';
}

// mirror of smsParts in lib.js, for the live counter under each text
const GSM7 = /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà€[\]{}~^\\|]*$/;
function smsInfo(text) {
  const gsm = GSM7.test(text);
  const n = [...text].length;
  const [one, part] = gsm ? [160, 153] : [70, 67];
  return `${n} симв. · ${gsm ? 'латиница' : 'кириллица/юникод'} · ${n <= one ? 1 : Math.ceil(n / part)} SMS`;
}
const SAMPLE_LINK = 'https://gotzy.link/xxxxxxxx-xx';
// the counter takes the longest project name, so no project goes over the limit
const sampleBrand = () => projects.reduce((a, p) => (p.name.length > a.length ? p.name : a), '');
for (const lang of LANG_ORDER) {
  const ta = $(`[name="sms_${lang}"]`);
  const info = $(`[data-sms="${lang}"]`);
  const upd = () => { info.textContent = ta.value ? smsInfo(ta.value.replaceAll('{link}', SAMPLE_LINK).replaceAll('{brand}', sampleBrand())) : ''; };
  ta.addEventListener('input', upd);
}

function waveBody(dryRun) {
  const when = $('#waveTime').value ? new Date($('#waveTime').value) : null;
  const segmentIds = [...waveSegIds];
  return {
    rows: segmentIds.length ? [] : baseRows, segmentIds, campaigns: wavePicks, wave: $('#waveName').value, dryRun,
    scheduledAt: when ? when.toISOString() : null,
    texts: Object.fromEntries(LANG_ORDER.map((l) => [l, $(`[name="sms_${l}"]`).value])),
    senders: Object.fromEntries(LANG_ORDER.map((l) => [l, $(`[name="sender_${l}"]`).value])),
  };
}

function renderReport(out) {
  const r = out.report || {};
  const box = $('#waveResult');
  const line = (label, n) => (n ? el('li', { textContent: `${label}: ${fmt(n)}` }) : null);
  const bases = out.bases || [];
  const total = bases.reduce((s, b) => s + b.count, 0);
  box.replaceChildren(...[
    out.errors?.length ? el('div', { className: 'errors-box', textContent: out.errors.join('\n') }) : null,
    el('p', {}, el('b', { textContent: `К отправке: ${fmt(total)} номеров в ${bases.length} ${bases.length === 1 ? 'рассылке' : 'рассылках'}` }),
      Object.keys(r.byCountry || {}).length ? ` · ${Object.entries(r.byCountry).map(([k, v]) => `${k} ${fmt(v)}`).join(', ')}` : ''),
    el('ul', { className: 'hint' },
      line('Строк в файле', r.rows), line('Без номера / неверный номер', r.noPhone), line('Отключены', r.disabled),
      line('fraud / gambling_addict / complaints', r.flagged), line('В стоп-листе', r.stoplist),
      r.otherProject ? el('li', { textContent: `Другие проекты, для них нет кампании в волне: ${Object.entries(r.otherProjects || {}).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, k]) => `${n} ${fmt(k)}`).join(', ')}` }) : null,
      line('Страна не в рассылке', r.otherCountry), line('Нет языковой версии кампании', r.noVersion), line('Дубли номера между проектами', r.duplicates)),
    bases.length ? el('table', { className: 'projects' },
      el('thead', {}, el('tr', {}, ...['База', 'Язык', 'Номеров', 'SMS', 'Текст'].map((h) => el('th', { textContent: h })))),
      el('tbody', {}, ...bases.map((b) => el('tr', {},
        el('td', { textContent: b.slug }), el('td', { textContent: b.lang.toUpperCase() }), el('td', { textContent: fmt(b.count) }),
        el('td', { textContent: `${b.sms.parts} × ${b.sms.encoding}` }),
        el('td', { className: b.problems.length ? 'warn' : '', textContent: b.problems.length ? b.problems.join('; ') : b.text }))))) : null,
  ].filter(Boolean));
}

async function postWave(dryRun) {
  const res = await fetch('/api/mailings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(waveBody(dryRun)) });
  return { ok: res.ok, out: await res.json().catch(() => ({ errors: [`Ошибка ${res.status}`] })) };
}

$('#waveCheck').addEventListener('click', async () => {
  $('#waveResult').replaceChildren(el('p', { className: 'hint', textContent: 'Проверяю…' }));
  const { out } = await postWave(true);
  renderReport(out);
});

$('#waveSend').addEventListener('click', async () => {
  const check = await postWave(true);
  renderReport(check.out);
  if (!check.ok) return;
  const total = check.out.bases.reduce((s, b) => s + b.count, 0);
  const when = new Date($('#waveTime').value).toLocaleString('ru-RU');
  if (!confirm(`Создать в VivaSend ${check.out.bases.length} запланированных рассылок на ${fmt(total)} номеров с отправкой ${when}?\n\nЭто реальная отправка SMS. Отменить можно до времени отправки.`)) return;
  const btn = $('#waveSend');
  btn.disabled = true;
  btn.textContent = 'Создаю…';
  const { out } = await postWave(false);
  btn.disabled = false;
  btn.textContent = 'Создать в VivaSend';
  if (out.errors) renderReport(out);
  else $('#waveResult').replaceChildren(el('p', { className: 'ok-box', textContent: `Создано рассылок: ${out.mailings.filter((m) => m.status !== 'error').length} из ${out.mailings.length}. Список ниже.` }));
  loadMailings();
});

async function loadMailings(refresh = false) {
  const res = await fetch(refresh ? '/api/mailings/refresh' : '/api/mailings', { method: refresh ? 'POST' : 'GET' });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) { $('#mailingsNote').textContent = (out.errors || [`Ошибка ${res.status}`]).join('; '); return; }
  $('#mailingsNote').textContent = out.vivasend ? '' : 'На сервере не задан VIVASEND_API_KEY: проверка работает, создание рассылок — нет.';
  const rows = out.mailings || [];
  const counters = (c) => (c ? Object.entries(c).map(([k, v]) => `${k}: ${v}`).join(', ') : '—');
  $('#mailingRows').replaceChildren(...rows.map((m) => {
    const cancel = el('button', { type: 'button', className: 'btn ghost sm', textContent: 'Отменить',
      hidden: !m.vivasendId || ['delivered', 'failed', 'cancelled', 'sent', 'partially_sent', 'error'].includes(m.status) });
    cancel.addEventListener('click', async () => {
      if (!confirm(`Отменить рассылку ${m.slug} (${fmt(m.count)} номеров)?`)) return;
      const r = await fetch(`/api/mailings/${m.id}/cancel`, { method: 'POST' });
      if (!r.ok) alert(((await r.json().catch(() => ({}))).errors || [`Ошибка ${r.status}`]).join('; '));
      loadMailings();
    });
    return el('tr', {},
      el('td', { textContent: m.wave }), el('td', { textContent: m.slug }), el('td', { textContent: (m.lang || '').toUpperCase() }),
      el('td', { textContent: fmt(m.count) }), el('td', { textContent: new Date(m.scheduledAt).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) }),
      el('td', {}, el('span', { className: `pill${['delivered', 'sent'].includes(m.status) ? ' on' : ''}`, textContent: m.status }), m.error ? el('div', { className: 'hint warn', textContent: m.error }) : null),
      el('td', { className: 'hint', textContent: counters(m.counters) }),
      el('td', {}, cancel));
  }));
  if (!rows.length) $('#mailingRows').append(el('tr', {}, el('td', { colSpan: 8, className: 'hint', textContent: 'Волн пока не было' })));
  const s = await fetch('/api/stoplist').then((r) => r.json()).catch(() => null);
  if (s) $('#stopCount').textContent = `В стоп-листе: ${fmt(s.count)} номеров`;
}
$('#mailingsRefresh').addEventListener('click', () => loadMailings(true));

$('#stopSave').addEventListener('click', async () => {
  const mode = $('#stopReplace').checked ? 'replace' : 'add';
  const r = await fetch('/api/stoplist', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: $('#stopText').value, mode }) });
  const out = await r.json().catch(() => ({}));
  $('#stopCount').textContent = r.ok ? `В стоп-листе: ${fmt(out.count)} номеров (добавлено ${fmt(out.added)})` : `Ошибка ${r.status}`;
  if (r.ok) $('#stopText').value = '';
});
$('#addProject').addEventListener('click', () => {
  const rows = projectRow();
  $('#projectRows').prepend(...rows);
  $('input', rows[0]).focus();
});

load();
// chests are set up in Графика now: the admin opens on plain links
showTab('links');
loadLinks();
