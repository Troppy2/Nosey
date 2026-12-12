# Back-of-the-envelope estimates

An estimate in a system design interview is a few lines of rough arithmetic
that tell you which design you need. Will one database hold five years of data?
Can one server take the peak traffic? Does the whole working set fit in a cache?
You are not trying to be precise. You are trying to land within a factor of ten
or so, quickly and out loud, so the numbers can justify the boxes you draw.

The interviewer cares about the process more than the result. Rounded numbers,
stated assumptions and labelled units are what earn credit. Precise arithmetic
is wasted time.

## Numbers worth knowing

**Powers of two.** A thousand is about 2 to the 10th, a kilobyte. A million is
a megabyte, a billion a gigabyte, a trillion a terabyte, and a thousand
terabytes a petabyte. One plain ASCII character is one byte.

**Time.** A day has 86,400 seconds. Round it to 100,000. A month is about 2.5
million seconds and a year about 30 million. That single rounding turns "per
day" into "per second" in your head: divide by a hundred thousand.

**Latency, by order of magnitude.** Reading memory takes nanoseconds. A
round trip inside one data center takes around half a millisecond. A random
read from a spinning disk takes milliseconds, which is why systems avoid disk
seeks. A packet across an ocean and back takes over a hundred milliseconds.
The exact figures date quickly; the ratios do not. Memory is far faster than
disk, the network inside a building is far faster than the network between
continents, and compressing data before sending it is usually worth the CPU.

**Availability in nines.** 99% uptime allows about three and a half days of
downtime a year. 99.9% allows under nine hours. 99.99% allows under an hour,
and 99.999% about five minutes. Each extra nine costs far more to build than the
last, so a requirement of "five nines" is a design decision, not a slogan.

## The usual calculations

**Traffic.** Start from users, not from requests. Say 100 million daily active
users who each create 1 item a day: 100 million writes a day, divided by
100,000 seconds, is about 1,000 writes per second. If each user also reads 100
items a day, reads are 100,000 per second. Peak is commonly taken as two to
three times the average. The read to write ratio you just found (100 to 1 here)
is often the most useful number of the whole exercise, because it tells you
whether to optimize for reads or writes.

**Storage.** Multiply writes per day by the size of one item by the retention
period. 100 million items a day at 1 kilobyte each is 100 gigabytes a day,
roughly 36 terabytes a year. Media changes everything: if one item in ten
carries a 1 megabyte image, that alone is 10 terabytes a day. Say which part
dominates and estimate only that.

**Bandwidth.** Requests per second times response size. 100,000 reads per
second at 10 kilobytes each is a gigabyte per second leaving your servers,
which already points at a CDN or a cache in front of the origin.

**Memory for a cache.** Caches usually follow the rule that a small fraction of
items get most of the reads. Caching the hottest 20% of a day's reads is a
common starting assumption: 20% of 100 gigabytes is 20 gigabytes, which fits
comfortably in memory on one large machine.

**Servers.** Divide peak requests per second by what one server can handle. If
you assume a few thousand simple requests per second per server, 100,000 reads
per second needs a few dozen servers. State the per-server figure as an
assumption, because it depends entirely on how much work a request does.

## How to do it in the room

- Write your assumptions on the board before you compute. You will refer back
  to them, and the interviewer can correct them early.
- Round aggressively. "99,987 divided by 9.1" is "100,000 divided by 10".
- Label every unit. A bare "5" is useless three lines later; "5 TB" is not.
- Only estimate what decides something. If the answer would not change the
  design, skip it and say why.
- Say what the number means: "36 TB a year will not fit on one machine for
  long, so we will need to partition the data."

## The interview angle

Most candidates either skip estimates or bury the interview in them. Do the two
or three that matter, usually traffic, storage and the read to write ratio, in
about three minutes, then use them later: "we are at 100,000 reads a second,
which is why this cache is here." An estimate that is never used again was a
waste of time.

## Go deeper

Alex Xu, System Design Interview, chapter 2 (powers of two, latency numbers,
availability tables, and a worked Twitter-style estimate). DDIA chapter 1 shows
how to describe load with load parameters, the same idea seen from the
engineering side.
