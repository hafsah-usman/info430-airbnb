require('dotenv').config();

const path = require('node:path');
const express = require('express');
const { Decimal128, MongoClient } = require('mongodb');

const app = express();
const port = process.env.PORT || 3000;
const listingsCollectionName = 'listingsAndReviews';
const defaultMaxPrice = 250;

let mongoClient;
let mongoConnection;

app.use(express.static(path.join(__dirname, 'public')));

async function getListingsCollection() {
  if (!process.env.MONGODB_URI || !process.env.MONGODB_DB) {
    throw new Error('Set MONGODB_URI and MONGODB_DB in .env to connect to the listings database.');
  }

  if (!mongoClient) {
    mongoClient = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  }
  if (!mongoConnection) {
    mongoConnection = mongoClient.connect().catch(error => {
      mongoConnection = null;
      mongoClient = null;
      throw error;
    });
  }

  await mongoConnection;
  return mongoClient.db(process.env.MONGODB_DB).collection(listingsCollectionName);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toListingCard(listing) {
  return {
    id: String(listing._id),
    name: listing.name || 'Airbnb listing',
    city: listing.address?.market || 'City not listed',
    propertyType: listing.property_type || 'Stay',
    pictureUrl: listing.images?.picture_url || '',
    price: Number(listing.price?.toString()),
    rating: Number.isFinite(Number(listing.review_scores?.review_scores_rating))
      ? Number(listing.review_scores.review_scores_rating)
      : null
  };
}

app.get('/api/listings', async (req, res) => {
  const city = req.query.city === undefined ? '' : req.query.city;
  const maxPrice = req.query.maxPrice === undefined ? defaultMaxPrice : Number(req.query.maxPrice);

  if (typeof city !== 'string' || city.length > 100) {
    return res.status(400).json({ error: 'City must be a search string of 100 characters or fewer.' });
  }
  if (!Number.isFinite(maxPrice) || maxPrice < 0 || maxPrice > 10000) {
    return res.status(400).json({ error: 'Maximum price must be between $0 and $10,000.' });
  }

  try {
    const collection = await getListingsCollection();
    const filter = { price: { $lte: Decimal128.fromString(String(maxPrice)) } };
    const trimmedCity = city.trim();
    if (trimmedCity) {
      filter['address.market'] = { $regex: escapeRegex(trimmedCity), $options: 'i' };
    }

    const listings = await collection
      .find(filter, {
        projection: {
          name: 1,
          address: 1,
          property_type: 1,
          images: 1,
          price: 1,
          review_scores: 1
        }
      })
      .sort({ price: 1 })
      .limit(24)
      .toArray();

    return res.json({ listings: listings.map(toListingCard), maxPrice });
  } catch (error) {
    console.error('Listing search failed:', error.message);
    return res.status(503).json({
      error: 'Listings could not be loaded. Check the MongoDB settings in .env and try again.'
    });
  }
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(port, () => {
  const url = process.env.CODESPACE_NAME && process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
    ? `https://${process.env.CODESPACE_NAME}-${port}.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}`
    : `http://localhost:${port}`;
  console.log(`CityStay is running at ${url}`);
});
