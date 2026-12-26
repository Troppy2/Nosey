import { board, link, listing, node, note, points } from "./kit";
import type { SdVideo } from "./types";

export const rateLimiter: SdVideo = {
  title: "Design a rate limiter",
  style: "interview",
  intro: "Design a rate limiter for an API gateway. I'm the candidate, so listen to the order I take things in.",
  chapters: [
    {
      name: "Requirements",
      scenes: [
        points(
          "What I'd agree on first",
          ["For every request: allow it, or say no", "Let me restate it. For every request, we answer one question: allow it, or say no."],
          ["Limits per user and per endpoint", "Limits are set per user and per endpoint, like a hundred requests a minute for search."],
          ["Under 10 ms, 100,000 requests a second", "It adds less than ten milliseconds, at a hundred thousand requests a second."],
          ["One shared limit across all gateways", "There are many gateway servers, but one limit. You can't get more by hitting a different server."],
          ["May be a little off. Must never block everyone.", "Can it be slightly off? Letting a hundred and one through is fine. Taking the whole site down is not. I'd confirm that with you."],
        ),
      ],
    },
    {
      name: "Estimates",
      scenes: [
        points(
          "Only the numbers I'll use",
          ["10M active users x 100 bytes = 1 GB", "Ten million users at about a hundred bytes each is one gigabyte. That fits in memory."],
          ["100,000 checks a second = a few Redis servers", "A hundred thousand checks a second is roughly what one Redis server can do, so I'd plan for a few."],
        ),
      ],
    },
    {
      name: "API and data",
      scenes: [
        listing(
          "Interface",
          ["check(user_id, endpoint) -> allowed, retry_after", "This isn't a public API. The gateway asks one thing: is this user allowed on this endpoint?"],
          ["", ""],
          ["429 Too Many Requests", "When the answer is no, the caller gets a four twenty nine."],
          ["Retry-After: 12", "And a header saying how many seconds to wait, so good clients back off."],
          ["", ""],
          ["key:   user_id + endpoint", "In Redis, the key is the user plus the endpoint."],
          ["value: tokens, last_refill", "The value is how many tokens are left, and when we last topped it up."],
        ),
      ],
    },
    {
      name: "High-level design",
      scenes: [
        board(
          ["The first question is which method to use. I'd pick a token bucket. Every user has a bucket that refills steadily, and each request takes one token.", node("client", "Client", 0, 1), node("gate", "Gateway", 1, 1), link("client", "gate", "1"), note("token bucket: steady refill, one token per request", "ink")],
          ["The gateway checks the bucket in Redis, which every gateway shares.", node("redis", "Redis", 1, 2, "blue"), link("gate", "redis", "2", "blue")],
          ["If there's a token, the request goes on to the service.", node("svc", "Service", 3, 1, "green"), link("gate", "svc", "3. allowed", "green")],
          ["If not, we answer four twenty nine right here, and the service never feels it. The limits themselves come from a small rules store that each gateway keeps in memory.", node("rules", "Rules", 1, 0), link("rules", "gate"), note("empty bucket: 429 with Retry-After", "red")],
        ),
      ],
    },
    {
      name: "Deep dive",
      scenes: [
        points(
          "What an interviewer will push on",
          ["Read, then write is a race: do it in one step", "Here's the classic trap. Two gateways read one token left, and both allow. So reading and taking happen in one atomic step inside Redis, with a small script."],
          ["Redis is down: fail open, and raise an alarm", "What if Redis is down? I'd let requests through and raise an alarm. A missing limit is better than a dead site. For logins I'd do the opposite, and block."],
          ["Split users across servers by user id", "To scale, I split the keys by user id, so each Redis server holds some of the users."],
          ["One very busy key: count locally, sync often", "If one customer is enormous, gateways can count locally and sync a few times a second."],
        ),
      ],
    },
    {
      name: "Trade-offs",
      scenes: [
        points(
          "What I chose, and what it costs",
          ["Token bucket over a fixed window", "A fixed window is simpler, but lets double through at the edge of a minute. A bucket allows short bursts, and still holds the average."],
          ["Shared store over counting on each server", "Counting on each server is faster, but the limit would grow with every server we add."],
          ["Several regions: a separate limit in each", "Across regions I'd keep a separate limit in each. Asking another continent would break our ten milliseconds."],
        ),
      ],
    },
    {
      name: "Full design",
      scenes: [
        board(
          ["Let me pull it together. Every request reaches a gateway, which already knows the rules.", node("client", "Client", 0, 1), node("gate", "Gateway", 1, 1), node("rules", "Rules", 1, 0), link("client", "gate", "1"), link("rules", "gate")],
          ["It takes one token from the shared bucket in Redis, in a single step.", node("redis", "Redis", 1, 2, "blue"), link("gate", "redis", "2. take 1", "blue")],
          ["With a token, the request reaches the service. Without one, the client gets a four twenty nine, and knows when to try again.", node("svc", "Service", 3, 1, "green"), link("gate", "svc", "3. allowed", "green"), note("no token: 429 with Retry-After", "red")],
          ["If Redis fails, we let traffic through and wake someone up. So it's fast, it's shared, and it can never take the site down. Shall I go deeper anywhere?", node("alarm", "Alarm", 3, 2, "red"), link("redis", "alarm", "if down", "red")],
        ),
      ],
    },
  ],
};
