"""Strings: reading a string with a cursor, and two-way mappings."""

TOPIC = {
    "slug": "strings",
    "title": "Strings",
    "boss": {"key": "glyph-weaver", "name": "Glyph Weaver"},
    "paths": [
        {
            "slug": "cursor-parsing",
            "title": "Cursor Parsing",
            "lecture": "cursor-parsing",
            "worked_example": "decode-string",
            "summary": "Walk the string with one index, reading numbers, names and brackets as you go.",
            "cues": [
                "The input is a small language: digits, signs, brackets or nested parts.",
                "You read a token, act on it, then read the next one.",
            ],
            "pool": {
                "Easy": ["maximum-nesting-depth-of-the-parentheses", "goal-parser-interpretation",
                         "split-a-string-in-balanced-strings"],
                "Medium": ["string-to-integer-atoi", "basic-calculator-ii", "count-and-say", "simplify-path"],
                "Hard": ["basic-calculator", "number-of-atoms"],
            },
        },
        {
            "slug": "bijection",
            "title": "Two-Way Mapping (Bijection)",
            "lecture": "two-way-mapping-bijection",
            "worked_example": "word-pattern",
            "summary": "Map both ways, so no two keys share a value and no value has two keys.",
            "cues": [
                "Two sequences must match one to one, like letters to words.",
                "A one-way map would let two different keys land on the same value.",
            ],
            "rounds": ["Easy", "Easy", "Medium"],
            "pool": {
                "Easy": ["isomorphic-strings", "decode-the-message", "verifying-an-alien-dictionary"],
                "Medium": ["find-and-replace-pattern", "determine-if-two-strings-are-close"],
                "Hard": [],
            },
        },
    ],
    "gate": [
        {"slug": "parsing-a-boolean-expression", "pattern": "cursor-parsing",
         "cue": "Read operators and nested groups left to right with one index."},
        {"slug": "reformat-date", "pattern": "cursor-parsing",
         "cue": "Read day, month and year as tokens from left to right."},
        {"slug": "check-if-word-equals-summation-of-two-words", "pattern": "cursor-parsing",
         "cue": "Read each letter as a digit and build the number as you go."},
        {"slug": "number-of-different-integers-in-a-string", "pattern": "cursor-parsing",
         "cue": "Read each run of digits as one token."},
        {"slug": "word-subsets", "pattern": "hash-map-counting",
         "cue": "Compare letter counts between words."},
        {"slug": "find-common-characters", "pattern": "hash-map-counting",
         "cue": "Count letters in each word and keep the minimum."},
    ],
}
