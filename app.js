const $ = id => document.getElementById(id);
const zone = 'America/Santiago';
const clock = new Intl.DateTimeFormat('es-CL', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dateKey = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
const monthLabel = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const calendar = new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
const minute = 60000;
const block = 45 * minute;
const buffer = 15 * minute;
const key = 'andeshome-agenda-v1';
const operations = [
  { type: 'Entrega', label: 'Recepción', prefix: 'R', image: 'recepcion.webp', alt: 'Descarga de mercadería en un andén' },
  { type: 'Retiro', label: 'Retiro', prefix: 'D', image: 'retiro.webp', alt: 'Carga de mercadería para retiro' }
];
const docks = operations.flatMap(operation => Array.from({ length: 5 }, (_, index) => ({
  id: operation.prefix + (index + 1), type: operation.type
})));
const labels = { booked: 'Programada', waiting: 'En espera', serving: 'En atención', done: 'Finalizada', cancelled: 'Cancelada' };
const olderDocks = { A1: 'R1', A2: 'R2', B1: 'D1' };

function seed(now) {
  return [
    { id: 'demo-a', dock: 'R1', type: 'Entrega', plate: 'KL-TR-28', ref: 'OC-1482', slot: now - 60 * minute, state: 'serving', arrived: now - 62 * minute, started: now - 53 * minute },
    { id: 'demo-b', dock: 'R1', type: 'Entrega', plate: 'PF-CV-62', ref: 'OC-1048', slot: now - 15 * minute, state: 'waiting', arrived: now - 20 * minute },
    { id: 'demo-c', dock: 'D1', type: 'Retiro', plate: 'RG-DF-34', ref: 'GD-1490', slot: now - 12 * minute, state: 'serving', arrived: now - 18 * minute, started: now - 10 * minute }
  ];
}

function read() {
  try {
    const data = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(data)) return data.map(row => ({ ...row, dock: olderDocks[row.dock] ?? row.dock }));
  } catch {}
  return seed(Date.now());
}

const shared = location.protocol === 'https:';
const supabaseUrl = 'https://xtvipvaihagaxsbqaqpj.supabase.co';
const publicKey = 'sb_publishable_51L4yFF0iADW_HWBI5VIGg_1S4X4qjH';
let token = null;
let loaded = !shared;
let bookingPending = false;
let refreshVersion = 0;
let rows = shared ? [] : read();

async function backend(path, payload, access = token) {
  const headers = { apikey: publicKey, 'Content-Type': 'application/json' };
  if (access) headers.Authorization = 'Bearer ' + access;
  const response = await fetch(supabaseUrl + path, {
    method: 'POST', headers, body: JSON.stringify(payload)
  });
  const data = await response.json();
  if (!response.ok) {
    const message = data.code === '23505' ? 'Ese horario ya fue reservado. Selecciona otro.' :
      data.code === '42501' || response.status === 401 ? 'La sesión no está autorizada o venció.' :
      data.code === 'P0001' ? data.message : 'No fue posible completar la operación. Vuelve a intentarlo.';
    throw new Error(message);
  }
  return data;
}

const rpc = (action, payload = {}, access = token) =>
  backend('/rest/v1/rpc/andeshome_api', { action, payload }, access);

async function refreshShared() {
  if (!shared) return;
  const access = token;
  const version = ++refreshVersion;
  try {
    const latest = await rpc(access ? 'staff_list' : 'public_list', {}, access);
    if (access !== token || version !== refreshVersion) return;
    rows = latest;
    loaded = true;
    render();
  } catch (error) {
    if (version !== refreshVersion) return;
    if (!loaded) $('booking-message').textContent = 'No se pudo cargar la disponibilidad. Intenta recargar la página.';
    if (access && access === token) $('ops-message').textContent = error.message;
  }
}

let type = 'Entrega';
let dockId = null;
let patioType = 'Entrega';
let staffType = 'Entrega';
let bookingMonth;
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

function bookingMonths(today) {
  const [year, month] = today.split('-').map(Number);
  return Array.from({ length: 13 - month }, (_, index) => new Date(Date.UTC(year, month - 1 + index, 1)));
}

function daysOfMonth(month) {
  const [year, number] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return Array.from({ length: last }, (_, index) => new Date(Date.UTC(year, number - 1, index + 1)));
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
  return loaded && slot > now && !rows.some(row => row.state !== 'cancelled' && row.dock === dock && Math.abs(row.slot - slot) < block);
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
  const options = docks.filter(dock => dock.type === type);
  const today = dateKey.format(now);
  const dateOf = date => date.toISOString().slice(0, 10);
  const monthOf = date => dateOf(date).slice(0, 7);
  const months = bookingMonths(today);
  const monthSelect = $('booking-month');
  if (!months.some(month => monthOf(month) === bookingMonth)) {
    bookingMonth = monthOf(months[0]);
    day = undefined;
  }
  if (monthSelect.dataset.period !== today.slice(0, 7)) {
    monthSelect.replaceChildren(...months.map(month => {
      const option = el('option', monthLabel.format(month));
      option.value = monthOf(month);
      return option;
    }));
    monthSelect.dataset.period = today.slice(0, 7);
  }
  monthSelect.value = bookingMonth;

  const days = daysOfMonth(bookingMonth);
  const hasDaySlots = date => dateOf(date) >= today && date.getUTCDay() !== 0 &&
    date.getUTCDay() !== 6 && slotsFor(dateOf(date)).some(slot =>
      options.some(dock => available(dock.id, slot, now)));
  const dayAvailability = new Map(days.map(date => [dateOf(date), hasDaySlots(date)]));
  const dates = $('dates');
  const scroll = dates.scrollLeft;
  const monthChanged = dates.dataset.month !== bookingMonth;
  if (!dayAvailability.get(day)) {
    day = [...dayAvailability].find(([, enabled]) => enabled)?.[0];
    selected = null;
    dockId = null;
  }
  const dayButtons = days.map(date => {
    const stamp = dateOf(date);
    const enabled = dayAvailability.get(stamp);
    const node = choice('', stamp === day, !enabled, () => {
      day = stamp;
      selected = null;
      dockId = null;
      render();
    });
    const parts = Object.fromEntries(calendar.formatToParts(date).map(part => [part.type, part.value]));
    node.append(el('span', parts.weekday), el('strong', parts.day), el('small', parts.month));
    node.setAttribute('aria-label', calendar.format(date) + (enabled ? ', horarios disponibles' : ', sin horarios disponibles'));
    return node;
  });
  dates.replaceChildren(...dayButtons);
  dates.dataset.month = bookingMonth;
  dates.scrollLeft = monthChanged && day ? dayButtons[Number(day.slice(-2)) - 1].offsetLeft : monthChanged ? 0 : scroll;
  const times = day ? slotsFor(day) : [];
  const hasSlot = slot => options.some(dock => available(dock.id, slot, now));
  if (selected !== null && !hasSlot(selected)) selected = null;
  if (selected === null || !available(dockId, selected, now)) dockId = null;
  $('slots').replaceChildren(...times.map(slot => choice(clock.format(slot), slot === selected, !hasSlot(slot), () => {
    selected = slot;
    dockId = null;
    render();
  })));
  $('dock-select').replaceChildren(...options.map(dock =>
    choice('Andén ' + dock.id, dockId === dock.id, selected === null || !available(dock.id, selected, now), () => {
      dockId = dock.id;
      render();
    })
  ));
  $('slot-note').textContent = times.some(hasSlot)
    ? 'Los horarios desactivados ya pasaron o no tienen andenes disponibles.'
    : 'No hay horarios disponibles para esta fecha.';
  $('reserve').disabled = bookingPending || selected === null || dockId === null;
  const freeAt = estimates.get(dockId)?.freeAt;
  $('summary').textContent = selected === null ? 'Selecciona un horario.' : dockId === null ? 'Selecciona un andén disponible.' :
    [operations.find(item => item.type === type).label, dockId, dateLabel(selected), clock.format(selected),
      ...(freeAt > selected ? ['Atraso estimado ' + delayLabel(freeAt - selected)] : [])].join(' · ');
}

function renderSwitch(id, operation, onChange) {
  $(id).replaceChildren(...operations.map(item => choice(item.label, item.type === operation, false, () => onChange(item.type))));
}

function renderPatio(now, estimates) {
  renderSwitch('patio-switch', patioType, value => { patioType = value; render(); });
  $('docks').replaceChildren(...docks.filter(dock => dock.type === patioType).map(dock => {
    const { serving, waiting, freeAt } = estimates.get(dock.id);
    const article = el('article', '', 'dock');
    const title = el('div', '', 'dock-title');
    title.append(el('h3', 'Andén ' + dock.id), el('span', serving ? 'Ocupado' : 'Libre', 'badge ' + (serving ? 'busy' : 'free')));
    const details = el('div', '', 'dock-detail');
    details.append(el('span', serving ? 'En atención desde ' + clock.format(serving.started) : 'Sin camión en atención'), el('span', waiting.length + ' en patio'));
    const info = el('p', '', 'hint');
    if (waiting.length) {
      const first = waiting[0];
      const delay = estimates.get(dock.id).delays.get(first.id);
      info.textContent = 'Próxima cita · ' + clock.format(first.slot) + ' · ' + delayLabel(delay);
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

async function advance(id) {
  if (!staffSession) return;
  if (!shared) rows = read();
  const row = rows.find(item => item.id === id);
  if (!row || ['done', 'cancelled'].includes(row.state)) return render();
  const now = Date.now();
  if (row.state === 'booked' && dateKey.format(row.slot) > dateKey.format(now)) return render();
  if (row.state === 'waiting') {
    const estimate = forecast(row.dock, now);
    if (estimate.serving || estimate.waiting[0] !== row) return render();
  }
  if (shared) {
    try {
      await rpc('advance', { id, state: row.state });
      $('ops-message').textContent = 'Movimiento actualizado · ' + row.plate;
    } catch (error) {
      $('ops-message').textContent = error.message;
    }
    return refreshShared();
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
  $('staff-switch').replaceChildren(...operations.map(operation => {
    const count = rows.filter(row => row.type === operation.type && row.state === 'booked').length;
    return choice(operation.label + ' (' + count + ' programadas)', operation.type === staffType, false, () => {
      staffType = operation.type;
      $('staff-dock').value = '';
      render();
    });
  }));
  const filter = $('filter').value;
  const search = $('search').value.trim().toLocaleLowerCase('es-CL');
  const date = $('staff-date').value;
  const dockField = $('staff-dock');
  const dockOptions = docks.filter(item => item.type === staffType);
  const optionsKey = staffType;
  if (dockField.dataset.operation !== optionsKey) {
    const all = el('option', 'Todos');
    all.value = '';
    dockField.replaceChildren(all, ...dockOptions.map(item => {
      const option = el('option', item.id);
      option.value = item.id;
      return option;
    }));
    dockField.dataset.operation = optionsKey;
    dockField.value = '';
  }
  const dock = dockField.value;
  const all = rows.filter(row => row.type === staffType);
  const visible = all.filter(row => (filter === 'all' || row.state === filter) &&
    (!date || dateKey.format(row.slot) === date) &&
    (!dock || dock === row.dock) &&
    (!search || [row.driver, row.plate, row.ref].some(value => value?.toLocaleLowerCase('es-CL').includes(search)) ||
      (normalized(search) && normalized(row.plate).includes(normalized(search)))));
  $('staff-total').textContent = visible.length + ' de ' + all.length + ' citas';
  const records = visible.slice().sort((a,b) => a.slot - b.slot).map(row => {
    const estimate = estimates.get(row.dock);
    const tr = el('tr', '');
    const truck = el('td', '');
    truck.append(el('strong', row.plate), el('small', [row.driver, row.ref].filter(Boolean).join(' · ')));
    if (row.channel) truck.append(el('small', row.channel === 'email' ? row.email : row.phone));
    const scheduled = el('td', clock.format(row.slot));
    scheduled.append(el('small', dateLabel(row.slot)));
    const late = row.started ? row.started - row.slot : row.state === 'waiting' ? estimate.delays.get(row.id) : estimate.freeAt - row.slot;
    const timing = el('td', row.state === 'cancelled' ? '—' : delayLabel(late), late > 0 ? 'late' : 'on-time');
    if (row.started) timing.append(el('small', 'Inicio real ' + clock.format(row.started)));
    const action = el('td', '');
    if (!['done', 'cancelled'].includes(row.state)) {
      const button = el('button', { booked: 'Registrar llegada', waiting: 'Iniciar atención', serving: 'Registrar salida' }[row.state], 'action');
      button.type = 'button';
      button.disabled = row.state === 'booked' && dateKey.format(row.slot) > dateKey.format(Date.now()) ||
        row.state === 'waiting' && Boolean(estimate.serving || estimate.waiting[0] !== row);
      button.addEventListener('click', () => advance(row.id));
      action.append(button);
      if (row.state === 'booked') {
        const edit = el('button', 'Reprogramar', 'action edit-action');
        edit.type = 'button';
        edit.addEventListener('click', () => openEdit(row.id));
        action.append(edit);
      }
    } else if (row.state === 'done') {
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
  const group = ['dates', 'dock-select', 'slots', 'patio-switch', 'staff-switch', 'movelist'].map($).find(node => node.contains(focused));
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
  if (staffSession) renderMovements(estimates);
  if (focusIndex >= 0) group.querySelectorAll('button')[focusIndex]?.focus({ preventScroll: true });
}

$('booking-month').addEventListener('change', event => {
  bookingMonth = event.currentTarget.value;
  day = undefined;
  selected = null;
  dockId = null;
  render();
});
$('days-back').addEventListener('click', () => $('dates').scrollBy({ left: -$('dates').clientWidth, behavior: 'smooth' }));
$('days-forward').addEventListener('click', () => $('dates').scrollBy({ left: $('dates').clientWidth, behavior: 'smooth' }));

function chooseOperation(value) {
  type = value;
  dockId = null;
  const operation = operations.find(item => item.type === type);
  $('operation-photo').src = operation.image;
  $('operation-photo').alt = operation.alt;
  $('operation-caption').textContent = operation.label + ' de mercadería';
  selected = null;
  $('booking').elements.type.value = type;
  render();
}

$('booking').addEventListener('change', event => {
  if (event.target.name === 'type') chooseOperation(event.target.value);
});
document.querySelectorAll('[data-operation]').forEach(card => {
  card.addEventListener('click', () => chooseOperation(card.dataset.operation));
});

$('booking').addEventListener('submit', async event => {
  event.preventDefault();
  if (bookingPending) return;
  const form = event.currentTarget;
  const data = new FormData(form);
  const plate = String(data.get('plate')).trim().toUpperCase();
  const ref = String(data.get('reference')).trim();
  const driver = String(data.get('driver')).trim();
  const channel = String(data.get('channel'));
  const email = String(data.get('email')).trim();
  const phone = String(data.get('phone')).replace(/[^0-9]/g, '');

  const message = $('booking-message');
  if (!shared) rows = read();
  if (!/^[A-Z0-9 -]+$/.test(plate) || normalized(plate).length < 4 || !ref) {
    message.textContent = 'Ingresa una patente y un número de orden de compra o guía de despacho válidos.';
    return;
  }
  if (!driver || (channel === 'email' ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) : !/^\d{10,15}$/.test(phone))) {
    message.textContent = 'Ingresa el nombre y un correo o celular válido para el canal elegido. Incluye el código de país en el celular.';
    return;
  }
  if (selected === null || !dockId || !available(dockId, selected, Date.now())) {
    message.textContent = 'Ese horario ya no está disponible. Selecciona otro.';
    return render();
  }
  if (rows.some(row => !['done', 'cancelled'].includes(row.state) && row.plate && normalized(row.plate) === normalized(plate) && Math.abs(row.slot - selected) < block)) {
    message.textContent = 'Esta patente ya tiene una reserva que coincide con ese horario.';
    return;
  }
  const booking = { id: Date.now() + '-' + Math.random().toString(36).slice(2), dock: dockId, type, plate, ref, driver, channel, email, phone, slot: selected, state: 'booked' };
  let code;
  if (shared) {
    bookingPending = true;
    $('reserve').disabled = true;
    try {
      code = (await rpc('book', booking, null)).id;
      rows = [...rows, booking];
    } catch (error) {
      message.textContent = error.message;
      await refreshShared();
      return;
    } finally {
      bookingPending = false;
      render();
    }
  } else {
    const updated = [...rows, booking];
    try {
      localStorage.setItem(key, JSON.stringify(updated));
      rows = updated;
    } catch {
      message.textContent = 'No se pudo guardar tu reserva. Habilita el almacenamiento del navegador y vuelve a intentarlo.';
      return;
    }
  }
  const confirmation = 'Reserva confirmada · ' + booking.plate + ' · ' + booking.dock + ' · ' + dateLabel(booking.slot) + ' a las ' + clock.format(booking.slot);
  for (const field of ['plate', 'reference', 'driver', 'email', 'phone']) form.elements[field].value = '';
  selected = null;
  message.textContent = confirmation + (code ? ' · Guarda este código para cancelar: ' + code : '');
  render();
  await refreshShared();
});
for (const id of ['filter', 'staff-date', 'staff-dock']) $(id).addEventListener('change', render);
$('search').addEventListener('input', render);
$('reset').addEventListener('click', () => {
  if (!staffSession || shared) return;
  if (!confirm('¿Deseas restablecer los registros iniciales? Se perderán las reservas y cambios guardados en este navegador.')) return;
  rows = seed(Date.now());
  selected = null;
  $('ops-message').textContent = '';
  save('Se restablecieron los registros iniciales.', 'booking-message');
});
window.addEventListener('storage', event => {
  if (shared || event.key !== key) return;
  rows = read();
  render();
});
try {
  if (!shared && localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(rows));
} catch {}
function showRecentBookings() {
  if (!shared) rows = read();
  const recent = rows.findLast(row => row.state === 'booked');
  if (recent) staffType = recent.type;
  $('filter').value = 'all';
  for (const id of ['staff-date', 'staff-dock', 'search']) $(id).value = '';
}

function showView() {
  const hash = window.location.hash;
  const staff = hash === '#trabajadores' || hash === '#movimientos';
  $('carrier-view').hidden = staff;
  $('trabajadores').hidden = !staff;
  $('staff-login').hidden = staffSession;
  $('staff-tools').hidden = !staffSession;
  $('reset').hidden = shared || !staff || !staffSession;
  if (staff) $('worker-link').setAttribute('aria-current', 'page');
  else $('worker-link').removeAttribute('aria-current');
  document.getElementById(hash.slice(1))?.scrollIntoView();
}

function canReschedule(row, dock, slot, now) {
  return Number.isFinite(slot) && slot > now && !rows.some(other =>
    other.id !== row.id && other.state !== 'cancelled' &&
    Math.abs(other.slot - slot) < block &&
    (other.dock === dock ||
      (other.state !== 'done' && normalized(other.plate) === normalized(row.plate)))
  );
}

function editSlots(row, dock, date, now) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const weekday = new Date(date + 'T12:00:00Z').getUTCDay();
  if (!weekday || weekday === 6 || !docks.some(item => item.id === dock && item.type === row.type)) return [];
  return slotsFor(date).filter(slot => canReschedule(row, dock, slot, now));
}

function loadEditTimes() {
  const row = rows.find(item => item.id === editId);
  if (!row) return;
  const available = editSlots(row, $('edit-dock').value, $('edit-date').value, Date.now());
  const select = $('edit-time');
  select.replaceChildren(...available.map(slot => {
    const option = el('option', clock.format(slot));
    option.value = String(slot);
    option.selected = slot === row.slot;
    return option;
  }));
  previewEdit();
  $('edit-message').textContent = available.length ? '' : 'No hay horarios disponibles en el andén para la fecha seleccionada.';
}

function previewEdit() {
  const row = rows.find(item => item.id === editId);
  const slot = Number($('edit-time').value);
  $('edit-preview').textContent = row && slot ? 'Nuevo horario · ' + dateLabel(slot) + ' · ' + clock.format(slot) + ' · Andén ' + $('edit-dock').value : '';
}

function openEdit(id) {
  if (!staffSession) return;
  if (!shared) rows = read();
  const row = rows.find(item => item.id === id && item.state === 'booked');
  if (!row) return render();
  editId = id;
  $('edit-reservation').textContent = row.plate + ' · Reserva actual: ' + dateLabel(row.slot) + ' · ' + clock.format(row.slot) + ' · Andén ' + row.dock;
  $('edit-dock').replaceChildren(...docks.filter(item => item.type === row.type).map(item => {
    const option = el('option', item.id);
    option.value = item.id;
    return option;
  }));
  $('edit-dock').value = row.dock;
  $('edit-date').min = dateKey.format(Date.now());
  if (shared) $('edit-date').max = dateKey.format(Date.now()).slice(0, 4) + '-12-31';
  $('edit-date').value = dateKey.format(Math.max(Date.now(), row.slot));
  loadEditTimes();
  $('edit-dialog').showModal();
}

$('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const username = String(data.get('username')).trim();
  const password = data.get('password');
  try {
    if (shared) {
      const session = await backend('/auth/v1/token?grant_type=password', { email: username, password }, null);
      rows = await rpc('staff_list', {}, session.access_token);
      token = session.access_token;
      loaded = true;
    } else if (username !== 'patio' || password !== 'Andes2026') {
      throw new Error('Credenciales locales no válidas.');
    }
  } catch {
    $('login-message').textContent = 'Revisa tus credenciales y confirma que la cuenta tenga acceso a Trabajadores.';
    return;
  }
  staffSession = true;
  showRecentBookings();
  form.reset();
  $('login-message').textContent = '';
  showView();
  render();
  $('logout').focus();
});
$('logout').addEventListener('click', () => {
  staffSession = false;
  token = null;
  if (shared) {
    rows = [];
    loaded = false;
    refreshShared();
  }
  $('ops-message').textContent = '';
  $('notification-link').replaceChildren();
  $('notify-action').replaceChildren();
  $('notify-message').value = '';
  $('notify-recipient').textContent = '';
  $('movelist').replaceChildren();
  showView();
  $('login-form').elements.username.focus();
});
$('edit-date').addEventListener('change', loadEditTimes);
$('edit-dock').addEventListener('change', loadEditTimes);
$('edit-time').addEventListener('change', previewEdit);
$('edit-cancel').addEventListener('click', () => $('edit-dialog').close());
$('edit-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!staffSession) return;
  if (!shared) rows = read();
  const row = rows.find(item => item.id === editId && item.state === 'booked');
  const slot = Number($('edit-time').value);
  const dock = $('edit-dock').value;
  if (!row || !editSlots(row, dock, $('edit-date').value, Date.now()).includes(slot)) {
    $('edit-message').textContent = 'Ese horario ya no está disponible. Elige otro día u horario.';
    return;
  }
  const changed = row.slot !== slot || row.dock !== dock;
  if (shared) {
    try {
      await rpc('reschedule', { id: row.id, dock, slot, oldDock: row.dock, oldSlot: row.slot });
    } catch (error) {
      $('edit-message').textContent = error.message;
      return refreshShared();
    }
    $('edit-dialog').close();
    $('ops-message').textContent = 'Horario actualizado · ' + row.plate;
    if (changed) showNotification({ ...row, slot, dock });
    return refreshShared();
  }
  row.slot = slot;
  row.dock = dock;
  $('edit-dialog').close();
  save('Horario actualizado · ' + row.plate + ' · ' + dateLabel(slot) + ' a las ' + clock.format(slot), 'ops-message');
  if (changed) showNotification(row);
});

function showNotification(row) {
  const greeting = row.driver ? 'Hola, ' + row.driver + '.' : 'Hola.';
  const message = [
    greeting,
    '',
    'Tu cita en AndesHome fue reprogramada.',
    'Guía: ' + row.ref,
    'Patente: ' + row.plate,
    'Nueva fecha: ' + dateKey.format(row.slot).split('-').reverse().join('/'),
    'Nueva hora: ' + clock.format(row.slot) + ' (hora de Santiago)',
    'Andén: ' + row.dock + '.'
  ].join('\n');
  $('notify-message').value = message;
  const destination = row.channel === 'email' ? row.email : row.channel === 'whatsapp' ? row.phone : '';
  $('notify-action').replaceChildren();
  $('notify-recipient').textContent = destination
    ? 'Destino: ' + (row.channel === 'email' ? destination : '+' + destination)
    : 'Esta cita no tiene un contacto registrado. Puedes copiar el mensaje.';
  if (destination) {
    const email = row.channel === 'email';
    const link = el('a', email ? 'Abrir correo' : 'Abrir WhatsApp', 'primary');
    link.href = email
      ? 'mailto:' + encodeURIComponent(destination) + '?subject=' + encodeURIComponent('Reprogramación de cita AndesHome') + '&body=' + encodeURIComponent(message)
      : 'https://wa.me/' + destination + '?text=' + encodeURIComponent(message);
    if (!email) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    $('notify-action').append(link);
  }
  const reopen = el('button', 'Notificar al transportista', 'action');
  reopen.type = 'button';
  reopen.addEventListener('click', () => $('notify-dialog').showModal());
  $('notification-link').replaceChildren(reopen);
  $('notify-dialog').showModal();
}

$('notify-close').addEventListener('click', () => $('notify-dialog').close());

async function cancelReservation(id, plate, reference) {
  if (shared) {
    try {
      const cancelled = await rpc('cancel', { id, plate, ref: reference }, null);
      $('cancel-message').textContent = cancelled ? 'Reserva cancelada.' : 'La reserva ya no está disponible para cancelación.';
      $('cancel-results').replaceChildren();
      await refreshShared();
    } catch (error) {
      $('cancel-message').textContent = error.message;
    }
    return;
  }
  rows = read();
  const index = rows.findIndex(row => row.id === id && row.state === 'booked' &&
    normalized(row.plate) === plate && row.ref.toUpperCase() === reference);
  $('cancel-results').replaceChildren();
  if (index < 0) {
    $('cancel-message').textContent = 'La reserva ya no está disponible para cancelación.';
    return render();
  }
  const row = rows[index];
  row.state = 'cancelled';
  save('Reserva cancelada · ' + row.plate + ' · ' + dateLabel(row.slot) + ' a las ' + clock.format(row.slot), 'cancel-message');
}

$('open-cancel').addEventListener('click', () => {
  $('cancel-form').reset();
  $('cancel-message').textContent = '';
  $('cancel-results').replaceChildren();
  $('cancel-dialog').showModal();
});
$('close-cancel').addEventListener('click', () => $('cancel-dialog').close());
$('cancel-form').addEventListener('submit', async event => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const plate = normalized(String(data.get('plate')));
  const reference = String(data.get('reference')).trim().toUpperCase();
  let matches;
  if (shared) {
    try {
      const id = String(data.get('code')).trim();
      matches = await rpc('find_cancel', { id, plate, ref: reference }, null);
    } catch (error) {
      $('cancel-message').textContent = error.message;
      return;
    }
  } else {
    rows = read();
    matches = rows.filter(row => row.state === 'booked' && normalized(row.plate) === plate &&
      row.ref.toUpperCase() === reference);
  }
  $('cancel-message').textContent = matches.length
    ? 'Selecciona la reserva que deseas cancelar.'
    : 'No encontramos una reserva pendiente con esos datos.';
  $('cancel-results').replaceChildren(...matches.map(row => {
    const result = el('div', '', 'cancel-result');
    const cancel = el('button', 'Confirmar cancelación', 'action');
    cancel.type = 'button';
    cancel.addEventListener('click', () => cancelReservation(row.id, plate, reference));
    result.append(el('span', [row.type, row.dock, dateLabel(row.slot), clock.format(row.slot)].join(' · ')), cancel);
    return result;
  }));
});

window.addEventListener('hashchange', () => {
  if (window.location.hash === '#trabajadores' && staffSession) {
    showRecentBookings();
    render();
  }
  showView();
});
showView();
if (shared) {
  $('staff-user-label').textContent = 'Correo de trabajador';
  $('login-form').elements.username.type = 'email';
  $('cancel-code').hidden = false;
  $('cancel-code').querySelector('input').required = true;
  refreshShared();
}
render();
setInterval(shared ? refreshShared : render, 15000);
