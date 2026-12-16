import { api } from './api.js';
import { initCarousel } from './carousel.js';
import { formatDuration, formatPrice } from './format.js';

initCarousel(document.querySelector('[data-carousel]'));

const box = document.getElementById('services-list');

// El horario lo edita la estilista desde el panel: se pide al servidor y no se escribe a mano.
async function renderHours() {
  const target = document.getElementById('hours-list');
  try {
    const business = await fetch('/api/business').then((r) => r.json());
    target.replaceChildren();
    business.hours.forEach((group, i) => {
      if (i) target.append(document.createElement('br'));
      const title = document.createElement('strong');
      title.textContent = group.days;
      target.append(title);
      if (group.closed) {
        target.append(document.createTextNode(': cerrado'));
      } else {
        group.blocks.forEach((b) => {
          target.append(document.createElement('br'), document.createTextNode(b));
        });
      }
    });
  } catch {
    target.textContent = 'No pudimos cargar el horario. Escríbenos por el chat.';
  }
}
renderHours();

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderService(service) {
  const card = el('article', 'card');
  card.append(el('h4', '', service.name));
  card.append(el('p', '', service.description));

  const meta = el('div', 'card__meta');
  meta.append(el('span', 'card__price', formatPrice(service)));
  meta.append(el('span', 'card__time', formatDuration(service.durationMinutes)));
  card.append(meta);

  const link = el('a', 'btn btn--ghost', 'Reservar');
  link.href = `/reservar?servicio=${encodeURIComponent(service.id)}`;
  link.setAttribute('aria-label', `Reservar ${service.name}`);
  card.append(link);
  return card;
}

try {
  const { services } = await api.services();
  const byCategory = new Map();
  for (const s of services) {
    if (!byCategory.has(s.category)) byCategory.set(s.category, []);
    byCategory.get(s.category).push(s);
  }

  box.replaceChildren();
  for (const [category, items] of byCategory) {
    const section = el('div', 'category');
    section.append(el('h3', '', category));
    const grid = el('div', 'cards');
    items.forEach((s) => grid.append(renderService(s)));
    section.append(grid);
    box.append(section);
  }
  box.append(el('p', 'note', 'Los precios marcados con "Desde" pueden variar según el largo, la densidad y el estado de tu cabello. La estilista te confirma el valor final.'));
} catch (err) {
  box.replaceChildren(el('p', '', err.message));
}
