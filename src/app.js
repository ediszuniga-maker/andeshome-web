const $ = id => document.getElementById(id);
const zone = 'America/Santiago';
const clock = new Intl.DateTimeFormat('es-CL', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dateKey = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
const calendar = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
const minute = 60000;
const block = 45 * minute;
const buffer = 15 * minute;
const key = 'andeshome-agenda-v1';
const docks = [
  { id: 'A1', type: 'Entrega' },
  { id: 'A2', type: 'Entrega' },
  { id: 'B1', type: 'Retiro' }
];
const labels = { booked: 'Reservado', waiting: 'En patio', serving: 'En atención', done: 'Finalizado' };

function seed(now) {
  return [
    { id: 'demo-a', dock: 'A1', type: 'Entrega', plate: 'KL-TR-28', ref: 'OC-1482', slot: now - 60 * minute, state: 'serving', arrived: now - 62 * minute, started: now - 53 * minute },
    { id: 'demo-b', dock: 'A1', type: 'Entrega', plate: 'PF-CV-62', ref: 'OC-1048', slot: now - 15 * minute, state: 'waiting', arrived: now - 20 * minute },
    { id: 'demo-c', dock: 'B1', type: 'Retiro', plate: 'RG-DF-34', ref: 'GD-1490', slot: now - 12 * minute, state: 'serving', arrived: now - 18 * minute, started: now - 10 * minute }
  ];
}

function read() {
  try {
    const data = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(data)) return data;
  } catch {}
  return seed(Date.now());
}

let rows = read();
let type = 'Entrega';
let dockId = 'A1';
let day;
let selected = null;
let staffSession = false;
let editId = null;

function save(message, target) {
  try {
    localStorage.setItem(key, JSON.stringify(rows));
  } catch {
    message += ' El navegador no pudo guardar estos cambios.';
  }
  $(target).textContent = message;
  render();
}

function availableDays(now) {
  const today = Date.parse(dateKey.format(now) + 'T00:00:00Z');
  return Array.from({ length: 7 }, (_, i) => new Date(today + i * 86400000));
}

function localSlot(date, hour, min) {
  const wall = Date.parse(date + 'T00:00:00Z') + (hour * 60 + min) * minute;
  const [localHour, localMinute] = clock.format(wall).split(':').map(Number);
  const localAsUTC = Date.parse(dateKey.format(wall) + 'T00:00:00Z') + (localHour * 60 + localMinute) * minute;
  return wall + (wall - localAsUTC);
}

function slotsFor(date) {
  return Array.from({ length: 12 }, (_, i) => localSlot(date, 8 + Math.floor(i * 45 / 60), i * 45 % 60));
}

function available(dock, slot, now) {
  return slot > now && !rows.some(row => row.dock === dock && Math.abs(row.slot - slot) < block);
}

function forecast(dock, now) {
  const trucks = rows.filter(row => row.dock === dock);
  const serving = trucks.find(row => row.state === 'serving');
  const waiting = trucks.filter(row => row.state === 'waiting').sort((a, b) => a.slot - b.slot || a.arrived - b.arrived);
  const end = serving ? serving.started + block : now;
  let freeAt = end < now ? now + buffer : end;
  const delays = new Map();
  for (const row of waiting) {
    delays.set(row.id, Math.max(0, freeAt - row.slot));
    freeAt += block;
  }
  return { serving, waiting, freeAt, delays };
}

const mins = ms => Math.ceil(Math.max(0, ms) / minute);
const delayLabel = ms => ms > 0 ? '+' + mins(ms) + ' min' : 'A tiempo';
const dateLabel = time => calendar.format(new Date(dateKey.format(time) + 'T12:00:00Z'));
const normalized = text => text.toUpperCase().replace(/[^A-Z0-9]/g, '');

function el(tag, text, cls) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

function choice(text, pressed, disabled, handler) {
  const node = el('button', text, 'choice');
  node.type = 'button';
  node.disabled = disabled;
  node.setAttribute('aria-pressed', String(pressed));
  node.addEventListener('click', handler);
  return node;
}

function renderBooking(now, estimates) {
  const days = availableDays(now);
  const usable = date => date.getUTCDay() !== 0 && date.getUTCDay() !== 6;
  const dateOf = date => date.toISOString().slice(0, 10);
  if (!days.some(date => dateOf(date) === day && usable(date))) {
    day = dateOf(days.find(date => usable(date) && slotsFor(dateOf(date)).some(slot => available(dockId, slot, now))) ?? days.find(usable));
    selected = null;
  }
  $('dates').replaceChildren(...days.map(date => {
    const stamp = dateOf(date);
    const hasSlots = usable(date) && slotsFor(stamp).some(slot => available(dockId, slot, now));
    const node = choice('', stamp === day, !usable(date), () => { day = stamp; selected = null; render(); });
    const parts = Object.fromEntries(calendar.formatToParts(date).map(part => [part.type, part.value]));
    node.append(el('span', parts.weekday), el('strong', parts.day), el('small', parts.month));
    node.setAttribute('aria-label', calendar.format(date) + (hasSlots ? ', horarios disponibles' : ', sin horarios disponibles'));
    return node;
  }));
  $('dock-select').replaceChildren(...docks.filter(dock => dock.type === type).map(dock =>
    choice('Andén ' + dock.id, dockId === dock.id, false, () => { dockId = dock.id; selected = null; render(); })
  ));
  if (selected !== null && !available(dockId, selected, now)) selected = null;
  const times = slotsFor(day);
  const free = estimates.get(dockId).freeAt;
  $('slots').replaceChildren(...times.map(slot => {
    const enabled = available(dockId, slot, now);
    const node = choice(clock.format(slot), slot === selected, !enabled, () => { selected = slot; render(); });
    if (enabled && free > slot) node.title = 'Atraso estimado ' + delayLabel(free - slot);
    return node;
  }));
  $('slot-note').textContent = times.some(slot => available(dockId, slot, now))
    ? 'Los horarios desactivados ya pasaron o están reservados.'
    : 'No quedan horarios disponibles. Elige otro día o andén.';
  $('reserve').disabled = selected === null;
  $('summary').textContent = selected === null ? 'Selecciona un horario.' :
    [type, dockId, dateLabel(selected), clock.format(selected), ...(free > selected ? ['Atraso estimado ' + delayLabel(free - selected)] : [])].join(' · ');
}

function renderPatio(now, estimates) {
  $('docks').replaceChildren(...docks.map(dock => {
    const { serving, waiting, freeAt } = estimates.get(dock.id);
    const article = el('article', '', 'dock');
    const title = el('div', '', 'dock-title');
    title.append(el('h3', dock.id + ' · ' + dock.type), el('span', serving ? 'Ocupado' : 'Libre', 'badge ' + (serving ? 'busy' : 'free')));
    const details = el('div', '', 'dock-detail');
    details.append(el('span', serving ? serving.plate + ' · desde ' + clock.format(serving.started) : 'Sin camión en atención'), el('span', waiting.length + ' en patio'));
    const info = el('p', '', 'hint');
    if (waiting.length) {
      const first = waiting[0];
      const delay = estimates.get(dock.id).delays.get(first.id);
      info.textContent = 'Siguiente ' + first.plate + ' · ' + clock.format(first.slot) + ' · ' + delayLabel(delay);
      if (delay > 0) info.classList.add('late');
    } else if (serving) {
      const overdue = now - (serving.started + block);
      info.textContent = 'Liberación estimada ' + clock.format(freeAt) + (overdue > 0 ? ' · ' + mins(overdue) + ' min sobre el bloque' : '');
      if (overdue > 0) info.classList.add('late');
    } else {
      info.textContent = 'Disponible para atención';
    }
    article.append(title, details, info);
    if (serving && waiting.length) article.append(el('p', 'Andén disponible después de la atención de la fila, aprox. ' + clock.format(freeAt), 'hint'));
    return article;
  }));
}

function advance(id) {
  if (!staffSession) return;
  rows = read();
  const row = rows.find(item => item.id === id);
  if (!row || row.state === 'done') return render();
  const now = Date.now();
  if (row.state === 'booked' && dateKey.format(row.slot) > dateKey.format(now)) return render();
  if (row.state === 'waiting') {
    const estimate = forecast(row.dock, now);
    if (estimate.serving || estimate.waiting[0] !== row) return render();
  }
  if (row.state === 'booked') {
    row.state = 'waiting';
    row.arrived = now;
  } else if (row.state === 'waiting') {
    row.state = 'serving';
    row.started = now;
  } else if (row.state === 'serving') {
    row.state = 'done';
    row.finished = now;
  }
  save(row.plate + ' · ' + labels[row.state], 'ops-message');
}

function renderMovements(estimates) {
  const filter = $('filter').value;
  const visible = rows.filter(row => filter === 'all' || (filter === 'done' ? row.state === 'done' : row.state !== 'done'));
  const records = visible.slice().sort((a,b) => a.slot - b.slot).map(row => {
    const estimate = estimates.get(row.dock);
    const tr = el('tr', '');
    const truck = el('td', '');
    truck.append(el('strong', row.plate), el('small', row.ref));
    const scheduled = el('td', clock.format(row.slot));
    scheduled.append(el('small', dateLabel(row.slot)));
    const late = row.started ? row.started - row.slot : row.state === 'waiting' ? estimate.delays.get(row.id) : estimate.freeAt - row.slot;
    const timing = el('td', delayLabel(late), late > 0 ? 'late' : 'on-time');
    if (row.started) timing.append(el('small', 'Inicio real ' + clock.format(row.started)));
    const action = el('td', '');
    if (row.state !== 'done') {
      const button = el('button', { booked: 'Registrar llegada', waiting: 'Iniciar atención', serving: 'Registrar salida' }[row.state], 'action');
      button.type = 'button';
      button.disabled = row.state === 'booked' && dateKey.format(row.slot) > dateKey.format(Date.now()) ||
        row.state === 'waiting' && Boolean(estimate.serving || estimate.waiting[0] !== row);
      button.addEventListener('click', () => advance(row.id));
      action.append(button);
      if (row.state === 'booked') {
        const edit = el('button', 'Editar horario', 'action edit-action');
        edit.type = 'button';
        edit.addEventListener('click', () => openEdit(row.id));
        action.append(edit);
      }
    } else {
      action.textContent = 'Salida ' + clock.format(row.finished);
    }
    tr.append(truck, el('td', row.type + ' · ' + row.dock), scheduled, el('td', labels[row.state]), timing, action);
    return tr;
  });
  if (!records.length) {
    const tr = el('tr', '');
    const cell = el('td', 'No hay movimientos en esta vista.');
    cell.colSpan = 6;
    tr.append(cell);
    records.push(tr);
  }
  $('movelist').replaceChildren(...records);
}

function render() {
  const now = Date.now();
  const estimates = new Map(docks.map(dock => [dock.id, forecast(dock.id, now)]));
  const focused = document.activeElement;
  const group = ['dates', 'dock-select', 'slots', 'movelist'].map($).find(node => node.contains(focused));
  const focusIndex = group ? [...group.querySelectorAll('button')].indexOf(focused) : -1;
  const occupied = [...estimates.values()].filter(estimate => estimate.serving).length;
  const waiting = [...estimates.values()].flatMap(estimate => [...estimate.delays.values()]);
  $('available-count').textContent = (docks.length - occupied) + ' de ' + docks.length + ' libres';
  $('queue-total').textContent = waiting.length;
  $('inside-count').textContent = occupied + waiting.length;
  $('busy-count').textContent = occupied + ' de ' + docks.length;
  $('delay-max').textContent = waiting.length ? delayLabel(Math.max(...waiting)) : 'Sin cola';
  $('clock').textContent = clock.format(now);
  renderBooking(now, estimates);
  renderPatio(now, estimates);
  renderMovements(estimates);
  if (focusIndex >= 0) group.querySelectorAll('button')[focusIndex]?.focus({ preventScroll: true });
}

$('booking').addEventListener('change', event => {
  if (event.target.name !== 'type') return;
  type = event.target.value;
  dockId = docks.find(dock => dock.type === type).id;
  selected = null;
  render();
});
$('booking').addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const plate = String(data.get('plate')).trim().toUpperCase();
  const ref = String(data.get('reference')).trim();
  const message = $('booking-message');
  rows = read();
  if (!/^[A-Z0-9 -]+$/.test(plate) || normalized(plate).length < 4 || !ref) {
    message.textContent = 'Ingresa una patente y un número de orden de compra o guía de despacho válidos.';
    return;
  }
  if (selected === null || !available(dockId, selected, Date.now())) {
    message.textContent = 'Ese horario ya no está disponible. Selecciona otro.';
    return render();
  }
  if (rows.some(row => row.state !== 'done' && normalized(row.plate) === normalized(plate) && Math.abs(row.slot - selected) < block)) {
    message.textContent = 'Esta patente ya tiene una reserva que coincide con ese horario.';
    return;
  }
  rows.push({ id: Date.now() + '-' + Math.random().toString(36).slice(2), dock: dockId, type, plate, ref, slot: selected, state: 'booked' });
  const confirmation = 'Reserva confirmada · ' + plate + ' · ' + dockId + ' · ' + dateLabel(selected) + ' a las ' + clock.format(selected);
  event.currentTarget.elements.plate.value = '';
  event.currentTarget.elements.reference.value = '';
  selected = null;
  save(confirmation, 'booking-message');
});
$('filter').addEventListener('change', render);
$('reset').addEventListener('click', () => {
  if (!staffSession) return;
  if (!confirm('¿Deseas restablecer los registros iniciales? Se perderán las reservas y cambios guardados en este navegador.')) return;
  rows = seed(Date.now());
  selected = null;
  $('ops-message').textContent = '';
  save('Se restablecieron los registros iniciales.', 'booking-message');
});
window.addEventListener('storage', event => {
  if (event.key !== key) return;
  rows = read();
  render();
});
try {
  if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(rows));
} catch {}
function showView() {
  const hash = window.location.hash;
  const staff = hash === '#trabajadores' || hash === '#movimientos';
  $('carrier-view').hidden = staff;
  $('trabajadores').hidden = !staff;
  $('staff-login').hidden = staffSession;
  $('staff-tools').hidden = !staffSession;
  $('reset').hidden = !staff || !staffSession;
  if (staff) $('worker-link').setAttribute('aria-current', 'page');
  else $('worker-link').removeAttribute('aria-current');
  document.getElementById(hash.slice(1))?.scrollIntoView();
}

function canReschedule(row, slot, now) {
  return Number.isFinite(slot) && slot > now && !rows.some(other =>
    other.id !== row.id &&
    Math.abs(other.slot - slot) < block &&
    (other.dock === row.dock ||
      (other.state !== 'done' && normalized(other.plate) === normalized(row.plate)))
  );
}

function editSlots(row, date, now) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const weekday = new Date(date + 'T12:00:00Z').getUTCDay();
  if (!weekday || weekday === 6) return [];
  return slotsFor(date).filter(slot => canReschedule(row, slot, now));
}

function loadEditTimes() {
  const row = rows.find(item => item.id === editId);
  if (!row) return;
  const available = editSlots(row, $('edit-date').value, Date.now());
  const select = $('edit-time');
  select.replaceChildren(...available.map(slot => {
    const option = el('option', clock.format(slot));
    option.value = String(slot);
    option.selected = slot === row.slot;
    return option;
  }));
  $('edit-message').textContent = available.length ? '' : 'No hay horarios disponibles en el andén para la fecha seleccionada.';
}

function openEdit(id) {
  if (!staffSession) return;
  rows = read();
  const row = rows.find(item => item.id === id && item.state === 'booked');
  if (!row) return render();
  editId = id;
  $('edit-reservation').textContent = row.plate + ' · ' + row.type + ' · Andén ' + row.dock;
  $('edit-date').min = dateKey.format(Date.now());
  $('edit-date').value = dateKey.format(Math.max(Date.now(), row.slot));
  loadEditTimes();
  $('edit-dialog').showModal();
}

$('login-form').addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  if (String(data.get('username')).trim() !== 'patio' || data.get('password') !== 'Andes2026') {
    $('login-message').textContent = 'El usuario o la contraseña ingresados no son válidos.';
    return;
  }
  staffSession = true;
  event.currentTarget.reset();
  $('login-message').textContent = '';
  showView();
  $('logout').focus();
});
$('logout').addEventListener('click', () => {
  staffSession = false;
  $('ops-message').textContent = '';
  showView();
  $('login-form').elements.username.focus();
});
$('edit-date').addEventListener('change', loadEditTimes);
$('edit-cancel').addEventListener('click', () => $('edit-dialog').close());
$('edit-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!staffSession) return;
  rows = read();
  const row = rows.find(item => item.id === editId && item.state === 'booked');
  const slot = Number($('edit-time').value);
  if (!row || !editSlots(row, $('edit-date').value, Date.now()).includes(slot)) {
    $('edit-message').textContent = 'Ese horario ya no está disponible. Elige otro día u horario.';
    return;
  }
  row.slot = slot;
  $('edit-dialog').close();
  save('Horario actualizado · ' + row.plate + ' · ' + dateLabel(slot) + ' a las ' + clock.format(slot), 'ops-message');
});

window.addEventListener('hashchange', showView);
showView();
render();
setInterval(render, 15000);
