import { board, link, listing, node, note, points } from "./kit";
import type { SdVideo } from "./types";

export const codingJudge: SdVideo = {
  title: "Design an online coding judge",
  style: "interview",
  intro: "Design a site like LeetCode. I'll answer it the way you would in the room, so I'm the candidate now.",
  chapters: [
    {
      name: "Requirements",
      scenes: [
        points(
          "What I'd agree on first",
          ["Browse problems, submit code, get a verdict", "Before I draw anything, let me check what we're building. People browse problems, submit code, and see if it passes."],
          ["Live leaderboard during a contest", "During a contest they also see a live leaderboard. Accounts and discussions I'll leave out. Is that fair?"],
          ["Verdict in 5 seconds, 100,000 people at once", "Then the qualities. A verdict within five seconds, with a hundred thousand people in one contest."],
          ["Submitted code is never trusted", "And one that shapes everything: we run strangers' code, so it must not be able to hurt us."],
        ),
      ],
    },
    {
      name: "Estimates",
      scenes: [
        points(
          "Only the numbers I'll use",
          ["100,000 people / 300 s = about 330 a second", "I'll do one number. If each person submits every five minutes, that's about three hundred thirty submissions a second."],
          ["330 x 2 s of running = about 700 at once", "If a submission runs for two seconds, about seven hundred are running at any moment. So running code is the hard part, not storing it."],
        ),
      ],
    },
    {
      name: "API and data",
      scenes: [
        listing(
          "API",
          ["GET  /problems, /problems/{id}", "The API follows the requirements. Two reads for the problems."],
          ["POST /submissions { problem_id, language, code }", "One write to submit code."],
          ["  -> 202 { submission_id }", "Notice it returns two oh two. We accepted the code, and the verdict comes later."],
          ["GET  /submissions/{id} -> status, verdict", "The page asks for the verdict every second until it's there."],
          ["GET  /contests/{id}/leaderboard", "And one read for the leaderboard."],
          ["", ""],
          ["Submission: id, user_id, problem_id, code,", "I store each submission with its user, its problem and the code."],
          ["            status, verdict, created_at", "The status moves from queued, to running, to done."],
        ),
      ],
    },
    {
      name: "High-level design",
      scenes: [
        board(
          ["Let me draw the simplest version that works. The browser talks to our API, and the API saves the submission as queued.", node("user", "Browser", 0, 0), node("api", "API", 1, 0), node("db", "Database", 3, 0), link("user", "api"), link("api", "db", "1. save as queued")],
          ["I won't run the code inside the API. I put the submission's id on a queue, so a burst waits in line instead of knocking us over.", node("queue", "Queue", 1, 1, "blue"), link("api", "queue", "2", "blue")],
          ["Workers take ids off the queue, and run each one in its own container.", node("worker", "Workers", 2, 1, "blue"), node("box", "Locked\ncontainer", 2, 2, "red"), link("queue", "worker", "3", "blue"), link("worker", "box", "4", "red")],
          ["The worker writes the verdict back, and the next time the browser asks, it's there.", link("worker", "db", "5", "green"), note("save, queue, run, write the verdict")],
        ),
      ],
    },
    {
      name: "Deep dive",
      scenes: [
        points(
          "Two places this could break",
          ["Container: no network, CPU, memory and time limits", "I'd go deep on two things. First, safety. Each container has no network, and hard limits on processor, memory and time. An endless loop is simply killed."],
          ["Scale workers on queue length, before the contest", "Second, the contest rush. Workers scale on how long the queue is. We know when a contest starts, so I'd add them ahead of time."],
          ["A worker dies: the message goes back on the queue", "If a worker dies halfway, the message returns to the queue and another one runs it. Running twice is safe, because the verdict is the same."],
          ["Leaderboard: a sorted set in Redis", "For the leaderboard I'd keep scores in a sorted set in Redis. Adding a score and reading the top hundred are both fast."],
        ),
      ],
    },
    {
      name: "Trade-offs",
      scenes: [
        points(
          "What I chose, and what it costs",
          ["Queue over running it directly", "Let me be clear about my choices. A queue costs a little delay, but we survive the rush."],
          ["Asking every second over WebSockets", "Asking for the verdict every second is a few more requests, but far simpler than holding a hundred thousand open connections."],
          ["Containers over virtual machines", "And containers start faster than virtual machines but isolate less, so I'd harden them, and never share one between users."],
        ),
      ],
    },
    {
      name: "Full design",
      scenes: [
        board(
          ["So, to sum up. You browse and submit through the API.", node("user", "Browser", 0, 0), node("api", "API", 1, 0), node("db", "Database", 3, 0), link("user", "api", "1"), link("api", "db", "2")],
          ["Your code waits on the queue until a worker is free, then runs in a locked container.", node("queue", "Queue", 1, 1, "blue"), node("worker", "Workers", 2, 1, "blue"), node("box", "Locked\ncontainer", 2, 2, "red"), link("api", "queue", "3", "blue"), link("queue", "worker", "4", "blue"), link("worker", "box", "5", "red")],
          ["The verdict is saved, and your score goes to the leaderboard that everyone sees.", node("board", "Leader-\nboard", 3, 2, "green"), link("worker", "db", "6", "green"), link("worker", "board", "7", "green")],
          ["That meets what we agreed: a verdict in seconds, a live leaderboard, and nobody's code can touch the rest. Where would you like me to go deeper?", note("verdict in 5 s, live board, untrusted code locked away")],
        ),
      ],
    },
  ],
};
