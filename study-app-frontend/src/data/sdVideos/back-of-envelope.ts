import { board, link, listing, node, note, points } from "./kit";
import type { SdVideo } from "./types";

export const photoEstimate: SdVideo = {
  title: "Size a photo sharing app",
  intro: "Let's size a photo sharing app, before we pick a single piece of technology.",
  chapters: [
    { name: "Requirements", scenes: [points("What are we sizing?",
      ["Upload a photo, see photos in a feed", "First, what do people do? They upload a photo, and they scroll a feed of photos."],
      ["Photos are never lost", "A photo is never lost."],
      ["The feed loads fast, everywhere", "And the feed loads fast, wherever you are."],
      ["Say your guesses: 2 MB a photo, 200 KB a thumbnail", "Then say your guesses, with units. A stored photo is two megabytes. A small one for the feed is two hundred kilobytes."],
    )], sayThis: { quote: "I'll assume 2 MB per photo and 200 KB per thumbnail. Stop me if that looks wrong.", say: "Out loud, say: I'll assume two megabytes per photo and two hundred kilobytes per thumbnail. Stop me if that looks wrong." } },
    { name: "Estimates", scenes: [listing("Estimates",
      ["A day has 86,400 seconds, call it 100,000", "One trick makes this easy. A day is eighty six thousand seconds. Round it to a hundred thousand, and you can do it in your head."],
      ["", ""],
      ["Uploads:   20M a day       = 230 a second", "Twenty million uploads a day is about two hundred thirty a second."],
      ["           x 3 at the peak = 700 a second", "The busy hour is about three times that, so seven hundred."],
      ["Views:     20M x 50 = 1B   = 11,600 a second", "Each person sees fifty photos. That's a billion a day, or almost twelve thousand a second."],
      ["", ""],
      ["Storage:   20M x 2 MB      = 40 TB a day", "Storage. Twenty million photos at two megabytes is forty terabytes, every day."],
      ["           x 365           = 15 PB a year", "That's about fifteen petabytes a year."],
      ["Bandwidth: 11,600 x 200 KB = 2.3 GB a second", "And sending twelve thousand thumbnails a second is over two gigabytes, every second."],
    )], sayThis: { quote: "Reads beat writes 50 to 1, so I'll design for reading first.", say: "Now use the numbers. Say: reads beat writes fifty to one, so I'll design for reading first." } },
    { name: "Full design", scenes: [board(
      ["Now every number picks a piece. Someone uploads a photo through the API.", node("up", "Uploader", 0, 0), node("api", "API", 1, 0), link("up", "api", "1")],
      ["Forty terabytes a day can't live in a database, so photos go to object storage.", node("obj", "Object\nstorage", 2, 0, "blue"), link("api", "obj", "2", "blue"), note("40 TB a day: object storage", "blue")],
      ["The database only keeps small facts, like who posted it and when.", node("db", "Database", 1, 1), link("api", "db", "3")],
      ["Two gigabytes a second is too much for our own servers, so thumbnails come from a CDN near each viewer.", node("cdn", "CDN", 2, 2, "green"), node("view", "Viewer", 0, 2), link("obj", "cdn", "4", "green"), link("view", "cdn", "5. thumbnails", "green"), note("2.3 GB a second: a CDN")],
      ["So that's the whole system. Uploads go in once, thumbnails go out fifty times, and each piece is there because a number asked for it."],
      ["Compare it with yours. If a number didn't change your design, you didn't need it."],
    )] },
  ],
};
