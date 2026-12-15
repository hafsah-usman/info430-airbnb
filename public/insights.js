// Insights page: asks the server for aggregated numbers and draws two simple bar charts.
// All the math (averages, counts per price range) happens inside MongoDB's aggregation pipeline.

const citySelect = document.querySelector('#insights-city');
const statRow = document.querySelector('#stat-row');
const statusMessage = document.querySelector('#status-message');
const tooltip = document.querySelector('#chart-tooltip');

let currency = 'USD';

function formatMoney(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    maximumFractionDigits: 0
  }).format(value);
}

function setStatus(message, isError = false) {
  statusMessage.textContent = message;
  statusMessage.classList.toggle('error', isError);
}

// ----- Tooltip shared by both charts -----
function showTooltip(event, lines) {
  tooltip.replaceChildren(...lines.map((text, i) => {
    const line = document.createElement(i === 0 ? 'strong' : 'span');
    line.textContent = text;
    return line;
  }));
  tooltip.hidden = false;
  moveTooltip(event);
}

function moveTooltip(event) {
  const x = Math.min(event.clientX + 14, window.innerWidth - tooltip.offsetWidth - 8);
  tooltip.style.left = `${x}px`;
  tooltip.style.top = `${event.clientY + 14}px`;
}

function attachTooltip(element, lines) {
  element.addEventListener('mouseenter', event => showTooltip(event, lines));
  element.addEventListener('mousemove', moveTooltip);
  element.addEventListener('mouseleave', () => { tooltip.hidden = true; });
  element.addEventListener('focus', () => {
    const box = element.getBoundingClientRect();
    showTooltip({ clientX: box.left + box.width / 2, clientY: box.top }, lines);
  });
  element.addEventListener('blur', () => { tooltip.hidden = true; });
}

// ----- Table view (same numbers as the chart, for checking by hand) -----
function renderTable(container, headers, rows) {
  const table = document.createElement('table');
  table.className = 'data-table';
  const headRow = table.createTHead().insertRow();
  headers.forEach(text => {
    const th = document.createElement('th');
    th.textContent = text;
    headRow.append(th);
  });
  const body = table.createTBody();
  rows.forEach(cells => {
    const row = body.insertRow();
    cells.forEach(text => { row.insertCell().textContent = text; });
  });
  container.replaceChildren(table);
}

// ----- Chart 1: horizontal bars, average price per neighborhood -----
function renderNeighborhoods(data) {
  const chart = document.querySelector('#neighborhood-chart');
  const note = document.querySelector('#neighborhood-note');
  const rows = data.neighborhoods;

  if (rows.length === 0) {
    chart.replaceChildren();
    note.textContent = `No neighborhood in ${data.city} has ${data.minListingsPerNeighborhood} or more listings.`;
    renderTable(document.querySelector('#neighborhood-table'), ['Neighborhood', 'Avg price', 'Listings'], []);
    return;
  }

  const maxValue = Math.max(...rows.map(row => row.avgPrice));
  note.textContent = `${rows.length} neighborhoods with at least ${data.minListingsPerNeighborhood} listings, `
    + `most expensive first. Prices in ${data.currency}.`;

  chart.replaceChildren(...rows.map(row => {
    const item = document.createElement('div');
    item.className = 'hbar-row';
    item.tabIndex = 0;

    const label = document.createElement('span');
    label.className = 'hbar-label';
    label.textContent = row.neighborhood;
    label.title = row.neighborhood;

    const track = document.createElement('span');
    track.className = 'hbar-track';
    const bar = document.createElement('span');
    bar.className = 'hbar-bar';
    bar.style.width = `${(row.avgPrice / maxValue) * 100}%`;
    track.append(bar);

    const value = document.createElement('span');
    value.className = 'hbar-value';
    value.textContent = formatMoney(row.avgPrice);

    item.append(label, track, value);
    attachTooltip(item, [
      row.neighborhood,
      `Average: ${formatMoney(row.avgPrice)} / night`,
      `${row.listings} listings`
    ]);
    return item;
  }));

  renderTable(
    document.querySelector('#neighborhood-table'),
    ['Neighborhood', `Avg price (${data.currency})`, 'Listings'],
    rows.map(row => [row.neighborhood, formatMoney(row.avgPrice), row.listings])
  );
}

// ----- Chart 2: histogram of nightly prices -----
function bucketLabel(bucket) {
  return bucket.max === null
    ? `${formatMoney(bucket.min)}+`
    : `${formatMoney(bucket.min)}–${formatMoney(bucket.max)}`;
}

function renderHistogram(data) {
  const chart = document.querySelector('#histogram-chart');
  const buckets = data.histogram;
  const maxCount = Math.max(1, ...buckets.map(bucket => bucket.listings));

  document.querySelector('#histogram-note').textContent =
    `Each bar counts the ${data.city} listings whose nightly price falls in that range `
    + `(${data.summary.listings} listings in total). Prices in ${data.currency}.`;

  const bars = document.createElement('div');
  bars.className = 'histogram-bars';
  const axis = document.createElement('div');
  axis.className = 'histogram-axis';

  buckets.forEach(bucket => {
    const column = document.createElement('div');
    column.className = 'histogram-column';
    column.tabIndex = 0;

    const count = document.createElement('span');
    count.className = 'histogram-count';
    count.textContent = bucket.listings;

    const bar = document.createElement('span');
    bar.className = 'histogram-bar';
    bar.style.height = `${(bucket.listings / maxCount) * 100}%`;

    column.append(count, bar);
    attachTooltip(column, [bucketLabel(bucket), `${bucket.listings} listings`]);
    bars.append(column);

    const tick = document.createElement('span');
    tick.textContent = bucket.max === null ? `${formatMoney(bucket.min)}+` : formatMoney(bucket.min);
    axis.append(tick);
  });

  chart.replaceChildren(bars, axis);

  renderTable(
    document.querySelector('#histogram-table'),
    [`Price range (${data.currency})`, 'Listings'],
    buckets.map(bucket => [bucketLabel(bucket), bucket.listings])
  );
}

function renderStats(data) {
  const stats = [
    ['Listings', data.summary.listings.toLocaleString('en-US')],
    ['Median night', formatMoney(data.summary.medianPrice)],
    ['Average night', formatMoney(data.summary.avgPrice)]
  ];
  statRow.replaceChildren(...stats.map(([label, value]) => {
    const tile = document.createElement('div');
    tile.className = 'stat-tile';
    const valueEl = document.createElement('strong');
    valueEl.textContent = value;
    const labelEl = document.createElement('span');
    labelEl.textContent = label;
    tile.append(valueEl, labelEl);
    return tile;
  }));
}

async function loadInsights(city) {
  setStatus(`Asking the database about ${city}…`);
  try {
    const response = await fetch(`/api/insights?city=${encodeURIComponent(city)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Insights could not be loaded.');

    currency = data.currency;
    renderStats(data);
    renderNeighborhoods(data);
    renderHistogram(data);
    document.querySelector('#neighborhood-pipeline').textContent = JSON.stringify(data.pipelines.neighborhoods, null, 2);
    document.querySelector('#histogram-pipeline').textContent = JSON.stringify(data.pipelines.histogram, null, 2);
    setStatus('');
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function loadCities() {
  try {
    const response = await fetch('/api/insights/cities');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Cities could not be loaded.');

    citySelect.replaceChildren(...data.cities.map(({ city, listings }) => {
      const option = document.createElement('option');
      option.value = city;
      option.textContent = `${city} (${listings})`;
      return option;
    }));

    const requested = new URLSearchParams(window.location.search).get('city');
    if (requested && data.cities.some(entry => entry.city === requested)) {
      citySelect.value = requested;
    }
    loadInsights(citySelect.value);
  } catch (error) {
    setStatus(error.message, true);
  }
}

citySelect.addEventListener('change', () => {
  const url = new URL(window.location);
  url.searchParams.set('city', citySelect.value);
  window.history.replaceState(null, '', url);
  loadInsights(citySelect.value);
});

loadCities();
