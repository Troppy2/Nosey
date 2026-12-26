import { board, link, listing, node, note } from "./kit";
import type { SdVideo } from "./types";

export const newsSite: SdVideo = {
  title: "Follow a request on a news site",
  intro: "Millions of readers, a handful of editors. Let's follow one request, from the browser to our code and back.",
  chapters: [
    { name: "API", scenes: [listing("API",
      ["GET  /articles/{slug}", "Most requests are this one: read an article."],
      ["  public, Cache-Control: max-age=60", "It's public, and the same for everyone. So we allow it to be kept for a minute."],
      ["GET  /sections/{name}?page=2", "The next one lists a section, one page at a time."],
      ["", ""],
      ["POST /articles { title, body }", "Editors publish an article."],
      ["  editors only, needs a login", "That needs a login, and it's never cached."],
    )], sayThis: { quote: "Reads are public and heavy, writes are rare and private, so I'll treat them differently.", say: "Say why they differ: reads are public and heavy, writes are rare and private, so I'll treat them differently." } },
    { name: "High-level design", scenes: [board(
      ["A reader types the address. DNS turns the name into the closest CDN server.", node("read", "Reader", 0, 0), node("dns", "DNS", 0, 1), node("cdn", "CDN", 1, 0, "green"), link("read", "dns", "1"), link("read", "cdn", "2", "green")],
      ["If the CDN has the article, it answers, and we never hear about it. That's most readers.", note("a hit: the reader is done, close to home")],
      ["If not, the request comes to our load balancer. Its job is to pick a healthy web server.", node("lb", "Load\nbalancer", 2, 0), link("cdn", "lb", "3"), note("a miss: come to us", "ink")],
      ["Any web server will do, because they keep nothing about you.", node("web", "Web\nservers", 3, 0), link("lb", "web", "4")],
      ["The web server looks in its cache, and only then in the database.", node("cache", "Cache", 3, 1, "green"), node("db", "Database", 2, 1, "blue"), link("web", "cache", "5", "green"), link("web", "db", "6", "blue")],
    )], sayThis: { quote: "Each box is there to stop work reaching the next one.", say: "One sentence explains the whole picture: each box is there to stop work reaching the next one." } },
    { name: "Full design", scenes: [board(
      ["Here's all of it. A reader goes to the CDN, and usually gets the article right there.", node("read", "Reader", 0, 0), node("cdn", "CDN", 1, 0, "green"), link("read", "cdn", "1", "green")],
      ["A miss goes through the load balancer to a web server, then the cache, then the database. On the way back, the CDN keeps a copy.", node("lb", "Load\nbalancer", 2, 0), node("web", "Web\nservers", 3, 0), node("cache", "Cache", 3, 1, "green"), node("db", "Database", 3, 2, "blue"), link("cdn", "lb", "2"), link("lb", "web", "3"), link("web", "cache", "4", "green"), link("cache", "db", "5", "blue")],
      ["Now an editor publishes. It goes through the same load balancer, and is saved in the database.", node("edit", "Editor", 1, 1, "red"), link("edit", "lb", "6", "red")],
      ["Then we clear that article from the cache and the CDN, so readers see the new one in seconds.", note("publish: save it, then clear the old copies", "red")],
      ["So readers are served near home, our servers see only a little, and news still travels fast."],
      ["Compare it with yours. Can you say, in a few words, what each box is for?"],
    )] },
  ],
};
