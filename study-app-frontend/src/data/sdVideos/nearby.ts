import { board, link, listing, node, note, points } from "./kit";
import type { SdVideo } from "./types";

export const nearbyPlaces: SdVideo = {
  title: "Design nearby places",
  style: "interview",
  intro: "Design something like Yelp. I'm the candidate, and I'll think out loud the whole way.",
  chapters: [
    {
      name: "Requirements",
      scenes: [
        points(
          "What I'd agree on first",
          ["Find places near me, by distance and category", "First, what are we building? You search near a point, within some distance, maybe only for coffee."],
          ["See a place and its rating, leave a review", "You open a place, see its rating, and you can leave a review."],
          ["100 million places, mostly searches", "There are a hundred million places, and far more searching than writing. That tells me to design for reads."],
          ["Fast search. A new review can take a minute.", "Search should feel instant. A new review can take a minute to change the rating. Does that sound right?"],
        ),
      ],
    },
    {
      name: "Estimates",
      scenes: [
        points(
          "Only the numbers I'll use",
          ["100M places x 1 KB = 100 GB", "A hundred million places at one kilobyte each is a hundred gigabytes. That's one database with copies. I don't need to split it yet."],
          ["100M searches a day = about 1,200 a second", "If we get a hundred million searches a day, that's about twelve hundred a second, and several times that at lunch."],
        ),
      ],
    },
    {
      name: "API and data",
      scenes: [
        listing(
          "API",
          ["GET  /places?lat=&lng=&radius=&category=", "The main request is the search: a point, a distance, and a category."],
          ["GET  /places/{id}", "Then one place, with its rating."],
          ["POST /places/{id}/reviews { stars, text }", "And a review."],
          ["", ""],
          ["Place:  id, name, category, lat, lng, geohash,", "Each place stores its position, and also a geohash. I'll explain that in a second."],
          ["        rating_avg, rating_count", "It carries its average and count, so a search never adds up reviews."],
          ["Review: place_id, user_id, stars, text", "A review belongs to one user and one place, and that pair is unique."],
        ),
      ],
    },
    {
      name: "High-level design",
      scenes: [
        board(
          ["You search. The app sends your position to the search service.", node("app", "App", 0, 0), node("search", "Search\nservice", 1, 0), link("app", "search", "1")],
          ["It looks in the cache first, because busy areas are asked for all day.", node("cache", "Cache", 2, 0, "green"), link("search", "cache", "2", "green")],
          ["If it isn't there, it asks a read copy of the database, using the geohash index.", node("copy", "Read\ncopy", 1, 1, "blue"), node("db", "Main\ndatabase", 2, 1), link("search", "copy", "3", "blue"), link("db", "copy")],
          ["Reviews go a different way. They're saved in the main database, and a worker updates the average afterwards.", node("rev", "Review\nservice", 0, 2), node("work", "Rating\nworker", 2, 2), link("app", "rev"), link("rev", "db"), link("work", "db"), note("searches read copies, reviews write the main one", "ink")],
        ),
      ],
    },
    {
      name: "Deep dive",
      scenes: [
        points(
          "How do you find what's near?",
          ["An index on lat and lng alone is slow", "The heart of this is finding what's near. An ordinary index on latitude gives a strip around the whole planet. That's far too many rows."],
          ["Geohash: the map as named squares", "So I cut the map into squares, and give each a short name. That's a geohash. Places close together usually share the start of their name, so an index finds them fast."],
          ["Edge of a square: also search the 8 neighbours", "The trap is the edge. A cafe across the street can sit in another square. So I search my square and its eight neighbours, then remove what's too far."],
          ["Crowded city: smaller squares", "Downtown one square may hold thousands of places, so I'd use smaller squares there. A quadtree does that for you."],
        ),
      ],
    },
    {
      name: "Trade-offs",
      scenes: [
        points(
          "What I chose, and what it costs",
          ["Geohash over a quadtree", "I chose a geohash because it's just text in a normal index. A quadtree fits crowded cities better, but it's one more thing to run."],
          ["Stored average over counting live", "Storing the average means it can be a minute old, but every search stays fast."],
          ["Read copies can lag a second", "Read copies can be a second behind. For restaurants, nobody minds."],
        ),
      ],
    },
    {
      name: "Full design",
      scenes: [
        board(
          ["To sum up. You search near you, and popular areas come straight from the cache.", node("app", "App", 0, 0), node("search", "Search\nservice", 1, 0), node("cache", "Cache", 2, 0, "green"), link("app", "search", "1"), link("search", "cache", "2", "green")],
          ["Otherwise a read copy looks up your square and its eight neighbours.", node("copy", "Read\ncopy", 1, 1, "blue"), node("db", "Main\ndatabase", 2, 1), link("search", "copy", "3", "blue"), link("db", "copy")],
          ["When you leave a review, it's saved safely, and a worker refreshes the average for the next person.", node("rev", "Review\nservice", 0, 2), node("work", "Rating\nworker", 2, 2), link("app", "rev", "4"), link("rev", "db", "5"), link("work", "db", "6")],
          ["So reading is fast everywhere, and writing stays simple. If we had more time, I'd look at splitting by region. Any part you'd like to dig into?", note("your square + 8 neighbours, ratings ready to read")],
        ),
      ],
    },
  ],
};
