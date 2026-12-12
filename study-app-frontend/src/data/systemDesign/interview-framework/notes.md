# The interview framework

A system design interview hands you a vague prompt, "design a URL shortener",
and forty five minutes. Nobody expects you to rebuild a product that took
hundreds of engineers years to make. The interviewer is watching how you work:
whether you ask before you build, whether your design follows from what you
asked, whether you can say why you chose one thing over another, and whether
you can be steered without getting defensive. The final diagram matters less
than the path you took to it.

Because the prompt is open ended, the biggest risk is not a wrong answer. It is
running out of time with half a design, or spending twenty minutes on one box
nobody asked about. A framework fixes that. It is a fixed order of steps you
walk through every time, so the interviewer always knows where you are, and so
you always know what comes next.

## The steps

**1. Requirements, about five minutes.** Split them into two lists. Functional
requirements are what users can do: "users can create a short link", "users
are redirected when they open one". Keep this to the three or so features that
define the product and say out loud which ones you are leaving out.
Non-functional requirements are the qualities the system needs: how many users,
how fast a request must return, whether it must stay up when a machine dies,
whether a user may briefly see stale data. Make these concrete ("redirects
under 100 ms", "availability over consistency for reads"), because they decide
every choice later. If the interviewer will not give you a number, state an
assumption and write it down.

**2. Estimates, only where they decide something.** A quick calculation of
requests per second, storage over a few years, or bandwidth tells you whether
one database is enough or whether you need to shard. Do the math that changes
the design and skip the rest. The next module covers how.

**3. Core entities, a couple of minutes.** List the nouns the system stores:
User, Link, Click. You do not need every column yet. This gives you shared
vocabulary for the API and the diagram.

**4. API, about five minutes.** Write the endpoints the functional requirements
need, one or two per feature: "POST /links with a long URL returns a short
code", "GET /{code} redirects". Say who is calling and what they get back. The
API is the contract the rest of the design has to honour.

**5. High-level design, ten to fifteen minutes.** Draw the boxes that make each
endpoint work: client, load balancer, service, database, maybe a cache. Walk a
request through the diagram, one functional requirement at a time, and add the
data model (the fields each entity really needs, and where they live) as you
go. Aim for a design that works, not one that scales yet. Ask the interviewer
whether this matches what they had in mind before you go deeper.

**6. Deep dives, ten to fifteen minutes.** Now revisit the non-functional
requirements one by one and show where the simple design breaks. Reads too
heavy? Add a cache or replicas. Writes too heavy? Partition. Need links to be
unique under concurrency? Explain how. Each change should name the requirement
it serves and the trade-off it brings. A senior candidate is expected to lead
this part; a junior one can let the interviewer pick the topics.

**7. Wrap up, a few minutes.** Recap the design in a sentence or two, name the
bottleneck you would attack next, and mention how you would monitor it and what
happens when a component fails. Never claim the design is perfect.

## What interviewers score

The rows Nosey grades your designs on follow the steps: requirements,
estimates, API, data model, high-level design, deep dive and scaling,
trade-offs, and communication. Communication runs through all of them: think
out loud, check in after each step, and treat the interviewer as a teammate
rather than an examiner.

## Common mistakes

- Jumping to a solution before the requirements are clear. A fast answer to the
  wrong problem earns nothing.
- Over-engineering. Adding Kafka, sharding and three caches to a system that
  needs one database is a red flag, not a strength. Every component should
  answer a requirement.
- Going deep too early. Spending fifteen minutes on a hashing scheme before the
  end-to-end flow exists leaves you with no design at the end.
- Thinking in silence. If the interviewer cannot hear your reasoning, it did not
  happen.
- Being stubborn. When the interviewer pushes back, they are usually pointing at
  something. Engage with it.

## The interview angle

Memorize the order, not the content. With the steps fixed, every new prompt
becomes the same exercise: ask, estimate, name the nouns, write the contract,
draw it working, then make it hold up. Practise by timing yourself on the case
studies in this track and watching how much time each step really takes.

## Go deeper

Alex Xu, System Design Interview, chapter 3 (a four-step version of this
process, with a time budget for each step). DDIA chapter 1 explains why the
non-functional requirements matter so much; it is the next unit's first module.
