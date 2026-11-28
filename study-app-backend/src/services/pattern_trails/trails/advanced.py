"""Advanced: tries and binary indexed (Fenwick) trees."""

TOPIC = {
    "slug": "advanced",
    "title": "Advanced",
    "boss": {"key": "root-oracle", "name": "Root Oracle"},
    "paths": [
        {
            "slug": "trie",
            "title": "Tries (Prefix Trees)",
            "lecture": "trie",
            "worked_example": "implement-trie-prefix-tree",
            "summary": "One node per letter; words that share a prefix share a path.",
            "cues": [
                "Many words searched by prefix.",
                "Match letters one at a time against a dictionary.",
            ],
            "rounds": ["Medium", "Medium", "Medium", "Hard"],
            "pool": {
                "Easy": [],
                "Medium": ["replace-words", "map-sum-pairs", "longest-word-in-dictionary",
                           "search-suggestions-system"],
                "Hard": ["word-search-ii", "palindrome-pairs", "stream-of-characters"],
            },
        },
        {
            "slug": "fenwick-tree",
            "title": "Binary Indexed Tree (Fenwick)",
            "lecture": "fenwick-tree",
            "worked_example": "range-sum-query-mutable",
            "summary": "Prefix sums that survive updates: both in O(log n) by jumping on low bits.",
            "cues": [
                "Range sums while the array keeps changing.",
                "Count earlier values smaller (or larger) than the current one.",
            ],
            "rounds": ["Medium", "Hard", "Hard"],
            "pool": {
                "Easy": [],
                "Medium": ["queries-on-a-permutation-with-key", "count-number-of-teams"],
                "Hard": ["count-of-smaller-numbers-after-self", "reverse-pairs",
                         "create-sorted-array-through-instructions"],
            },
        },
    ],
    "gate": [
        {"slug": "implement-magic-dictionary", "pattern": "trie",
         "cue": "Look words up letter by letter, allowing one change: a trie walk."},
        {"slug": "short-encoding-of-words", "pattern": "trie",
         "cue": "Words that end another word share a path when stored reversed."},
        {"slug": "count-of-range-sum", "pattern": "fenwick-tree",
         "cue": "Count earlier prefix sums in a range as you go: a Fenwick tree over them."},
        {"slug": "number-of-pairs-satisfying-inequality", "pattern": "fenwick-tree",
         "cue": "For each index, count earlier values under a bound while inserting."},
        {"slug": "maximum-subarray-min-product", "pattern": "monotonic-stack",
         "cue": "How far each value stays the minimum: a monotonic stack, then a range sum."},
    ],
}
