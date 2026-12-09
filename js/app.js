// Alça: roteiro do dia, mapa, tickets e gastos. Tudo fica salvo neste aparelho.
import * as DB from './db.js';
import {
  todayStr, addDays, diffDays, fmtLong, fmtShort, fmtDM, esc, uid, hasCoords, safeUrl,
  fmtMoney, fmtBytes, parseNumber, parseCoords, geocode, navUrl,
} from './util.js';
import { icon, logo, TYPES, EXPENSE_CATS } from './icons.js';
import { parseCSV, parseICS, CSV_TEMPLATE } from './import.js';
import { mountMap, destroyMap, forgetMapView, showMe, tileLayer } from './map.js';

const DEFAULTS = { tripName: 'Minha viagem', baseCurrency: 'BRL', rates: {}, travelMode: '' };
const COMMON_CURRENCIES = ['BRL', 'EUR', 'USD', 'GBP', 'CZK', 'CHF', 'PLN', 'HUF', 'DKK', 'SEK', 'NOK', 'TRY', 'MAD', 'JPY', 'THB'];
const state = { items: [], expenses: [], settings: { ...DEFAULTS }, sel: null, mapScope: 'dia' };
let current = 'hoje';
let deferredInstall = null;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// =====================================================================
// Dados e seletores
// =====================================================================
async function load() {
  state.items = await DB.getAll('items');
  state.expenses = await DB.getAll('expenses');
  const m = await DB.get('meta', 'settings');
  state.settings = { ...DEFAULTS, ...(m?.value || {}) };
  state.settings.rates = state.settings.rates || {};
}

const saveSettings = () => DB.put('meta', { key: 'settings', value: state.settings });
const isLodging = (i) => i.type === 'hospedagem';
const byTime = (a, b) => (a.time || '99:99').localeCompare(b.time || '99:99') || a.title.localeCompare(b.title);
const covers = (i, d) => (isLodging(i) ? i.date <= d && d <= (i.endDate || i.date) : i.date === d);
const dayItems = (d) => state.items.filter((i) => !isLodging(i) && i.date === d).sort(byTime);
const dayLodgings = (d) => state.items.filter((i) => isLodging(i) && covers(i, d));

function range() {
  let s = null;
  let e = null;
  for (const i of state.items) {
    for (const d of [i.date, i.endDate]) {
      if (!d) continue;
      if (!s || d < s) s = d;
      if (!e || d > e) e = d;
    }
  }
  return s ? { start: s, end: e } : null;
}

function ensureSel() {
  const r = range();
  const t = todayStr();
  if (!r) {
    state.sel = t;
    return;
  }
  if (!state.sel || state.sel < r.start || state.sel > r.end) state.sel = t < r.start ? r.start : t > r.end ? r.end : t;
}

// Próxima parada pendente a partir de hoje (hospedagem não conta)
function nextOverall() {
  const t = todayStr();
  return (
    state.items
      .filter((i) => !isLodging(i) && !i.done && i.date >= t)
      .sort((a, b) => a.date.localeCompare(b.date) || byTime(a, b))[0] || null
  );
}

const timeLabel = (i) => (i.time ? i.time + (i.endTime ? ' – ' + i.endTime : '') : '');

// =====================================================================
// Pequenos utilitários de interface
// =====================================================================
let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

function openSheet(title, bodyHtml, opts = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet';
  dlg.innerHTML = `<div class="sheet-head"><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Fechar">${icon('x', 22)}</button></div><div class="sheet-body">${bodyHtml}</div>`;
  document.body.append(dlg);
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
  });
  dlg.addEventListener('close', () => {
    if (opts.onClose) opts.onClose();
    dlg.remove();
  });
  dlg.showModal();
  return dlg;
}

function confirmSheet(message, okLabel = 'Confirmar') {
  return new Promise((resolve) => {
    let answer = false;
    const dlg = openSheet(
      'Confirmar',
      `<p style="margin-bottom:16px">${esc(message)}</p><div class="sheetacts"><button class="btn danger grow" data-yes>${esc(okLabel)}</button><button class="btn ghost grow" data-close>Cancelar</button></div>`,
      { onClose: () => resolve(answer) }
    );
    $('[data-yes]', dlg).addEventListener('click', () => {
      answer = true;
      dlg.close();
    });
  });
}

function openNav(it) {
  const url = navUrl(it, state.settings.travelMode);
  if (!url) return toast('Esta parada não tem endereço nem coordenadas.');
  const w = window.open(url, '_blank');
  if (!w) location.href = url;
}

const blobUrls = new Map();
async function blobUrl(id) {
  if (blobUrls.has(id)) return blobUrls.get(id);
  const rec = await DB.get('files', id);
  if (!rec || !rec.blob) return null;
  const u = URL.createObjectURL(rec.blob);
  blobUrls.set(id, u);
  return u;
}

async function hydrateFiles(root = document) {
  for (const a of $$('a[data-fileid]', root)) {
    const u = await blobUrl(a.dataset.fileid);
    if (u) {
      a.href = u;
      a.classList.remove('pending');
    } else {
      a.textContent = 'Arquivo indisponível';
    }
  }
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1500);
}

const blobToDataURL = (b) =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });

// =====================================================================
// Ações comuns
// =====================================================================
async function toggleDone(id) {
  const it = state.items.find((i) => i.id === id);
  if (!it) return;
  it.done = !it.done;
  it.doneAt = it.done ? new Date().toISOString() : null;
  await DB.put('items', it);
  render(true);
}

function actsHtml(it) {
  const t = TYPES[it.type] || TYPES.outro;
  const files = it.files || [];
  let h = `<button type="button" class="act ${it.done ? 'on' : ''}" data-act="toggle" data-id="${it.id}" aria-pressed="${!!it.done}">${icon('check', 18)}${esc(it.done ? t.did : t.go)}</button>`;
  if (files.length === 1) h += `<a class="act pending" data-fileid="${esc(files[0].id)}" target="_blank" rel="noopener" href="#">${icon('doc', 18)}Ticket</a>`;
  else if (files.length > 1) h += `<button type="button" class="act" data-act="files" data-id="${it.id}">${icon('doc', 18)}Tickets (${files.length})</button>`;
  const u = safeUrl(it.url);
  if (u) h += `<a class="act" href="${esc(u)}" target="_blank" rel="noopener">${icon('link', 18)}Link</a>`;
  h += `<button type="button" class="act" data-act="edit" data-id="${it.id}">${icon('edit', 18)}Editar</button>`;
  return h;
}

// =====================================================================
// Tela: Hoje
// =====================================================================
function emptyHome() {
  return `<div class="empty">
    ${logo(76)}
    <h1>Seu roteiro está vazio</h1>
    <p>Adicione a primeira parada, importe sua planilha ou seu calendário, ou veja um exemplo pronto.</p>
    <div class="stack">
      <button class="btn" data-act="add">${icon('plus', 20)}Adicionar parada</button>
      <a class="btn ghost" href="#ajustes">Importar planilha ou calendário</a>
      <button class="btn ghost" data-act="demo">Ver um exemplo</button>
    </div></div>`;
}

function stopHtml(it, idx, arr, nextId) {
  const nxt = arr[idx + 1];
  const isNext = it.id === nextId;
  const cls = ['stop', it.done ? 'done' : '', isNext ? 'next' : '', idx === 0 ? 'first' : '', idx === arr.length - 1 ? 'last' : '', it.done ? 'top-done' : '', nxt && nxt.done ? 'bot-done' : '']
    .filter(Boolean)
    .join(' ');
  const url = navUrl(it, state.settings.travelMode);
  const glyph = TYPES[it.type]?.glyph || 'pin';
  const tl = timeLabel(it);
  const inner = `
    ${isNext ? '<span class="flag">Próxima parada</span>' : ''}
    <span class="time ${tl ? '' : 'none'}">${tl ? esc(tl) : 'Sem horário'}</span>
    <span class="title">${esc(it.title)}</span>
    ${it.address ? `<span class="addr">${esc(it.address)}</span>` : ''}
    ${url ? `<span class="go">${icon('nav', 18)}${isNext ? 'Ir agora no Google Maps' : 'Abrir rota'}</span>` : ''}`;
  return `<li class="${cls}">
    <span class="node">${icon(glyph, isNext ? 24 : 20)}</span>
    <div class="body">
      ${url ? `<a class="main" href="${esc(url)}" target="_blank" rel="noopener">${inner}</a>` : `<div class="main">${inner}</div>`}
      ${it.notes ? `<p class="notes">${esc(it.notes)}</p>` : ''}
      <div class="acts">${actsHtml(it)}</div>
    </div>
  </li>`;
}

function lodgeHtml(it, date) {
  const label = date === it.date ? 'Check-in' : it.endDate && date === it.endDate ? 'Check-out' : 'Sua hospedagem';
  const url = navUrl(it, state.settings.travelMode);
  const inner = `<span class="lg">${icon('bed', 22)}</span><span class="lt"><b>${esc(it.title)}</b><span>${esc(label)}${it.address ? ': ' + esc(it.address) : ''}</span></span>${url ? `<span class="lgo">${icon('nav', 22)}</span>` : ''}`;
  return `<div class="lodge-wrap">
    ${url ? `<a class="lodge ${it.done ? 'done' : ''}" href="${esc(url)}" target="_blank" rel="noopener" aria-label="Abrir rota até ${esc(it.title)}">${inner}</a>` : `<div class="lodge ${it.done ? 'done' : ''}">${inner}</div>`}
    <div class="acts">${actsHtml(it)}</div>
  </div>`;
}

function renderHoje() {
  const v = $('#view');
  const r = range();
  if (!r) {
    v.innerHTML = emptyHome();
    return;
  }
  ensureSel();
  const t = todayStr();
  const date = state.sel;
  const items = dayItems(date);
  const lodges = dayLodgings(date);
  const done = items.filter((i) => i.done).length;
  const nextId = date === t ? (items.find((i) => !i.done) || {}).id : null;
  const n = diffDays(r.start, date) + 1;
  const total = diffDays(r.start, r.end) + 1;
  let notice = '';
  if (t < r.start) {
    const d = diffDays(t, r.start);
    notice = `A viagem começa em ${d} ${d === 1 ? 'dia' : 'dias'}.`;
  } else if (t > r.end) notice = 'A viagem terminou. Você está vendo os registros dos dias.';
  else if (date !== t) notice = `Você está vendo ${date < t ? 'um dia que já passou' : 'um dia que ainda vai chegar'}. <button class="btn sm ghost" data-act="today">Voltar para hoje</button>`;

  let mini = '';
  if (items.length && items.length <= 12) {
    mini = '<div class="miniline" aria-hidden="true">' + items.map((i, k) => `${k ? `<span class="seg ${i.done ? 'done' : ''}"></span>` : ''}<span class="dot ${i.done ? 'done' : ''}"></span>`).join('') + '</div>';
  } else if (items.length) {
    mini = `<div class="progress" aria-hidden="true"><i style="width:${Math.round((done / items.length) * 100)}%"></i></div>`;
  }
  const ptext = items.length ? `${done} de ${items.length} ${items.length === 1 ? 'parada feita' : 'paradas feitas'}` : 'Nenhuma parada neste dia';

  v.innerHTML = `
    <header class="dayhead">
      <div class="daytop">
        <div class="grow">
          <div class="daynum">Dia ${n}<small>de ${total}</small></div>
          <div class="daydate">${esc(fmtLong(date))}${date === t ? '<span class="chipnow">hoje</span>' : ''}</div>
        </div>
        <button class="icon-btn" data-act="prevday" aria-label="Dia anterior" ${date <= r.start ? 'disabled' : ''}>${icon('left', 26)}</button>
        <button class="icon-btn" data-act="nextday" aria-label="Próximo dia" ${date >= r.end ? 'disabled' : ''}>${icon('right', 26)}</button>
      </div>
      ${notice ? `<div class="notice">${notice}</div>` : ''}
      ${mini}
      <p class="ptext">${ptext}</p>
    </header>
    ${lodges.map((l) => lodgeHtml(l, date)).join('')}
    ${
      items.length
        ? `<ol class="line">${items.map((it, i, arr) => stopHtml(it, i, arr, nextId)).join('')}</ol>`
        : `<div class="empty" style="padding-top:12px"><p>Dia livre. Nada planejado para este dia.</p></div>`
    }
    <button class="fab" data-act="add" aria-label="Adicionar parada neste dia">${icon('plus', 22)}Parada</button>`;
  hydrateFiles(v);
}

// =====================================================================
// Tela: Roteiro
// =====================================================================
function renderRoteiro(keep) {
  const v = $('#view');
  const r = range();
  if (!r) {
    v.innerHTML = emptyHome();
    return;
  }
  const t = todayStr();
  const days = [];
  for (let d = r.start; d <= r.end; d = addDays(d, 1)) days.push(d);
  const rows = days
    .map((d) => {
      const its = dayItems(d);
      const done = its.filter((i) => i.done).length;
      const lodges = dayLodgings(d);
      const cls = ['dayrow', d === t ? 'today' : '', d < t ? 'past' : '', its.length && done === its.length ? 'complete' : ''].filter(Boolean).join(' ');
      const names = its.slice(0, 3).map((i) => i.title).join(', ') + (its.length > 3 ? ` e mais ${its.length - 3}` : '');
      return `<button class="${cls}" data-act="openday" data-date="${d}">
        <span><span class="n" style="display:block">Dia ${diffDays(r.start, d) + 1}</span><span class="d" style="display:block">${esc(fmtShort(d))}</span></span>
        <span>
          <span class="t" style="display:block">${its.length ? esc(names) : 'Dia livre'}</span>
          ${lodges.length ? `<span class="m" style="display:block">Dorme em ${esc(lodges.map((l) => l.title).join(' e '))}</span>` : ''}
          ${its.length ? `<span class="m" style="display:block">${done} de ${its.length} feitas</span><span class="bar" style="display:block"><i style="display:block;width:${Math.round((done / its.length) * 100)}%"></i></span>` : ''}
        </span></button>`;
    })
    .join('');
  v.innerHTML = `
    <div class="pagehead"><div><h1>Roteiro</h1><p class="sub">${esc(state.settings.tripName)}, ${days.length} ${days.length === 1 ? 'dia' : 'dias'}</p></div>
    <button class="btn sm" data-act="add">${icon('plus', 18)}Adicionar</button></div>
    <div>${rows}</div>`;
  if (!keep) {
    const el = $('.dayrow.today', v);
    if (el) requestAnimationFrame(() => el.scrollIntoView({ block: 'center' }));
  }
}

// =====================================================================
// Tela: Mapa
// =====================================================================
function renderMapa(keep) {
  const v = $('#view');
  ensureSel();
  const t = todayStr();
  const scope = state.mapScope;
  const items = scope === 'dia' ? state.items.filter((i) => covers(i, state.sel)) : state.items;
  const next = nextOverall();
  const nextId = next && items.some((i) => i.id === next.id) ? next.id : null;
  const route = scope === 'dia' ? items.filter((i) => !isLodging(i) && hasCoords(i)).sort(byTime).map((i) => [i.lat, i.lng]) : null;
  const withCoords = items.filter(hasCoords).length;
  const nextUrl = next ? navUrl(next, state.settings.travelMode) : '';
  const when = next ? (next.date === t ? timeLabel(next) || 'hoje' : fmtShort(next.date) + (next.time ? ', ' + next.time : '')) : '';

  v.innerHTML = `
    <div class="mapwrap">
      <div id="map" aria-label="Mapa das paradas"></div>
      <div class="maptop">
        <div class="seg2" role="group" aria-label="O que mostrar no mapa">
          <button data-act="mapscope" data-scope="dia" aria-pressed="${scope === 'dia'}">${state.sel ? esc(fmtDM(state.sel)) : 'Dia'}</button>
          <button data-act="mapscope" data-scope="tudo" aria-pressed="${scope === 'tudo'}">Viagem toda</button>
        </div>
        <button class="mapbtn" data-act="locate" aria-label="Mostrar minha posição">${icon('locate', 22)}</button>
      </div>
      <div class="maplegend" aria-hidden="true"><span><i style="background:var(--pin-pend)"></i>A fazer</span><span><i style="background:var(--pin-done)"></i>Visitado</span></div>
      ${withCoords === 0 ? `<div class="mapmsg"><b>Nenhum lugar com localização ${scope === 'dia' ? 'neste dia' : 'ainda'}.</b><p class="status" style="margin-bottom:0">${state.items.some((i) => !hasCoords(i) && i.address) ? 'Suas paradas têm endereço, mas ainda não foram marcadas no mapa.' : 'Abra uma parada e toque em "Localizar no mapa".'}</p>${state.items.some((i) => !hasCoords(i) && i.address) ? `<button class="btn sm" data-act="locateall" style="margin-top:12px">Localizar todas as paradas</button>` : ''}</div>` : ''}
      ${
        nextUrl
          ? `<div class="mapnext"><a href="${esc(nextUrl)}" target="_blank" rel="noopener">${icon('nav', 24)}<span class="t"><small>Próxima parada, ${esc(when)}</small><b>${esc(next.title)}</b></span><span>Ir</span></a></div>`
          : ''
      }
    </div>`;
  mountMap($('#map'), {
    items,
    nextId,
    keepView: keep,
    route,
    onPick: (it) => (it.id === (next && next.id) ? openNav(it) : openInfo(it)),
  });
}

function openInfo(it) {
  const t = TYPES[it.type] || TYPES.outro;
  const url = navUrl(it, state.settings.travelMode);
  const dlg = openSheet(
    it.title,
    `<p class="status" style="margin-top:0">${esc(t.label)}, ${esc(fmtShort(it.date))}${timeLabel(it) ? ', ' + esc(timeLabel(it)) : ''}${it.address ? '<br>' + esc(it.address) : ''}</p>
     ${url ? `<a class="btn block" href="${esc(url)}" target="_blank" rel="noopener">${icon('nav', 20)}Abrir no Google Maps</a>` : ''}
     <div class="acts" style="margin-top:12px">${actsHtml(it)}</div>`
  );
  hydrateFiles(dlg);
}

// =====================================================================
// Tela: Gastos
// =====================================================================
function toBase(e) {
  const b = state.settings.baseCurrency;
  if (e.currency === b) return e.amount;
  const r = state.settings.rates[e.currency];
  return r > 0 ? e.amount * r : null;
}

function renderGastos() {
  const v = $('#view');
  const base = state.settings.baseCurrency;
  const exps = [...state.expenses].sort((a, b) => b.date.localeCompare(a.date));
  let sum = 0;
  const missing = {};
  const perCur = {};
  const perCat = {};
  for (const e of exps) {
    perCur[e.currency] = (perCur[e.currency] || 0) + e.amount;
    const b = toBase(e);
    if (b === null) missing[e.currency] = (missing[e.currency] || 0) + e.amount;
    else {
      sum += b;
      const c = e.category || 'Outros';
      perCat[c] = (perCat[c] || 0) + b;
    }
  }
  const maxCat = Math.max(0, ...Object.values(perCat));
  const cats = Object.entries(perCat)
    .sort((a, b) => b[1] - a[1])
    .map(([c, val]) => `<div class="cat"><div class="row"><span>${esc(c)}</span><span>${esc(fmtMoney(val, base))}</span></div><div class="bar"><i style="width:${maxCat ? Math.round((val / maxCat) * 100) : 0}%"></i></div></div>`)
    .join('');
  const others = Object.entries(perCur).filter(([c]) => c !== base);
  const groups = {};
  exps.forEach((e) => (groups[e.date] = groups[e.date] || []).push(e));
  const list = Object.keys(groups)
    .sort()
    .reverse()
    .map((d) => {
      const dayTotal = groups[d].reduce((s, e) => s + (toBase(e) || 0), 0);
      return `<div class="expday"><span>${esc(fmtShort(d))}</span><small>${esc(fmtMoney(dayTotal, base))}</small></div>` +
        groups[d]
          .map((e) => {
            const b = toBase(e);
            return `<button class="exp" data-act="editexp" data-id="${e.id}"><span class="d">${esc(e.description || e.category || 'Gasto')}</span><span class="a">${esc(fmtMoney(e.amount, e.currency))}</span><span class="c">${esc(e.category || 'Outros')}</span><span class="b">${e.currency !== base ? (b === null ? 'sem cotação' : esc(fmtMoney(b, base))) : ''}</span></button>`;
          })
          .join('');
    })
    .join('');
  const miss = Object.entries(missing);
  v.innerHTML = `
    <div class="pagehead"><div><h1>Gastos</h1><p class="sub">Total em ${esc(base)}</p></div><button class="btn sm" data-act="addexp">${icon('plus', 18)}Gasto</button></div>
    <div class="total">${esc(fmtMoney(sum, base))}</div>
    ${others.length ? `<p class="totalsub">Gasto por moeda: ${others.map(([c, a]) => esc(fmtMoney(a, c))).join(' e ')}</p>` : ''}
    ${miss.length ? `<div class="warn">Sem cotação para ${miss.map(([c]) => esc(c)).join(', ')}: esses gastos ainda não entram no total. Defina em <a href="#ajustes">Ajustes</a>.</div>` : ''}
    <div class="cats">${cats}</div>
    ${list || `<div class="empty" style="padding-top:12px"><p>Nenhum gasto ainda. Lance um gasto aqui ou informe o custo ao editar uma parada.</p></div>`}`;
}

// =====================================================================
// Tela: Ajustes
// =====================================================================
async function renderAjustes() {
  const v = $('#view');
  const s = state.settings;
  const base = s.baseCurrency;
  const used = [...new Set(state.expenses.map((e) => e.currency))].filter((c) => c !== base);
  const hasDemo = state.items.some((i) => i.demo) || state.expenses.some((e) => e.demo);
  let usage = '';
  try {
    const est = await navigator.storage.estimate();
    usage = `Usando ${fmtBytes(est.usage || 0)} neste aparelho.`;
  } catch {}
  if (current !== 'ajustes') return;
  v.innerHTML = `
    <div class="pagehead"><h1>Ajustes</h1></div>
    <section class="sec"><h2>Viagem</h2>
      <label class="f"><span>Nome</span><input class="in" data-set="tripName" value="${esc(s.tripName)}"></label>
      <div class="grid2">
        <label class="f"><span>Moeda dos totais</span><input class="in" data-set="baseCurrency" list="moedas" maxlength="3" value="${esc(base)}" style="text-transform:uppercase"></label>
        <label class="f"><span>Como você se desloca</span>
          <select class="in" data-set="travelMode">
            ${[['', 'Padrão do Google Maps'], ['walking', 'A pé'], ['transit', 'Transporte público'], ['driving', 'Carro'], ['bicycling', 'Bicicleta']].map(([k, l]) => `<option value="${k}" ${s.travelMode === k ? 'selected' : ''}>${l}</option>`).join('')}
          </select></label>
      </div>
      ${currencyDatalist()}
    </section>
    <section class="sec"><h2>Cotações</h2>
      ${used.length ? `<p class="hint">Quanto vale 1 unidade de cada moeda em ${esc(base)}, para somar tudo no total.</p>` + used.map((c) => `<div class="ratesrow"><span>1 ${esc(c)} =</span><input class="in" inputmode="decimal" data-rate="${esc(c)}" value="${s.rates[c] ? String(s.rates[c]).replace('.', ',') : ''}" placeholder="0,00"><span>${esc(base)}</span></div>`).join('') : `<p class="hint">As cotações aparecem aqui quando você lançar gastos em outras moedas.</p>`}
    </section>
    <section class="sec"><h2>Importar</h2>
      <p class="hint">Planilha: exporte do Google Sheets em CSV (Arquivo, Fazer download, CSV). Calendário: exporte em Google Agenda, Configurações, Importar e exportar, e use o arquivo .ics.</p>
      <div class="btnrow">
        <label class="btn ghost sm" style="cursor:pointer">${icon('upload', 18)}Planilha (CSV)<input type="file" accept=".csv,text/csv,text/plain" data-import="csv" hidden></label>
        <label class="btn ghost sm" style="cursor:pointer">${icon('upload', 18)}Calendário (.ics)<input type="file" accept=".ics,text/calendar" data-import="ics" hidden></label>
        <button class="btn ghost sm" data-act="template">${icon('download', 18)}Modelo de planilha</button>
      </div>
    </section>
    <section class="sec"><h2>Mapa</h2>
      <p class="hint">Marca no mapa as paradas que têm endereço e ainda não têm localização. Precisa de internet e leva cerca de 1 segundo por parada. Confira se os marcadores caíram nos lugares certos.</p>
      <div class="btnrow"><button class="btn ghost sm" data-act="locateall">${icon('pin', 18)}Localizar todas as paradas</button></div>
    </section>
    <section class="sec"><h2>Backup</h2>
      <p class="hint">Seus dados ficam só neste aparelho. Faça um backup de vez em quando e antes de limpar o navegador. O arquivo inclui os tickets. ${esc(usage)}</p>
      <div class="btnrow">
        <button class="btn ghost sm" data-act="export">${icon('download', 18)}Salvar backup</button>
        <label class="btn ghost sm" style="cursor:pointer">${icon('upload', 18)}Restaurar backup<input type="file" accept=".json,application/json" data-import="backup" hidden></label>
      </div>
    </section>
    <section class="sec"><h2>Dados</h2>
      <div class="btnrow">
        <button class="btn ghost sm" data-act="demo">Carregar exemplo</button>
        ${hasDemo ? '<button class="btn ghost sm" data-act="rmdemo">Remover exemplo</button>' : ''}
        <button class="btn danger sm" data-act="wipe">${icon('trash', 18)}Apagar tudo</button>
      </div>
    </section>
    <section class="sec"><h2>Instalar</h2>
      <p class="hint">No iPhone: Compartilhar, Adicionar à Tela de Início. No Android: menu do navegador, Instalar app.</p>
      ${deferredInstall ? `<button class="btn sm" data-act="install">Instalar app</button>` : ''}
    </section>
    <section class="sec"><div style="display:flex;align-items:center;gap:12px;margin-bottom:6px">${logo(44)}<h2 style="margin:0">Alça</h2></div>
      <p class="hint">Mapas © colaboradores do OpenStreetMap. Biblioteca de mapas Leaflet. Fonte Nunito. Ao localizar paradas no mapa, os endereços são enviados ao serviço de busca do OpenStreetMap. Nada mais sai do seu aparelho.</p>
    </section>`;
}

function currencyDatalist() {
  const all = [...new Set([state.settings.baseCurrency, ...state.expenses.map((e) => e.currency), ...COMMON_CURRENCIES])];
  return `<datalist id="moedas">${all.map((c) => `<option value="${esc(c)}"></option>`).join('')}</datalist>`;
}

// =====================================================================
// Formulário de parada
// =====================================================================
function guessMapCenter(it) {
  if (hasCoords(it)) return { lat: it.lat, lng: it.lng, zoom: 16 };
  const near = state.items.find((i) => i.date === it.date && hasCoords(i)) || state.items.find(hasCoords);
  return near ? { lat: near.lat, lng: near.lng, zoom: 13 } : { lat: 30, lng: 10, zoom: 2 };
}

function openMapPicker(start, onPick) {
  let chosen = null;
  const dlg = openSheet('Escolher no mapa', `<p class="status" style="margin-top:0">Toque no mapa para marcar o lugar.</p><div class="pickmap" id="pickmap"></div><div class="sheetacts"><button class="btn grow" id="pickOk" disabled>Usar este ponto</button><button class="btn ghost" data-close>Cancelar</button></div>`);
  const map = L.map($('#pickmap', dlg), { zoomControl: true }).setView([start.lat, start.lng], start.zoom);
  tileLayer().addTo(map);
  let marker = null;
  if (start.zoom >= 16) {
    marker = L.marker([start.lat, start.lng]).addTo(map);
    chosen = { lat: start.lat, lng: start.lng };
    $('#pickOk', dlg).disabled = false;
  }
  map.on('click', (e) => {
    chosen = { lat: e.latlng.lat, lng: e.latlng.lng };
    if (marker) marker.setLatLng(e.latlng);
    else marker = L.marker(e.latlng).addTo(map);
    $('#pickOk', dlg).disabled = false;
  });
  setTimeout(() => map.invalidateSize(), 60);
  $('#pickOk', dlg).addEventListener('click', () => {
    if (chosen) onPick(chosen);
    dlg.close();
  });
}

function openItemForm(item, defaults = {}) {
  const isNew = !item;
  const it = item
    ? JSON.parse(JSON.stringify(item))
    : { id: uid(), type: 'atracao', title: '', date: defaults.date || state.sel || todayStr(), time: '', endTime: '', endDate: '', address: '', lat: null, lng: null, notes: '', url: '', files: [], done: false };
  let coords = hasCoords(it) ? { lat: it.lat, lng: it.lng } : null;
  const removed = new Set();
  const added = [];
  const linked = state.expenses.find((e) => e.itemId === it.id);
  const lastCur = state.expenses.length ? state.expenses[state.expenses.length - 1].currency : state.settings.baseCurrency;
  const typeOpts = Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${it.type === k ? 'selected' : ''}>${t.label}</option>`).join('');

  const dlg = openSheet(
    isNew ? 'Nova parada' : 'Editar parada',
    `<form id="itemForm" autocomplete="off" novalidate>
      <label class="f"><span>Tipo</span><select class="in" name="type">${typeOpts}</select></label>
      <label class="f"><span>Nome</span><input class="in" name="title" value="${esc(it.title)}" placeholder="Ex.: Castelo de Praga"></label>
      <div class="grid2">
        <label class="f"><span>Data</span><input class="in" type="date" name="date" value="${esc(it.date)}"></label>
        <label class="f" id="rowEnd"><span>Saída (check-out)</span><input class="in" type="date" name="endDate" value="${esc(it.endDate || '')}"></label>
      </div>
      <div class="grid2">
        <label class="f"><span>Hora</span><input class="in" type="time" name="time" value="${esc(it.time || '')}"></label>
        <label class="f"><span>Hora de término</span><input class="in" type="time" name="endTime" value="${esc(it.endTime || '')}"></label>
      </div>
      <label class="f"><span>Endereço</span><input class="in" name="address" value="${esc(it.address)}" placeholder="Rua, número, cidade"></label>
      <div class="btnrow"><button type="button" class="btn ghost sm" data-loc="geo">${icon('locate', 18)}Localizar no mapa</button><button type="button" class="btn ghost sm" data-loc="pick">${icon('pin', 18)}Escolher no mapa</button></div>
      <p class="status" id="coordStatus"></p>
      <details class="more"><summary>Colar coordenadas ou link do Google Maps</summary><input class="in" name="coordtext" placeholder="50.0875, 14.4213 ou link completo do Maps"></details>
      <label class="f"><span>Notas</span><textarea class="in" name="notes" placeholder="Código da reserva, horário de abertura…">${esc(it.notes)}</textarea></label>
      <label class="f"><span>Link (reserva ou ingresso online)</span><input class="in" type="url" name="url" value="${esc(it.url)}" placeholder="https://"></label>
      <div class="f"><span>Tickets e documentos</span><input type="file" id="fFiles" multiple accept="application/pdf,image/*"><ul class="files" id="fileList"></ul></div>
      <div class="grid2">
        <label class="f"><span>Custo</span><input class="in" name="amount" inputmode="decimal" placeholder="0,00" value="${linked ? esc(String(linked.amount).replace('.', ',')) : ''}"></label>
        <label class="f"><span>Moeda</span><input class="in" name="currency" list="moedas" maxlength="3" value="${esc(linked ? linked.currency : lastCur)}" style="text-transform:uppercase"></label>
      </div>
      ${currencyDatalist()}
      <p class="formerr" id="formErr" role="alert"></p>
      <div class="sheetacts">
        <button class="btn grow" type="submit">Salvar</button>
        <button class="btn ghost" type="button" data-close>Cancelar</button>
        ${isNew ? '' : `<button class="btn danger" type="button" id="delItem" aria-label="Apagar parada">${icon('trash', 20)}</button>`}
      </div>
    </form>`
  );
  const form = $('#itemForm', dlg);
  const err = (m) => ($('#formErr', dlg).textContent = m);
  const setStatus = (msg, ok = false) => {
    const el = $('#coordStatus', dlg);
    el.textContent = msg;
    el.classList.toggle('ok', ok);
  };
  const refreshCoords = () => setStatus(coords ? `Local marcado no mapa (${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}).` : 'Sem local no mapa ainda. O botão de rota usa o endereço.', !!coords);
  const syncType = () => ($('#rowEnd', dlg).hidden = form.type.value !== 'hospedagem');
  syncType();
  refreshCoords();
  form.type.addEventListener('change', syncType);

  const drawFiles = () => {
    const rows = [
      ...it.files.filter((f) => !removed.has(f.id)).map((f) => `<li><span>${esc(f.name)} (${esc(fmtBytes(f.size || 0))})</span><button type="button" class="icon-btn" data-rm="${esc(f.id)}" aria-label="Remover ${esc(f.name)}">${icon('x', 18)}</button></li>`),
      ...added.map((f, i) => `<li><span>${esc(f.name)} (${esc(fmtBytes(f.size))})</span><button type="button" class="icon-btn" data-rmnew="${i}" aria-label="Remover ${esc(f.name)}">${icon('x', 18)}</button></li>`),
    ];
    $('#fileList', dlg).innerHTML = rows.join('');
  };
  drawFiles();
  $('#fFiles', dlg).addEventListener('change', (e) => {
    added.push(...e.target.files);
    e.target.value = '';
    drawFiles();
  });
  $('#fileList', dlg).addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.rm) removed.add(b.dataset.rm);
    if (b.dataset.rmnew) added.splice(+b.dataset.rmnew, 1);
    drawFiles();
  });

  form.coordtext.addEventListener('input', () => {
    const c = parseCoords(form.coordtext.value);
    if (c) {
      coords = c;
      refreshCoords();
    } else if (form.coordtext.value.trim()) setStatus('Não consegui ler as coordenadas. Cole um link completo do Maps ou números como 50.0875, 14.4213.');
  });

  dlg.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-loc]');
    if (!b) return;
    if (b.dataset.loc === 'pick') {
      openMapPicker(guessMapCenter({ ...it, ...(coords || {}), date: form.date.value }), (c) => {
        coords = c;
        refreshCoords();
      });
      return;
    }
    const q = form.address.value.trim() || form.title.value.trim();
    if (!q) return setStatus('Digite o endereço antes de localizar.');
    setStatus('Buscando…');
    try {
      const r = await geocode(q);
      if (!r) setStatus('Não encontrei esse endereço. Inclua cidade e país, ou use "Escolher no mapa".');
      else {
        coords = { lat: r.lat, lng: r.lng };
        setStatus(`Encontrado: ${r.label}`, true);
      }
    } catch {
      setStatus('A busca não respondeu. Sem internet? Use "Escolher no mapa" ou tente de novo mais tarde.');
    }
  });

  if (!isNew) {
    $('#delItem', dlg).addEventListener('click', async () => {
      if (!(await confirmSheet('Apagar esta parada? Os tickets anexados a ela também serão apagados.', 'Apagar'))) return;
      for (const f of it.files) await DB.del('files', f.id);
      await DB.del('items', it.id);
      for (const ex of state.expenses.filter((x) => x.itemId === it.id)) {
        ex.itemId = null;
        await DB.put('expenses', ex);
      }
      state.items = state.items.filter((i) => i.id !== it.id);
      dlg.close();
      render(true);
      toast('Parada apagada');
    });
  }

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = form;
    const title = f.title.value.trim();
    const type = f.type.value;
    if (!title) return err('Digite o nome da parada.');
    if (!f.date.value) return err('Escolha a data.');
    let endDate = '';
    if (type === 'hospedagem' && f.endDate.value) {
      if (f.endDate.value < f.date.value) return err('A saída precisa ser depois da entrada.');
      endDate = f.endDate.value;
    }
    let amount = null;
    if (f.amount.value.trim()) {
      amount = parseNumber(f.amount.value);
      if (!(amount > 0)) return err('Não entendi o custo. Use números, como 12,50.');
    }
    const oldDate = it.date;
    const rec = {
      ...it,
      type,
      title,
      date: f.date.value,
      time: f.time.value,
      endTime: f.endTime.value,
      endDate,
      address: f.address.value.trim(),
      lat: coords ? coords.lat : null,
      lng: coords ? coords.lng : null,
      notes: f.notes.value.trim(),
      url: f.url.value.trim(),
    };
    rec.demo = it.demo;
    try {
      for (const id of removed) await DB.del('files', id);
      rec.files = it.files.filter((x) => !removed.has(x.id));
      for (const file of added) {
        const id = uid();
        await DB.put('files', { id, blob: file });
        rec.files.push({ id, name: file.name, type: file.type, size: file.size });
      }
      await DB.put('items', rec);
      const idx = state.items.findIndex((i) => i.id === rec.id);
      if (idx >= 0) state.items[idx] = rec;
      else state.items.push(rec);
      // custo ligado à parada
      if (amount !== null) {
        const cur = (f.currency.value.trim().toUpperCase() || state.settings.baseCurrency).slice(0, 3);
        const ex = linked || { id: uid(), itemId: rec.id };
        Object.assign(ex, { date: rec.date, category: (TYPES[type] || TYPES.outro).exp, description: rec.title, amount, currency: cur });
        await DB.put('expenses', ex);
        if (!linked) state.expenses.push(ex);
      } else if (linked) {
        await DB.del('expenses', linked.id);
        state.expenses = state.expenses.filter((x) => x.id !== linked.id);
      }
    } catch (e) {
      return err('Não consegui salvar. O armazenamento do aparelho pode estar cheio.');
    }
    if (isNew) state.sel = rec.date;
    dlg.close();
    render(true);
    toast(!isNew && oldDate !== rec.date ? `Parada movida para ${fmtDM(rec.date)}` : 'Parada salva');
  });
  setTimeout(() => isNew && form.title.focus(), 50);
}

async function openFiles(id) {
  const it = state.items.find((i) => i.id === id);
  if (!it) return;
  const dlg = openSheet('Tickets', '<div id="fl">Carregando…</div>');
  const rows = [];
  for (const f of it.files) {
    const u = await blobUrl(f.id);
    if (!u) continue;
    const img = (f.type || '').startsWith('image/') ? `<img src="${esc(u)}" alt="">` : '';
    rows.push(`<div class="filerow">${img}<span class="nm">${esc(f.name)}</span><a class="btn sm" href="${esc(u)}" target="_blank" rel="noopener">Abrir</a></div>`);
  }
  $('#fl', dlg).innerHTML = rows.join('') || 'Nenhum arquivo encontrado.';
}

// =====================================================================
// Formulário de gasto
// =====================================================================
function openExpenseForm(exp) {
  const isNew = !exp;
  const e = exp ? { ...exp } : { id: uid(), date: state.sel || todayStr(), category: 'Alimentação', description: '', amount: '', currency: state.expenses.length ? state.expenses[state.expenses.length - 1].currency : state.settings.baseCurrency, itemId: null };
  const items = [...state.items].sort((a, b) => a.date.localeCompare(b.date) || byTime(a, b));
  const dlg = openSheet(
    isNew ? 'Novo gasto' : 'Editar gasto',
    `<form id="expForm" autocomplete="off" novalidate>
      <div class="grid2">
        <label class="f"><span>Valor</span><input class="in" name="amount" inputmode="decimal" placeholder="0,00" value="${e.amount === '' ? '' : esc(String(e.amount).replace('.', ','))}"></label>
        <label class="f"><span>Moeda</span><input class="in" name="currency" list="moedas" maxlength="3" value="${esc(e.currency)}" style="text-transform:uppercase"></label>
      </div>
      ${currencyDatalist()}
      <label class="f"><span>Categoria</span><select class="in" name="category">${EXPENSE_CATS.map((c) => `<option ${e.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <label class="f"><span>Descrição</span><input class="in" name="description" value="${esc(e.description)}" placeholder="Ex.: Almoço"></label>
      <label class="f"><span>Data</span><input class="in" type="date" name="date" value="${esc(e.date)}"></label>
      <label class="f"><span>Ligar a uma parada (opcional)</span><select class="in" name="itemId"><option value="">Nenhuma</option>${items.map((i) => `<option value="${i.id}" ${e.itemId === i.id ? 'selected' : ''}>${esc(fmtDM(i.date))} ${esc(i.title)}</option>`).join('')}</select></label>
      <p class="formerr" id="formErr" role="alert"></p>
      <div class="sheetacts">
        <button class="btn grow" type="submit">Salvar</button>
        <button class="btn ghost" type="button" data-close>Cancelar</button>
        ${isNew ? '' : `<button class="btn danger" type="button" id="delExp" aria-label="Apagar gasto">${icon('trash', 20)}</button>`}
      </div>
    </form>`
  );
  const form = $('#expForm', dlg);
  if (!isNew) {
    $('#delExp', dlg).addEventListener('click', async () => {
      if (!(await confirmSheet('Apagar este gasto?', 'Apagar'))) return;
      await DB.del('expenses', e.id);
      state.expenses = state.expenses.filter((x) => x.id !== e.id);
      dlg.close();
      render(true);
    });
  }
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const amount = parseNumber(form.amount.value);
    if (!(amount > 0)) return ($('#formErr', dlg).textContent = 'Digite o valor, como 12,50.');
    if (!form.date.value) return ($('#formErr', dlg).textContent = 'Escolha a data.');
    Object.assign(e, {
      amount,
      currency: (form.currency.value.trim().toUpperCase() || state.settings.baseCurrency).slice(0, 3),
      category: form.category.value,
      description: form.description.value.trim(),
      date: form.date.value,
      itemId: form.itemId.value || null,
    });
    await DB.put('expenses', e);
    const i = state.expenses.findIndex((x) => x.id === e.id);
    if (i >= 0) state.expenses[i] = e;
    else state.expenses.push(e);
    dlg.close();
    render(true);
    toast('Gasto salvo');
  });
  setTimeout(() => isNew && form.amount.focus(), 50);
}

// =====================================================================
// Importar, exportar, exemplo
// =====================================================================
async function replaceAll(items, expenses) {
  await DB.clear('items');
  await DB.clear('expenses');
  await DB.clear('files');
  state.items = [];
  state.expenses = [];
  await DB.putMany('items', items);
  await DB.putMany('expenses', expenses);
  state.items = items;
  state.expenses = expenses;
}

function previewImport(parsed, sourceName) {
  if (parsed.error) {
    openSheet('Não deu para importar', `<p>${esc(parsed.error)}</p>`);
    return;
  }
  const { items, expenses, warnings } = parsed;
  if (!items.length) {
    openSheet('Nada para importar', `<p>Não encontrei nenhuma parada em ${esc(sourceName)}.</p>${warnings.length ? `<ul>${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}`);
    return;
  }
  const dates = items.map((i) => i.date).sort();
  const dmy = (s) => s.split('-').reverse().join('/');
  const dlg = openSheet(
    'Conferir importação',
    `<p><b>${items.length}</b> ${items.length === 1 ? 'parada' : 'paradas'}${expenses.length ? ` e <b>${expenses.length}</b> ${expenses.length === 1 ? 'gasto' : 'gastos'}` : ''}, de <b>${dmy(dates[0])}</b> a <b>${dmy(dates[dates.length - 1])}</b>.</p>
     <ul style="padding-left:20px;color:var(--muted)">${items.slice(0, 4).map((i) => `<li>${esc(fmtDM(i.date))} ${esc(i.time)} ${esc(i.title)}</li>`).join('')}${items.length > 4 ? `<li>e mais ${items.length - 4}…</li>` : ''}</ul>
     ${warnings.length ? `<div class="warn"><ul style="margin:0;padding-left:18px">${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
     <div class="sheetacts" style="margin-top:16px">
       <button class="btn grow" id="impAdd">Adicionar aos meus dados</button>
       <button class="btn ghost" id="impRep">Substituir tudo</button>
     </div>`
  );
  $('#impAdd', dlg).addEventListener('click', async () => {
    const key = (i) => `${i.date}|${i.time}|${i.title.toLowerCase()}`;
    const have = new Set(state.items.map(key));
    const idMap = new Map();
    const fresh = items.filter((i) => !have.has(key(i)));
    const keepIds = new Set(fresh.map((i) => i.id));
    for (const i of items) idMap.set(i.id, keepIds.has(i.id));
    const exps = expenses.filter((e) => idMap.get(e.itemId)).map((e) => ({ ...e, category: e.category || TYPES[items.find((i) => i.id === e.itemId)?.type]?.exp || 'Outros' }));
    await DB.putMany('items', fresh);
    await DB.putMany('expenses', exps);
    state.items.push(...fresh);
    state.expenses.push(...exps);
    dlg.close();
    state.sel = null;
    render();
    const dup = items.length - fresh.length;
    toast(`${fresh.length} ${fresh.length === 1 ? 'parada adicionada' : 'paradas adicionadas'}${dup ? `, ${dup} ${dup === 1 ? 'repetida ignorada' : 'repetidas ignoradas'}` : ''}`);
  });
  $('#impRep', dlg).addEventListener('click', async () => {
    if (state.items.length && !(await confirmSheet('Isso apaga as paradas, os gastos e os tickets que você já tem neste aparelho. Continuar?', 'Substituir'))) return;
    const exps = expenses.map((e) => ({ ...e, category: e.category || TYPES[items.find((i) => i.id === e.itemId)?.type]?.exp || 'Outros' }));
    await replaceAll(items, exps);
    dlg.close();
    state.sel = null;
    render();
    toast('Importação concluída');
  });
}

async function handleImport(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  const kind = input.dataset.import;
  try {
    if (kind === 'backup') return importBackup(file);
    const text = await file.text();
    const parsed = kind === 'ics' ? parseICS(text) : parseCSV(text, { baseCurrency: state.settings.baseCurrency });
    previewImport(parsed, file.name);
  } catch (e) {
    openSheet('Não deu para importar', `<p>Não consegui ler o arquivo ${esc(file.name)}.</p>`);
  }
}

async function exportBackup() {
  const files = [];
  for (const it of state.items) {
    for (const f of it.files || []) {
      const rec = await DB.get('files', f.id);
      if (rec && rec.blob) files.push({ id: f.id, name: f.name, type: f.type, data: await blobToDataURL(rec.blob) });
    }
  }
  const data = { app: 'alca', version: 1, exportedAt: new Date().toISOString(), settings: state.settings, items: state.items, expenses: state.expenses, files };
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `alca-backup-${todayStr()}.json`);
  toast('Backup salvo na pasta de downloads');
}

async function importBackup(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    return openSheet('Backup inválido', '<p>Este arquivo não é um backup da Alça.</p>');
  }
  if (!['alca', 'mochilao'].includes(data.app) || !Array.isArray(data.items)) return openSheet('Backup inválido', '<p>Este arquivo não é um backup da Alça.</p>');
  if ((state.items.length || state.expenses.length) && !(await confirmSheet('Restaurar o backup apaga o que você tem agora neste aparelho. Continuar?', 'Restaurar'))) return;
  await replaceAll(data.items, data.expenses || []);
  for (const f of data.files || []) {
    const blob = await (await fetch(f.data)).blob();
    await DB.put('files', { id: f.id, blob: new Blob([blob], { type: f.type || blob.type }) });
  }
  state.settings = { ...DEFAULTS, ...(data.settings || {}) };
  await saveSettings();
  state.sel = null;
  render();
  toast('Backup restaurado');
}

function demoData() {
  const D = todayStr();
  const d = (n) => addDays(D, n);
  const mk = (o) => ({ id: uid(), time: '', endTime: '', endDate: '', address: '', lat: null, lng: null, notes: '', url: '', files: [], done: false, demo: true, ...o });
  const items = [
    mk({ type: 'hospedagem', title: 'Hostel (exemplo) em Praga', date: D, endDate: d(2), address: 'Václavské náměstí, 110 00 Praha 1', lat: 50.0814, lng: 14.4284, notes: 'Exemplo: edite ou apague.' }),
    mk({ type: 'passeio', title: 'Free walking tour', date: D, time: '10:00', endTime: '12:00', address: 'Staroměstské náměstí, 110 00 Praha 1', lat: 50.0875, lng: 14.4213, notes: 'Ponto de encontro: embaixo do relógio astronômico.', done: true }),
    mk({ type: 'refeicao', title: 'Almoço no centro', date: D, time: '12:30', address: 'Celetná, 110 00 Praha 1', lat: 50.0877, lng: 14.4225, done: true }),
    mk({ type: 'atracao', title: 'Ponte Carlos', date: D, time: '15:00', address: 'Karlův most, 110 00 Praha 1', lat: 50.0865, lng: 14.4114 }),
    mk({ type: 'mercado-natal', title: 'Mercado de Natal da Cidade Velha', date: D, time: '18:00', address: 'Staroměstské náměstí, 110 00 Praha 1', lat: 50.0878, lng: 14.4209 }),
    mk({ type: 'atracao', title: 'Castelo de Praga', date: d(1), time: '09:30', address: 'Hradčany, 119 08 Praha 1', lat: 50.0909, lng: 14.4005, notes: 'Ingresso comprado online. Chegar antes das 10h.' }),
    mk({ type: 'refeicao', title: 'Almoço em Malá Strana', date: d(1), time: '13:00', address: 'Malostranské náměstí, 118 00 Praha 1', lat: 50.0883, lng: 14.4036 }),
    mk({ type: 'mercado-natal', title: 'Mercado de Natal da Praça Venceslau', date: d(1), time: '16:00', address: 'Václavské náměstí, 110 00 Praha 1', lat: 50.0814, lng: 14.427 }),
    mk({ type: 'transporte', title: 'Trem Praga para Viena', date: d(2), time: '09:15', endTime: '13:15', address: 'Praha hlavní nádraží, Wilsonova 300/8, 120 00 Praha 2', lat: 50.0833, lng: 14.4353, notes: 'Plataforma aparece 20 minutos antes.' }),
    mk({ type: 'hospedagem', title: 'Hostel (exemplo) em Viena', date: d(2), endDate: d(3), address: 'Favoritenstraße 50, 1040 Wien', lat: 48.1925, lng: 16.3745 }),
    mk({ type: 'atracao', title: 'Palácio de Schönbrunn', date: d(3), time: '10:00', address: 'Schönbrunner Schloßstraße 47, 1130 Wien', lat: 48.1845, lng: 16.3122 }),
    mk({ type: 'mercado-natal', title: 'Mercado de Natal da Prefeitura', date: d(3), time: '17:00', address: 'Rathausplatz, 1010 Wien', lat: 48.2108, lng: 16.3589 }),
  ];
  const expenses = [
    { id: uid(), demo: true, date: D, category: 'Alimentação', description: 'Almoço no centro', amount: 18, currency: 'EUR', itemId: items[2].id },
    { id: uid(), demo: true, date: D, category: 'Compras', description: 'Vinho quente no mercado', amount: 35, currency: state.settings.baseCurrency, itemId: null },
  ];
  return { items, expenses };
}

async function loadDemo() {
  const { items, expenses } = demoData();
  await DB.putMany('items', items);
  await DB.putMany('expenses', expenses);
  state.items.push(...items);
  state.expenses.push(...expenses);
  state.sel = null;
  location.hash = '#hoje';
  render();
  toast('Exemplo carregado. Remova em Ajustes quando quiser.');
}

// =====================================================================
// Ações (cliques) e eventos
// =====================================================================
// Localiza em lote as paradas que têm endereço mas ainda não têm coordenadas.
// O serviço gratuito do OpenStreetMap aceita 1 busca por segundo, então leva alguns minutos.
async function locateAll() {
  const todo = state.items.filter((i) => !hasCoords(i) && i.address && i.address.trim());
  if (!todo.length) return toast('Todas as paradas com endereço já estão no mapa.');
  const delay = window.__GEO_DELAY ?? 1100;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let stop = false;
  let ok = 0;
  let miss = 0;
  let n = 0;
  let aborted = false;
  const dlg = openSheet(
    'Localizar no mapa',
    `<p id="la-txt" role="status"></p><div class="prog"><i id="la-bar"></i></div><p class="hint">Mantenha esta tela aberta e o aparelho com internet. Se parar, o que já foi localizado fica salvo e você continua depois.</p><div class="sheetacts"><button class="btn ghost grow" data-close>Parar</button></div>`,
    { onClose: () => (stop = true) },
  );
  const txt = $('#la-txt', dlg);
  const bar = $('#la-bar', dlg);
  const paint = () => {
    txt.textContent = `Localizadas ${ok} de ${todo.length}${miss ? `. Sem resultado: ${miss}` : ''}`;
    bar.style.width = Math.round((n / todo.length) * 100) + '%';
  };
  const cache = new Map();
  let fails = 0;
  const look = async (q) => {
    if (cache.has(q)) return cache.get(q);
    let r = null;
    for (let tries = 0; tries < 2; tries++) {
      try {
        r = await geocode(q);
        fails = 0;
        break;
      } catch (e) {
        if (/429/.test(String(e.message)) && tries === 0) await sleep(6000);
        else {
          fails++;
          break;
        }
      }
    }
    cache.set(q, r);
    await sleep(delay);
    return r;
  };
  paint();
  for (const it of todo) {
    if (stop) break;
    let r = await look(it.address.trim());
    if (!r && !stop && fails === 0 && it.address.includes(',')) {
      const city = it.address.split(',').pop().trim();
      r = await look(`${it.title}, ${city}`);
    }
    n++;
    if (r) {
      it.lat = r.lat;
      it.lng = r.lng;
      await DB.put('items', it);
      ok++;
    } else miss++;
    paint();
    if (fails >= 3) {
      aborted = true;
      break;
    }
  }
  const wasStopped = stop;
  dlg.close();
  render(true);
  if (aborted) toast('A busca parou de responder. Confira a internet e toque de novo para continuar.');
  else if (wasStopped) toast(`Parou em ${ok} localizadas. Toque de novo para continuar.`);
  else toast(`${ok} localizadas${miss ? `, ${miss} sem resultado` : ''}`);
}

const ACTIONS = {
  locateall: () => locateAll(),
  toggle: (t) => toggleDone(t.dataset.id).then(() => $$('dialog.sheet').forEach((d) => d.close())),
  edit: (t) => {
    $$('dialog.sheet').forEach((d) => d.close());
    openItemForm(state.items.find((i) => i.id === t.dataset.id));
  },
  files: (t) => openFiles(t.dataset.id),
  add: () => openItemForm(null, { date: state.sel || todayStr() }),
  addexp: () => openExpenseForm(null),
  editexp: (t) => openExpenseForm(state.expenses.find((e) => e.id === t.dataset.id)),
  prevday: () => {
    state.sel = addDays(state.sel, -1);
    render();
    window.scrollTo(0, 0);
  },
  nextday: () => {
    state.sel = addDays(state.sel, 1);
    render();
    window.scrollTo(0, 0);
  },
  today: () => {
    state.sel = null;
    ensureSel();
    render();
    window.scrollTo(0, 0);
  },
  openday: (t) => {
    state.sel = t.dataset.date;
    location.hash = '#hoje';
  },
  mapscope: (t) => {
    state.mapScope = t.dataset.scope;
    forgetMapView();
    render();
  },
  locate: () => {
    if (!navigator.geolocation) return toast('Este aparelho não oferece localização.');
    navigator.geolocation.getCurrentPosition(
      (p) => showMe(p.coords.latitude, p.coords.longitude, p.coords.accuracy),
      () => toast('Não consegui pegar sua posição. Permita a localização para este site nas configurações do navegador.'),
      { enableHighAccuracy: true, timeout: 12000 }
    );
  },
  demo: async () => {
    if (state.items.length && !(await confirmSheet('Adicionar o exemplo junto com as suas paradas? Você pode removê-lo depois em Ajustes.', 'Adicionar'))) return;
    loadDemo();
  },
  rmdemo: async () => {
    const di = state.items.filter((i) => i.demo);
    for (const i of di) await DB.del('items', i.id);
    const de = state.expenses.filter((e) => e.demo);
    for (const e of de) await DB.del('expenses', e.id);
    state.items = state.items.filter((i) => !i.demo);
    state.expenses = state.expenses.filter((e) => !e.demo);
    state.sel = null;
    render();
    toast('Exemplo removido');
  },
  wipe: async () => {
    if (!(await confirmSheet('Apagar TODAS as paradas, gastos e tickets deste aparelho? Isso não tem volta. Faça um backup antes se quiser guardar.', 'Apagar tudo'))) return;
    await replaceAll([], []);
    state.sel = null;
    render();
    toast('Tudo apagado');
  },
  template: () => download(new Blob(['﻿' + CSV_TEMPLATE], { type: 'text/csv' }), 'modelo-roteiro.csv'),
  export: () => exportBackup(),
  install: async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice;
    deferredInstall = null;
    render(true);
  },
};

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act]');
  if (!t) return;
  const fn = ACTIONS[t.dataset.act];
  if (fn) fn(t, e);
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.dataset.import) return handleImport(t);
  if (t.dataset.set) {
    let val = t.value.trim();
    if (t.dataset.set === 'baseCurrency') val = (val.toUpperCase() || 'BRL').slice(0, 3);
    if (t.dataset.set === 'tripName') val = val || DEFAULTS.tripName;
    state.settings[t.dataset.set] = val;
    await saveSettings();
    render(true);
  }
  if (t.dataset.rate) {
    const n = parseNumber(t.value);
    if (n > 0) state.settings.rates[t.dataset.rate] = n;
    else delete state.settings.rates[t.dataset.rate];
    await saveSettings();
    toast('Cotação salva');
  }
});

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e;
  if (current === 'ajustes') render(true);
});

// =====================================================================
// Rotas e início
// =====================================================================
const VIEWS = { hoje: renderHoje, roteiro: renderRoteiro, mapa: renderMapa, gastos: renderGastos, ajustes: renderAjustes };
const TABS = [
  ['hoje', 'Hoje', 'route'],
  ['roteiro', 'Roteiro', 'list'],
  ['mapa', 'Mapa', 'map'],
  ['gastos', 'Gastos', 'coin'],
  ['ajustes', 'Ajustes', 'sliders'],
];

function render(keep = false) {
  const y = window.scrollY;
  if (current === 'mapa') destroyMap();
  VIEWS[current](keep);
  if (keep) window.scrollTo(0, y);
}

function route() {
  const name = (location.hash || '#hoje').slice(1);
  const next = VIEWS[name] ? name : 'hoje';
  if (current === 'mapa' && next !== 'mapa') destroyMap();
  if (next === 'mapa' && current !== 'mapa') forgetMapView();
  current = next;
  $$('#tabbar a').forEach((a) => (a.getAttribute('href') === '#' + current ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  render(false);
  window.scrollTo(0, 0);
}

async function init() {
  $('#tabbar').innerHTML = TABS.map(([k, label, ic]) => `<a href="#${k}">${icon(ic, 24)}<span>${label}</span></a>`).join('');
  try {
    await load();
  } catch (e) {
    $('#view').innerHTML = '<div class="empty"><h1>Armazenamento indisponível</h1><p>Este navegador não deixou o app salvar dados. Saia do modo privado ou use outro navegador.</p></div>';
    return;
  }
  window.addEventListener('hashchange', route);
  route();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

init();
