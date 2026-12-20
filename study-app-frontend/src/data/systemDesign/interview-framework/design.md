**Requirements.** Create a poll with a question and 2 to 6 options, share it by link, let people vote once each, show live results. Out of scope: login, comments, scheduling.
Non-functional: results fresh within a couple of seconds, a vote must never be lost, a poll can go viral (about 50,000 votes in an hour), one vote per person is enforced.

**API.** POST /polls with the question and options returns the poll id and a share link. GET /polls/{id} returns the question, options and current counts. POST /polls/{id}/votes with the option id casts a vote and returns 409 when this voter already voted. The voter is identified by a signed cookie or user id sent with the request.

**Data model.** Poll: id (primary key), question, created_at. Option: poll_id, option_id, text. Vote: poll_id, voter_id, option_id, with a unique key on (poll_id, voter_id) so a second vote fails at the database. Running counts per option live next to the options and are incremented in the same transaction as the vote.

**Communication.** Requirements first, then the API that satisfies each one, then the data it needs, and the unique key is called out as the reason a double vote cannot happen.
