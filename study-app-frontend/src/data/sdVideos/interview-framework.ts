import type { SdVideo } from "./types";

export const pollingApp: SdVideo = {
  title: "Design a polling app",
  intro: "Let's design a polling app, the way you would answer it in a real interview.",
  chapters: [
    {
      name: "Plan",
      scenes: [
        {
          type: "points",
          title: "Four steps, in order",
          points: [
            { point: "Requirements: what are we building?", say: "First, requirements. Agree on what you are building before you design anything." },
            { point: "API: how do people use it?", say: "Second, the API. Every requirement becomes a request somebody can make." },
            { point: "Data model: what do we store?", say: "Third, the data model. Store exactly what those requests need." },
            { point: "Walk one request through", say: "Last, walk one request through the whole thing, to prove that it works." },
          ],
        },
      ],
    },
    {
      name: "Requirements",
      scenes: [
        {
          type: "points",
          title: "What it does",
          points: [
            { point: "Create a poll, share it by link", say: "Start with what people do. Someone creates a poll with a few options, and shares a link." },
            { point: "Vote once each", say: "Everyone with the link votes, once each." },
            { point: "See live results", say: "And everyone watches the results change." },
            { point: "Not now: login, comments, scheduling", say: "Then say what you are leaving out. Login, comments and scheduling can wait." },
          ],
        },
        {
          type: "points",
          title: "How well it does it",
          points: [
            { point: "Never lose a vote, never count one twice", say: "Now, how well must it work? A vote is never lost, and never counted twice." },
            { point: "Results at most 2 seconds old", say: "Results can be a couple of seconds old. Nobody notices, and it makes the design much simpler." },
            { point: "50,000 votes an hour = about 14 a second", say: "A viral poll gets fifty thousand votes in an hour. That sounds huge, but it is about fourteen a second. One database can handle that." },
          ],
        },
      ],
      sayThis: {
        quote: "I'll focus on creating a poll, voting once, and live results. Does that match what you had in mind?",
        say: "Out loud, say: I'll focus on creating a poll, voting once, and live results. Does that match what you had in mind?",
      },
    },
    {
      name: "API",
      scenes: [
        {
          type: "listing",
          label: "API",
          lines: [
            { line: "POST /polls", say: "Take the requirements one at a time. Creating a poll is a POST to polls." },
            { line: "  { question, options }", say: "You send the question and the options." },
            { line: "  -> 201 { poll_id, share_link }", say: "You get back the poll's id, and the link to share." },
            { line: "", say: "" },
            { line: "POST /polls/{id}/votes", say: "Voting is a POST to that poll's votes." },
            { line: "  { option_id }", say: "You send only the option. The voter comes from a signed cookie, so nobody can type in someone else's id." },
            { line: "  -> 201, or 409 if already voted", say: "A second vote gets a four oh nine, which means conflict." },
            { line: "", say: "" },
            { line: "GET /polls/{id}", say: "And results are a GET on the poll." },
            { line: "  -> 200 { question, options, counts }", say: "It returns the question, the options and the counts. The page asks again every two seconds, and that is live enough." },
          ],
        },
      ],
      sayThis: {
        quote: "That covers all three requirements: create, vote, and see results.",
        say: "Point back at your list. That covers all three requirements: create, vote, and see results.",
      },
    },
    {
      name: "Data model",
      scenes: [
        {
          type: "board",
          steps: [
            {
              say: "Now, what do we store? A poll has an id, and its question.",
              add: [{ id: "poll", kind: "table", x: 4, y: 8, w: 25, text: "Poll", rows: ["id", "question", "created_at"] }],
            },
            {
              say: "Each option belongs to a poll, and keeps its own running count, so showing results never means counting every vote.",
              add: [
                { id: "option", kind: "table", x: 38, y: 8, w: 25, text: "Option", rows: ["poll_id", "option_id", "text", "votes_count"], mark: ["votes_count"] },
                { id: "p-o", kind: "arrow", from: [38, 16], to: [29, 16] },
              ],
            },
            {
              say: "And a vote records who voted, in which poll, for which option.",
              add: [
                { id: "vote", kind: "table", x: 72, y: 8, w: 24, text: "Vote", rows: ["poll_id", "voter_id", "option_id"] },
                { id: "o-v", kind: "arrow", from: [72, 27.5], to: [63, 27.5] },
              ],
            },
            {
              say: "Here is the line that wins the interview. Make poll and voter unique together. Now the database itself refuses a second vote, even when two arrive at the same moment.",
              add: [
                { id: "ring", kind: "box", x: 71, y: 14.6, w: 26, h: 10.2, text: "", color: "green" },
                { id: "key", kind: "note", x: 84, y: 38, w: 30, text: "unique together", color: "green", align: "middle" },
                { id: "why", kind: "note", x: 50, y: 49, w: 96, text: "one vote per person, enforced by the database", color: "green", align: "middle" },
              ],
            },
          ],
        },
      ],
      sayThis: {
        quote: "One vote per person is a unique key on poll and voter, so a race can't break it.",
        say: "Say it just like that. One vote per person is a unique key on poll and voter, so a race can't break it.",
      },
    },
    {
      name: "Walk it through",
      scenes: [
        {
          type: "board",
          steps: [
            {
              say: "Now follow one vote. There is a voter, our poll API, and the database.",
              add: [
                { id: "voter", kind: "box", x: 1, y: 18, w: 14, h: 14, text: "Voter" },
                { id: "service", kind: "box", x: 34, y: 18, w: 22, h: 14, text: "Poll API" },
                { id: "db", kind: "box", x: 78, y: 18, w: 21, h: 14, text: "Database" },
              ],
            },
            {
              say: "The vote arrives. In one transaction, we insert the vote and add one to the count. Both happen, or neither does.",
              add: [
                { id: "post", kind: "arrow", from: [15, 22], to: [34, 22], text: "POST vote", color: "blue" },
                { id: "insert", kind: "arrow", from: [56, 22], to: [78, 22], text: "insert, +1", color: "blue" },
                { id: "tx", kind: "note", x: 67, y: 13, w: 30, text: "one transaction", color: "blue", align: "middle" },
              ],
            },
            {
              say: "Only then do we answer, two oh one. The vote is saved, so it can't be lost.",
              add: [
                { id: "ok", kind: "arrow", from: [78, 28], to: [56, 28], text: "saved", under: true, color: "green" },
                { id: "created", kind: "arrow", from: [34, 28], to: [15, 28], text: "201", under: true, color: "green" },
              ],
            },
            {
              say: "Now the same person taps again. The unique key rejects the insert, the count never moves, and they get a four oh nine.",
              erase: ["ok", "created", "tx"],
              add: [
                { id: "refused", kind: "arrow", from: [78, 28], to: [56, 28], text: "key exists", under: true, color: "red" },
                { id: "conflict", kind: "arrow", from: [34, 28], to: [15, 28], text: "409", under: true, color: "red" },
              ],
            },
            {
              say: "If they ask what breaks first, it is reading, not voting. Everyone watching asks every two seconds. So keep the counts in a cache for one second, and the database barely notices.",
              add: [
                { id: "cache", kind: "box", x: 35, y: 43, w: 20, h: 9, text: "Cache, 1s", color: "green" },
                { id: "to-cache", kind: "arrow", from: [45, 32], to: [45, 43], color: "green" },
                { id: "reads", kind: "note", x: 58, y: 48.5, w: 41, text: "GET counts from here", color: "green" },
              ],
            },
          ],
        },
      ],
    },
    {
      name: "Full design",
      scenes: [
        {
          type: "board",
          steps: [
            {
              say: "Here is the whole system, from start to finish. Every request goes from a person, to the poll API, to the database.",
              add: [
                { id: "person", kind: "box", x: 1, y: 3, w: 17, h: 19, text: "Person" },
                { id: "api", kind: "box", x: 46, y: 3, w: 20, h: 19, text: "Poll API" },
                { id: "db", kind: "box", x: 78, y: 3, w: 21, h: 19, text: "Database" },
                { id: "to-api", kind: "arrow", from: [18, 19], to: [46, 19] },
                { id: "to-db", kind: "arrow", from: [66, 12], to: [78, 12] },
              ],
            },
            {
              say: "Someone creates a poll. We save the poll and its options, and hand back a link to share.",
              add: [
                { id: "create", kind: "note", x: 32, y: 7, w: 28, text: "1. POST /polls", color: "blue", align: "middle" },
                { id: "poll", kind: "table", x: 1, y: 28, w: 24, text: "Poll", rows: ["id", "question", "created_at"] },
                { id: "option", kind: "table", x: 28, y: 28, w: 27, text: "Option", rows: ["poll_id", "option_id", "text", "votes_count"] },
              ],
            },
            {
              say: "Friends open the link and vote. We save the vote and add one to that option's count, together. If they vote again, the unique key says no.",
              add: [
                { id: "cast", kind: "note", x: 32, y: 12, w: 28, text: "2. POST votes", color: "blue", align: "middle" },
                { id: "vote", kind: "table", x: 58, y: 28, w: 20, text: "Vote", rows: ["poll_id", "voter_id", "option_id"], mark: ["poll_id", "voter_id"] },
                { id: "unique", kind: "note", x: 68, y: 55, w: 30, text: "unique together", color: "green", align: "middle" },
              ],
            },
            {
              say: "Everyone watching asks for the counts every two seconds, and the cache answers most of them.",
              add: [
                { id: "read", kind: "note", x: 32, y: 17, w: 28, text: "3. GET results", color: "blue", align: "middle" },
                { id: "cache", kind: "box", x: 80, y: 31, w: 20, h: 9, text: "Cache, 1s", color: "green" },
                { id: "to-cache", kind: "arrow", from: [66, 20], to: [85, 31], color: "green" },
              ],
            },
            { say: "So people can create a poll, vote once, and see live results, and no vote is ever lost. That is everything we promised at the start." },
            { say: "This is the finished design. Compare it with yours, then try it again." },
          ],
        },
      ],
    },
  ],
};
