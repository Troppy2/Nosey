"""Heap / Priority Queue: heap basics, top k, and two heaps."""

TOPIC = {
    "slug": "heap-priority-queue",
    "title": "Heap / Priority Queue",
    "boss": {"key": "heap-king", "name": "Heap King"},
    "paths": [
        {
            "slug": "heap-basics",
            "title": "Heaps: Min-Heap and Max-Heap",
            "lecture": "heap-basics",
            "worked_example": "last-stone-weight",
            "summary": "Always take the smallest (or largest) item next, in O(log n).",
            "cues": [
                "Repeatedly take the biggest or smallest and put something back.",
                "Scheduling: what should run next?",
            ],
            "pool": {
                "Easy": ["relative-ranks", "take-gifts-from-the-richest-pile", "minimum-amount-of-time-to-fill-cups"],
                "Medium": ["task-scheduler", "reorganize-string", "seat-reservation-manager",
                           "single-threaded-cpu", "furthest-building-you-can-reach"],
                "Hard": ["minimum-cost-to-hire-k-workers", "trapping-rain-water-ii"],
            },
        },
        {
            "slug": "top-k-heap",
            "title": "Top K with a Heap",
            "lecture": "top-k-heap",
            "worked_example": "kth-largest-element-in-an-array",
            "summary": "Keep a heap of size k; whatever it holds at the end is the top k.",
            "cues": [
                "The k largest, smallest, closest or most frequent.",
                "n is large but k is small.",
            ],
            "pool": {
                "Easy": ["the-k-weakest-rows-in-a-matrix", "maximum-product-of-two-elements-in-an-array",
                         "kth-largest-element-in-a-stream"],
                "Medium": ["k-closest-points-to-origin", "top-k-frequent-words", "find-k-pairs-with-smallest-sums",
                           "kth-smallest-element-in-a-sorted-matrix", "k-th-smallest-prime-fraction"],
                "Hard": ["maximum-performance-of-a-team", "ipo"],
            },
        },
        {
            "slug": "two-heaps",
            "title": "Two Heaps (Running Median)",
            "lecture": "two-heaps",
            "worked_example": "find-median-from-data-stream",
            "summary": "A max-heap for the low half, a min-heap for the high half, kept balanced.",
            "cues": [
                "The median, or the middle, of values that keep arriving.",
                "Two groups where you always need the top of each.",
            ],
            "rounds": ["Medium", "Medium", "Hard"],
            "pool": {
                "Easy": [],
                "Medium": ["process-tasks-using-servers", "maximum-subsequence-score",
                           "the-number-of-the-smallest-unoccupied-chair"],
                "Hard": ["sliding-window-median", "minimum-number-of-refueling-stops"],
            },
        },
    ],
    "gate": [
        {"slug": "sort-array-by-increasing-frequency", "pattern": "hash-map-counting",
         "cue": "Count first; the order is just sorted counts."},
        {"slug": "kth-smallest-element-in-a-bst", "pattern": "tree-dfs",
         "cue": "A BST's inorder walk is already sorted."},
        {"slug": "find-k-closest-elements", "pattern": "binary-search-index",
         "cue": "Sorted input: binary search for where the window starts."},
        {"slug": "last-stone-weight-ii", "pattern": "heap-basics",
         "cue": "Smash the two heaviest repeatedly."},
        {"slug": "maximal-score-after-applying-k-operations", "pattern": "heap-basics",
         "cue": "Take the biggest, shrink it, put it back: a max-heap."},
        {"slug": "find-the-kth-largest-integer-in-the-array", "pattern": "top-k-heap",
         "cue": "Only the kth largest is needed: keep k items."},
        {"slug": "total-cost-to-hire-k-workers", "pattern": "two-heaps",
         "cue": "Candidates from both ends: one heap per side."},
    ],
}
