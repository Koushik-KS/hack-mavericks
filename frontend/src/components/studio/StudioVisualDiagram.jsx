
import { useEffect, useMemo } from 'react';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

function StudioDiagramNode({ data }) {
  return (
    <div className="w-[210px] rounded-xl border border-violet-500/45 bg-[#FAEFDD] px-3.5 py-2.5 shadow-md">
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2 !w-2 !border-violet-600 !bg-[#F8EBD5]"
      />

      <span className="inline-block rounded border border-teal-600/35 bg-teal-500/15 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wider text-teal-800">
        {data.category || 'Concept'}
      </span>

      <p className="mt-1 line-clamp-2 text-xs font-semibold text-[#171411]">
        {data.label}
      </p>

      {data.detail && (
        <p className="mt-1 line-clamp-3 text-[10px] leading-snug text-[#625644]">
          {data.detail}
        </p>
      )}

      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-2 !w-2 !border-teal-600 !bg-[#F8EBD5]"
      />
    </div>
  );
}

const NODE_TYPES = {
  studioNode: StudioDiagramNode,
};

const MAX_NODES = 18;
const MAX_EDGES = 30;

export function StudioVisualDiagram({ visual }) {
  const { initialNodes, initialEdges } = useMemo(() => {
    const rawNodes = Array.isArray(visual?.nodes)
      ? visual.nodes.slice(0, MAX_NODES)
      : [];

    const rawEdges = Array.isArray(visual?.edges)
      ? visual.edges.slice(0, MAX_EDGES)
      : [];

    // Create graph structures.
    const inDegree = new Map();
    const adj = new Map();

    for (const node of rawNodes) {
      if (!node?.id) continue;

      inDegree.set(node.id, 0);
      adj.set(node.id, []);
    }

    // Build valid directed edges only.
    for (const edge of rawEdges) {
      if (
        !edge?.from ||
        !edge?.to ||
        !inDegree.has(edge.from) ||
        !inDegree.has(edge.to) ||
        !adj.has(edge.from)
      ) {
        continue;
      }

      inDegree.set(edge.to, inDegree.get(edge.to) + 1);
      adj.get(edge.from).push(edge.to);
    }

    // BFS hierarchy layout.
    const levelMap = new Map();
    const visited = new Set();
    const queue = [];

    // Start with nodes that have no incoming edges.
    for (const [id, degree] of inDegree.entries()) {
      if (degree === 0) {
        levelMap.set(id, 0);
        visited.add(id);
        queue.push(id);
      }
    }

    // Use a queue index instead of shift().
    // Mark nodes visited when they are enqueued to prevent duplicates.
    let queueIndex = 0;

    while (queueIndex < queue.length) {
      const currentId = queue[queueIndex++];
      const currentLevel = levelMap.get(currentId) ?? 0;

      const neighbors = adj.get(currentId) || [];

      for (const nextId of neighbors) {
        if (visited.has(nextId)) continue;

        visited.add(nextId);

        levelMap.set(nextId, Math.min(currentLevel + 1, 6));
        queue.push(nextId);
      }
    }

    // Place nodes not reached from root nodes.
    // This handles disconnected graphs and cycle-only components.
    const buckets = new Map();

    rawNodes.forEach((node, index) => {
      if (!node?.id) return;

      const level =
        levelMap.get(node.id) ?? Math.floor(index / 3);

      if (!buckets.has(level)) {
        buckets.set(level, []);
      }

      buckets.get(level).push(node);
    });

    // Calculate node positions.
    const positionedNodes = [];

    for (const [level, list] of [...buckets.entries()].sort(
      (a, b) => a[0] - b[0]
    )) {
      const totalWidth = (list.length - 1) * 250;

      list.forEach((node, index) => {
        positionedNodes.push({
          id: node.id,
          type: 'studioNode',
          position: {
            x: index * 250 - totalWidth / 2,
            y: level * 155,
          },
          data: {
            label: node.label || 'Concept',
            detail: node.detail || '',
            category: node.category || 'Concept',
          },
        });
      });
    }

    // Create React Flow edges.
    const flowEdges = rawEdges
      .filter(
        (edge) =>
          edge?.from &&
          edge?.to &&
          inDegree.has(edge.from) &&
          inDegree.has(edge.to)
      )
      .map((edge, index) => ({
        id: `edge_${index}_${edge.from}_${edge.to}`,
        source: edge.from,
        target: edge.to,
        label: edge.label || '',
        animated: false,
        style: {
          stroke: '#7c6b53',
          strokeWidth: 1.5,
        },
        labelStyle: {
          fill: '#171411',
          fontSize: 10,
          fontWeight: 500,
        },
        labelBgStyle: {
          fill: '#FAEFDD',
          fillOpacity: 0.94,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: '#7c3aed',
        },
      }));

    return {
      initialNodes: positionedNodes,
      initialEdges: flowEdges,
    };
  }, [visual]);

  const [nodes, setNodes, onNodesChange] =
    useNodesState(initialNodes);

  const [edges, setEdges, onEdgesChange] =
    useEdgesState(initialEdges);

  // Synchronize graph data when the visual content changes.
  useEffect(() => {
    setNodes(initialNodes);
    setEdges(initialEdges);
  }, [initialNodes, initialEdges, setNodes, setEdges]);

  return (
    <div className="space-y-4">
      {initialNodes.length > 0 && (
        <div className="h-[360px] w-full overflow-hidden rounded-xl border border-[#D4BE9D] bg-[#F3E4C8]">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            nodeTypes={NODE_TYPES}
            fitView
            fitViewOptions={{ padding: 0.25 }}
            minZoom={0.4}
            maxZoom={1.6}
          >
            <Background
              color="#D4BE9D"
              gap={20}
              size={1}
            />

            <Controls className="!bg-[#F8EBD5] !border-[#D4BE9D] !text-[#171411]" />
          </ReactFlow>
        </div>
      )}

      {visual?.visualSummarySteps?.length > 0 && (
        <div className="rounded-xl border border-[#D4BE9D] bg-[#F8EBD5] p-4 space-y-3">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-teal-800">
            Visual Flow Breakdown
          </h4>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {visual.visualSummarySteps.map((step) => (
              <div
                key={step.stepNumber}
                className="rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] p-3 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-violet-500/15 text-[11px] font-semibold text-violet-800 border border-violet-500/30">
                    {step.stepNumber}
                  </span>

                  <span className="font-semibold text-[#171411]">
                    {step.title}
                  </span>
                </div>

                {step.description && (
                  <p className="mt-1.5 text-[#625644] leading-relaxed">
                    {step.description}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
