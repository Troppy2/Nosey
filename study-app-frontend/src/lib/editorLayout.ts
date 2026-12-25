export const tabs = [
  "Description",
  "Similar",
  "Solutions",
  "Kojo",
  "Notes",
  "Scratch pad",
  "Submissions",
  "Code",
  "Testcase",
  "Test result",
  "Complexity",
] as const;
export type Tab = (typeof tabs)[number];
export type Edge = "center" | "left" | "right" | "top" | "bottom";
export type Panel = {
  kind: "panel";
  id: string;
  tabs: Tab[];
  active: Tab;
  collapsed: boolean;
};
export type Split = {
  kind: "split";
  id: string;
  axis: "row" | "column";
  ratio: number;
  a: Node;
  b: Node;
};
export type Node = Panel | Split;
export type Layout = { root: Node; max: string | null };
export function panel(id: string, items: Tab[]): Panel {
  return { kind: "panel", id, tabs: items, active: items[0], collapsed: false };
}
export function initialLayout(): Layout {
  return {
    max: null,
    root: {
      kind: "split",
      id: "columns",
      axis: "row",
      ratio: 0.42,
      a: panel("left", tabs.slice(0, 7)),
      b: {
        kind: "split",
        id: "rows",
        axis: "column",
        // LeetCode-like: the test pane gets enough room for a case and its result.
        ratio: 0.55,
        a: panel("code", ["Code"]),
        b: panel("bottom", ["Testcase", "Test result", "Complexity"]),
      },
    },
  };
}
export function panels(node: Node): Panel[] {
  return node.kind === "panel"
    ? [node]
    : [...panels(node.a), ...panels(node.b)];
}
/** Fixed panes retain saved split sizes, but never restore moved or folded tabs. */
export function readFixedLayout(raw: string | null): Layout {
  const saved = readLayout(raw);
  const fixed = initialLayout();
  function restore(node: Node): Node {
    if (node.kind === "panel") {
      const old = panels(saved.root).find((item) => item.id === node.id);
      const compatible = old && old.tabs.length === node.tabs.length && old.tabs.every((tab) => node.tabs.includes(tab));
      const items = compatible ? old.tabs : node.tabs;
      return { ...node, tabs: items, active: old && items.includes(old.active) ? old.active : node.active, collapsed: Boolean(old?.collapsed) };
    }
    const axis = node.axis;
    function ratio(old: Node): number | undefined {
      if (old.kind === "panel") return undefined;
      return old.id === node.id && old.axis === axis ? old.ratio : ratio(old.a) ?? ratio(old.b);
    }
    return { ...node, ratio: ratio(saved.root) ?? node.ratio, a: restore(node.a), b: restore(node.b) };
  }
  return unfoldPairs({ root: restore(fixed.root), max: null });
}
/** A pane opened from its rail gets at least this share of the row it sits in. */
export const OPEN_SHARE = 0.3;
/** The nearest side-by-side split holding this panel, and which side it is on. */
export function rowSide(node: Node, id: string): { split: Split; side: "a" | "b" } | null {
  if (node.kind === "panel") return null;
  const deeper = rowSide(node.a, id) ?? rowSide(node.b, id);
  if (deeper) return deeper;
  if (node.axis !== "row") return null;
  if (panels(node.a).some((p) => p.id === id)) return { split: node, side: "a" };
  if (panels(node.b).some((p) => p.id === id)) return { split: node, side: "b" };
  return null;
}
/** The stacked split a folded pane sits in while its neighbour is still open, and which side it is. */
function stackedSide(node: Node, id: string): { split: Split; side: "a" | "b" } | null {
  if (node.kind === "panel") return null;
  if (node.axis === "column") {
    for (const [side, other] of [["a", "b"], ["b", "a"]] as const) {
      const child = node[side];
      if (child.kind === "panel" && child.id === id && child.collapsed && !isFolded(node[other])) return { split: node, side };
    }
  }
  return stackedSide(node.a, id) ?? stackedSide(node.b, id);
}
/** A side of a row is folded when every pane on it is: a column folds as one rail stack. */
export function isFolded(node: Node): boolean {
  return panels(node).every((p) => p.collapsed);
}
function unfoldAll(node: Node): Node {
  if (node.kind === "panel") return node.collapsed ? { ...node, collapsed: false } : node;
  return { ...node, a: unfoldAll(node.a), b: unfoldAll(node.b) };
}
/** Both sides of a row folded would leave nothing open: unfold the second. */
function unfoldPairs(layout: Layout): Layout {
  const fix = (node: Node): Node => {
    if (node.kind === "panel") return node;
    const a = fix(node.a);
    let b = fix(node.b);
    if (node.axis === "row" && isFolded(a) && isFolded(b)) b = unfoldAll(b);
    return { ...node, a, b };
  };
  return { ...layout, root: fix(layout.root) };
}
function transform(node: Node, fn: (node: Node) => Node | null): Node | null {
  if (node.kind === "panel") return fn(node);
  const a = transform(node.a, fn);
  const b = transform(node.b, fn);
  return a && b ? fn({ ...node, a, b }) : (a ?? b);
}
export type Action =
  | { type: "reset" }
  | { type: "reorder"; id: string; tab: Tab; before?: Tab }
  | { type: "select"; tab: Tab }
  | { type: "max" | "collapse"; id: string }
  | { type: "resize"; id: string; ratio: number }
  /** Fold one side of a split, or unfold it: to a rail in a row, to its tab strip in a column. */
  | { type: "fold"; id: string; side: "a" | "b"; folded: boolean }
  /** Unfold a pane and give it room again (its rail or folded strip was clicked). */
  | { type: "open"; id: string }
  /** Fold the side of the row this pane sits on (it got too narrow to read). */
  | { type: "tuck"; id: string }
  | { type: "move"; tab: Tab; to: string; edge: Edge; before?: Tab };
export function reduceLayout(state: Layout, action: Action): Layout {
  if (action.type === "reset") return initialLayout();
  if (action.type === "fold" || action.type === "open" || action.type === "tuck") {
    let place: { split: Split; side: "a" | "b" } | null = null;
    if (action.type === "open") place = stackedSide(state.root, action.id) ?? rowSide(state.root, action.id);
    else if (action.type === "tuck") place = rowSide(state.root, action.id);
    else {
      const find = (node: Node): Split | null => node.kind === "panel" ? null : node.id === action.id ? node : find(node.a) ?? find(node.b);
      const split = find(state.root);
      if (split) place = { split, side: action.side };
    }
    if (!place) return state;
    const { split, side } = place;
    const folding = action.type === "tuck" || (action.type === "fold" && action.folded);
    // Never fold both sides of one split.
    if (folding && isFolded(side === "a" ? split.b : split.a)) return state;
    const swap = (node: Node): Node => folding
      ? (function fold(n: Node): Node { return n.kind === "panel" ? (n.collapsed ? n : { ...n, collapsed: true }) : { ...n, a: fold(n.a), b: fold(n.b) }; })(node)
      : unfoldAll(node);
    const root = transform(state.root, (n) => {
      if (n.kind !== "split" || n.id !== split.id) return n;
      const next = { ...n, [side]: swap(n[side]) } as Split;
      // Opened from its rail: give that side room again.
      const share = side === "a" ? next.ratio : 1 - next.ratio;
      if (action.type === "open" && share < OPEN_SHARE) next.ratio = side === "a" ? OPEN_SHARE : 1 - OPEN_SHARE;
      return next;
    });
    return root ? { ...state, root } : state;
  }
  if (action.type === "reorder") {
    const root = transform(state.root, (node) => {
      if (node.kind !== "panel" || node.id !== action.id || !node.tabs.includes(action.tab) || action.before === action.tab || (action.before && !node.tabs.includes(action.before))) return node;
      const items = node.tabs.filter((tab) => tab !== action.tab);
      const index = action.before ? items.indexOf(action.before) : items.length;
      items.splice(index, 0, action.tab);
      return { ...node, tabs: items };
    });
    return root ? { ...state, root } : state;
  }
  if (action.type === "max") {
    if (state.max === action.id) return { ...state, max: null };
    const target = panels(state.root).find((panel) => panel.id === action.id);
    if (!target) return state;
    const expanded = target.collapsed
      ? reduceLayout(state, { type: "select", tab: target.active })
      : state;
    return { ...expanded, max: target.id };
  }
  if (action.type === "move") {
    const group = panels(state.root);
    const source = group.find((p) => p.tabs.includes(action.tab));
    const target = group.find((p) => p.id === action.to);
    if (
      !source ||
      !target ||
      (source === target &&
        (action.before === action.tab || source.tabs.length === 1))
    )
      return state;
    let serial = 0;
    while (group.some((p) => p.id === "panel-" + serial)) serial++;
    const root = transform(state.root, (n) => {
      if (n.kind !== "panel") return n;
      const items = n.tabs.filter((t) => t !== action.tab);
      const existing = {
        ...n,
        tabs: items,
        active: items.includes(n.active) ? n.active : items[0],
      };
      if (n.id !== target.id) return items.length ? existing : null;
      if (action.edge === "center") {
        const index = action.before ? items.indexOf(action.before) : -1;
        items.splice(index < 0 ? items.length : index, 0, action.tab);
        return { ...existing, active: action.tab, collapsed: false };
      }
      const fresh = panel("panel-" + serial, [action.tab]);
      const first = action.edge === "top" || action.edge === "left";
      const ids = (node: Node): string[] =>
        node.kind === "panel"
          ? [node.id]
          : [node.id, ...ids(node.a), ...ids(node.b)];
      const used = ids(state.root);
      let splitId = "split-" + serial;
      while (used.includes(splitId)) splitId += "s";
      return {
        kind: "split",
        id: splitId,
        axis: ["left", "right"].includes(action.edge) ? "row" : "column",
        ratio: 0.5,
        a: first ? fresh : existing,
        b: first ? existing : fresh,
      };
    });
    return root ? { root, max: null } : state;
  }
  let max = state.max;
  // Folding one panel of a column unfolds the other, so a column never ends up as
  // two bare tab strips with nothing open.
  let sibling: string | null = null;
  if (action.type === "collapse") {
    const find = (node: Node): void => {
      if (node.kind !== "split") return;
      const [a, b] = [node.a, node.b];
      if (a.kind === "panel" && a.id === action.id && b.kind === "panel") sibling = b.id;
      if (b.kind === "panel" && b.id === action.id && a.kind === "panel") sibling = a.id;
      find(a);
      find(b);
    };
    find(state.root);
    // Only when folding; unfolding a panel leaves its neighbor as it is.
    if (panels(state.root).find((p) => p.id === action.id)?.collapsed) sibling = null;
  }
  const root = transform(state.root, (n) => {
    if (action.type === "collapse" && n.kind === "panel" && n.id === sibling && n.collapsed)
      return { ...n, collapsed: false };
    if (
      action.type === "select" &&
      n.kind === "panel" &&
      n.tabs.includes(action.tab)
    ) {
      if (max && max !== n.id) max = null;
      return { ...n, active: action.tab, collapsed: false };
    }
    if (action.type === "resize" && n.kind === "split" && n.id === action.id)
      return { ...n, ratio: Math.min(0.88, Math.max(0.12, action.ratio)) };
    if (action.type === "collapse" && n.kind === "panel" && n.id === action.id)
      return { ...n, collapsed: !n.collapsed };
    return n;
  });
  return root ? { root, max } : state;
}
/** A tab added after a layout was saved joins the pane holding its neighbour, so old
 * layouts keep their pane sizes instead of failing validation and resetting. */
function addMissingTab(root: Node, tab: Tab, after: Tab) {
  const all = panels(root);
  if (all.some((p) => Array.isArray(p.tabs) && p.tabs.includes(tab))) return;
  const home = all.find((p) => Array.isArray(p.tabs) && p.tabs.includes(after));
  if (home) home.tabs.splice(home.tabs.indexOf(after) + 1, 0, tab);
}
export function readLayout(raw: string | null): Layout {
  try {
    const layout = JSON.parse(raw ?? "null") as Layout;
    if (layout?.root) addMissingTab(layout.root, "Similar", "Description");
    if (layout?.root) addMissingTab(layout.root, "Scratch pad", "Notes");
    const ids = new Set<string>();
    const seen = new Set<Tab>();
    function valid(n: Node): boolean {
      if (
        !n ||
        typeof n.id !== "string" ||
        ids.has(n.id) ||
        ids.size > tabs.length * 2
      )
        return false;
      ids.add(n.id);
      if (n.kind === "split")
        return (
          ["row", "column"].includes(n.axis) &&
          n.ratio >= 0.12 &&
          n.ratio <= 0.88 &&
          typeof n.ratio === "number" &&
          valid(n.a) &&
          valid(n.b)
        );
      if (
        n.kind !== "panel" ||
        typeof n.collapsed !== "boolean" ||
        !Array.isArray(n.tabs) ||
        !n.tabs.includes(n.active)
      )
        return false;
      return n.tabs.every((t) => {
        if (!tabs.includes(t) || seen.has(t)) return false;
        seen.add(t);
        return true;
      });
    }
    if (
      layout &&
      valid(layout.root) &&
      seen.size === tabs.length &&
      (layout.max === null ||
        panels(layout.root).some((p) => p.id === layout.max))
    )
      return layout;
  } catch {
    /* Old or damaged preference. */
  }
  return initialLayout();
}
