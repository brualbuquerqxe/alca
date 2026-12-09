// Mapa (Leaflet + OpenStreetMap). Marcadores azuis = pendente, verdes = visitado.
import { icon, TYPES } from './icons.js';
import { hasCoords } from './util.js';

let map = null;
let saved = null;
let meMarker = null;

export function destroyMap() {
  if (map) {
    saved = { center: map.getCenter(), zoom: map.getZoom() };
    map.remove();
    map = null;
    meMarker = null;
  }
}

export function forgetMapView() {
  saved = null;
}

export function pinHtml(it, { next = false } = {}) {
  const glyph = TYPES[it.type]?.glyph || 'pin';
  const cls = ['pin', it.done ? 'done' : '', next ? 'next' : '', it.type === 'hospedagem' ? 'lodge' : '', it.type === 'mercado-natal' ? 'market' : '']
    .filter(Boolean)
    .join(' ');
  return `<div class="${cls}">${icon(glyph, 20)}${it.done ? `<i class="chk">${icon('check', 11)}</i>` : ''}</div>`;
}

export function tileLayer() {
  return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    crossOrigin: true,
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  });
}

export function mountMap(el, { items, nextId, onPick, keepView, route }) {
  destroyMapSilently();
  map = L.map(el, { zoomControl: false, attributionControl: true });
  L.control.zoom({ position: 'bottomright', zoomInTitle: 'Aproximar', zoomOutTitle: 'Afastar' }).addTo(map);
  tileLayer().addTo(map);
  const pts = [];
  for (const it of items) {
    if (!hasCoords(it)) continue;
    const ll = [it.lat, it.lng];
    pts.push(ll);
    const isNext = it.id === nextId;
    L.marker(ll, {
      icon: L.divIcon({ className: 'pin-wrap', html: pinHtml(it, { next: isNext }), iconSize: [48, 54], iconAnchor: [24, 52] }),
      title: it.title,
      alt: it.title,
      zIndexOffset: isNext ? 1000 : it.done ? 0 : 500,
    })
      .on('click', () => onPick(it))
      .addTo(map);
  }
  if (route && route.length > 1) {
    L.polyline(route, { color: '#684627', weight: 3, opacity: 0.65, dashArray: '6 8' }).addTo(map);
  }
  if (keepView && saved) map.setView(saved.center, saved.zoom);
  else if (pts.length === 1) map.setView(pts[0], 15);
  else if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.25), { maxZoom: 16 });
  else map.setView([30, 10], 2);
  setTimeout(() => map && map.invalidateSize(), 0);
  return { count: pts.length };
}

function destroyMapSilently() {
  if (map) {
    map.remove();
    map = null;
    meMarker = null;
  }
}

export function showMe(lat, lng, accuracy) {
  if (!map) return;
  if (meMarker) meMarker.remove();
  meMarker = L.layerGroup([
    L.circle([lat, lng], { radius: Math.min(accuracy || 30, 300), color: '#2f6fde', weight: 1, fillOpacity: 0.12 }),
    L.circleMarker([lat, lng], { radius: 7, color: '#fff', weight: 3, fillColor: '#2f6fde', fillOpacity: 1 }),
  ]).addTo(map);
  map.setView([lat, lng], Math.max(map.getZoom(), 16));
}
