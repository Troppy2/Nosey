"""Bit Manipulation: bit tricks, and XOR pairing."""

TOPIC = {
    "slug": "bit-manipulation",
    "title": "Bit Manipulation",
    "boss": {"key": "xor-imp", "name": "XOR Imp"},
    "paths": [
        {
            "slug": "bit-tricks",
            "title": "Bit Manipulation Tricks",
            "lecture": "bit-tricks",
            "worked_example": "single-number",
            "summary": "Masks, shifts and n & (n - 1) answer questions about bits directly.",
            "cues": [
                "Count, flip or test individual bits.",
                "Powers of two, or arithmetic without + and -.",
            ],
            "rounds": ["Easy", "Easy", "Medium", "Medium", "Medium"],
            "pool": {
                "Easy": ["number-of-1-bits", "counting-bits", "reverse-bits", "power-of-two", "hamming-distance"],
                "Medium": ["single-number-ii", "sum-of-two-integers", "bitwise-and-of-numbers-range",
                           "maximum-xor-of-two-numbers-in-an-array"],
                "Hard": [],
            },
        },
        {
            "slug": "xor-pairing",
            "title": "XOR Pairing: Find the Missing Number",
            "lecture": "xor-pairing-find-the-missing-number",
            "worked_example": "missing-number",
            "summary": "x ^ x = 0, so XOR cancels every pair and leaves the odd one out.",
            "cues": [
                "Everything appears twice except one value.",
                "One value is missing from a known range.",
            ],
            "rounds": ["Easy", "Easy", "Medium", "Medium"],
            "pool": {
                "Easy": ["find-the-difference", "decode-xored-array", "find-the-xor-of-numbers-which-appear-twice"],
                "Medium": ["single-number-iii", "find-the-original-array-of-prefix-xor", "xor-queries-of-a-subarray",
                           "count-triplets-that-can-form-two-arrays-of-equal-xor"],
                "Hard": [],
            },
        },
    ],
    "gate": [
        {"slug": "xor-operation-in-an-array", "pattern": "xor-pairing",
         "cue": "XOR a short sequence together."},
        {"slug": "number-complement", "pattern": "bit-tricks",
         "cue": "Flip every bit under a mask."},
        {"slug": "power-of-four", "pattern": "bit-tricks",
         "cue": "One set bit, in an even position."},
        {"slug": "minimum-bit-flips-to-convert-number", "pattern": "bit-tricks",
         "cue": "XOR the two, then count the set bits."},
        {"slug": "set-mismatch", "pattern": "xor-pairing",
         "cue": "One value missing and one doubled in 1..n."},
        {"slug": "count-the-number-of-consistent-strings", "pattern": "bit-tricks",
         "cue": "A set of letters fits in one integer mask."},
    ],
}
