const searchForm = document.querySelector('#search-form');
const cityInput = document.querySelector('#city');
const maxPriceInput = document.querySelector('#max-price');
const priceValue = document.querySelector('#price-value');
const resultCount = document.querySelector('#result-count');
const statusMessage = document.querySelector('#status-message');
const listingGrid = document.querySelector('#listing-grid');

function formatPrice(price) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0
  }).format(price);
}

function createListingCard(listing) {
  const card = document.createElement('article');
  card.className = 'listing-card';

  const image = document.createElement('img');
  image.className = 'listing-photo';
  image.src = listing.pictureUrl;
  image.alt = listing.name;
  image.loading = 'lazy';
  image.addEventListener('error', () => image.remove(), { once: true });

  const details = document.createElement('div');
  details.className = 'listing-details';

  const location = document.createElement('p');
  location.className = 'listing-location';
  location.textContent = listing.city;

  const name = document.createElement('h3');
  name.className = 'listing-name';
  name.textContent = listing.name;

  const meta = document.createElement('div');
  meta.className = 'listing-meta';

  const type = document.createElement('span');
  type.textContent = listing.propertyType;

  const price = document.createElement('span');
  price.className = 'listing-price';
  price.textContent = `${formatPrice(listing.price)} / night`;

  meta.append(type, price);
  details.append(location, name, meta);
  card.append(image, details);
  return card;
}

async function loadListings(event) {
  event?.preventDefault();
  statusMessage.textContent = 'Finding stays for you…';
  statusMessage.classList.remove('error');
  resultCount.textContent = '';
  listingGrid.replaceChildren();

  const params = new URLSearchParams({
    city: cityInput.value.trim(),
    maxPrice: maxPriceInput.value
  });

  try {
    const response = await fetch(`/api/listings?${params}`);
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || 'Listings could not be loaded.');
    }

    resultCount.textContent = `${result.listings.length} stays`;
    if (result.listings.length === 0) {
      statusMessage.textContent = '';
      const emptyState = document.createElement('p');
      emptyState.className = 'empty-state';
      emptyState.textContent = 'No stays match that city and budget. Try another city or raise your max price.';
      listingGrid.append(emptyState);
      return;
    }

    statusMessage.textContent = '';
    listingGrid.append(...result.listings.map(createListingCard));
  } catch (error) {
    statusMessage.textContent = error.message;
    statusMessage.classList.add('error');
  }
}

maxPriceInput.addEventListener('input', () => {
  priceValue.textContent = `${formatPrice(Number(maxPriceInput.value))}${Number(maxPriceInput.value) === Number(maxPriceInput.max) ? '+' : ''}`;
});
searchForm.addEventListener('submit', loadListings);
loadListings();
