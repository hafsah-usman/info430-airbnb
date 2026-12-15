# Prompt log

One line per request to the AI: date, the prompt, what it did. (The agent adds these; fix them if they are wrong.)

2026-12-14 — “Budget traveler planning a city trip: search and filter listings by city with a max price slider, and save listings to a trip list.” Built CityStay's city-and-price search page and API; database-backed trip saving is tracked in a separate feature commit.

2026-12-14 — “DB challenge: dashboard -> a /insights page with a chart fed by a MongoDB aggregation pipeline (e.g. avg price per neighborhood in a city, or price distribution histogram).” Added /insights with a city picker, an average-price-per-neighborhood bar chart ($group on address.government_area) and a price histogram ($bucket), all computed by MongoDB aggregation pipelines.

2026-12-14 — “why does this say try… other than that when its resolved, ensure these criteria are met [city and max-price search, saved trip list, MongoDB insights chart].” Clarified local currency, fixed currency labels, verified search and aggregation APIs, and identified the missing TEAM setting that still blocks saved trips.

2026-12-14 — “updating max price doesnt seem to be changing whats displayed? also like habe incree,ents of 2 or smth cos mx seems to be 17 and make sure the max thing applies.” Made slider movement automatically refresh filtered listings, set two-unit steps, and verified results at different price caps.

2026-12-14 — “no i want the max of slider to be 30 we are team 10.” Set the price slider cap to 30 and configured TEAM=team10 for the trip collection.
