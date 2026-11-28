"""Stack: saving state for nesting and pairs, and the monotonic stack."""

TOPIC = {
    "slug": "stack",
    "title": "Stack",
    "boss": {"key": "plate-tower", "name": "Plate Tower"},
    "paths": [
        {
            "slug": "stack-saving-state",
            "title": "Stack: Saving State (Nesting and Pairs)",
            "lecture": "stack-saving-state",
            "worked_example": "remove-all-adjacent-duplicates-in-string-ii",
            "summary": "Push what you will need later; pop it when its partner shows up.",
            "cues": [
                "Brackets, nesting, or pairs that cancel out.",
                "The most recent unfinished thing is the one that matters.",
            ],
            "pool": {
                "Easy": ["valid-parentheses", "backspace-string-compare", "remove-all-adjacent-duplicates-in-string",
                         "baseball-game", "make-the-string-great"],
                "Medium": ["asteroid-collision", "evaluate-reverse-polish-notation", "min-stack",
                           "minimum-remove-to-make-valid-parentheses", "removing-stars-from-a-string"],
                "Hard": ["longest-valid-parentheses", "parse-lisp-expression"],
            },
        },
        {
            "slug": "monotonic-stack",
            "title": "Monotonic Stack",
            "lecture": "monotonic-stack",
            "worked_example": "daily-temperatures",
            "summary": "Keep the stack sorted; each pop answers 'next greater' for the popped item.",
            "cues": [
                "For each element, the next (or previous) greater or smaller one.",
                "Spans, widths or areas bounded by the nearest smaller value.",
            ],
            "rounds": ["Easy", "Medium", "Medium", "Medium", "Hard"],
            "pool": {
                "Easy": ["next-greater-element-i", "final-prices-with-a-special-discount-in-a-shop"],
                "Medium": ["next-greater-element-ii", "online-stock-span", "remove-k-digits",
                           "sum-of-subarray-minimums", "car-fleet"],
                "Hard": ["largest-rectangle-in-histogram", "maximal-rectangle"],
            },
        },
    ],
    "gate": [
        {"slug": "crawler-log-folder", "pattern": "stack-saving-state",
         "cue": "Go into a folder, come back out: the depth is a stack."},
        {"slug": "score-of-parentheses", "pattern": "stack-saving-state",
         "cue": "Nested parentheses: save the score of the outer level."},
        {"slug": "remove-duplicate-letters", "pattern": "monotonic-stack",
         "cue": "Smallest order: pop bigger letters that come again later."},
        {"slug": "132-pattern", "pattern": "monotonic-stack",
         "cue": "A pattern across three positions: keep candidates in a sorted stack."},
        {"slug": "build-an-array-with-stack-operations", "pattern": "stack-saving-state",
         "cue": "Simulate push and pop to reach the target."},
        {"slug": "find-the-most-competitive-subsequence", "pattern": "monotonic-stack",
         "cue": "Smallest subsequence of length k: pop bigger values while you can."},
    ],
}
