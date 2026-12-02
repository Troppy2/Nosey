import { useMemo } from "react";
import { COLS, ROWS, roadTiles, type BoardDef } from "../../lib/towerDefense/boards";

/** A small flat map of a board for the setup picker: grass, roads, plots, dens and the bowl. */
export function TDBoardMap({ board, locked = false }: { board: BoardDef; locked?: boolean }) {
  const road = useMemo(() => [...roadTiles(board.paths)].map((k) => k.split(",").map(Number)), [board]);
  return (
    <svg className={`td-map${locked ? " is-locked" : ""}`} viewBox={`0 0 ${COLS} ${ROWS}`} aria-hidden="true"
      shapeRendering="crispEdges">
      <rect className="td-map-grass" width={COLS} height={ROWS} />
      {road.map(([x, y]) => <rect key={`r${x},${y}`} className="td-map-road" x={x} y={y} width={1} height={1} />)}
      {(board.plots ?? []).map(([x, y]) => (
        <rect key={`p${x},${y}`} className="td-map-plot" x={x + 0.15} y={y + 0.15} width={0.7} height={0.7} />
      ))}
      {board.paths.map((way, i) => (
        <rect key={`d${i}`} className="td-map-den" x={0} y={way[0][1]} width={0.5} height={1} />
      ))}
      <rect className="td-map-bowl" x={board.bowl[0] + 0.1} y={board.bowl[1] + 0.2} width={0.8} height={0.6} />
    </svg>
  );
}
