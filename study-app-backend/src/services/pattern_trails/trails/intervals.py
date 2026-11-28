"""Intervals: the sweep line, and sorting with a tiebreak then scanning."""

TOPIC = {
    "slug": "intervals",
    "title": "Intervals",
    "boss": {"key": "calendar-crab", "name": "Calendar Crab"},
    "paths": [
        {
            "slug": "sweep-line",
            "title": "Sweep Line",
            "lecture": "sweep-line",
            "worked_example": "meeting-rooms-ii",
            "summary": "Turn intervals into start and end events and sweep them in time order.",
            "cues": [
                "How many things overlap at the busiest moment?",
                "Capacity over time: rooms, cars, people.",
            ],
            "rounds": ["Easy", "Medium", "Medium", "Medium", "Hard"],
            "pool": {
                "Easy": ["maximum-population-year", "check-if-all-the-integers-in-a-range-are-covered"],
                "Medium": ["car-pooling", "my-calendar-i", "corporate-flight-bookings",
                           "minimum-number-of-arrows-to-burst-balloons"],
                "Hard": ["minimum-interval-to-include-each-query", "the-skyline-problem"],
            },
        },
        {
            "slug": "sort-tiebreak-scan",
            "title": "Sort With a Tiebreak Key + Scan",
            "lecture": "sort-with-a-tiebreak-key-scan",
            "worked_example": "merge-intervals",
            "summary": "Sort by start (break ties on purpose), then one scan merges or counts.",
            "cues": [
                "Merge, insert or remove overlapping intervals.",
                "The order of equal starts changes the answer.",
            ],
            "rounds": ["Medium", "Medium", "Medium", "Hard"],
            "pool": {
                "Easy": [],
                "Medium": ["insert-interval", "non-overlapping-intervals", "remove-covered-intervals",
                           "maximum-length-of-pair-chain"],
                "Hard": ["russian-doll-envelopes", "data-stream-as-disjoint-intervals"],
            },
        },
    ],
    "gate": [
        {"slug": "describe-the-painting", "pattern": "sweep-line",
         "cue": "Colors start and stop: sweep the change points in order."},
        {"slug": "summary-ranges", "pattern": "sort-tiebreak-scan",
         "cue": "Already sorted: one scan groups consecutive runs."},
        {"slug": "video-stitching", "pattern": "sort-tiebreak-scan",
         "cue": "Sort clips by start, then scan to cover the range."},
        {"slug": "number-of-flowers-in-full-bloom", "pattern": "sweep-line",
         "cue": "Starts and ends as events; count what is open at each time."},
        {"slug": "meeting-rooms", "pattern": "sort-tiebreak-scan",
         "cue": "Sort by start and check neighbors for overlap."},
        {"slug": "partition-labels", "pattern": "running-minimum",
         "cue": "Carry the farthest last index seen so far."},
    ],
}
