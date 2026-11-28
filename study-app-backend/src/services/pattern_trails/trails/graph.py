"""Graph: fifteen paths, ordered easy to hard (grids first, shortest paths and spanning
trees last). The six Union Find variant paths teach implementations of the same
pattern, so they share one problem pool, run 3 rounds each, and share the gate
pattern "union-find" (the gate never asks you to tell them apart)."""

# Shared by the Union Find path and its six variants. Each path drops its own worked example.
UF_POOL = {
    "Easy": ["find-if-path-exists-in-graph"],
    "Medium": ["redundant-connection", "number-of-provinces", "accounts-merge", "satisfiability-of-equality-equations",
               "most-stones-removed-with-same-row-or-column", "number-of-operations-to-make-network-connected",
               "lexicographically-smallest-equivalent-string", "smallest-string-with-swaps", "graph-valid-tree",
               "number-of-connected-components-in-an-undirected-graph"],
    "Hard": ["redundant-connection-ii", "swim-in-rising-water", "remove-max-number-of-edges-to-keep-graph-fully-traversable",
             "similar-string-groups"],
}


def _uf_pool(worked_example: str) -> dict[str, list[str]]:
    return {d: [s for s in slugs if s != worked_example] for d, slugs in UF_POOL.items()}


def _uf_variant(slug: str, title: str, lecture: str, worked: str, summary: str) -> dict:
    return {
        "slug": slug,
        "title": title,
        "lecture": lecture,
        "worked_example": worked,
        "summary": summary,
        "cues": [
            "Items join into groups and you ask whether two are in the same group.",
            "Edges arrive one at a time; detect the one that closes a cycle.",
        ],
        "rounds": ["Medium", "Medium", "Hard"],
        "gate_pattern": "union-find",
        "pool": _uf_pool(worked),
    }


TOPIC = {
    "slug": "graph",
    "title": "Graph",
    "boss": {"key": "node-spider", "name": "Node Spider"},
    "paths": [
        {
            "slug": "grid-dfs",
            "title": "Grid DFS",
            "lecture": "grid-dfs-bfs",
            "worked_example": "number-of-islands",
            "summary": "Treat each cell as a node and flood every connected region with DFS.",
            "cues": [
                "A grid of land and water, or colors: count or reshape connected regions.",
                "Neighbors are the four cells up, down, left and right.",
            ],
            "rounds": ["Easy", "Medium", "Medium", "Medium", "Hard"],
            "pool": {
                "Easy": ["flood-fill", "island-perimeter"],
                "Medium": ["surrounded-regions", "pacific-atlantic-water-flow", "number-of-closed-islands",
                           "count-sub-islands", "number-of-enclaves"],
                "Hard": ["making-a-large-island", "longest-increasing-path-in-a-matrix"],
            },
        },
        {
            "slug": "grid-bfs",
            "title": "Grid BFS",
            "lecture": "grid-bfs",
            "worked_example": "max-area-of-island",
            "summary": "Spread from a cell one ring at a time; the ring number is the distance.",
            "cues": [
                "The fewest steps across a grid.",
                "Every move costs the same.",
            ],
            "rounds": ["Medium", "Medium", "Medium", "Hard"],
            "pool": {
                "Easy": [],
                "Medium": ["shortest-path-in-binary-matrix", "nearest-exit-from-entrance-in-maze", "snakes-and-ladders",
                           "check-if-there-is-a-valid-path-in-a-grid"],
                "Hard": ["shortest-path-in-a-grid-with-obstacles-elimination",
                         "minimum-moves-to-move-a-box-to-their-target-location"],
            },
        },
        {
            "slug": "graph-dfs",
            "title": "Graph DFS",
            "lecture": "graph-dfs",
            "worked_example": "clone-graph",
            "summary": "Follow edges as deep as they go, marking nodes so each is visited once.",
            "cues": [
                "Nodes and edges given as a list or adjacency map.",
                "Reachability, copying, or exploring every path.",
            ],
            "rounds": ["Medium", "Medium", "Medium", "Medium", "Hard"],
            "pool": {
                "Easy": ["find-if-path-exists-in-graph"],
                "Medium": ["keys-and-rooms", "number-of-provinces", "all-paths-from-source-to-target",
                           "reorder-routes-to-make-all-paths-lead-to-the-city-zero", "evaluate-division"],
                "Hard": ["reconstruct-itinerary", "critical-connections-in-a-network"],
            },
        },
        {
            "slug": "graph-bfs-levels",
            "title": "Graph BFS: Shortest Path by Levels",
            "lecture": "graph-bfs-shortest-path-by-levels",
            "worked_example": "word-ladder",
            "summary": "BFS from the start; the level you reach a node on is its distance.",
            "cues": [
                "The minimum number of moves or transformations.",
                "States connect to neighbors by one small change.",
            ],
            "rounds": ["Medium", "Medium", "Medium", "Hard"],
            "pool": {
                "Easy": [],
                "Medium": ["minimum-genetic-mutation", "open-the-lock", "jump-game-iii", "minimum-jumps-to-reach-home"],
                "Hard": ["bus-routes", "word-ladder-ii"],
            },
        },
        {
            "slug": "multi-source-bfs",
            "title": "Multi-Source BFS",
            "lecture": "multi-source-bfs",
            "worked_example": "rotting-oranges",
            "summary": "Start BFS from every source at once, so each cell gets its nearest one.",
            "cues": [
                "Many starting points spread at the same speed.",
                "Distance to the nearest of several things.",
            ],
            "rounds": ["Medium", "Medium", "Medium", "Medium"],
            "pool": {
                "Easy": [],
                "Medium": ["01-matrix", "as-far-from-land-as-possible", "map-of-highest-peak", "shortest-bridge",
                           "walls-and-gates"],
                "Hard": ["escape-the-spreading-fire"],
            },
        },
        {
            "slug": "topological-sort",
            "title": "Topological Sort",
            "lecture": "topological-sort",
            "worked_example": "course-schedule",
            "summary": "Repeatedly take a node with no remaining prerequisites.",
            "cues": [
                "Prerequisites, dependencies, or an order that must be respected.",
                "Is there a cycle in a directed graph?",
            ],
            "rounds": ["Medium", "Medium", "Medium", "Hard", "Hard"],
            "pool": {
                "Easy": [],
                "Medium": ["course-schedule-ii", "find-eventual-safe-states", "minimum-height-trees", "loud-and-rich",
                           "find-all-possible-recipes-from-given-supplies"],
                "Hard": ["alien-dictionary", "parallel-courses-iii", "sort-items-by-groups-respecting-dependencies"],
            },
        },
        {
            "slug": "union-find",
            "title": "Union Find (Disjoint Set)",
            "lecture": "union-find",
            "worked_example": "redundant-connection",
            "summary": "Keep a parent for each item; two items are connected when their roots match.",
            "cues": [
                "Items join into groups and you ask whether two are in the same group.",
                "Edges arrive one at a time; detect the one that closes a cycle.",
            ],
            "rounds": ["Medium", "Medium", "Medium", "Medium", "Hard"],
            "pool": _uf_pool("redundant-connection"),
        },
        _uf_variant("union-find-quick-find", "Union Find: Quick-Find", "union-find-quick-find",
                    "number-of-connected-components-in-an-undirected-graph",
                    "Store each item's group id directly: finds are O(1), unions relabel."),
        _uf_variant("union-find-quick-union", "Union Find: Quick-Union", "union-find-quick-union",
                    "redundant-connection", "Point roots at roots: unions are cheap, finds walk up."),
        _uf_variant("union-find-by-size", "Union Find: Union by Size", "union-find-union-by-size",
                    "number-of-connected-components-in-an-undirected-graph",
                    "Hang the smaller tree under the bigger one to keep trees shallow."),
        _uf_variant("union-find-by-rank", "Union Find: Union by Rank", "union-find-union-by-rank",
                    "graph-valid-tree", "Hang the shorter tree under the taller one."),
        _uf_variant("union-find-path-compression", "Union Find: Path Compression", "union-find-path-compression",
                    "redundant-connection", "After a find, point every node on the way straight at the root."),
        _uf_variant("union-find-path-halving", "Union Find: Path Halving and Path Splitting",
                    "union-find-path-halving-splitting", "graph-valid-tree",
                    "Shorten the path while you walk it, one hop at a time."),
        {
            "slug": "dijkstra",
            "title": "Dijkstra's Shortest Path",
            "lecture": "dijkstra",
            "worked_example": "network-delay-time",
            "summary": "Always settle the closest unsettled node next, using a min-heap.",
            "cues": [
                "Shortest path when edges have different, non-negative weights.",
                "Minimize the total cost, time or effort of a route.",
            ],
            "rounds": ["Medium", "Medium", "Medium", "Hard", "Hard"],
            "pool": {
                "Easy": [],
                "Medium": ["path-with-maximum-probability", "path-with-minimum-effort", "cheapest-flights-within-k-stops",
                           "number-of-ways-to-arrive-at-destination",
                           "find-the-city-with-the-smallest-number-of-neighbors-at-a-threshold-distance"],
                "Hard": ["minimum-cost-to-make-at-least-one-valid-path-in-a-grid",
                         "minimum-obstacle-removal-to-reach-corner", "swim-in-rising-water"],
            },
        },
        {
            "slug": "minimum-spanning-tree",
            "title": "Minimum Spanning Tree (Prim's)",
            "lecture": "minimum-spanning-tree",
            "worked_example": "min-cost-to-connect-all-points",
            "summary": "Grow one tree by always adding the cheapest edge to a new node.",
            "cues": [
                "Connect everything at the lowest total cost.",
                "No cycles needed: n nodes, n - 1 edges.",
            ],
            "rounds": ["Hard", "Hard"],
            "pool": {
                "Easy": [],
                "Medium": ["path-with-minimum-effort"],
                "Hard": ["find-critical-and-pseudo-critical-edges-in-minimum-spanning-tree",
                         "checking-existence-of-edge-length-limited-paths", "number-of-good-paths"],
            },
        },
    ],
    "gate": [
        {"slug": "coloring-a-border", "pattern": "grid-dfs",
         "cue": "Find one connected region, then recolor its edge."},
        {"slug": "detonate-the-maximum-bombs", "pattern": "graph-dfs",
         "cue": "A bomb reaches others, which reach more: explore from each."},
        {"slug": "shortest-path-with-alternating-colors", "pattern": "graph-bfs-levels",
         "cue": "Fewest edges, with the color as part of the state."},
        {"slug": "find-the-safest-path-in-a-grid", "pattern": "multi-source-bfs",
         "cue": "Distance from every thief at once."},
        {"slug": "minimum-number-of-vertices-to-reach-all-nodes", "pattern": "topological-sort",
         "cue": "Nodes nobody points to: in-degree zero."},
        {"slug": "count-the-number-of-complete-components", "pattern": "union-find",
         "cue": "Group the nodes, then check each group's edge count."},
        {"slug": "minimum-cost-to-reach-destination-in-time", "pattern": "dijkstra",
         "cue": "Cheapest route under a time limit, weights differ."},
        {"slug": "the-time-when-the-network-becomes-idle", "pattern": "graph-bfs-levels",
         "cue": "Every edge takes one second: BFS distances from the server."},
    ],
}
