import { useEffect, useMemo, useRef, useState } from "react";
import ForceGraph2D, { type ForceGraphMethods, type NodeObject } from "react-force-graph-2d";
import type { RouterOutputs } from "@/lib/trpc";

export type Neighborhood = RouterOutputs["graph"]["neighborhood"];
export type GraphWork = Neighborhood["center"];
export type Relation = Neighborhood["nodes"][number]["relation"];
export type GraphNode = GraphWork & { relation: Relation | "center" };
type GraphLink = { source: string; target: string; kind: "cites" | "related"; strong: boolean };

const DOUBLE_CLICK_MS = 350;
const tokens = [
  "--graph-reference",
  "--graph-citation",
  "--graph-related",
  "--primary",
  "--foreground",
  "--muted-foreground",
  "--background",
] as const;
type Palette = Record<(typeof tokens)[number], string>;

function readPalette(): Palette {
  const style = getComputedStyle(document.documentElement);
  return Object.fromEntries(
    tokens.map((token) => [token, style.getPropertyValue(token).trim()]),
  ) as Palette;
}

/** Theme colors are `oklch(...)`, which takes an alpha after a slash. */
const withAlpha = (color: string, alpha: number) =>
  color.includes("/") ? color : color.replace(/\)$/, ` / ${alpha})`);

function usePalette() {
  const [palette, setPalette] = useState(readPalette);
  useEffect(() => {
    const observer = new MutationObserver(() => setPalette(readPalette()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return palette;
}

function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

export const nodeRadius = (node: Pick<GraphNode, "citedBy" | "relation">) =>
  (node.relation === "center" ? 6 : 2.5) + 1.6 * Math.log10(node.citedBy + 1);

/** Reads like a timeline: what the paper builds on to the left, what builds on it to the right. */
function sideForce() {
  let nodes: NodeObject<GraphNode>[] = [];
  const target: Record<Relation, { x: number; y: number }> = {
    reference: { x: -180, y: 0 },
    citation: { x: 180, y: 0 },
    related: { x: 0, y: 170 },
  };
  const force = (alpha: number) => {
    for (const node of nodes) {
      if (node.relation === "center") continue;
      const { x, y } = target[node.relation];
      node.vx = (node.vx ?? 0) + (x - (node.x ?? 0)) * 0.2 * alpha;
      if (node.relation === "related") node.vy = (node.vy ?? 0) + (y - (node.y ?? 0)) * 0.2 * alpha;
    }
  };
  force.initialize = (all: NodeObject<GraphNode>[]) => {
    nodes = all;
  };
  return force;
}

const truncate = (text: string, max = 48) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

export function PaperGraph({
  data,
  hidden,
  selectedId,
  onSelect,
  onExplore,
}: {
  data: Neighborhood;
  hidden: ReadonlySet<Relation>;
  selectedId: string | null;
  onSelect: (node: GraphNode) => void;
  onExplore: (node: GraphNode) => void;
}) {
  const [containerRef, size] = useSize();
  const graphRef = useRef<ForceGraphMethods<NodeObject<GraphNode>>>(undefined);
  const palette = usePalette();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const lastClick = useRef({ id: "", at: 0 });
  const fitted = useRef(false);

  // Built once per data set: force-graph stores positions on these objects.
  const all = useMemo(() => {
    const center: NodeObject<GraphNode> = { ...data.center, relation: "center", fx: 0, fy: 0 };
    const nodes: NodeObject<GraphNode>[] = [center, ...data.nodes];
    const links: GraphLink[] = data.edges.map((edge) => ({
      ...edge,
      strong: edge.source === data.center.id || edge.target === data.center.id,
    }));
    return { nodes, links };
  }, [data]);

  const graphData = useMemo(() => {
    const nodes = all.nodes.filter(
      (node) => node.relation === "center" || !hidden.has(node.relation),
    );
    const visible = new Set(nodes.map((node) => node.id));
    const endpoint = (end: GraphLink["source"] | NodeObject<GraphNode>) =>
      typeof end === "object" ? (end as NodeObject<GraphNode>).id : end;
    const links = all.links.filter(
      (link) => visible.has(endpoint(link.source)) && visible.has(endpoint(link.target)),
    );
    return { nodes, links };
  }, [all, hidden]);

  const ready = size.width > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: refit and re-tune forces per data set
  useEffect(() => {
    fitted.current = false;
    const graph = graphRef.current;
    graph?.d3Force("charge")?.strength?.(-140);
    graph?.d3Force("link")?.distance?.((link: GraphLink) => (link.strong ? 70 : 110));
    graph?.d3Force("side", sideForce());
    // Warmup ticks already laid the graph out, so fit right away instead of only at engine stop.
    const timer = setTimeout(() => graphRef.current?.zoomToFit(300, 48), 50);
    return () => clearTimeout(timer);
  }, [all, ready]);

  const color = (node: GraphNode) =>
    node.relation === "center" ? palette["--primary"] : palette[`--graph-${node.relation}`];

  return (
    <div ref={containerRef} className="absolute inset-0">
      {size.width > 0 && (
        <ForceGraph2D<GraphNode, GraphLink>
          ref={graphRef}
          width={size.width}
          height={size.height}
          graphData={graphData}
          nodeId="id"
          nodeRelSize={1}
          nodeVal={(node) => nodeRadius(node) ** 2}
          warmupTicks={80}
          cooldownTicks={80}
          onEngineStop={() => {
            if (fitted.current) return;
            fitted.current = true;
            graphRef.current?.zoomToFit(400, 48);
          }}
          linkColor={(link) => withAlpha(palette["--muted-foreground"], link.strong ? 0.55 : 0.18)}
          linkWidth={(link) => (link.strong ? 1.2 : 0.6)}
          linkLineDash={(link) => (link.kind === "related" ? [3, 3] : null)}
          linkDirectionalArrowLength={(link) => (link.kind === "cites" ? 3.5 : 0)}
          linkDirectionalArrowRelPos={1}
          nodeCanvasObject={(node, ctx, scale) => {
            const r = nodeRadius(node);
            const x = node.x ?? 0;
            const y = node.y ?? 0;
            const active = node.id === selectedId || node.id === hoveredId;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, 2 * Math.PI);
            ctx.fillStyle = color(node);
            ctx.fill();
            if (node.libraryPaperId) {
              ctx.lineWidth = 2 / scale;
              ctx.strokeStyle = palette["--background"];
              ctx.stroke();
              ctx.beginPath();
              ctx.arc(x, y, r + 2.5 / scale, 0, 2 * Math.PI);
              ctx.lineWidth = 1.5 / scale;
              ctx.strokeStyle = palette["--foreground"];
              ctx.stroke();
            }
            if (active) {
              ctx.beginPath();
              ctx.arc(x, y, r + 5 / scale, 0, 2 * Math.PI);
              ctx.lineWidth = 2 / scale;
              ctx.strokeStyle = withAlpha(color(node), 0.6);
              ctx.stroke();
            }
            if (active || node.relation === "center" || scale >= 2.2) {
              const fontSize = (node.relation === "center" || active ? 12 : 10) / scale;
              ctx.font = `${active ? 600 : 400} ${fontSize}px "Montserrat Variable", sans-serif`;
              ctx.textAlign = "center";
              ctx.textBaseline = "top";
              const label = truncate(node.title, active ? 80 : 48);
              const ty = y + r + 4 / scale;
              ctx.lineWidth = 3 / scale;
              ctx.strokeStyle = withAlpha(palette["--background"], 0.85);
              ctx.strokeText(label, x, ty);
              ctx.fillStyle = palette["--foreground"];
              ctx.fillText(label, x, ty);
            }
          }}
          nodePointerAreaPaint={(node, paint, ctx) => {
            ctx.fillStyle = paint;
            ctx.beginPath();
            ctx.arc(node.x ?? 0, node.y ?? 0, nodeRadius(node) + 3, 0, 2 * Math.PI);
            ctx.fill();
          }}
          onNodeHover={(node) => setHoveredId(node?.id ?? null)}
          onNodeClick={(node) => {
            // force-graph has no double-click event.
            const now = Date.now();
            const isDouble =
              lastClick.current.id === node.id && now - lastClick.current.at < DOUBLE_CLICK_MS;
            lastClick.current = { id: node.id, at: now };
            if (isDouble && node.relation !== "center") onExplore(node);
            else onSelect(node);
          }}
        />
      )}
    </div>
  );
}
