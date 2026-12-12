# Reliability, scalability and maintainability

Almost every system design prompt hides the same three questions. Will it keep
working when things break? Will it keep up when load grows? Will people still
be able to run and change it a year from now? DDIA opens with these three
because every technique in the rest of the book, replication, partitioning,
transactions, streams, exists to serve one of them. In an interview they are
your non-functional requirements, so it pays to be precise about what each
word means.

## Reliability: working correctly when things go wrong

A system is reliable if it keeps doing what users expect even when parts of it
fail. The parts that go wrong are called faults. A fault is one component
deviating from its spec: a disk dies, a process crashes. A failure is the whole
system stopping its service to the user. The goal is not to prevent every
fault, which is impossible, but to stop faults turning into failures. A system
that does that is fault tolerant.

DDIA sorts faults into three kinds.

**Hardware faults.** Disks crash, memory goes bad, someone unplugs the wrong
cable. They feel rare on one machine but are routine at scale: hard disks have
a mean time to failure of roughly 10 to 50 years, so a cluster of 10,000 disks
should expect about one dead disk a day. The classic answer is redundancy in
the hardware, RAID and dual power supplies. As systems grew, the answer moved
into software: design so any single machine can be lost without the service
noticing, which also lets you patch machines one at a time.

**Software errors.** These are worse because they are correlated. A bug that
crashes on a particular input crashes every server that sees that input. A
runaway process starves a shared resource. A dependency slows down and the
slowness cascades. There is no quick fix; careful testing, process isolation,
letting processes crash and restart, and monitoring that checks the system's
own guarantees all help.

**Human errors.** Studies of large services found configuration mistakes by
operators were a leading cause of outages, ahead of hardware faults. Good
designs make the right thing easy and the wrong thing hard, provide sandboxes
to experiment safely, test thoroughly, make rollback quick, roll changes out
gradually, and monitor closely so mistakes are caught early.

One counterintuitive technique: cause faults on purpose. Netflix's Chaos
Monkey kills processes at random so the recovery paths are exercised all the
time rather than discovered broken during a real incident.

## Scalability: coping with growth

"Is it scalable?" has no yes or no answer. The useful question is: if load
grows in a particular way, how do we keep performance acceptable?

First describe load with load parameters, the few numbers that matter for your
system: requests per second, read to write ratio, concurrent users, cache hit
rate. DDIA's example is Twitter in 2012. Posting averaged 4.6 thousand tweets a
second; reading home timelines ran at 300 thousand a second. Twitter first built
timelines on read by joining over everyone a user follows, which could not
keep up. It switched to doing the work on write, pushing each new tweet into
every follower's cached timeline, because reads outnumber writes by about two
orders of magnitude. That made posting expensive: one celebrity with over 30
million followers means 30 million writes per tweet. The final design is a
hybrid that fetches celebrities' tweets at read time. The key load parameter
turned out to be the distribution of followers per user.

Then describe performance. For an online service that means response time,
and a single average hides too much. Sort the response times and use
percentiles. The median, or p50, says what a typical user sees. The p95, p99 and
p999 show the tail: the slowest requests, which often belong to the users with
the most data and so the most valuable ones. Tail latency gets worse when one
user request fans out to many backend calls, since the whole request waits for
the slowest call. Service level objectives are usually written in percentiles,
such as a median under 200 ms and a p99 under 1 second.

To handle more load you can scale up, buying a bigger machine, or scale out,
spreading work across many machines in a shared-nothing setup. Stateless
services scale out easily; stateful databases do not, which is why the common
advice was to keep the database on one node until cost or availability forced
otherwise. Expect to rethink the architecture at every order of magnitude of
growth. There is no generic scalable architecture: a system for 100,000 small
requests a second looks nothing like one for 3 huge requests a minute, even at
the same throughput.

## Maintainability: the cost that lasts

Most of the cost of software is in keeping it running and changing it, not in
writing it. DDIA names three goals. Operability: make life easy for the
people running the system, with good monitoring, sane defaults and
predictable behaviour. Simplicity: remove accidental complexity, the kind that
comes from the implementation rather than the problem, usually through good
abstractions. Evolvability: make future change easy, because requirements
always move.

## The interview angle

Turn vague words into numbers. "Highly available" becomes a nines target.
"Fast" becomes a p99. "Scalable" becomes the load parameter you expect to grow
and the design change it forces. When you add redundancy, say which fault it
tolerates. When you mention Twitter's fan-out trade-off, you are previewing the
news feed case study later in this track.

## Go deeper in DDIA

Chapter 1, "Reliable, Scalable, and Maintainable Applications": Reliability
(pages 6 to 10), Scalability with the Twitter example and percentiles (pages 10
to 18), Maintainability (pages 18 to 22).
