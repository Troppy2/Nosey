"""Backtracking: subsets and combinations, permutations, and partitioning."""

TOPIC = {
    "slug": "backtracking",
    "title": "Backtracking",
    "boss": {"key": "branch-wraith", "name": "Branch Wraith"},
    "paths": [
        {
            "slug": "backtracking-subsets",
            "title": "Backtracking: Subsets",
            "lecture": "backtracking-subsets",
            "worked_example": "subsets",
            "summary": "For each item, try taking it and try leaving it, then undo.",
            "cues": [
                "Every subset or combination, not just one.",
                "Each item is a yes or no decision.",
            ],
            "rounds": ["Easy", "Medium", "Medium", "Medium"],
            "pool": {
                "Easy": ["binary-watch", "sum-of-all-subset-xor-totals"],
                "Medium": ["subsets-ii", "combinations", "combination-sum", "combination-sum-ii",
                           "combination-sum-iii"],
                "Hard": ["maximum-score-words-formed-by-letters"],
            },
        },
        {
            "slug": "backtracking-permutations",
            "title": "Backtracking: Permutations",
            "lecture": "backtracking-permutations",
            "worked_example": "permutations",
            "summary": "Fill one position at a time with an unused choice, then undo.",
            "cues": [
                "Every ordering or arrangement.",
                "Place items into slots where each choice blocks later ones.",
            ],
            "rounds": ["Medium", "Medium", "Hard"],
            "pool": {
                "Easy": [],
                "Medium": ["permutations-ii", "letter-combinations-of-a-phone-number", "letter-tile-possibilities"],
                "Hard": ["n-queens", "n-queens-ii", "sudoku-solver"],
            },
        },
        {
            "slug": "backtracking-partitioning",
            "title": "Backtracking: Partitioning",
            "lecture": "backtracking-partitioning",
            "worked_example": "palindrome-partitioning",
            "summary": "Cut the input into pieces: try every valid next piece, recurse on the rest.",
            "cues": [
                "Split a string or array into pieces that each pass a check.",
                "Every way to cut, or whether a cut exists.",
            ],
            "rounds": ["Medium", "Medium", "Medium"],
            "pool": {
                "Easy": [],
                "Medium": ["restore-ip-addresses", "split-a-string-into-the-max-number-of-unique-substrings",
                           "partition-to-k-equal-sum-subsets", "matchsticks-to-square"],
                "Hard": ["word-break-ii"],
            },
        },
    ],
    "gate": [
        {"slug": "generate-parentheses", "pattern": "backtracking-subsets",
         "cue": "At each position choose open or close, then undo."},
        {"slug": "letter-case-permutation", "pattern": "backtracking-subsets",
         "cue": "Each letter is a two-way choice: lower or upper."},
        {"slug": "beautiful-arrangement", "pattern": "backtracking-permutations",
         "cue": "Place numbers into positions; a choice blocks it for later slots."},
        {"slug": "split-array-into-fibonacci-sequence", "pattern": "backtracking-partitioning",
         "cue": "Cut the digits into pieces that each pass a rule."},
        {"slug": "word-search", "pattern": "grid-dfs",
         "cue": "Walk neighbouring cells on a grid, marking where you have been."},
    ],
}
