import { board, link, listing, node, note, points } from "./kit";
import type { SdVideo } from "./types";

export const sessionRing: SdVideo = {
  title: "Spread sessions across a cluster",
  intro: "Servers come and go every week, and nobody should get logged out. Let's see how.",
  chapters: [
    { name: "Data model", scenes: [
      listing("What we store",
        ["key:   session_id", "The data is simple. The key is the session id."],
        ["value: user_id, a few small fields", "The value is the user, and a few small fields."],
        ["expires after 30 minutes", "And it expires, let's say after thirty quiet minutes."],
        ["", ""],
        ["get(session_id), set(session_id), nothing else", "We only ever look it up by id. No searches and no joins, so a key value store is enough."],
      ),
      points("Which server has my session?",
        ["Hash the id to a spot on a ring", "Now, which server holds it? Picture a ring of numbers. Hash the session id, and it lands on a spot."],
        ["Servers sit on the same ring", "The servers are hashed onto the same ring."],
        ["Walk forward to the first server", "From your spot, walk forward. The first server you meet has your session."],
      ),
    ], sayThis: { quote: "Every access is by session id, so the key alone can tell me the server.", say: "Say this: every access is by session id, so the key alone can tell me the server." } },
    { name: "Deep dive", scenes: [points("What happens when servers change",
      ["id mod N: add one server, almost every key moves", "Why not just divide by the number of servers? Because when that number changes, almost every session points to a different server. Everyone is logged out."],
      ["On the ring: only about 1 in N moves", "On the ring, a new server only takes the piece just before it. With ten servers, that's about a tenth of the sessions."],
      ["One spot each is unfair", "There are two problems left. With one spot each, some servers get a big piece and some get a small one. And when one dies, a single neighbour gets everything."],
      ["So give every server about 100 spots", "So give each server a hundred spots, spread around. The pieces even out, and a dead server's work is shared by all."],
      ["Keep a copy on the next server", "But moving isn't saving. When a server dies, its sessions are gone, unless the next server on the ring already has a copy. So we keep two."],
    )], sayThis: { quote: "Losing one server moves about one in N sessions, and a copy means nobody logs in again.", say: "Put it in one sentence: losing one server moves about one in N sessions, and a copy means nobody logs in again." } },
    { name: "Full design", scenes: [board(
      ["Let's put it together. You make a request, with your session id.", node("user", "User", 0, 1), node("web", "Login\nservice", 1, 1), link("user", "web", "1")],
      ["The login service hashes the id, looks at the ring, and knows which server to ask.", node("ring", "Ring map", 1, 0, "blue"), link("web", "ring", "2", "blue"), note("hash the id, walk forward, first server wins", "blue")],
      ["Say it's server B. It answers, and server C, next on the ring, keeps a copy.", node("a", "Server A", 3, 0), node("b", "Server B", 3, 1, "green"), node("c", "Server C", 3, 2), link("web", "b", "3. get session", "green"), link("b", "c", "copy")],
      ["Now B dies. The ring map drops it, your id lands on C, and C already has your session.", link("web", "c", "4", "red"), note("B is gone: C answers, nobody logs in again", "red")],
      ["So servers can come and go every week. Only a small piece moves, and people stay logged in."],
      ["Compare it with yours. Did you say what happens to the sessions on the server that died?"],
    )] },
  ],
};
