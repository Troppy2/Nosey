"""Binary Search: searching on an index. One path, so the gate mixes in other patterns."""

TOPIC = {
    "slug": "binary-search",
    "title": "Binary Search",
    "boss": {"key": "halving-owl", "name": "Halving Owl"},
    "paths": [
        {
            "slug": "binary-search-index",
            "title": "Binary Search on an Index",
            "lecture": "binary-search-index",
            "worked_example": "search-a-2d-matrix",
            "summary": "Halve the search range each step by checking which side the answer is on.",
            "cues": [
                "The input is sorted, or sorted in pieces (rotated).",
                "O(log n) is asked for, or n is huge.",
                "A yes/no test flips from false to true at one index.",
            ],
            "pool": {
                "Easy": ["binary-search", "search-insert-position", "sqrtx", "arranging-coins"],
                "Medium": ["find-first-and-last-position-of-element-in-sorted-array", "find-minimum-in-rotated-sorted-array",
                           "search-in-rotated-sorted-array", "find-peak-element", "single-element-in-a-sorted-array",
                           "time-based-key-value-store"],
                "Hard": ["median-of-two-sorted-arrays", "find-minimum-in-rotated-sorted-array-ii"],
            },
        },
    ],
    "gate": [
        {"slug": "count-negative-numbers-in-a-sorted-matrix", "pattern": "binary-search-index",
         "cue": "Each row is sorted: find where negatives start."},
        {"slug": "peak-index-in-a-mountain-array", "pattern": "binary-search-index",
         "cue": "Up then down: compare a middle value with its neighbor."},
        {"slug": "find-smallest-letter-greater-than-target", "pattern": "binary-search-index",
         "cue": "First element greater than a target in a sorted list."},
        {"slug": "search-in-rotated-sorted-array-ii", "pattern": "binary-search-index",
         "cue": "Sorted, then rotated: one half is always in order."},
        {"slug": "sum-of-all-odd-length-subarrays", "pattern": "prefix-sums",
         "cue": "Many range sums: a running total."},
        {"slug": "sort-array-by-parity-ii", "pattern": "read-write-pointers",
         "cue": "In place, put each value in a slot of the right parity."},
    ],
}
