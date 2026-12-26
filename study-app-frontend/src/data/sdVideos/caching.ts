import { board, link, node, note, points } from "./kit";
import type { SdVideo } from "./types";

export const productCache: SdVideo = {
  title: "Cache a busy product page",
  intro: "The page needs twenty thousand reads a second, and the database can do two thousand. Let's close that gap.",
  chapters: [
    { name: "Deep dive", scenes: [
      board(
        ["Start with the normal read. The web server asks the cache for the product.", node("web", "Web\nserver", 0, 1), node("cache", "Cache", 1, 1, "green"), link("web", "cache", "1", "green")],
        ["If it's there, we're done. That's a hit. A few hundred products take most of the traffic, so most reads end here.", note("hit: answer from the cache")],
        ["If it isn't, the web server reads the database, and fills the cache for the next person.", node("db", "Database", 0, 2, "blue"), link("web", "db", "2. on a miss", "blue"), note("miss: read the database, then fill the cache", "blue")],
        ["Now the number that matters. If ninety percent are hits, only two thousand a second reach the database. That's exactly what it can take.", note("20,000 x 10% = 2,000 a second", "ink")],
      ),
      points("Where the cache can fail you",
        ["A popular product expires: everyone misses at once", "Next, say how it breaks. A popular product expires, and thousands of people miss in the same moment. They all hit the database."],
        ["Fix: the first one refills, the rest wait", "The fix is that only the first one refills it, and the others wait a moment."],
        ["Add a little randomness to expiry times", "Also vary the expiry times a little, so they don't all run out together."],
        ["Memory is full: drop what nobody asked for", "When memory is full, drop whatever hasn't been used the longest. The popular ones stay."],
        ["A price changes: delete it from the cache", "And when a price changes, delete that product from the cache. A five minute limit catches it if the delete gets lost."],
      ),
    ], sayThis: { quote: "The cache helps until everyone misses together, so here is how I stop that.", say: "Say it before they ask: the cache helps until everyone misses together, so here is how I stop that." } },
    { name: "Trade-offs", scenes: [points("Say what each choice costs",
      ["Fill on a miss: simple, but one slow read", "Filling on a miss is simple, and we only store what people ask for. The cost is one slow read each time."],
      ["Delete on a change, don't update", "We delete on a change instead of updating. If two updates race, the wrong price could stay behind. A delete can't do that."],
      ["Short expiry: fresher, but more database reads", "A short expiry is fresher, but sends more reads to the database."],
      ["Checkout reads the real price", "A few seconds old is fine on the page. At checkout we read the real price from the database."],
    )] },
    { name: "Full design", scenes: [board(
      ["Here's the finished design. A shopper opens a product, and the web server checks the cache.", node("shop", "Shopper", 0, 0), node("web", "Web\nserver", 1, 0), node("cache", "Cache", 3, 0, "green"), link("shop", "web", "1"), link("web", "cache", "2. most reads", "green")],
      ["On a miss, only one request goes to the database, and it refills the cache.", node("db", "Database", 1, 2, "blue"), link("web", "db", "3. on a miss", "blue")],
      ["When an editor changes a price, we save it, and delete the cached copy. The next shopper gets the new one.", node("edit", "Editor", 3, 2), link("edit", "db", "4. new price"), link("edit", "cache", "5", "red")],
      ["So the cache takes eighteen thousand reads a second, the database keeps its two thousand, and prices stay right.", note("18,000 from the cache, 2,000 from the database")],
      ["Compare it with yours. Did you say how it fails, and not only how it helps?"],
    )] },
  ],
};
