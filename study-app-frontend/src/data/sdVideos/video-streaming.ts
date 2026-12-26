import { board, link, listing, node, note, points } from "./kit";
import type { SdVideo } from "./types";

export const videoStreaming: SdVideo = {
  title: "Design video streaming",
  style: "interview",
  intro: "Design a service like YouTube. I'm the candidate, and this is how I'd talk it through.",
  chapters: [
    {
      name: "Requirements",
      scenes: [
        points(
          "What I'd agree on first",
          ["Upload a video, watch it on any device", "Let me start with scope. Someone uploads a video, and other people watch it on any device."],
          ["Not now: comments, search, suggestions", "I'll leave out comments, search and suggestions, unless you want one of them."],
          ["Playing within 2 seconds, quality that adapts", "Playback starts within two seconds, and the quality follows the viewer's connection."],
          ["100 million viewers a day", "With a hundred million viewers a day, watching matters far more than uploading. A new video can take minutes to appear. Is that okay?"],
        ),
      ],
    },
    {
      name: "Estimates",
      scenes: [
        points(
          "Only the numbers I'll use",
          ["100M people x 1 hour = about 4M watching at once", "One estimate. If each viewer watches an hour a day, about four million are watching at any moment."],
          ["4M x 3 megabits = 12 terabits a second", "At three megabits each, that's twelve terabits a second. No single data centre should serve that, so I already know I need a CDN."],
        ),
      ],
    },
    {
      name: "API and data",
      scenes: [
        listing(
          "API",
          ["POST /videos { title }", "To upload, you first ask for a place to put the file."],
          ["  -> { video_id, upload_url }", "We answer with an upload link, so the big file goes straight to storage, not through our servers."],
          ["GET  /videos/{id}", "To watch, you ask for the video."],
          ["  -> { title, manifest_url }", "You get a manifest. It's a small file that lists every quality, and where each piece lives."],
          ["POST /videos/{id}/progress { seconds }", "And the player reports how far you got."],
          ["", ""],
          ["Video: id, owner_id, title, status, manifest_url", "The database holds only facts about the video. Its status is processing, or ready."],
          ["Files: object storage, never the database", "The files themselves live in object storage."],
        ),
      ],
    },
    {
      name: "High-level design",
      scenes: [
        board(
          ["I'll take the upload first. The creator's file goes straight into object storage.", node("creator", "Creator", 0, 0), node("raw", "Object\nstorage", 1, 0), link("creator", "raw", "1")],
          ["That drops a message on a queue, and workers turn the video into several qualities, cut into pieces of a few seconds.", node("queue", "Queue", 2, 0, "blue"), node("work", "Convert\nworkers", 3, 0, "blue"), link("raw", "queue", "2", "blue"), link("queue", "work", "3", "blue")],
          ["The pieces go to storage, and the video is marked ready.", node("pieces", "Pieces", 3, 1), node("db", "Database", 2, 1), link("work", "pieces", "4", "blue"), link("work", "db", "", "blue")],
          ["Now watching. The viewer asks our API for the manifest, then takes every piece from the CDN close to them.", node("viewer", "Viewer", 0, 2), node("api", "API", 1, 1), node("cdn", "CDN", 3, 2, "green"), link("viewer", "api", "5", "green"), link("api", "db", "", "green"), link("viewer", "cdn", "6", "green"), link("pieces", "cdn", "", "green")],
        ),
      ],
    },
    {
      name: "Deep dive",
      scenes: [
        points(
          "How it starts fast and stays smooth",
          ["The player picks the quality for each piece", "The most interesting part is adapting. The player measures how fast the last piece arrived, and picks the quality of the next one. Our servers decide nothing."],
          ["Start low, then climb", "To start within two seconds, begin with a small, low quality piece, then climb."],
          ["Popular videos fill the CDN first", "Popular videos are pushed to the CDN early. Rare ones are fetched from storage the first time somebody asks."],
          ["One piece fails: redo that piece", "Because work is split into pieces, many workers share one video. If one fails, we redo that piece, not the whole film."],
        ),
      ],
    },
    {
      name: "Trade-offs",
      scenes: [
        points(
          "What I chose, and what it costs",
          ["Prepare every quality ahead of time", "Preparing every quality ahead costs storage, but playback never waits. For videos nobody watches, I'd keep fewer."],
          ["Shorter pieces adapt faster, but add requests", "Shorter pieces adapt faster, but mean more requests. A few seconds is a good middle."],
          ["Save progress in the background", "And saving your progress can lag a little. Losing ten seconds of it hurts nobody."],
        ),
      ],
    },
    {
      name: "Full design",
      scenes: [
        board(
          ["Let me sum up. A creator uploads straight to storage, and the queue feeds the workers.", node("creator", "Creator", 0, 0), node("raw", "Object\nstorage", 1, 0), node("queue", "Queue", 2, 0, "blue"), node("work", "Convert\nworkers", 3, 0, "blue"), link("creator", "raw", "1"), link("raw", "queue", "2", "blue"), link("queue", "work", "3", "blue")],
          ["They store small pieces in every quality, and mark the video ready.", node("pieces", "Pieces", 3, 1), node("db", "Database", 2, 1), link("work", "pieces", "4", "blue"), link("work", "db", "", "blue")],
          ["A viewer gets the manifest from the API, and streams the pieces from a nearby CDN.", node("viewer", "Viewer", 0, 2), node("api", "API", 1, 1), node("cdn", "CDN", 3, 2, "green"), link("viewer", "api", "5", "green"), link("api", "db", "", "green"), link("viewer", "cdn", "6", "green"), link("pieces", "cdn", "", "green")],
          ["So uploads can be slow and safe, while watching is quick and close to home. What would you like to look at next?", note("slow, safe uploads and fast, nearby playback")],
        ),
      ],
    },
  ],
};
