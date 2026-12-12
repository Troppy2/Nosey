# Design a URL shortener (Bitly)

A URL shortener turns a long link into a short one, such as a short domain
followed by seven characters, and sends anyone who opens the short link to the
original. It is the classic first system design question because the
functionality is tiny, so the whole interview is about the parts that matter:
generating unique codes, serving an enormous number of redirects quickly, and
storing billions of rows. This walkthrough follows the interview framework one
phase at a time.

## 1. Requirements

Functional, kept to the core:
- A user submits a long URL and gets back a short one.
- Opening the short URL redirects to the long URL.
- Optional, worth naming then parking: custom aliases, expiry dates, click
  analytics.

Non-functional, made concrete:
- Codes are unique: two long URLs never share a short one.
- Redirects are fast, well under 100 ms, because a person is waiting.
- Redirects are highly available. Creating links can tolerate a little more
  latency; a broken redirect breaks every page that embedded it.
- Scale: Alex Xu's version assumes 100 million new links a day and ten reads for
  every write.

## 2. Estimates

100 million writes a day is about 1,160 writes a second. At ten reads per
write, about 11,600 redirects a second, more at peak. Over ten years that is
365 billion links; at around 100 bytes each, roughly 365 TB. Two conclusions
follow: reads dominate, so the redirect path gets the attention, and the data
outgrows one machine eventually, so the store must be able to partition.

How long must a code be? With the characters 0 to 9, a to z and A to Z there
are 62 choices per character. 62 to the 6th is about 57 billion, too few;
62 to the 7th is about 3.5 trillion, comfortably more than 365 billion. Seven
characters it is.

## 3. Core entities and API

The main entity is a Link: short code, long URL, created at, optional
expiry and owner. The API is two endpoints:
- POST /links with the long URL (and optionally a custom alias and expiry)
  returns the short URL.
- GET /{code} returns an HTTP redirect to the long URL, or 404.

The redirect status is a real decision. A 301 means "moved permanently", so
browsers cache it and later clicks never reach you: less load, but no click
counts. A 302 means "temporary", so every click comes back to your servers:
more load, but you see every click for analytics. Bitly-style products usually
pick 302.

## 4. High-level design

Client, load balancer, a stateless service, and a key value store keyed by
short code. Create: generate a code, store code to long URL, return it.
Redirect: look up the code, return the redirect. Lookups are by exact key and
nothing joins, so a key value store or a simple indexed table both fit.

## 5. Deep dives

**Generating codes.** Two families.

Hash the long URL (MD5 or similar) and keep the first seven characters. The
same long URL always maps to the same code, which deduplicates for free, but
truncating a hash creates collisions. Resolving them means checking the store
and retrying with a salt, an extra read on every create; a Bloom filter can
make the "definitely new" check cheap.

Or give every link a unique number and write it in base 62. No collisions by
construction, and codes start short. The cost moves to generating unique
numbers at 1,000 a second across many servers. A single database counter
works but is a bottleneck and a single point of failure. A common fix is to
have a central counter, such as Redis INCR, hand each server a block of a
thousand numbers at a time, so it is touched once per thousand links. Sequential
codes are guessable, so if enumerating links is a concern, shuffle the number
with a reversible scramble before encoding.

**Fast redirects.** Reads outnumber writes heavily and popular links are very
popular, so put a cache such as Redis in front of the store, filled on read.
Links rarely change, so staleness is mostly a non-issue, except when a link is
deleted or expires, which should delete the cached key. A CDN or edge cache can
even serve redirects for the hottest codes.

**Scaling storage.** Hundreds of terabytes over the years means partitioning.
Short codes are effectively random after base 62, so partitioning by a hash of
the code spreads load evenly, and every redirect touches exactly one partition.
Replicas add read capacity and survive machine loss.

**Analytics without slowing redirects.** Never write a click row inside the
redirect. Emit an event to a queue or log and count asynchronously, so a slow
analytics store can never slow a redirect.

## 6. Trade-offs to say out loud

Hashing versus counters: deduplication and no coordination versus collision
handling. 301 versus 302: load versus analytics. Cache size versus hit rate.
Availability over strict consistency for redirects: a link created a second
ago may take a moment to appear everywhere, which is acceptable.

## Go deeper

Alex Xu, System Design Interview, chapter 8 (estimates, 301 versus 302, hash
with collision resolution versus base 62 conversion). In this track: caching
for the redirect path, consistent hashing for partitioning, and the unique ID
module in Unit 3 for the counter service. DDIA chapter 6 covers partitioning by
hash of key.
