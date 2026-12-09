// Funções utilitárias: datas, formatação, coordenadas, links do Google Maps.

export const pad = (n) => String(n).padStart(2, '0');

export function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return todayStr(d);
}

// b - a, em dias de calendário
export function diffDays(a, b) {
  const A = parseDate(a);
  const B = parseDate(b);
  return Math.round((Date.UTC(B.getFullYear(), B.getMonth(), B.getDate()) - Date.UTC(A.getFullYear(), A.getMonth(), A.getDate())) / 86400000);
}

export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function fmtLong(s) {
  return cap(new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(parseDate(s)));
}

export function fmtShort(s) {
  return new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' })
    .format(parseDate(s))
    .replace('.', '');
}

export function fmtDM(s) {
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(parseDate(s));
}

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function uid() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export const hasCoords = (it) => Number.isFinite(it?.lat) && Number.isFinite(it?.lng);

export function safeUrl(u) {
  u = String(u || '').trim();
  return /^https?:\/\//i.test(u) ? u : '';
}

export function fmtMoney(v, cur) {
  try {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: cur }).format(v);
  } catch {
    return v.toFixed(2).replace('.', ',') + ' ' + cur;
  }
}

export function fmtBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  return (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB';
}

// Aceita "1.234,56", "12,5", "12.5", "R$ 10", "€ 3,20"
export function parseNumber(str) {
  if (typeof str === 'number') return str;
  let s = String(str ?? '').replace(/[^\d.,-]/g, '');
  if (!s || !/\d/.test(s)) return NaN;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (lastComma >= 0) {
    s = s.replace(',', '.');
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  return parseFloat(s);
}

export const timeToMin = (t) => {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

// ---------- Coordenadas ----------

function okLL(a, b) {
  const lat = parseFloat(a);
  const lng = parseFloat(b);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

// Lê "50.0875, 14.4213" ou um link completo do Google Maps (com @lat,lng, !3d..!4d.. ou q=lat,lng).
export function parseCoords(text) {
  if (!text) return null;
  const t = decodeURIComponent(String(text).trim().replace(/%(?![0-9a-f]{2})/gi, '%25'));
  const num = '(-?\\d{1,3}(?:\\.\\d+)?)';
  let m = t.match(new RegExp('!3d' + num + '!4d' + num));
  if (m) return okLL(m[1], m[2]);
  m = t.match(new RegExp('@' + num + ',' + num));
  if (m) return okLL(m[1], m[2]);
  m = t.match(new RegExp('[?&](?:q|ll|query|destination|center|daddr)=(?:loc:)?' + num + '\\s*,\\s*' + num));
  if (m) return okLL(m[1], m[2]);
  m = t.match(new RegExp('^' + num + '\\s*[,;\\s]\\s*' + num + '$'));
  if (m) return okLL(m[1], m[2]);
  return null;
}

export function haversine(a, b) {
  const R = 6371000;
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// Busca de endereço no OpenStreetMap (Nominatim). Só é chamada quando a pessoa toca em "Localizar".
export async function geocode(q) {
  const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=pt-BR&q=' + encodeURIComponent(q);
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('Busca indisponível (' + r.status + ')');
  const j = await r.json();
  if (!j.length) return null;
  return { lat: parseFloat(j[0].lat), lng: parseFloat(j[0].lon), label: j[0].display_name };
}

// ---------- Google Maps ----------

// Link que abre o app do Google Maps já com a rota até o destino.
// Usa o endereço digitado; se não houver, as coordenadas; por último, o título.
export function navUrl(it, mode = '') {
  let dest = '';
  if (it.address && it.address.trim()) dest = it.address.trim();
  else if (hasCoords(it)) dest = `${it.lat},${it.lng}`;
  else if (it.title && it.title.trim()) dest = it.title.trim();
  if (!dest) return '';
  const p = new URLSearchParams({ api: '1', destination: dest });
  if (mode) p.set('travelmode', mode);
  return 'https://www.google.com/maps/dir/?' + p.toString();
}
