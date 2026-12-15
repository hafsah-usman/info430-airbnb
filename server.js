require('dotenv').config();

const path = require('node:path');
const express = require('express');
const { Decimal128, MongoClient } = require('mongodb');

const app = express();
const port = process.env.PORT || 4000;
const listingsCollectionName = 'listingsAndReviews';
const defaultMaxPrice = 30;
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
  const city = listing.address?.market || 'City not listed';
  return {
    id: String(listing._id),
    name: listing.name || 'Airbnb listing',
    city,
    currency: currencyByMarket[city] || 'USD',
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
    currency: trip.currency || currencyByMarket[trip.city] || 'USD',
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
      currency: card.currency,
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

// ---------- Insights dashboard ----------
// Prices in sample_airbnb are in each city's local currency, so the dashboard
// only compares prices within one city. This list is also the allowlist of cities.
const currencyByMarket = {
  Barcelona: 'EUR',
  'Hong Kong': 'HKD',
  Istanbul: 'TRY',
  Kauai: 'USD',
  Maui: 'USD',
  Montreal: 'CAD',
  'New York': 'USD',
  Oahu: 'USD',
  Porto: 'EUR',
  'Rio De Janeiro': 'BRL',
  Sydney: 'AUD',
  'The Big Island': 'USD'
};
const priceAsNumber = { $toDouble: '$price' };
const minListingsPerNeighborhood = 3;
const histogramBins = 10;

// Rounds a bin width to a friendly number such as 10, 20, 25, 50 or 100.
function niceStep(rawStep) {
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const nice = [1, 2, 2.5, 5, 10].find(multiple => multiple * magnitude >= rawStep);
  return nice * magnitude;
}

// Pipeline 1: headline numbers for the city, including the 90th percentile used to size the histogram.
function citySummaryPipeline(city) {
  return [
    { $match: { 'address.market': city } },
    {
      $group: {
        _id: null,
        listings: { $sum: 1 },
        avgPrice: { $avg: priceAsNumber },
        medianPrice: { $median: { input: priceAsNumber, method: 'approximate' } },
        p90Price: { $percentile: { input: priceAsNumber, p: [0.9], method: 'approximate' } }
      }
    },
    {
      $project: {
        _id: 0,
        listings: 1,
        avgPrice: { $round: ['$avgPrice', 0] },
        medianPrice: { $round: ['$medianPrice', 0] },
        p90Price: { $arrayElemAt: ['$p90Price', 0] }
      }
    }
  ];
}

// Pipeline 2: average nightly price per neighborhood (address.government_area).
function neighborhoodPipeline(city) {
  return [
    { $match: { 'address.market': city, 'address.government_area': { $nin: ['', null] } } },
    {
      $group: {
        _id: '$address.government_area',
        avgPrice: { $avg: priceAsNumber },
        listings: { $sum: 1 }
      }
    },
    { $match: { listings: { $gte: minListingsPerNeighborhood } } },
    { $sort: { avgPrice: -1 } },
    { $project: { _id: 0, neighborhood: '$_id', avgPrice: { $round: ['$avgPrice', 0] }, listings: 1 } }
  ];
}

// Pipeline 3: price histogram. $bucket counts listings in equal-width price ranges;
// anything above the last boundary lands in the "over" bucket.
function histogramPipeline(city, boundaries) {
  return [
    { $match: { 'address.market': city } },
    {
      $bucket: {
        groupBy: priceAsNumber,
        boundaries,
        default: 'over',
        output: { listings: { $sum: 1 } }
      }
    }
  ];
}

app.get('/api/insights/cities', async (req, res) => {
  try {
    const collection = await getListingsCollection();
    const cities = await collection.aggregate([
      { $match: { 'address.market': { $in: Object.keys(currencyByMarket) } } },
      { $group: { _id: '$address.market', listings: { $sum: 1 } } },
      { $sort: { listings: -1 } },
      { $project: { _id: 0, city: '$_id', listings: 1 } }
    ]).toArray();
    return res.json({ cities });
  } catch (error) {
    return reportDatabaseError(res, 'Cities could not be loaded. Check the MongoDB settings in .env.', error);
  }
});

app.get('/api/insights', async (req, res) => {
  const city = req.query.city;
  if (typeof city !== 'string' || !Object.hasOwn(currencyByMarket, city)) {
    return res.status(400).json({ error: 'Choose one of the cities in the list.' });
  }

  try {
    const collection = await getListingsCollection();
    const summaryStages = citySummaryPipeline(city);
    const [summary] = await collection.aggregate(summaryStages).toArray();
    if (!summary) {
      return res.status(404).json({ error: 'No listings found for that city.' });
    }

    const step = niceStep(summary.p90Price / (histogramBins - 2));
    const boundaries = Array.from({ length: histogramBins + 1 }, (_, i) => i * step);
    const neighborhoodStages = neighborhoodPipeline(city);
    const histogramStages = histogramPipeline(city, boundaries);

    const [neighborhoods, buckets] = await Promise.all([
      collection.aggregate(neighborhoodStages).toArray(),
      collection.aggregate(histogramStages).toArray()
    ]);

    // $bucket leaves out empty ranges; add them back as zero so the bars line up.
    const countByStart = new Map(buckets.map(bucket => [bucket._id, bucket.listings]));
    const histogram = boundaries.slice(0, -1).map(start => ({
      min: start,
      max: start + step,
      listings: countByStart.get(start) || 0
    }));
    histogram.push({ min: boundaries.at(-1), max: null, listings: countByStart.get('over') || 0 });

    return res.json({
      city,
      currency: currencyByMarket[city],
      summary: { listings: summary.listings, avgPrice: summary.avgPrice, medianPrice: summary.medianPrice },
      neighborhoods,
      minListingsPerNeighborhood,
      histogram,
      pipelines: { summary: summaryStages, neighborhoods: neighborhoodStages, histogram: histogramStages }
    });
  } catch (error) {
    return reportDatabaseError(res, 'Insights could not be loaded. Check the MongoDB settings in .env.', error);
  }
});

app.get('/insights', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'insights.html'));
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
