require('dotenv').config();

const path = require('node:path');
const express = require('express');
const { Decimal128, MongoClient } = require('mongodb');

const app = express();
const port = process.env.PORT || 3000;
const listingsCollectionName = 'listingsAndReviews';
const defaultMaxPrice = 250;
const listingProjection = {
  name: 1,
  address: 1,
  property_type: 1,
  images: 1,
  price: 1,
  review_scores: 1
};

let mongoClient;
let mongoConnection;

app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

async function getMongoClient() {
  if (!process.env.MONGODB_URI) {
    throw new Error('Set MONGODB_URI in .env to connect to MongoDB.');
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
  return mongoClient;
}

async function getListingsCollection() {
  if (!process.env.MONGODB_DB) {
    throw new Error('Set MONGODB_DB in .env to connect to the listings database.');
  }
  const client = await getMongoClient();
  return client.db(process.env.MONGODB_DB).collection(listingsCollectionName);
}

async function getTripsCollection() {
  const team = process.env.TEAM?.trim();
  const appDatabase = process.env.APP_DB || 'info430_apps';
  if (!team || !/^[A-Za-z0-9_-]+$/.test(team)) {
    throw new Error('Set TEAM in .env to your team name before saving trips.');
  }
  if (!/^[A-Za-z0-9_-]+$/.test(appDatabase)) {
    throw new Error('APP_DB must contain only letters, numbers, underscores, or hyphens.');
  }
  const client = await getMongoClient();
  return client.db(appDatabase).collection(`${team}_trips`);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toListingCard(listing) {
  const rawRating = listing.review_scores?.review_scores_rating;
  const rating = rawRating === undefined || rawRating === null ? null : Number(rawRating);
  return {
    id: String(listing._id),
    name: listing.name || 'Airbnb listing',
    city: listing.address?.market || 'City not listed',
    propertyType: listing.property_type || 'Stay',
    pictureUrl: listing.images?.picture_url || '',
    price: Number(listing.price?.toString()),
    rating: Number.isFinite(rating) ? rating : null
  };
}

function toSavedTripCard(trip) {
  return {
    id: trip.listingId,
    name: trip.name,
    city: trip.city,
    propertyType: trip.propertyType,
    pictureUrl: trip.pictureUrl,
    price: trip.price,
    rating: trip.rating
  };
}

function reportDatabaseError(res, message, error) {
  console.error(`${message}:`, error.message);
  return res.status(503).json({ error: message });
}

async function findListingById(listingId) {
  const collection = await getListingsCollection();
  return collection.findOne({ _id: listingId }, { projection: listingProjection });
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
      .find(filter, { projection: listingProjection })
      .sort({ price: 1 })
      .limit(24)
      .toArray();

    return res.json({ listings: listings.map(toListingCard), maxPrice });
  } catch (error) {
    return reportDatabaseError(
      res,
      'Listings could not be loaded. Check the MongoDB settings in .env and try again.',
      error
    );
  }
});

app.get('/api/trips', async (req, res) => {
  try {
    const trips = await (await getTripsCollection())
      .find({})
      .sort({ savedAt: -1 })
      .toArray();
    return res.json({ trips: trips.map(toSavedTripCard) });
  } catch (error) {
    return reportDatabaseError(
      res,
      'Your trip list could not be loaded. Check MongoDB settings and TEAM in .env.',
      error
    );
  }
});

app.post('/api/trips', async (req, res) => {
  const listingId = req.body?.listingId;
  if (typeof listingId !== 'string' || listingId.length === 0 || listingId.length > 128) {
    return res.status(400).json({ error: 'A valid listing ID is required.' });
  }

  try {
    const listing = await findListingById(listingId);
    if (!listing) {
      return res.status(404).json({ error: 'That listing could not be found.' });
    }

    const trips = await getTripsCollection();
    await trips.createIndex({ listingId: 1 }, { unique: true });

    const card = toListingCard(listing);
    const trip = {
      listingId,
      name: card.name,
      city: card.city,
      propertyType: card.propertyType,
      pictureUrl: card.pictureUrl,
      price: card.price,
      rating: card.rating
    };

    await trips.updateOne(
      { listingId },
      { $setOnInsert: { ...trip, savedAt: new Date() } },
      { upsert: true }
    );

    return res.status(201).json({ trip });
  } catch (error) {
    return reportDatabaseError(
      res,
      'This stay could not be saved. Check MongoDB settings and TEAM in .env.',
      error
    );
  }
});

app.delete('/api/trips/:listingId', async (req, res) => {
  const listingId = req.params.listingId;
  if (!listingId || listingId.length > 128) {
    return res.status(400).json({ error: 'A valid listing ID is required.' });
  }

  try {
    const result = await (await getTripsCollection()).deleteOne({ listingId });
    if (result.deletedCount === 0) {
      return res.status(404).json({ error: 'That stay is not on your trip list.' });
    }
    return res.status(204).end();
  } catch (error) {
    return reportDatabaseError(
      res,
      'This stay could not be removed. Check MongoDB settings and TEAM in .env.',
      error
    );
  }
});

app.get('/trips', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'trips.html'));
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
