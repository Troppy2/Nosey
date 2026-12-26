import { board, link, node, note, points } from "./kit";
import type { SdVideo } from "./types";

export const ticketRush: SdVideo = {
  title: "Survive a concert ticket rush",
  intro: "Half a million people, twenty thousand seats, one minute. Let's keep the site standing.",
  chapters: [
    { name: "Requirements", scenes: [points("Set targets you can check",
      ["Sell seats for one show at a fixed time", "What it does is short. We sell seats for one show, at a fixed time."],
      ["500,000 people in a minute = 8,000 a second", "Half a million people in one minute is about eight thousand new people a second, and each one loads several things."],
      ["A seat is never sold twice", "A seat is never sold twice. That one has no exceptions."],
      ["99 of 100 pages load in under 2 s", "Ninety nine out of a hundred pages load in under two seconds, even at the peak."],
      ["Under pressure: slower, but not down", "And if it's too much, the site gets slower. It doesn't fall over."],
    )], sayThis: { quote: "I'll use the slowest 1 percent as my target, because an average hides them.", say: "Say this about speed: I'll use the slowest one percent as my target, because an average hides them." } },
    { name: "Deep dive", scenes: [points("Where one server breaks, in order",
      ["1. The database: everyone loads the seat map", "Start with one server and one database, and ask what breaks first. It's the database, because everyone loads the seat map at once."],
      ["Fix: a cache, and a waiting room", "So the seat map comes from a cache, a second or two old. And a waiting room lets people in a group at a time."],
      ["2. The app server", "Next is the app server. Keep nothing on it, and you can run fifty of them behind a load balancer."],
      ["Fix: add servers before the sale, not during", "Add them before the sale starts. Adding servers automatically takes minutes, and we have seconds."],
      ["3. Everyone wants the same seats", "Last, everyone fights for the same seats. A hold is one update: take this seat, only if it's free. One person wins."],
      ["A hold ends after 5 minutes", "A hold ends after five minutes. If payment fails, the seat goes back, and the buyer sees a clear try again."],
    )], sayThis: { quote: "The database breaks first, so that's where I start.", say: "Name the order out loud: the database breaks first, so that's where I start." } },
    { name: "Trade-offs", scenes: [points("Say what each choice costs",
      ["Waiting room: some people wait, the site lives", "A waiting room annoys some people. Without it, the site is down for everybody."],
      ["Seat map can be a little old, a hold can't", "The seat map can be a little old. A hold must be exact."],
      ["Many small servers over one big one", "Many small servers are more work than one big one. But one big one has a limit, and it can fail alone."],
    )] },
    { name: "Full design", scenes: [board(
      ["Now the finished design. It's noon, and everyone lands in the waiting room.", node("fans", "500,000\nfans", 0, 0), node("wait", "Waiting\nroom", 1, 0, "red"), link("fans", "wait", "1", "red")],
      ["It lets in a few thousand at a time. They reach the app servers, through a load balancer.", node("lb", "Load\nbalancer", 2, 0), node("app", "App\nservers", 2, 1), link("wait", "lb", "2"), link("lb", "app", "3")],
      ["The seat map comes from the cache, so looking around costs almost nothing.", node("cache", "Cache", 0, 1, "green"), link("app", "cache", "4. seat map", "green")],
      ["Picking a seat goes to the database: hold it for five minutes, only if it's free.", node("db", "Seats", 2, 2, "blue"), link("app", "db", "5. hold", "blue"), note("hold the seat only if it's free, for 5 minutes", "blue")],
      ["Then you pay. If it works, the seat is yours. If it doesn't, the seat goes back for the next person.", node("pay", "Payment", 3, 1), link("app", "pay", "6")],
      ["So the rush waits outside, looking is cheap, and only holds touch the database. Compare it with yours. Did you say what breaks first?"],
    )] },
  ],
};
