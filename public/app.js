const resultCount = document.querySelector('#result-count');
const statusMessage = document.querySelector('#status-message');
const listingGrid = document.querySelector('#listing-grid');
const tripsPage = document.body.dataset.page === 'trips';
let listingsRequestId = 0;
let priceChangeTimer;

function formatPrice(price, currency = 'USD') {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(price);
}

function setStatus(message, isError = false) {
  statusMessage.textContent = message;
  statusMessage.classList.toggle('error', isError);
}

function createListingCard(listing, isSavedPage = false) {
  const card = document.createElement('article');
  card.className = 'listing-card';

  if (listing.pictureUrl) {
    const image = document.createElement('img');
    image.className = 'listing-photo';
    image.src = listing.pictureUrl;
    image.alt = listing.name;
    image.loading = 'lazy';
    image.addEventListener('error', () => image.remove(), { once: true });
    card.append(image);
  }

  const details = document.createElement('div');
  details.className = 'listing-details';

  const location = document.createElement('p');
  location.className = 'listing-location';
  location.textContent = listing.rating === null
    ? listing.city
    : `${listing.city} · ${listing.rating.toFixed(1)} rating`;

  const name = document.createElement('h3');
  name.className = 'listing-name';
  name.textContent = listing.name;

  const meta = document.createElement('div');
  meta.className = 'listing-meta';

  const type = document.createElement('span');
  type.textContent = listing.propertyType;

  const price = document.createElement('span');
  price.className = 'listing-price';
  price.textContent = `${formatPrice(listing.price, listing.currency)} / night`;

  meta.append(type, price);
  details.append(location, name, meta);

  const action = document.createElement('button');
  action.className = isSavedPage ? 'trip-action remove-button' : 'trip-action save-button';
  action.type = 'button';
  action.textContent = isSavedPage ? 'Remove from trip list' : 'Save to my trip list';
  action.addEventListener('click', () => {
    if (isSavedPage) {
      removeTrip(listing.id, card, action);
    } else {
      saveTrip(listing.id, action);
    }
  });
  details.append(action);
  card.append(details);
  return card;
}

async function requestJson(url, options) {
  const response = await fetch(url, options);
  const result = response.status === 204 ? {} : await response.json();
  if (!response.ok) {
    throw new Error(result.error || 'The request could not be completed.');
  }
  return result;
}

async function saveTrip(listingId, button) {
  button.disabled = true;
  button.textContent = 'Saving…';
  setStatus('');
  try {
    await requestJson('/api/trips', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ listingId })
    });
    button.textContent = 'Saved to your trip list';
    button.classList.add('is-saved');
  } catch (error) {
    button.disabled = false;
    button.textContent = 'Save to my trip list';
    setStatus(error.message, true);
  }
}

async function removeTrip(listingId, card, button) {
  button.disabled = true;
  button.textContent = 'Removing…';
  setStatus('');
  try {
    await requestJson(`/api/trips/${encodeURIComponent(listingId)}`, { method: 'DELETE' });
    card.remove();
    resultCount.textContent = `${listingGrid.querySelectorAll('.listing-card').length} saved stays`;
    if (!listingGrid.querySelector('.listing-card')) {
      showEmptyState('Your trip list is empty for now. Browse stays and save a few favorites.');
    }
  } catch (error) {
    button.disabled = false;
    button.textContent = 'Remove from trip list';
    setStatus(error.message, true);
  }
}

function showEmptyState(message) {
  const emptyState = document.createElement('p');
  emptyState.className = 'empty-state';
  emptyState.textContent = message;
  listingGrid.replaceChildren(emptyState);
}

async function loadListings(event) {
  event?.preventDefault();
  clearTimeout(priceChangeTimer);
  const requestId = ++listingsRequestId;
  const cityInput = document.querySelector('#city');
  const maxPriceInput = document.querySelector('#max-price');
  setStatus('Finding stays for you…');
  resultCount.textContent = '';
  listingGrid.replaceChildren();

  const params = new URLSearchParams({
    city: cityInput.value.trim(),
    maxPrice: maxPriceInput.value
  });

  try {
    const result = await requestJson(`/api/listings?${params}`);
    if (requestId !== listingsRequestId) return;
    resultCount.textContent = `${result.listings.length} stays`;
    if (result.listings.length === 0) {
      setStatus('');
      showEmptyState('No stays match that city and budget. Try another city or raise your max price.');
      return;
    }

    setStatus('');
    listingGrid.append(...result.listings.map(listing => createListingCard(listing)));
  } catch (error) {
    if (requestId !== listingsRequestId) return;
    setStatus(error.message, true);
  }
}

async function loadTrips() {
  setStatus('Loading your saved stays…');
  resultCount.textContent = '';
  try {
    const result = await requestJson('/api/trips');
    resultCount.textContent = `${result.trips.length} saved stays`;
    if (result.trips.length === 0) {
      setStatus('');
      showEmptyState('Your trip list is empty for now. Browse stays and save a few favorites.');
      return;
    }
    setStatus('');
    listingGrid.append(...result.trips.map(trip => createListingCard(trip, true)));
  } catch (error) {
    setStatus(error.message, true);
  }
}

if (tripsPage) {
  loadTrips();
} else {
  const searchForm = document.querySelector('#search-form');
  const maxPriceInput = document.querySelector('#max-price');
  const priceValue = document.querySelector('#price-value');

  maxPriceInput.addEventListener('input', () => {
    const price = Number(maxPriceInput.value);
    priceValue.textContent = `${price.toLocaleString('en-US')}${price === Number(maxPriceInput.max) ? '+' : ''}`;
    clearTimeout(priceChangeTimer);
    priceChangeTimer = setTimeout(() => loadListings(), 250);
  });
  searchForm.addEventListener('submit', loadListings);
  loadListings();
}
