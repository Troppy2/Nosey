# Encoding and schema evolution

Inside a running program, data lives in objects, lists and hash maps, full of
pointers into memory. The moment it has to leave the process, to be written to
a file, stored in a database or sent over the network, it must be turned into a
self-contained sequence of bytes. That translation is called encoding (or
serialization), and the reverse is decoding. It sounds like plumbing, but the
format you pick decides how easily your system can change.

## Why change is the hard part

Applications change, and their data changes with them: a new field, a renamed
one, a field that is no longer needed. In a large system you cannot change
everything at once. Servers are upgraded a few at a time in a rolling upgrade
so the service never goes down, and users update their mobile apps whenever
they feel like it. So for a while, old code and new code run side by side, and
both must cope with data written by the other.

That gives two directions of compatibility. **Backward compatibility**: newer
code can read data written by older code. This is usually easy, because the
author of the new code knows the old format. **Forward compatibility**: older
code can read data written by newer code. This is harder, because old code has
to ignore additions it has never heard of, without losing them.

## Formats

**Language-specific formats**, such as Java serialization or Python's pickle,
are convenient and a trap. They tie the data to one language, decoding them can
be made to run arbitrary code (a classic security hole), and they handle
versioning and efficiency poorly. Use them only for short-lived data inside one
process.

**JSON, XML and CSV** are text, readable and supported everywhere, which makes
them the default for data exchanged between organisations. They have sharp
edges. JSON cannot tell an integer from a floating point number, and integers
above 2 to the 53rd lose precision in JavaScript; Twitter's API returns tweet
ids twice, once as a number and once as a string, for exactly this reason. None
of them handle binary data, so bytes are base64 encoded, which grows them by
a third. Schemas exist but are optional, so most code hardcodes the format.

**Binary formats with a schema**, Protocol Buffers, Thrift and Avro, are
built for change. DDIA encodes the same small record each way: 81 bytes as
JSON, 66 as MessagePack (binary JSON), 33 with Protocol Buffers and 32 with Avro.
The savings come from leaving field names out of the data.

## How Protocol Buffers and Thrift evolve

The schema gives every field a number, its tag, and the encoded data carries
tags instead of names. That is the whole trick. You can rename a field freely,
because the name is never written. You can add a field with a new tag number:
old code meets an unknown tag, skips it using the length information, and
keeps working, which is forward compatibility. New code reading old data finds
the field missing, which is backward compatible as long as the new field is
optional or has a default. A new field can never be required, or new code
would fail on old records. You can remove a field only if it was optional, and
its tag number can never be used again, since old data with that tag still
exists somewhere.

## How Avro evolves

Avro has no tags at all: the bytes are just values in order, which only make
sense next to the schema that wrote them. So decoding uses two schemas, the
writer's schema the data was written with and the reader's schema the current
code expects. The library lines them up by field name. A field only the writer
has is ignored; a field only the reader has is filled from the reader's default.
To keep both directions of compatibility you may only add or remove fields that
have a default. The reader learns the writer's schema from the file header, a
version number stored with each record, or a schema registry. Because nothing
depends on hand-assigned numbers, Avro suits schemas generated automatically,
for example one per database table.

## The interview angle

Encoding rarely gets a deep dive of its own, but it shows up in three places.
When you design an API, say how it will evolve: add optional fields, never
reuse or repurpose old ones. When you put data on a queue or in a log that
other teams consume, mention a schema with a registry so producers and
consumers can be upgraded independently. And when you talk about rolling
deploys or mobile clients, say that you need both directions of compatibility,
because old and new versions will meet.

## Go deeper in DDIA

Chapter 4, "Encoding and Evolution": Formats for Encoding Data (pages 112 to
128), covering language-specific formats, JSON and its relatives, Thrift and
Protocol Buffers field tags and schema evolution, Avro's writer's and reader's
schemas, and the merits of schemas.
