import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { FiMaximize2, FiRotateCcw, FiZoomIn, FiZoomOut } from 'react-icons/fi';

const DIFFICULTY_STYLES = {
  Foundation: 'border-teal-500/35 bg-teal-500/15 text-teal-200',
  Intermediate: 'border-blue-500/35 bg-blue-500/15 text-blue-200',
  Advanced: 'border-violet-500/35 bg-violet-500/15 text-violet-200',
  Unspecified: 'border-slate-700 bg-slate-800 text-slate-300',
};

function ConceptNode({ data, selected }) {
  const diffStyle = DIFFICULTY_STYLES[data.difficulty] || DIFFICULTY_STYLES.Unspecified;
  return (
    <div
      className={`w-[220px] rounded-xl border px-3.5 py-2.5 shadow-lg transition ${
        selected
          ? 'border-violet-400 bg-[#181f3f] ring-2 ring-violet-500/40'
          : 'border-slate-700/90 bg-[#0e1428] hover:border-violet-500/50'
      }`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2 !w-2 !border-violet-400 !bg-[#0a0e1c]"
      />
      <div className="flex items-center justify-between gap-1.5">
        <span className="truncate text-[10px] font-medium uppercase tracking-wider text-violet-300">
          {data.category || 'Concept'}
        </span>
        <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-medium ${diffStyle}`}>
          {data.difficulty || 'Concept'}
        </span>
      </div>
      <p className="mt-1 line-clamp-2 text-xs font-semibold text-white">{data.label}</p>
      {data.shortDescription && (
        <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-slate-400">
          {data.shortDescription}
        </p>
      )}
      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-2 !w-2 !border-teal-400 !bg-[#0a0e1c]"
      />
    </div>
  );
}

const NODE_TYPES = { concept: ConceptNode };

/**
 * Computes a clean, non-overlapping hierarchical grid layout from directed concept edges.
 */
function computeGraphLayout(conceptNodes = [], conceptEdges = []) {
  const adj = new Map();
  const inDegree = new Map();

  for (const n of conceptNodes) {
    adj.set(n.nodeId, []);
    inDegree.set(n.nodeId, 0);
  }

  for (const e of conceptEdges) {
    if (adj.has(e.source) && inDegree.has(e.target)) {
      adj.get(e.source).push(e.target);
      inDegree.set(e.target, (inDegree.get(e.target) || 0) + 1);
    }
  }

  const levelMap = new Map();
  const queue = [];
  for (const n of conceptNodes) {
    if ((inDegree.get(n.nodeId) || 0) === 0) {
      levelMap.set(n.nodeId, 0);
      queue.push(n.nodeId);
    }
  }

  // Handle cyclic components by seeding remaining unvisited nodes
  let idx = 0;
  while (levelMap.size < conceptNodes.length) {
    if (idx < queue.length) {
      const current = queue[idx++];
      const curLevel = levelMap.get(current) || 0;
      for (const next of adj.get(current) || []) {
        if (!levelMap.has(next)) {
          levelMap.set(next, Math.min(curLevel + 1, 6));
          queue.push(next);
        }
      }
    } else {
      const nextUnvisited = conceptNodes.find((n) => !levelMap.has(n.nodeId));
      if (!nextUnvisited) break;
      levelMap.set(nextUnvisited.nodeId, 0);
      queue.push(nextUnvisited.nodeId);
    }
  }

  const buckets = new Map();
  for (const n of conceptNodes) {
    const lvl = levelMap.get(n.nodeId) || 0;
    if (!buckets.has(lvl)) buckets.set(lvl, []);
    buckets.get(lvl).push(n);
  }

  const sortedLevels = [...buckets.keys()].sort((a, b) => a - b);
  const xSpacing = 270;
  const ySpacing = 175;
  const positioned = [];

  for (const lvl of sortedLevels) {
    const row = buckets.get(lvl);
    const totalWidth = (row.length - 1) * xSpacing;
    row.forEach((node, colIdx) => {
      positioned.push({
        id: node.nodeId,
        type: 'concept',
        position: {
          x: colIdx * xSpacing - totalWidth / 2,
          y: lvl * ySpacing,
        },
        data: {
          ...node,
        },
      });
    });
  }

  return positioned;
}

export function KnowledgeGraphCanvas({
  conceptNodes = [],
  conceptEdges = [],
  selectedNodeId = '',
  onSelectNode,
}) {
  const [rfInstance, setRfInstance] = useState(null);

  const initialNodes = useMemo(
    () =>
      computeGraphLayout(conceptNodes, conceptEdges).map((n) => ({
        ...n,
        selected: n.id === selectedNodeId,
      })),
    [conceptNodes, conceptEdges, selectedNodeId]
  );

  const initialEdges = useMemo(
    () =>
      conceptEdges.map((edge) => {
        const isInferred = edge.grounding === 'ai_inferred';
        return {
          id: edge.edgeId,
          source: edge.source,
          target: edge.target,
          label: edge.label || edge.relationshipType,
          animated: false,
          style: {
            stroke: isInferred ? '#f59e0b' : '#8b5cf6',
            strokeWidth: 1.75,
            strokeDasharray: isInferred ? '6 4' : undefined,
          },
          labelStyle: {
            fill: isInferred ? '#fcd34d' : '#ddd6fe',
            fontSize: 10,
            fontWeight: 500,
          },
          labelBgStyle: {
            fill: '#0a0e1c',
            fillOpacity: 0.92,
          },
          labelBgPadding: [6, 3],
          labelBgBorderRadius: 4,
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: isInferred ? '#f59e0b' : '#8b5cf6',
            width: 16,
            height: 16,
          },
        };
      }),
    [conceptEdges]
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  useEffect(() => {
    setNodes(initialNodes);
  }, [initialNodes, setNodes]);

  useEffect(() => {
    setEdges(initialEdges);
  }, [initialEdges, setEdges]);

  const handleFitView = useCallback(() => {
    rfInstance?.fitView({ padding: 0.18, duration: 250 });
  }, [rfInstance]);

  const handleResetView = useCallback(() => {
    setNodes(initialNodes);
    setTimeout(() => {
      rfInstance?.fitView({ padding: 0.18, duration: 250 });
    }, 50);
  }, [initialNodes, rfInstance, setNodes]);

  return (
    <div className="flex flex-col rounded-2xl border border-slate-800/90 bg-[#080c19] overflow-hidden">
      {/* Toolbar & Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 bg-[#0d1224] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-5 bg-violet-400" />
            Source-supported link
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-5 border-t-2 border-dashed border-amber-400" />
            AI-inferred link
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => rfInstance?.zoomOut({ duration: 150 })}
            aria-label="Zoom out graph"
            title="Zoom out"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-[#090d1b] text-slate-300 hover:border-slate-700 hover:text-white"
          >
            <FiZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => rfInstance?.zoomIn({ duration: 150 })}
            aria-label="Zoom in graph"
            title="Zoom in"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-[#090d1b] text-slate-300 hover:border-slate-700 hover:text-white"
          >
            <FiZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitView}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-800 bg-[#090d1b] px-2.5 text-[11px] font-medium text-slate-300 hover:border-slate-700 hover:text-white"
          >
            <FiMaximize2 className="h-3 w-3" aria-hidden="true" />
            <span>Fit</span>
          </button>
          <button
            type="button"
            onClick={handleResetView}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-800 bg-[#090d1b] px-2.5 text-[11px] font-medium text-slate-300 hover:border-slate-700 hover:text-white"
          >
            <FiRotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Interactive React Flow Canvas */}
      <div className="h-[520px] w-full">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onInit={(instance) => {
            setRfInstance(instance);
            setTimeout(() => instance.fitView({ padding: 0.18 }), 50);
          }}
          onNodeClick={(_event, node) => {
            if (typeof onSelectNode === 'function') {
              onSelectNode(node.id);
            }
          }}
          fitView
          minZoom={0.25}
          maxZoom={2}
          proOptions={{ hideAttribution: true }}
        >
          <Background color="#1e293b" gap={20} size={1} />
          <Controls
            showInteractive={false}
            className="!border-slate-800 !bg-[#0d1224] [&>button]:!border-slate-800 [&>button]:!bg-[#0d1224] [&>button]:!text-slate-300"
          />
          <MiniMap
            nodeColor="#7c3aed"
            maskColor="rgba(7, 9, 19, 0.75)"
            className="!border-slate-800 !bg-[#0d1224]"
          />
        </ReactFlow>
      </div>
    </div>
  );
}
