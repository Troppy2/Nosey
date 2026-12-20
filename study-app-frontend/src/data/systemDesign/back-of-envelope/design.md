**Requirements.** Upload a photo, view photos in a feed. Non-functional: photos are never lost, feed images load fast worldwide, and the design has to be sized before anyone picks a database.

**Estimates.** Assumptions: 20M daily users, 1 upload and 50 views each, 2 MB per stored original, 200 KB per viewed thumbnail.
- Uploads: 20M a day / 86,400 s is about 230 a second on average, about 700 at a 3x peak.
- Views: 20M x 50 = 1B a day, about 11,600 a second. Reads outnumber writes 50 to 1, so reads decide the design.
- Storage: 20M x 2 MB = 40 TB a day, about 15 PB a year. This needs object storage, not a database.
- Bandwidth out: 11,600 x 200 KB is about 2.3 GB a second, which is why a CDN is required rather than serving from origin.
Used later: object storage for originals, a CDN for thumbnails, and a plan to add 40 TB of capacity a day.
