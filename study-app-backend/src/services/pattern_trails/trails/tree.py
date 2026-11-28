"""Tree: DFS with recursion. One path, so the gate mixes in other patterns."""

TOPIC = {
    "slug": "tree",
    "title": "Tree",
    "boss": {"key": "old-oak", "name": "Old Oak"},
    "paths": [
        {
            "slug": "tree-dfs",
            "title": "Tree DFS (Recursion)",
            "lecture": "tree-dfs",
            "worked_example": "maximum-depth-of-binary-tree",
            "summary": "Solve each subtree the same way and combine the answers on the way back up.",
            "cues": [
                "The answer for a node depends on the answers for its children.",
                "Paths from the root, depths, heights or subtree checks.",
            ],
            "pool": {
                "Easy": ["invert-binary-tree", "same-tree", "diameter-of-binary-tree", "balanced-binary-tree",
                         "subtree-of-another-tree", "path-sum", "minimum-depth-of-binary-tree"],
                "Medium": ["count-good-nodes-in-binary-tree", "validate-binary-search-tree",
                           "lowest-common-ancestor-of-a-binary-tree", "path-sum-ii",
                           "flatten-binary-tree-to-linked-list",
                           "construct-binary-tree-from-preorder-and-inorder-traversal"],
                "Hard": ["binary-tree-maximum-path-sum", "serialize-and-deserialize-binary-tree"],
            },
        },
    ],
    "gate": [
        {"slug": "sum-of-left-leaves", "pattern": "tree-dfs",
         "cue": "Visit every node and pass down whether it is a left child."},
        {"slug": "symmetric-tree", "pattern": "tree-dfs",
         "cue": "Compare two subtrees recursively, mirrored."},
        {"slug": "sum-root-to-leaf-numbers", "pattern": "tree-dfs",
         "cue": "Carry the number built so far down each path."},
        {"slug": "house-robber-iii", "pattern": "tree-dfs",
         "cue": "Each node returns two answers to its parent: robbed or not."},
        {"slug": "average-of-levels-in-binary-tree", "pattern": "graph-bfs-levels",
         "cue": "Per level answers: go level by level with a queue."},
        {"slug": "find-subsequence-of-length-k-with-the-largest-sum", "pattern": "top-k-heap",
         "cue": "Keep the k largest values: a heap of size k."},
    ],
}
