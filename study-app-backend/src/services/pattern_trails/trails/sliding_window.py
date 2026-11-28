"""Sliding Window: variable windows, windows with counts, the monotonic deque, and the
shortest valid window. Replaces the first seed's four paths (seed_sliding_window.py)."""

TOPIC = {
    "slug": "sliding-window",
    "title": "Sliding Window",
    "boss": {"key": "window-warden", "name": "Window Warden"},
    "paths": [
        {
            "slug": "sliding-window-variable",
            "title": "Sliding Window: Variable Size",
            "lecture": "sliding-window-variable",
            "worked_example": "longest-substring-without-repeating-characters",
            "summary": "Grow the window on the right; shrink from the left only to fix it.",
            "cues": [
                "The longest contiguous stretch that still satisfies a rule.",
                "Once the rule breaks, dropping elements from the left repairs it.",
            ],
            "pool": {
                "Easy": ["contains-duplicate-ii", "maximum-average-subarray-i", "defuse-the-bomb"],
                "Medium": ["max-consecutive-ones-iii", "longest-subarray-of-1s-after-deleting-one-element",
                           "fruit-into-baskets", "maximum-erasure-value", "frequency-of-the-most-frequent-element"],
                "Hard": ["subarrays-with-k-different-integers", "count-subarrays-with-fixed-bounds"],
            },
        },
        {
            "slug": "sliding-window-counts",
            "title": "Sliding Window with Counts",
            "lecture": "sliding-window-counts",
            "worked_example": "longest-repeating-character-replacement",
            "summary": "Keep a count map of the window and update it as each end moves.",
            "cues": [
                "The rule depends on how many of each character the window holds.",
                "Anagrams, permutations, or 'at most k changes'.",
            ],
            "pool": {
                "Easy": ["minimum-recolors-to-get-k-consecutive-black-blocks", "find-the-k-beauty-of-a-number"],
                "Medium": ["permutation-in-string", "find-all-anagrams-in-a-string",
                           "maximum-number-of-vowels-in-a-substring-of-given-length",
                           "take-k-of-each-character-from-left-and-right"],
                "Hard": ["minimum-window-substring", "substring-with-concatenation-of-all-words"],
            },
        },
        {
            "slug": "monotonic-deque",
            "title": "Monotonic Deque",
            "lecture": "monotonic-deque",
            "worked_example": "sliding-window-maximum",
            "summary": "A deque kept in order gives the window's max or min in O(1) as it slides.",
            "cues": [
                "The maximum or minimum of every window, not just the sum.",
                "Old elements leave from one end, dominated ones from the other.",
            ],
            "rounds": ["Medium", "Medium", "Hard", "Hard"],
            "pool": {
                "Easy": [],
                "Medium": ["jump-game-vi",
                           "longest-continuous-subarray-with-absolute-diff-less-than-or-equal-to-limit"],
                "Hard": ["shortest-subarray-with-sum-at-least-k", "constrained-subsequence-sum",
                         "max-value-of-equation"],
            },
        },
        {
            "slug": "shortest-valid-window",
            "title": "Sliding Window: Shortest Valid Window",
            "lecture": "sliding-window-shortest-valid-window",
            "worked_example": "minimum-size-subarray-sum",
            "summary": "Grow until the window is valid, then shrink as far as it stays valid.",
            "cues": [
                "The shortest or smallest contiguous stretch that meets a target.",
                "Once valid, removing from the left can only make it shorter.",
            ],
            "rounds": ["Easy", "Medium", "Medium", "Medium", "Hard"],
            "pool": {
                "Easy": ["minimum-difference-between-highest-and-lowest-of-k-scores"],
                "Medium": ["minimum-operations-to-reduce-x-to-zero", "replace-the-substring-for-balanced-string",
                           "minimum-consecutive-cards-to-pick-up", "shortest-subarray-with-or-at-least-k-ii"],
                "Hard": ["smallest-range-covering-elements-from-k-lists"],
            },
        },
    ],
    "gate": [
        {"slug": "longest-nice-subarray", "pattern": "sliding-window-variable",
         "cue": "Longest stretch with no shared bits: shrink when the rule breaks."},
        {"slug": "count-number-of-nice-subarrays", "pattern": "sliding-window-counts",
         "cue": "Exactly k odd numbers: count windows by their odd count."},
        {"slug": "minimum-number-of-k-consecutive-bit-flips", "pattern": "monotonic-deque",
         "cue": "Flips that expire after k steps: a queue of active flips."},
        {"slug": "grumpy-bookstore-owner", "pattern": "sliding-window-variable",
         "cue": "A fixed stretch of k minutes slides across the day."},
        {"slug": "maximum-sum-of-distinct-subarrays-with-length-k", "pattern": "sliding-window-counts",
         "cue": "Length k with all distinct values: counts in the window."},
        {"slug": "minimum-size-subarray-in-infinite-array", "pattern": "shortest-valid-window",
         "cue": "Shortest stretch reaching a target sum."},
        {"slug": "subarray-product-less-than-k", "pattern": "sliding-window-variable",
         "cue": "Every window ending here counts while the product stays under k."},
    ],
}
