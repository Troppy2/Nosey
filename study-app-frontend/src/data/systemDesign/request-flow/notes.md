# Request flow, load balancers and CDNs

Nearly every high-level design you draw starts with the same few boxes between
the user and your code. Knowing what each one does, and why it is there, lets
you draw them in seconds and spend your time on the parts of the problem that
are actually interesting.

## Following one request

A user types a domain into the browser. First the name has to become an
address: the browser asks DNS, a distributed directory usually run by a third
party, which answers with an IP address. That address is normally not a single
web server but a load balancer. The browser opens a connection to it, sends an
HTTP request, and the load balancer forwards the request to one of many
application servers over the private network. That server may read a cache or
a database, builds a response, and the response flows back the same way.
Images, scripts and videos referenced by the page come from somewhere else
entirely: a CDN close to the user.

## One server, then many

The first version of almost any product is one machine running the web server
and the database. When traffic grows you have two choices. Vertical scaling
means a bigger machine: simple, but it has a hard ceiling, and one machine is a
single point of failure; if it dies, the site is down. Horizontal scaling means
more machines, which needs something to spread traffic across them.

## Load balancers

A load balancer receives every request on a public address and passes it to a
healthy server in a pool, talking to those servers on private addresses that
the internet cannot reach. That gives you three things at once. Capacity: add
servers to the pool and the balancer starts using them. Availability: it runs
health checks and stops sending traffic to a server that fails them, so one
dead machine is invisible to users. Security: the app servers are not exposed
directly.

How it picks a server matters. Round robin takes turns. Least connections sends
work to the least busy server, which suits requests of uneven cost. Hashing on
something in the request, such as a user id or the client address, sends the
same caller to the same server, which helps when a server keeps per-user state
in memory, at the price of uneven load when a few callers are very busy.

Balancers come in two broad kinds. A layer 4 balancer looks only at the network
connection and forwards packets; it is very fast and suits long-lived
connections such as WebSockets. A layer 7 balancer understands HTTP, so it can
route by path or header ("/api goes here, /images goes there"), terminate TLS,
and retry, at some extra cost per request. The balancer itself must not be a
single point of failure, so in practice it is a redundant pair or a managed
cloud service.

## Keep the web tier stateless

Spreading requests across servers only works if any server can handle any
request. If a user's login session lives in one server's memory, the next
request landing on a different server finds no session. Sticky sessions patch
this by pinning a user to a server, but they make adding and removing servers
awkward and lose sessions when a server dies. The better fix is to move state
out: keep sessions and other shared data in a database or a shared cache such
as Redis, so the web tier holds nothing and can grow or shrink freely,
including automatically with load.

## CDNs

A content delivery network is a fleet of servers spread around the world that
cache static content near users. The first request for an image in a region
misses, so the CDN fetches it from your origin, a web server or object storage,
and keeps it for as long as the origin's time to live says. Every later request
nearby is served from the edge, faster for the user and free of load for you.
The trade-offs: you pay for data transfer, so rarely requested files are not
worth caching; a long time to live means users may see an old version, so
assets are usually versioned in the file name rather than invalidated; and you
should plan for the CDN being down by letting clients fall back to the origin.

## Many regions

Users far from your data center pay for every round trip in latency, and one
data center is one big failure domain. Running in several regions with DNS that
routes each user to the nearest healthy one (often called geo routing) fixes
both, and opens hard problems you will meet in Unit 3: keeping data in sync
across regions.

## The interview angle

Draw client, DNS, load balancer and stateless app servers without being asked,
and say one sentence about each. Put static and media content behind a CDN.
Then move on quickly; interviewers rarely want a deep dive here unless the
problem involves real-time connections, where the layer 4 versus layer 7 choice
and sticky routing start to matter.

## Go deeper

Alex Xu, System Design Interview, chapter 1 (single server to load balancer,
stateless web tier, CDN workflow and considerations, multiple data centers).
DDIA chapter 1's discussion of scaling up versus scaling out explains why the
stateless tier is the easy part and the database the hard one.
