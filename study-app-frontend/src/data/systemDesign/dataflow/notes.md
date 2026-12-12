# Dataflow: databases, services and messages

Encoding answers how data becomes bytes. Dataflow asks who writes those bytes,
who reads them, and when. DDIA names three common ways data moves between
processes, and each one puts the compatibility problem from the previous module
in a slightly different place. They are also the three arrows you draw most
often on a whiteboard: a service writing to a database, a client calling a
service, and a service dropping a message on a queue.

## Through a database

A process that writes to a database encodes the data; a process that reads it
later decodes it. The reader may be a newer version of the same code, so you
need backward compatibility. During a rolling upgrade it may also be an older
version reading a value a newer one just wrote, so you need forward
compatibility too. There is a subtle trap: if old code reads a record with a
new field it does not know, changes something, and writes the record back, the
unknown field can be silently dropped. Code has to preserve what it does not
understand.

The deeper point is that data outlives code. You deploy new code in minutes,
but rows written five years ago are still in the table in the format of five
years ago. Rewriting a whole large table on every schema change is expensive,
so most databases let a new column simply appear as null in old rows, filled
in when read. The database ends up holding a history of every schema it has
had.

## Through services: REST and RPC

The most common dataflow over a network is a client asking a server: a browser
or mobile app calling an API, or one service calling another, which is the
microservice style. Each service exposes an API, and its team can deploy it
independently, which only works if old and new versions of clients and servers
keep understanding each other.

**REST** is not a protocol but a design approach built on HTTP: resources
identified by URLs, the standard verbs (GET, POST, PUT, DELETE), HTTP caching
and authentication for free. It is simple, debuggable with ordinary tools and
works from any language, which is why it is the default for public APIs.

**RPC**, remote procedure calls, tries to make calling a remote service look
like calling a local function. DDIA argues the illusion is flawed, because a
network call is different in kind. It can fail or time out for reasons that
have nothing to do with your request. After a timeout you do not know whether
the work happened, so retrying may do it twice unless the operation is made
idempotent, meaning doing it twice has the same effect as once. Latency varies
wildly. Arguments must be encoded rather than passed by reference, and the two
sides may be written in different languages. Modern frameworks such as gRPC
stop pretending: they make the remote call explicit, support streams, and use
an efficient binary encoding (Protocol Buffers for gRPC), which makes them a
good fit for traffic between your own services.

Evolution is simpler for services than for databases because you can assume
servers are upgraded before clients. So you need backward compatibility on
requests (new servers accept old requests) and forward compatibility on
responses (old clients accept new responses). For a public API you do not
control the clients at all, so you keep old versions alive, often with a
version number in the URL or a header.

## Through messages

The third option is asynchronous messaging. The sender hands a message to a
message broker (a queue or log such as RabbitMQ or Kafka) and moves on, and the
recipient processes it later. Compared with calling the service directly, a
broker buffers messages when the recipient is down or overloaded, redelivers
to a process that crashed mid-message, means the sender does not need to know
where recipients live, lets one message reach many consumers, and decouples
sender from receiver in time. The cost is that the sender usually gets no
reply, so the flow is one way. Because producers and consumers are deployed
separately, message formats need the same care: consumers must tolerate fields
they do not know, and a consumer that republishes a message must keep them.

## The interview angle

Choosing the arrow is a real design decision. Use a synchronous call (REST
outside, gRPC or REST inside) when the caller needs the answer to continue. Use
a queue when the work can happen later, can be retried, or fans out to several
consumers, such as sending notifications or processing an uploaded video. Say
which you picked and why. Mention idempotency whenever you add retries or a
queue that may deliver a message twice; interviewers listen for it.

## Go deeper in DDIA

Chapter 4, "Encoding and Evolution": Modes of Dataflow (pages 128 to 139),
covering dataflow through databases, through services (REST and RPC, and the
problems with remote procedure calls), and message-passing dataflow.
