**Requirements.** Create a short link for a long URL; opening it redirects.
Non-functional: unique codes, redirects well under 100 ms, redirects highly
available (availability over strict consistency), 100M creates a day.

**Estimates.** About 1,200 creates a second and 12,000 redirects a second on
average, more at peak. 365 billion links over ten years at about 100 bytes is
roughly 365 TB. Seven base 62 characters give about 3.5 trillion codes.

**API.** POST /links with the long URL (optional alias, expiry) returns the
short URL. GET /{code} returns a 302 redirect, or 404.

**Data model.** Link: code (primary key), long_url, created_at, owner_id,
expires_at. Stored in a key value store or a table keyed by code.

**High-level design.** Clients, load balancer, stateless app servers, a Redis
cache for code to URL, and the link store. A counter service hands out blocks
of ids; clicks go to a queue for analytics.

**Deep dive.** Codes: unique id from the counter (each server takes a block of
1,000 at a time), encoded in base 62, optionally scrambled so codes are not
guessable. Redirects: cache-aside in Redis, invalidated on delete or expiry;
replicas for reads. Storage: partition by hash of the code so each redirect hits
one partition. Analytics: emit click events asynchronously, never inside the
redirect.

**Trade-offs.** Counter plus base 62 over hashing: no collision checks, at the
cost of a coordination service. 302 over 301: every click is seen for
analytics, at the cost of more load. Eventual consistency for new links is
acceptable for a far more available redirect path.
