"""Math: matrix traversal and layers. One path, so the gate mixes in other patterns."""

TOPIC = {
    "slug": "math",
    "title": "Math",
    "boss": {"key": "matrix-moth", "name": "Matrix Moth"},
    "paths": [
        {
            "slug": "matrix-layers",
            "title": "Matrix Traversal and Layers",
            "lecture": "matrix-layers",
            "worked_example": "spiral-matrix",
            "summary": "Walk a grid by its boundaries, layer by layer, shrinking them as you go.",
            "cues": [
                "Visit a matrix in an order other than row by row: spiral, diagonal, rings.",
                "Rotate or transform a square matrix in place.",
            ],
            "rounds": ["Easy", "Easy", "Medium", "Medium", "Medium"],
            "pool": {
                "Easy": ["matrix-diagonal-sum", "transpose-matrix", "toeplitz-matrix", "flipping-an-image"],
                "Medium": ["spiral-matrix-ii", "rotate-image", "set-matrix-zeroes", "diagonal-traverse",
                           "game-of-life", "spiral-matrix-iii"],
                "Hard": [],
            },
        },
    ],
    "gate": [
        {"slug": "spiral-matrix-iv", "pattern": "matrix-layers",
         "cue": "Fill a grid in spiral order, layer by layer."},
        {"slug": "determine-whether-matrix-can-be-obtained-by-rotation", "pattern": "matrix-layers",
         "cue": "Rotate the matrix in place and compare."},
        {"slug": "reshape-the-matrix", "pattern": "matrix-layers",
         "cue": "Map each position to its new row and column."},
        {"slug": "lucky-numbers-in-a-matrix", "pattern": "hash-map-counting",
         "cue": "Row minimums and column maximums: collect, then compare."},
        {"slug": "count-square-submatrices-with-all-ones", "pattern": "prefix-sums",
         "cue": "Answers grow from neighbors already computed."},
        {"slug": "minimum-length-of-string-after-deleting-similar-ends", "pattern": "two-pointers-sorted",
         "cue": "Trim matching ends: one pointer at each end."},
    ],
}
