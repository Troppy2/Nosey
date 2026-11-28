"""Dynamic Programming: 1D, grid, 0/1 knapsack and two strings."""

TOPIC = {
    "slug": "dp",
    "title": "Dynamic Programming",
    "boss": {"key": "memo-hydra", "name": "Memo Hydra"},
    "paths": [
        {
            "slug": "dp-1d",
            "title": "1D Dynamic Programming",
            "lecture": "dp-1d",
            "worked_example": "min-cost-climbing-stairs",
            "summary": "Each answer is built from the few answers just before it.",
            "cues": [
                "The best or the number of ways to reach step i.",
                "Choosing item i rules out its neighbour (take it or skip it).",
                "Plain recursion repeats the same smaller question.",
            ],
            "pool": {
                "Easy": ["climbing-stairs", "fibonacci-number", "n-th-tribonacci-number"],
                "Medium": ["house-robber", "house-robber-ii", "delete-and-earn", "decode-ways"],
                "Hard": ["count-vowels-permutation", "student-attendance-record-ii"],
            },
        },
        {
            "slug": "dp-2d-grid",
            "title": "2D Grid DP",
            "lecture": "dp-2d-grid",
            "worked_example": "unique-paths",
            "summary": "Fill a table cell by cell from the cells above and to the left.",
            "cues": [
                "Paths or costs across a grid, moving only right or down.",
                "A cell's answer depends on its neighbours that came before it.",
            ],
            "rounds": ["Easy", "Medium", "Medium", "Hard"],
            "pool": {
                "Easy": ["pascals-triangle", "pascals-triangle-ii"],
                "Medium": ["unique-paths-ii", "minimum-path-sum", "triangle", "maximal-square",
                           "minimum-falling-path-sum"],
                "Hard": ["dungeon-game", "cherry-pickup-ii"],
            },
        },
        {
            "slug": "dp-knapsack",
            "title": "0/1 Knapsack",
            "lecture": "dp-knapsack",
            "worked_example": "partition-equal-subset-sum",
            "summary": "Each item is taken once or not at all; track what each budget can reach.",
            "cues": [
                "Pick a subset of items to hit a target sum or capacity.",
                "Every item is used at most once.",
            ],
            "rounds": ["Medium", "Medium", "Hard"],
            "pool": {
                "Easy": [],
                "Medium": ["target-sum", "ones-and-zeroes", "number-of-dice-rolls-with-target-sum"],
                "Hard": ["profitable-schemes", "tallest-billboard"],
            },
        },
        {
            "slug": "dp-two-strings",
            "title": "DP on Two Strings",
            "lecture": "dp-two-strings",
            "worked_example": "longest-common-subsequence",
            "summary": "A table indexed by a prefix of each string; match, skip one, or skip the other.",
            "cues": [
                "Two strings (or sequences) compared character by character.",
                "Fewest edits, longest common part, or whether one can become the other.",
            ],
            "rounds": ["Medium", "Medium", "Medium", "Hard"],
            "pool": {
                "Easy": [],
                "Medium": ["longest-palindromic-subsequence", "delete-operation-for-two-strings", "uncrossed-lines",
                           "minimum-ascii-delete-sum-for-two-strings", "edit-distance"],
                "Hard": ["distinct-subsequences", "shortest-common-supersequence"],
            },
        },
    ],
    "gate": [
        {"slug": "word-break", "pattern": "dp-1d",
         "cue": "Can the prefix up to i be split? It depends on shorter prefixes."},
        {"slug": "minimum-cost-for-tickets", "pattern": "dp-1d",
         "cue": "The cheapest cost by day i builds on earlier days."},
        {"slug": "cherry-pickup", "pattern": "dp-2d-grid",
         "cue": "Best total across a grid moving right and down: a table of cells."},
        {"slug": "interleaving-string", "pattern": "dp-two-strings",
         "cue": "Two strings and how far into each you are: a 2D table of prefixes."},
        {"slug": "coin-change", "pattern": "dp-knapsack",
         "cue": "Reach an amount from item values: a knapsack (here coins can repeat)."},
    ],
}
