"""Hash Table: counting with a map. One path, so the gate mixes in other patterns."""

TOPIC = {
    "slug": "hash-table",
    "title": "Hash Table",
    "boss": {"key": "bucket-mimic", "name": "Bucket Mimic"},
    "paths": [
        {
            "slug": "hash-map-counting",
            "title": "Hash Map Counting",
            "lecture": "hash-map-counting",
            "worked_example": "group-anagrams",
            "summary": "Count or group things by a key in one pass, then read the answer from the map.",
            "cues": [
                "How many times does each value appear, or which values share a feature?",
                "Group items whose sorted form or letter counts match.",
                "Seen before? A set or map answers in O(1).",
            ],
            "pool": {
                "Easy": ["valid-anagram", "contains-duplicate", "two-sum", "majority-element", "ransom-note",
                         "first-unique-character-in-a-string"],
                "Medium": ["top-k-frequent-elements", "longest-consecutive-sequence", "sort-characters-by-frequency",
                           "4sum-ii", "brick-wall"],
                "Hard": ["max-points-on-a-line", "substring-with-concatenation-of-all-words"],
            },
        },
    ],
    "gate": [
        {"slug": "uncommon-words-from-two-sentences", "pattern": "hash-map-counting",
         "cue": "Words that appear exactly once overall: count them."},
        {"slug": "find-lucky-integer-in-an-array", "pattern": "hash-map-counting",
         "cue": "A value equal to its own frequency: count first."},
        {"slug": "unique-number-of-occurrences", "pattern": "hash-map-counting",
         "cue": "Count values, then check the counts themselves are unique."},
        {"slug": "number-of-good-pairs", "pattern": "hash-map-counting",
         "cue": "Pairs of equal values: count each value once."},
        {"slug": "maximum-subarray-sum-with-one-deletion", "pattern": "running-minimum",
         "cue": "Best so far, with and without one deletion."},
        {"slug": "number-of-sub-arrays-with-odd-sum", "pattern": "prefix-sums",
         "cue": "Odd range sums come from the parity of prefix sums."},
        {"slug": "valid-palindrome-ii", "pattern": "two-pointers-sorted",
         "cue": "Compare from both ends, allowing one skip."},
    ],
}
