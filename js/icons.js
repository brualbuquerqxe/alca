// Ícones em SVG (traço) e tipos de parada.

const P = {
  pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  landmark: '<path d="M3 20.5h18M5 20.5V10.5M9.7 20.5V10.5M14.3 20.5V10.5M19 20.5V10.5M2.5 9.5 12 4l9.5 5.5z"/>',
  ticket: '<path d="M3 9a2 2 0 0 0 0 6v3h18v-3a2 2 0 0 1 0-6V6H3z"/><path d="M14.5 6.5v11" stroke-dasharray="2 2.2"/>',
  tree: '<path d="M12 2.5 7.2 9h2.6L5.5 14.5h3.8L4.8 19.5h14.4l-4.5-5h3.8L14.2 9h2.6z"/><path d="M12 19.5v2.5"/>',
  fork: '<path d="M6.5 3v7.5M4 3v4.5a2.5 2.5 0 0 0 5 0V3M6.5 10.5V21M17.5 21V3c-2.2 1.6-3.3 4.2-3.3 7.2v3h3.3"/>',
  train: '<rect x="5" y="3" width="14" height="14.5" rx="3"/><path d="M5 11h14M8.5 21.5l2-4M15.5 21.5l-2-4"/><circle cx="9" cy="14.2" r=".7"/><circle cx="15" cy="14.2" r=".7"/>',
  bed: '<path d="M3 19.5V5.5M3 15.5h18v4M21 15.5v-3.2A2.8 2.8 0 0 0 18.2 9.5H11v6"/><circle cx="7" cy="11.5" r="1.9"/>',
  check: '<path d="M5 12.5l4.6 4.6L19 7.5"/>',
  nav: '<path d="M4 11.5 20 4l-7.5 16-2.2-6.3z"/>',
  doc: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>',
  edit: '<path d="M4 20l4.2-1L19.4 7.8l-3.2-3.2L5 15.8z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  left: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
  right: '<path d="M9.5 5.5 16 12l-6.5 6.5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>',
  locate: '<circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="7.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  route: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.5 6H15a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h6.5"/>',
  list: '<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M14.8 9.4c-.6-.9-1.6-1.4-2.8-1.4-1.7 0-3 .9-3 2.2 0 3 6 1.6 6 4.6 0 1.3-1.3 2.2-3 2.2-1.3 0-2.4-.6-3-1.5M12 5.8V8M12 16v2.2"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
  upload: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19.5h14"/>',
};

export function icon(name, size = 22, cls = '') {
  return `<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || P.pin}</svg>`;
}

// glyph = símbolo mostrado na linha do dia e no mapa
export const TYPES = {
  atracao: { label: 'Atração', glyph: 'landmark', go: 'Fui', did: 'Visitado', exp: 'Passeios e ingressos' },
  passeio: { label: 'Passeio ou ingresso', glyph: 'ticket', go: 'Fui', did: 'Feito', exp: 'Passeios e ingressos' },
  'mercado-natal': { label: 'Mercado de Natal', glyph: 'tree', go: 'Fui', did: 'Visitado', exp: 'Compras' },
  refeicao: { label: 'Refeição', glyph: 'fork', go: 'Comi', did: 'Feito', exp: 'Alimentação' },
  transporte: { label: 'Transporte', glyph: 'train', go: 'Embarquei', did: 'Embarcado', exp: 'Transporte' },
  hospedagem: { label: 'Hospedagem', glyph: 'bed', go: 'Cheguei', did: 'Check-in feito', exp: 'Hospedagem' },
  outro: { label: 'Outro', glyph: 'pin', go: 'Fui', did: 'Feito', exp: 'Outros' },
};

export const EXPENSE_CATS = ['Hospedagem', 'Transporte', 'Alimentação', 'Passeios e ingressos', 'Compras', 'Outros'];

// Logo da Alça: mochila em silhueta, com alça, aba e bolso. As cores vêm do tema.
export function logo(size = 64) {
  return `<svg class="logo" width="${Math.round(size * 0.75)}" height="${size}" viewBox="18 4 60 80" role="img" aria-label="Alça"><path d="M26 40a22 22 0 0 1 44 0v30a12 12 0 0 1-12 12H38a12 12 0 0 1-12-12z" style="fill:var(--logo-body)"/><path d="M40 19.5v-3a8 8 0 0 1 16 0v3" fill="none" stroke-width="4" stroke-linecap="round" style="stroke:var(--logo-body)"/><path d="M30 52q18 11 36 0" fill="none" stroke-width="3" stroke-linecap="round" style="stroke:var(--logo-detail)"/><rect x="35" y="62" width="26" height="14" rx="6" style="fill:var(--logo-detail)"/></svg>`;
}
