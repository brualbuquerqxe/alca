// Importadores: planilha (CSV) e Google Agenda (.ics).
import { pad, todayStr, diffDays, uid, parseNumber } from './util.js';

const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// ---------- Tipo da parada a partir do texto ----------
export function guessType(text) {
  const t = norm(text);
  if (/(mercad\w*|feira) (de )?natal|christmas market|weihnachtsmarkt|vanocni trh|mercado natalino|natalin/.test(t)) return 'mercado-natal';
  if (/hostel|hotel|hospedagem|airbnb|pousada|albergue|check in|check out|checkin|checkout|apartamento/.test(t)) return 'hospedagem';
  if (/\b(trem|train|onibus|bus|voo|flight|aeroporto|metro|ferry|barca|transfer|uber|taxi|flixbus|regiojet|rodoviaria|estacao|bonde|tram)\b/.test(t)) return 'transporte';
  if (/restaurante|cafe|jantar|almoco|brunch|comida|padaria|\bbar\b|\bpub\b|lanche|breakfast|dinner|lunch|cafeteria/.test(t)) return 'refeicao';
  if (/ingresso|ticket|tour|passeio|excurs|free walking|visita guiada|bilhete|show|concerto|opera|\bbale\b|cruzeiro/.test(t)) return 'passeio';
  if (/museu|castelo|igreja|catedral|ponte|praca|parque|torre|palacio|mirante|monumento|jardim|\bzoo\b|atracao|basilica|mosteiro|templo|sinagoga/.test(t)) return 'atracao';
  return 'outro';
}

// ---------- Datas e horas ----------
function guessYear(mo, d) {
  const now = new Date();
  const t = new Date(now.getFullYear(), mo - 1, d);
  const limit = new Date(now.getTime() - 60 * 86400000);
  return t < limit ? now.getFullYear() + 1 : now.getFullYear();
}

function mkDate(y, m, d) {
  y = +y;
  m = +m;
  d = +d;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function parseDateCell(s) {
  s = String(s ?? '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return mkDate(m[1], m[2], m[3]);
  m = s.match(/(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?/);
  if (m) {
    const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : guessYear(+m[2], +m[1]);
    return mkDate(y, m[2], m[1]);
  }
  return null;
}

export function parseTimes(s) {
  s = String(s ?? '').toLowerCase();
  const out = [];
  for (const m of s.matchAll(/(\d{1,2})\s*(?::|h)\s*(\d{2})?/g)) {
    const h = +m[1];
    const mi = m[2] ? +m[2] : 0;
    if (h <= 23 && mi <= 59) out.push(`${pad(h)}:${pad(mi)}`);
  }
  return out;
}

// ---------- CSV ----------
function splitCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const count = (ch) => first.split(ch).length - 1;
  const delim = [';', '\t', ','].map((d) => [d, count(d)]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let f = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          f += '"';
          i++;
        } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === delim) {
      row.push(f);
      f = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f);
      f = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else f += c;
  }
  row.push(f);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

const ALIASES = {
  date: ['data', 'dia', 'date', 'data inicio', 'entrada', 'check in'],
  time: ['hora', 'horario', 'inicio', 'hora inicio', 'time', 'horario inicio', 'hora de inicio'],
  endTime: ['fim', 'termino', 'hora fim', 'hora termino', 'end', 'horario fim', 'chegada', 'hora de termino'],
  endDate: ['saida', 'check out', 'data fim', 'data saida', 'ate', 'data de saida'],
  type: ['tipo', 'categoria', 'type', 'category'],
  title: ['titulo', 'atracao', 'nome', 'local', 'atividade', 'o que', 'title', 'name', 'lugar', 'programacao', 'evento'],
  address: ['endereco', 'localizacao', 'address', 'onde', 'morada'],
  lat: ['latitude', 'lat'],
  lng: ['longitude', 'lng', 'lon', 'long'],
  coords: ['coordenadas', 'coordenada', 'coords'],
  notes: ['notas', 'observacoes', 'observacao', 'obs', 'notes', 'detalhes', 'descricao'],
  url: ['link', 'url', 'site', 'ingresso link'],
  amount: ['valor', 'custo', 'preco', 'gasto', 'amount', 'price'],
  currency: ['moeda', 'currency'],
};

function mapHeaders(headerRow) {
  const idx = {};
  headerRow.forEach((h, i) => {
    const n = norm(h);
    for (const [field, names] of Object.entries(ALIASES)) {
      if (idx[field] === undefined && names.includes(n)) idx[field] = i;
    }
  });
  return idx;
}

const SYMBOLS = [
  [/r\$/i, 'BRL'],
  [/€/, 'EUR'],
  [/£/, 'GBP'],
  [/kč|kc\b/i, 'CZK'],
  [/zł|zl\b/i, 'PLN'],
  [/\bchf\b/i, 'CHF'],
  [/us\$|\$/, 'USD'],
];

export function parseCSV(text, { baseCurrency = 'BRL' } = {}) {
  const rows = splitCSV(text);
  const warnings = [];
  if (rows.length < 2) return { items: [], expenses: [], warnings: ['O arquivo está vazio ou só tem o cabeçalho.'], error: 'Não encontrei linhas para importar.' };
  const idx = mapHeaders(rows[0]);
  if (idx.date === undefined) return { items: [], expenses: [], warnings, error: 'Não encontrei a coluna da data. Use um cabeçalho como "data" (baixe o modelo em Ajustes).' };
  if (idx.title === undefined) return { items: [], expenses: [], warnings, error: 'Não encontrei a coluna do nome. Use um cabeçalho como "titulo" ou "atração" (baixe o modelo em Ajustes).' };
  const items = [];
  const expenses = [];
  let skipped = 0;
  rows.slice(1).forEach((r, n) => {
    const cell = (k) => (idx[k] === undefined ? '' : String(r[idx[k]] ?? '').trim());
    const date = parseDateCell(cell('date'));
    const title = cell('title');
    if (!date || !title) {
      skipped++;
      return;
    }
    const times = parseTimes(cell('time'));
    const endTimes = parseTimes(cell('endTime'));
    let lat = null;
    let lng = null;
    if (cell('lat') && cell('lng')) {
      lat = parseNumber(cell('lat'));
      lng = parseNumber(cell('lng'));
    } else if (cell('coords')) {
      const m = cell('coords').match(/(-?\d+[.,]?\d*)\s*[,;]\s*(-?\d+[.,]?\d*)/);
      if (m) {
        lat = parseNumber(m[1]);
        lng = parseNumber(m[2]);
      }
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      lat = null;
      lng = null;
    }
    const typeCell = cell('type');
    const explicit = { atracao: 'atracao', passeio: 'passeio', 'mercado natal': 'mercado-natal', refeicao: 'refeicao', transporte: 'transporte', hospedagem: 'hospedagem', outro: 'outro' }[norm(typeCell)];
    const type = explicit || (guessType(typeCell) !== 'outro' ? guessType(typeCell) : guessType(title + ' ' + cell('notes')));
    const it = {
      id: uid(),
      type,
      title,
      date,
      time: times[0] || '',
      endTime: endTimes[0] || times[1] || '',
      endDate: type === 'hospedagem' ? parseDateCell(cell('endDate')) || '' : '',
      address: cell('address'),
      lat,
      lng,
      notes: cell('notes'),
      url: /^https?:\/\//i.test(cell('url')) ? cell('url') : '',
      files: [],
      done: false,
    };
    if (it.endDate && it.endDate < it.date) it.endDate = '';
    items.push(it);
    const amountRaw = cell('amount');
    if (amountRaw) {
      const amount = parseNumber(amountRaw);
      if (Number.isFinite(amount) && amount > 0) {
        let cur = cell('currency').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
        if (!cur) cur = (SYMBOLS.find(([re]) => re.test(amountRaw)) || [0, baseCurrency])[1];
        expenses.push({ id: uid(), date, category: '', description: title, amount, currency: cur, itemId: it.id });
      } else warnings.push(`Linha ${n + 2}: não entendi o valor "${amountRaw}".`);
    }
  });
  if (skipped) warnings.push(`${skipped} linha(s) sem data válida ou sem nome foram ignoradas.`);
  return { items, expenses, warnings };
}

export const CSV_TEMPLATE =
  'data;hora;fim;tipo;titulo;endereco;latitude;longitude;notas;link;valor;moeda;saida\n' +
  '15/12/2026;;;hospedagem;Hostel exemplo;Václavské náměstí, Praha;50.0814;14.4284;Check-in depois das 14h;;180;EUR;18/12/2026\n' +
  '15/12/2026;10:00;11:30;passeio;Free walking tour;Staroměstské náměstí, Praha;50.0875;14.4213;Ponto de encontro: relógio astronômico;;;;\n' +
  '15/12/2026;18:00;;mercado de natal;Mercado de Natal da Cidade Velha;Staroměstské náměstí, Praha;;;;;;;\n' +
  '16/12/2026;09:30;;atração;Castelo de Praga;Hradčany, Praha;;;Ingresso comprado;;250;CZK;\n';

// ---------- ICS (Google Agenda) ----------
const unesc = (s) => String(s ?? '').replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');

function icsDate(p) {
  if (!p) return null;
  const v = p.val.trim();
  if (p.params.VALUE === 'DATE' || /^\d{8}$/.test(v)) {
    const m = v.match(/^(\d{4})(\d{2})(\d{2})/);
    return m ? { date: `${m[1]}-${m[2]}-${m[3]}`, time: '', allDay: true } : null;
  }
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?/);
  if (!m) return null;
  if (m[7]) {
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
    return { date: todayStr(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}`, allDay: false, utc: true };
  }
  return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}`, allDay: false };
}

export function parseICS(text) {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const events = [];
  let cur = null;
  let alarm = false;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      cur = {};
      alarm = false;
      continue;
    }
    if (line === 'END:VEVENT') {
      if (cur) events.push(cur);
      cur = null;
      continue;
    }
    if (!cur) continue;
    if (line === 'BEGIN:VALARM') {
      alarm = true;
      continue;
    }
    if (line === 'END:VALARM') {
      alarm = false;
      continue;
    }
    if (alarm) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const [name, ...params] = line.slice(0, i).split(';');
    cur[name.toUpperCase()] = {
      val: line.slice(i + 1),
      params: Object.fromEntries(
        params.map((p) => {
          const k = p.indexOf('=');
          return [p.slice(0, k).toUpperCase(), p.slice(k + 1)];
        })
      ),
    };
  }
  const items = [];
  const warnings = [];
  let utcCount = 0;
  let recurring = 0;
  for (const ev of events) {
    if (ev.STATUS && /cancel/i.test(ev.STATUS.val)) continue;
    const s = icsDate(ev.DTSTART);
    if (!s) continue;
    const e = icsDate(ev.DTEND);
    if (ev.RRULE) recurring++;
    if (s.utc) utcCount++;
    const title = unesc(ev.SUMMARY?.val || 'Sem título').trim();
    const address = unesc(ev.LOCATION?.val || '').replace(/\n/g, ', ').trim();
    const desc = unesc(ev.DESCRIPTION?.val || '').trim();
    const urlInDesc = (desc.match(/https?:\/\/[^\s<>"]+/) || [''])[0];
    const url = ev.URL?.val?.trim() || (ev.ATTACH?.val || '').trim() || urlInDesc;
    let type = guessType(title + ' ' + address);
    const it = {
      id: uid(),
      type,
      title,
      date: s.date,
      time: s.time,
      endTime: '',
      endDate: '',
      address,
      lat: null,
      lng: null,
      notes: desc.length > 600 ? desc.slice(0, 600) + '…' : desc,
      url: /^https?:\/\//i.test(url) ? url : '',
      files: [],
      done: false,
    };
    if (s.allDay) {
      if (e && diffDays(s.date, e.date) > 1) {
        // evento de vários dias = hospedagem (a data final do Google é exclusiva: é o dia do check-out)
        it.type = type === 'outro' ? 'hospedagem' : type;
        if (it.type === 'hospedagem') it.endDate = e.date;
      }
    } else if (e && !e.allDay) {
      it.endTime = e.time;
    }
    items.push(it);
  }
  if (utcCount) warnings.push(`${utcCount} evento(s) vinham em horário UTC e foram convertidos para o fuso deste aparelho. Confira os horários.`);
  if (recurring) warnings.push(`${recurring} evento(s) se repetem; só a primeira ocorrência foi importada.`);
  warnings.push('Endereços do calendário vêm sem coordenadas. Abra a parada e toque em "Localizar" para aparecer no mapa.');
  return { items, expenses: [], warnings };
}
