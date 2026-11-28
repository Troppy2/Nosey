"""Design: classes around a hash map, hash map + linked list (LRU), stacks and queues."""

TOPIC = {
    "slug": "design",
    "title": "Design",
    "boss": {"key": "blueprint-golem", "name": "Blueprint Golem"},
    "paths": [
        {
            "slug": "design-hash-map-class",
            "title": "Classes Around a Hash Map",
            "lecture": "design-hash-map-class",
            "worked_example": "design-underground-system",
            "summary": "Pick the dictionaries first; every method is then a lookup and an update.",
            "cues": [
                "Implement a class whose methods read and record keyed data.",
                "Each call must be fast: O(1) by key.",
            ],
            "rounds": ["Easy", "Easy", "Medium", "Medium"],
            "pool": {
                "Easy": ["design-hashmap", "design-hashset", "design-parking-system"],
                "Medium": ["snapshot-array", "design-a-number-container-system", "design-authentication-manager"],
                "Hard": [],
            },
        },
        {
            "slug": "design-lru",
            "title": "Hash Map + Linked List (LRU)",
            "lecture": "design-lru",
            "worked_example": "lru-cache",
            "summary": "A hash map finds the node, a doubly linked list keeps the order.",
            "cues": [
                "Evict the least recently used, or keep items in use order.",
                "Find by key and move to the front, both in O(1).",
            ],
            "rounds": ["Medium", "Medium", "Hard"],
            "pool": {
                "Easy": [],
                "Medium": ["design-browser-history", "design-linked-list", "insert-delete-getrandom-o1"],
                "Hard": ["lfu-cache", "all-oone-data-structure"],
            },
        },
        {
            "slug": "design-queue-stack",
            "title": "Stacks and Queues as Classes",
            "lecture": "design-queue-stack",
            "worked_example": "design-circular-queue",
            "summary": "Build the structure from an array or two stacks; track the ends with indexes.",
            "cues": [
                "Implement push, pop, peek or front and back operations.",
                "A fixed capacity that wraps around, or one structure built from another.",
            ],
            "rounds": ["Easy", "Easy", "Medium", "Hard"],
            "pool": {
                "Easy": ["implement-queue-using-stacks", "implement-stack-using-queues", "design-an-ordered-stream"],
                "Medium": ["design-front-middle-back-queue", "design-a-stack-with-increment-operation"],
                "Hard": ["maximum-frequency-stack", "dinner-plate-stacks"],
            },
        },
    ],
    "gate": [
        {"slug": "design-twitter", "pattern": "design-hash-map-class",
         "cue": "Users, follows and posts are keyed records: dictionaries per method."},
        {"slug": "stock-price-fluctuation", "pattern": "design-hash-map-class",
         "cue": "Prices keyed by timestamp, corrected later: a map holds the truth."},
        {"slug": "design-circular-deque", "pattern": "design-queue-stack",
         "cue": "Fixed capacity, both ends: an array with wrapping indexes."},
        {"slug": "find-median-from-data-stream", "pattern": "two-heaps",
         "cue": "The middle of values that keep arriving: a heap for each half."},
        {"slug": "design-add-and-search-words-data-structure", "pattern": "trie",
         "cue": "Words searched letter by letter, with wildcards: a prefix tree."},
    ],
}
