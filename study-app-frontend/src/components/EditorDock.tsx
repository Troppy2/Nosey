import { createPortal } from "react-dom";
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { CodingLock } from "./Tab";
import { DescriptionIcon, SolutionsIcon, ChatIcon, NotebookIcon, HistoryIcon, CodeIcon, TestcaseIcon, TerminalIcon, ComplexityIcon, ChevronDownIcon, ChevronUpIcon, ProblemListIcon, PencilIcon } from "../icons";
import { scopeKey } from "../lib/api";
import { useMobileShell } from "../lib/useMobileShell";
import { initialLayout, isFolded, panels, readFixedLayout, reduceLayout, tabs, type Action, type Tab, type Panel, type Split, type Node } from "../lib/editorLayout";
import "../styles/components/editor-dock.css";
const icons = { Description: DescriptionIcon, Similar: ProblemListIcon, Solutions: SolutionsIcon, Kojo: ChatIcon, Notes: NotebookIcon, "Scratch pad": PencilIcon, Submissions: HistoryIcon, Code: CodeIcon, Testcase: TestcaseIcon, "Test result": TerminalIcon, Complexity: ComplexityIcon };
const phoneTabs: Tab[] = ["Description", "Similar", "Code", "Testcase", "Test result", "Solutions", "Kojo", "Notes", "Scratch pad", "Submissions", "Complexity"];
function panelName(panel: Panel) { return panel.tabs[0] + " panel"; }
const tabName = (tab: Tab) => (tab === "Testcase" ? "Test cases" : tab);
type MenuItem = {
  key: string;
  label: ReactNode;
  icon?: ReactNode;
  trail?: ReactNode;
  onSelect: () => void;
};
type MenuSection = { title?: string; items: MenuItem[]; row?: boolean };
/** Overflow tabs use a keyboard-operable menu:
    arrow keys move between items, Escape closes and returns focus. */
function DockMenu({
  label,
  sections,
  onClose,
  className = "",
}: {
  label: string;
  sections: MenuSection[];
  onClose: (refocus: boolean) => void;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, []);
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      className={"lc-dock-pop " + className}
      onKeyDown={(e) => {
        const items = Array.from(
          ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
        );
        const index = items.indexOf(document.activeElement as HTMLElement);
        const next: Record<string, number> = {
          ArrowDown: index + 1,
          ArrowRight: index + 1,
          ArrowUp: index - 1,
          ArrowLeft: index - 1,
          Home: 0,
          End: items.length - 1,
        };
        if (e.key in next && items.length) {
          e.preventDefault();
          e.stopPropagation();
          items[(next[e.key] + items.length) % items.length].focus();
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose(true);
        } else if (e.key === "Tab") onClose(false);
      }}
    >
      {sections
        .filter((s) => s.items.length)
        .map((s, i) => (
          <div
            key={s.title ?? i}
            role="group"
            aria-label={s.title}
            className={"lc-dock-menu-group" + (s.row ? " is-row" : "")}
          >
            {s.title && (
              <div className="lc-dock-menu-title" aria-hidden="true">
                {s.title}
              </div>
            )}
            <div className="lc-dock-menu-items">
              {s.items.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className="lc-dock-menu-item"
                  onClick={item.onSelect}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {item.trail}
                </button>
              ))}
            </div>
          </div>
        ))}
    </div>
  );
}
/** Closes a menu on a pointer press outside `box`. */
function useOutsideClose(open: boolean, box: React.RefObject<HTMLElement>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (!box.current?.contains(e.target as HTMLElement)) close();
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, box, close]);
}
type Contents = Record<Tab, ReactNode>;
type Locks = Partial<Record<Tab, string>>;
/** Below this width a pane's tabs and content stop being readable, so it shows a rail. */
const RAIL_AT = 200;
/** Dragging a divider this close to the edge folds that side to its rail, so a pane
    never sits squeezed between readable and folded. */
const FOLD_SNAP = RAIL_AT;
/** A folded side unfolds only past this, so the reopened pane is clearly wider than RAIL_AT. */
const UNFOLD_AT = RAIL_AT + 48;
/** The same for stacked panes, by height: a pane this short folds to its tab strip. */
const FOLD_SNAP_Y = 110;
const UNFOLD_AT_Y = FOLD_SNAP_Y + 40;
/** A rail of stacked tab buttons with vertical labels, LeetCode style. A click opens the
    pane again on that tab. */
function DockRail({ panel, locks, onOpen }: { panel: Pick<Panel, "tabs" | "active">; locks: Locks; onOpen: (tab: Tab) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  // Too short for the vertical labels (a stacked pane): icons only, names stay as tooltips.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const check = () => {
      const full = element.dataset.full ? Number(element.dataset.full) : element.scrollHeight;
      if (!element.classList.contains("is-compact")) element.dataset.full = String(element.scrollHeight);
      setCompact(full > element.clientHeight + 1);
    };
    const observer = new ResizeObserver(check);
    observer.observe(element);
    check();
    return () => observer.disconnect();
  }, [panel.tabs]);
  return <div ref={ref} className={"lc-dock-rail" + (compact ? " is-compact" : "")} role="tablist" aria-orientation="vertical" aria-label={panel.tabs[0] + " panel tabs, folded"}>
    {panel.tabs.map((tab, index) => {
      const Icon = icons[tab];
      return <button key={tab} type="button" role="tab" id={"lc-tab-" + tab.replace(/ /g, "-")} aria-selected={tab === panel.active} tabIndex={tab === panel.active ? 0 : -1}
        className="lc-dock-rail-tab" title={locks[tab] ?? "Open " + tabName(tab)} onClick={() => onOpen(tab)}
        onKeyDown={(event) => {
          const offsets: Record<string, number> = {ArrowDown:index + 1, ArrowUp:index - 1, Home:0, End:panel.tabs.length - 1};
          if (!(event.key in offsets)) return;
          event.preventDefault();
          const next = panel.tabs[(offsets[event.key] + panel.tabs.length) % panel.tabs.length];
          (event.currentTarget.parentElement?.children[panel.tabs.indexOf(next)] as HTMLElement | undefined)?.focus();
        }}>
        <Icon size={16} /><span>{tabName(tab)}</span>
        {locks[tab] ? <CodingLock size={12} aria-label="Locked" /> : null}
      </button>;
    })}
  </div>;
}
function DockPanel({ panel, locks, select, attach, reorder, mobile, strip: stripAt, onOpen, onNarrow }: {
  panel: Panel;
  locks: Locks;
  select: (tab: Tab) => void;
  attach: (tab: Tab, element: HTMLDivElement | null) => void;
  reorder: (tab: Tab, before?: Tab) => void;
  mobile: boolean;
  /** Folded in a stack: only the tab strip shows, at this end of it. */
  strip?: "top" | "bottom";
  /** Unfold the pane (and give it room) on this tab. */
  onOpen: (tab: Tab) => void;
  /** The pane is too narrow to read: fold its side of the row. */
  onNarrow: () => void;
}) {
  const section = useRef<HTMLElement>(null);
  const [paneWidth, setPaneWidth] = useState(Infinity);
  // The pane's own width decides, not the window's: a narrow pane next to a wide one rails too.
  useLayoutEffect(() => {
    const element = section.current;
    if (!element || mobile) return;
    const observer = new ResizeObserver(() => setPaneWidth(element.getBoundingClientRect().width));
    observer.observe(element);
    setPaneWidth(element.getBoundingClientRect().width);
    return () => observer.disconnect();
  }, [mobile]);
  // 0 means not measured (hidden, or no layout engine), never "narrow".
  const narrow = paneWidth > 0 && paneWidth < RAIL_AT;
  const rail = !mobile && !stripAt && (panel.collapsed || narrow);
  // A rail in a wide box wastes the room: a pane left too narrow (a saved size, a smaller
  // window, arrow keys) folds, so its slot shrinks to the rail.
  useEffect(() => {
    if (mobile || panel.collapsed || !narrow) return;
    // Measure again: just after unfolding, paneWidth still holds the rail's width.
    const now = section.current?.getBoundingClientRect().width ?? paneWidth;
    if (now > 0 && now < RAIL_AT) onNarrow();
    else setPaneWidth(now);
  }, [mobile, panel.collapsed, paneWidth]); // eslint-disable-line react-hooks/exhaustive-deps
  const header = useRef<HTMLElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const dragging = useRef<Tab | null>(null);
  const [dropBefore, setDropBefore] = useState<Tab | null>(null);
  const [open, setOpen] = useState(false);
  const [width, setWidth] = useState(0);
  const [sizes, setSizes] = useState<number[]>([]);
  const [gap, setGap] = useState(0);
  useOutsideClose(open, header, () => setOpen(false));
  useLayoutEffect(() => {
    const update = () => {
      setWidth(strip.current?.getBoundingClientRect().width ?? 0);
      setGap(strip.current ? parseFloat(getComputedStyle(strip.current).columnGap) || 0 : 0);
      setSizes(Array.from(measure.current?.children ?? []).map((element) => element.getBoundingClientRect().width));
    };
    const observer = new ResizeObserver(update);
    if (strip.current) observer.observe(strip.current);
    // Watch each measured tab, not just the row: the row is capped at the strip's width,
    // so a tab growing (the web font arriving, a style change) would not resize it.
    for (const tab of Array.from(measure.current?.children ?? [])) observer.observe(tab);
    update();
    return () => observer.disconnect();
  }, [panel.tabs, locks, rail]);
  // Each tab after the first also takes the strip's gap.
  const total = sizes.slice(0, panel.tabs.length).reduce((sum, size, index) => sum + size + (index ? gap : 0), 0);
  const moreWidth = Math.max(0, ...sizes.slice(panel.tabs.length));
  let room = width - (total > width - 4 ? moreWidth || 80 : 0) - 4;
  const visible: Tab[] = [];
  for (const [index, tab] of panel.tabs.entries()) {
    const need = (sizes[index] ?? 0) + (index ? gap : 0);
    if (width && need > room) break;
    visible.push(tab);
    room -= need;
  }
  const hidden = panel.tabs.filter((tab) => !visible.includes(tab));
  function choose(tab: Tab, focus = false) {
    if (stripAt) onOpen(tab);
    else select(tab);
    setOpen(false);
    if (focus) requestAnimationFrame(() => (document.getElementById("lc-tab-" + tab.replace(/ /g, "-")) ?? more.current)?.focus());
  }
  function label(tab: Tab) {
    const Icon = icons[tab];
    return <><Icon size={16} /><span data-label={tabName(tab)}>{tabName(tab)}</span>{locks[tab] ? <CodingLock size={14} aria-label="Locked" /> : null}</>;
  }
  function reorderKey(event: React.KeyboardEvent, tab: Tab) {
    if (mobile || !event.altKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return false;
    event.preventDefault();
    const index = panel.tabs.indexOf(tab);
    if (event.key === "ArrowLeft" && index > 0) reorder(tab, panel.tabs[index - 1]);
    if (event.key === "ArrowRight" && index < panel.tabs.length - 1) reorder(tab, panel.tabs[index + 2]);
    requestAnimationFrame(() => (document.getElementById("lc-tab-" + tab.replace(/ /g, "-")) ?? more.current)?.focus());
    return true;
  }
  if (rail) return <section ref={section} className="lc-dock-panel lc-dock-panel--rail" aria-label={panelName(panel)}>
    <DockRail panel={panel} locks={locks} onOpen={onOpen} />
  </section>;
  return <section ref={section} className={"lc-dock-panel" + (stripAt ? " lc-dock-panel--strip is-" + stripAt : "")} aria-label={panelName(panel)}>
    <header className="lc-dock-head" ref={header}>
      <div className="lc-dock-measure" ref={measure} aria-hidden="true">
        {panel.tabs.map((tab) => <span key={tab} className="lc-dock-tab">{label(tab)}</span>)}
        {/* One More per tab name: the widest wins, because it can show any hidden tab's name. */}
        {panel.tabs.map((tab) => <span key={"more-" + tab} className="lc-dock-tab lc-dock-more"><span data-label={tabName(tab)}>{tabName(tab)}</span><ChevronDownIcon size={14} /></span>)}
      </div>
      <div className="lc-dock-strip" ref={strip} role="tablist" aria-label={panelName(panel) + " tabs"}
        onDragOver={(event) => {if(dragging.current) event.preventDefault();}}
        onDrop={(event) => {if(dragging.current){event.preventDefault();reorder(dragging.current);dragging.current=null;setDropBefore(null);}}}>
        {visible.map((tab) => <button key={tab} type="button" id={"lc-tab-" + tab.replace(/ /g, "-")} role="tab" aria-selected={!stripAt && tab === panel.active} tabIndex={tab === panel.active ? 0 : -1} aria-controls={stripAt ? undefined : "lc-body-" + panel.id} className={"lc-dock-tab" + (dropBefore === tab ? " lc-dock-tab--drop" : "")} title={locks[tab] ?? (mobile ? undefined : "Drag to reorder in this pane. Alt + arrow keys to reorder.")} draggable={!mobile}
          onDragStart={(event) => {dragging.current=tab;event.dataTransfer.setData("application/x-nosey-pane-tab",panel.id + ":" + tab);event.dataTransfer.effectAllowed="move";}}
          onDragEnd={() => {dragging.current=null;setDropBefore(null);}}
          onDragOver={(event) => {if(dragging.current && dragging.current !== tab){event.preventDefault();event.stopPropagation();setDropBefore(tab);}}}
          onDrop={(event) => {if(dragging.current){event.preventDefault();event.stopPropagation();reorder(dragging.current,tab);dragging.current=null;setDropBefore(null);}}}
          onClick={() => choose(tab)} onKeyDown={(event) => {
          if (reorderKey(event,tab)) return;
          const index = panel.tabs.indexOf(tab);
          const offsets: Record<string, number> = {ArrowRight:index + 1, ArrowLeft:index - 1, Home:0, End:panel.tabs.length - 1};
          if (event.key in offsets) {
            event.preventDefault();
            choose(panel.tabs[(offsets[event.key] + panel.tabs.length) % panel.tabs.length], true);
          }
        }}>{label(tab)}</button>)}
        {hidden.length ? <button ref={more} type="button" className={"lc-dock-tab lc-dock-more" + (!stripAt && hidden.includes(panel.active) ? " is-active" : "")} aria-haspopup="menu" aria-expanded={open} aria-label={hidden.length + " more tabs" + (hidden.includes(panel.active) ? ", " + tabName(panel.active) + " selected" : "")} title={hidden.includes(panel.active) ? tabName(panel.active) + " selected. More tabs" : "More tabs"} onKeyDown={(event) => {reorderKey(event,panel.active);}} onClick={() => setOpen(!open)}><span>{hidden.includes(panel.active) ? tabName(panel.active) : "More"}</span><ChevronDownIcon size={14} /></button> : null}
      </div>
      {stripAt ? <button type="button" className="lc-dock-unfold" aria-label={"Open " + tabName(panel.active)} title={"Open " + tabName(panel.active)} onClick={() => onOpen(panel.active)}>
        {stripAt === "bottom" ? <ChevronUpIcon size={16} /> : <ChevronDownIcon size={16} />}
      </button> : null}
      {open ? <DockMenu label="More tabs" className="lc-dock-pop--more" onClose={(refocus) => {setOpen(false); if (refocus) more.current?.focus();}} sections={[{items:hidden.map((tab) => {const Icon = icons[tab]; return {key:tab, label:tabName(tab), icon:<Icon size={16} />, trail:tab === panel.active ? <span aria-label="Selected">Selected</span> : locks[tab] ? <CodingLock size={14} aria-label="Locked" /> : undefined, onSelect:() => choose(tab,true)};})}]} /> : null}
    </header>
    {stripAt ? null : <div key={panel.active} className="lc-dock-content" role="tabpanel" tabIndex={0} id={"lc-body-" + panel.id} aria-label={tabName(panel.active)}>
      <div className="lc-dock-mount" ref={(element) => attach(panel.active, element)} />
    </div>}
  </section>;
}
export function EditorDock({
  toolbar,
  contents,
  locks,
  lockActions = {},
}: {
  toolbar: (menu: ReactNode, select: (t: Tab) => void) => ReactNode;
  contents: Contents;
  locks: Locks;
  /** An optional way out of a lock, shown under its message. */
  lockActions?: Partial<Record<Tab, ReactNode>>;
}) {
  const key = scopeKey("nosey_lc_editor_layout_v1");
  const [layout, dispatch] = useReducer(reduceLayout, key, (k) => {
    let saved: ReturnType<typeof initialLayout>;
    try {
      saved = readFixedLayout(localStorage.getItem(k));
    } catch {
      saved = initialLayout();
    }
    // The layout is remembered across problems. A tab that is locked on this one would
    // greet the reader with a padlock, so the problem itself is shown instead.
    return panels(saved.root).some((p) => locks[p.active]) ? reduceLayout(saved, { type: "select", tab: "Description" }) : saved;
  });
  const mobile = useMobileShell();
  const [phoneTab, setPhoneTab] = useState<Tab>("Description");
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(layout));
    } catch {
      /* Storage unavailable. */
    }
  }, [key, layout]);
  const all = panels(layout.root);
  const [hosts] = useState(
    () => new Map(tabs.map((t) => [t, document.createElement("div")])),
  );
  const [visited, setVisited] = useState<Set<Tab>>(() => new Set());
  const visible = mobile
    ? [phoneTab]
    : all.map((p) => p.active);
  useLayoutEffect(() => {
    if (visible.some((tab) => !visited.has(tab)))
      setVisited(new Set([...visited, ...visible]));
  }, [visible, visited]);
  function attach(tab: Tab, element: HTMLDivElement | null) {
    const host = hosts.get(tab)!;
    if (element && host.parentNode !== element) element.appendChild(host);
  }
  function send(action: Action) {
    if (mobile && action.type === "select") setPhoneTab(action.tab);
    else dispatch(action);
  }
  /** Drag a split's divider to `at` px of its `size`. Near an edge the pane there folds
      (to its rail in a row, to its tab strip in a column); dragging back out opens it. */
  function dragSplit(node: Split, at: number, size: number) {
    const [snap, unfold] = node.axis === "row" ? [FOLD_SNAP, UNFOLD_AT] : [FOLD_SNAP_Y, UNFOLD_AT_Y];
    const fromEdge = { a: at, b: size - at };
    const edge = fromEdge.a < snap ? "a" : fromEdge.b < snap ? "b" : null;
    for (const side of ["a", "b"] as const) {
      const folded = isFolded(node[side]);
      if (side === edge && !folded) send({type:"fold", id:node.id, side, folded:true});
      // Unfold only well clear of the edge, so the pane opens readable and never flickers.
      if (side !== edge && folded && fromEdge[side] >= unfold) send({type:"fold", id:node.id, side, folded:false});
    }
    if (edge || (["a", "b"] as const).some((side) => isFolded(node[side]) && fromEdge[side] < unfold)) return;
    send({type:"resize", id:node.id, ratio:at / size});
  }
  // Where a horizontal divider meets the vertical one beside it, a junction handle drags
  // both at once: x resizes the columns, y resizes the rows.
  function junction(inner: Node, outer: Node | undefined, side: "start" | "end"): ReactNode {
    if (inner.kind !== "split" || inner.axis !== "column" || outer?.kind !== "split" || outer.axis !== "row") return null;
    return <span className={"lc-dock-junction lc-dock-junction--" + side} aria-hidden="true"
      onPointerDown={(event) => { event.stopPropagation(); event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); }}
      onPointerUp={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const rows = event.currentTarget.closest(".lc-dock-column")!.getBoundingClientRect();
        const columns = event.currentTarget.closest(".lc-dock-column")!.parentElement!.closest(".lc-dock-row")!.getBoundingClientRect();
        dragSplit(inner, event.clientY - rows.top, rows.height);
        dragSplit(outer, event.clientX - columns.left, columns.width);
      }} />;
  }
  function render(node: Node, parent?: Node, strip?: "top" | "bottom"): ReactNode {
    if (node.kind === "panel") return <DockPanel key={node.id} panel={node} locks={locks} mobile={mobile} strip={strip} reorder={(tab,before) => send({type:"reorder",id:node.id,tab,before})} select={(tab) => send({type:"select", tab})} attach={attach}
      onOpen={(tab) => { send({type:"open", id:node.id}); send({type:"select", tab}); }} onNarrow={() => send({type:"tuck", id:node.id})} />;
    // A folded pane keeps only its rail (in a row) or its tab strip (in a column); its
    // neighbour takes the rest.
    const row = node.axis === "row";
    const folded = (child: Node) => !mobile && isFolded(child);
    const slotFlex = (child: Node, share: number) => (folded(child) ? (row ? "0 0 var(--lc-rail-width)" : "0 0 var(--lc-fold-height)") : folded(child === node.a ? node.b : node.a) ? "1 1 0%" : share + " 1 0%");
    // A folded column (code over tests) is one rail listing every tab in it.
    const side = (child: Node): ReactNode => {
      if (child.kind === "panel" || !folded(child)) return render(child, node, !row && folded(child) ? (child === node.a ? "top" : "bottom") : undefined);
      const group = panels(child);
      const owner = (tab: Tab) => group.find((p) => p.tabs.includes(tab))!;
      return <section key={child.id} className="lc-dock-panel lc-dock-panel--rail" aria-label={group[0].tabs[0] + " panels"}>
        <DockRail panel={{tabs: group.flatMap((p) => p.tabs), active: group[0].active}} locks={locks}
          onOpen={(tab) => { send({type:"open", id:owner(tab).id}); send({type:"select", tab}); }} />
      </section>;
    };
    return <div className={"lc-dock-split lc-dock-" + node.axis} key={node.id}>
      <div className={"lc-dock-slot" + (row && folded(node.a) ? " lc-dock-slot--rail" : "")} style={{flex:slotFlex(node.a, node.ratio)}}>{side(node.a)}</div>
      <div className="lc-dock-divider" role="separator" tabIndex={0} aria-label="Resize panels" aria-orientation={node.axis === "row" ? "vertical" : "horizontal"} aria-valuemin={12} aria-valuemax={88} aria-valuenow={Math.round(node.ratio * 100)}
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); }}
        onPointerUp={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const rect=event.currentTarget.parentElement!.getBoundingClientRect();
          if (row) dragSplit(node, event.clientX - rect.left, rect.width);
          else dragSplit(node, event.clientY - rect.top, rect.height);
        }}
        onKeyDown={(event) => {
          const directions=node.axis === "row" ? ["ArrowLeft","ArrowRight"] : ["ArrowUp","ArrowDown"];
          if (!directions.includes(event.key)) return;
          event.preventDefault();
          const shrinkA = event.key === directions[0];
          if (!mobile) {
            // At the smallest size one more step folds that pane; the other way unfolds it.
            const [toward, away] = shrinkA ? ["a", "b"] as const : ["b", "a"] as const;
            if (isFolded(node[away])) { send({type:"fold", id:node.id, side:away, folded:false}); return; }
            const atMin = shrinkA ? node.ratio <= 0.12 : node.ratio >= 0.88;
            if (!isFolded(node[toward]) && atMin) { send({type:"fold", id:node.id, side:toward, folded:true}); return; }
          }
          send({type:"resize",id:node.id,ratio:node.ratio+(shrinkA ? -0.05 : 0.05)});
        }}>{parent && parent.kind === "split" ? junction(node, parent, parent.b === node ? "start" : "end") : null}</div>
      <div className={"lc-dock-slot" + (row && folded(node.b) ? " lc-dock-slot--rail" : "")} style={{flex:slotFlex(node.b, 1 - node.ratio)}}>{side(node.b)}</div>
    </div>;
  }

  return <>
    {toolbar(null, (tab) => send({type:"select", tab}))}
    <div className="lc-dock">{render(mobile ? {kind:"panel",id:"phone",tabs:phoneTabs,active:phoneTab,collapsed:false} : layout.root)}</div>
    {[...visited].map((tab) => createPortal(locks[tab] ? <div className="lc-dock-lock"><CodingLock size={22} aria-hidden="true" /><p>{locks[tab]}</p>{lockActions[tab]}</div> : contents[tab], hosts.get(tab)!, tab))}
  </>;
}
