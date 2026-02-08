import { useEffect, useRef, useCallback } from 'react';
import cytoscape, { Core, NodeSingular } from 'cytoscape';
import dagre from 'cytoscape-dagre';

// Register the dagre extension
cytoscape.use(dagre);

interface GraphNode {
  id: string;
  type: string;
  label: string;
  line: number;
}

interface GraphEdge {
  source: string;
  target: string;
  type?: string;
  isRecursive?: boolean;
}

interface GraphViewProps {
  nodes: Array<GraphNode>;
  edges: Array<GraphEdge>;
  mode: 'ast' | 'call';
  activeNodeId: string | null;
  onNodeClick?: (nodeId: string) => void;
}

// Dark theme colors
const COLORS = {
  background: '#141414',
  text: '#e5e5e5',
  border: '#333',
  // Node type colors
  function: '#3b82f6',
  class: '#22c55e',
  loop: '#f59e0b',
  conditional: '#14b8a6',
  call: '#a855f7',
  default: '#6b7280',
  // Active state
  activeBorder: '#ef4444',
  activeBackground: '#7f1d1d',
  // Edge colors
  edge: '#666',
  recursiveEdge: '#ef4444',
};

// Get node color based on type
function getNodeColor(type: string): string {
  switch (type) {
    case 'FunctionDef':
    case 'function':
      return COLORS.function;
    case 'ClassDef':
      return COLORS.class;
    case 'For':
    case 'While':
      return COLORS.loop;
    case 'If':
      return COLORS.conditional;
    case 'Call':
      return COLORS.call;
    default:
      return COLORS.default;
  }
}

// Get node shape based on type
function getNodeShape(type: string): string {
  switch (type) {
    case 'FunctionDef':
    case 'function':
    case 'ClassDef':
      return 'round-rectangle';
    case 'For':
    case 'While':
    case 'If':
      return 'diamond';
    case 'Call':
    default:
      return 'ellipse';
  }
}

export default function GraphView({
  nodes,
  edges,
  mode,
  activeNodeId,
  onNodeClick,
}: GraphViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);

  // Convert props to cytoscape elements
  const getElements = useCallback(() => {
    const nodeElements = nodes.map((node) => ({
      data: {
        id: node.id,
        label: node.label,
        type: node.type,
        line: node.line,
      },
    }));

    const edgeElements = edges.map((edge, index) => ({
      data: {
        id: `edge-${index}`,
        source: edge.source,
        target: edge.target,
        type: edge.type,
        isRecursive: edge.isRecursive || false,
      },
    }));

    return [...nodeElements, ...edgeElements];
  }, [nodes, edges]);

  // Get layout configuration based on mode
  const getLayoutConfig = useCallback(() => {
    if (mode === 'ast') {
      return {
        name: 'dagre',
        rankDir: 'TB', // Top to bottom
        nodeSep: 50,
        rankSep: 80,
        padding: 30,
        animate: true,
        animationDuration: 300,
      };
    } else {
      return {
        name: 'cose',
        animate: true,
        animationDuration: 300,
        nodeRepulsion: () => 8000,
        idealEdgeLength: () => 100,
        padding: 30,
      };
    }
  }, [mode]);

  // Get stylesheet for cytoscape
  const getStylesheet = useCallback(() => {
    return [
      // Default node style
      {
        selector: 'node',
        style: {
          'background-color': (ele: NodeSingular) =>
            getNodeColor(ele.data('type')),
          shape: (ele: NodeSingular) => getNodeShape(ele.data('type')) as any,
          label: 'data(label)',
          color: COLORS.text,
          'text-valign': 'center',
          'text-halign': 'center',
          'font-size': '12px',
          'text-wrap': 'wrap',
          'text-max-width': '100px',
          width: 'label',
          height: 'label',
          padding: '12px',
          'border-width': 2,
          'border-color': COLORS.border,
          'text-outline-color': COLORS.background,
          'text-outline-width': 1,
        },
      },
      // Active node style
      {
        selector: 'node.active',
        style: {
          'border-color': COLORS.activeBorder,
          'border-width': 3,
          'background-color': (ele: NodeSingular) => {
            const baseColor = getNodeColor(ele.data('type'));
            // Return a lighter version by mixing with active background
            return baseColor;
          },
          'background-opacity': 0.8,
          'box-shadow': `0 0 10px ${COLORS.activeBorder}`,
        },
      },
      // Default edge style
      {
        selector: 'edge',
        style: {
          width: 2,
          'line-color': COLORS.edge,
          'target-arrow-color': COLORS.edge,
          'target-arrow-shape': 'triangle',
          'curve-style': 'bezier',
          'arrow-scale': 1.2,
        },
      },
      // Recursive edge style
      {
        selector: 'edge[?isRecursive]',
        style: {
          'line-color': COLORS.recursiveEdge,
          'target-arrow-color': COLORS.recursiveEdge,
          'line-style': 'dashed',
          'line-dash-pattern': [6, 3],
          width: 2.5,
        },
      },
    ];
  }, []);

  // Initialize cytoscape
  useEffect(() => {
    if (!containerRef.current) return;

    const cy = cytoscape({
      container: containerRef.current,
      elements: getElements(),
      style: getStylesheet() as any,
      layout: getLayoutConfig() as any,
      minZoom: 0.2,
      maxZoom: 3,
      wheelSensitivity: 0.3,
    });

    // Set background color
    containerRef.current.style.backgroundColor = COLORS.background;

    // Handle node click
    cy.on('tap', 'node', (event) => {
      const nodeId = event.target.id();
      onNodeClick?.(nodeId);
    });

    // Fit to container when layout completes
    cy.on('layoutstop', () => {
      cy.fit(undefined, 30);
    });

    cyRef.current = cy;

    return () => {
      cy.destroy();
      cyRef.current = null;
    };
  }, []);

  // Update elements when nodes or edges change
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;

    // Update elements
    cy.elements().remove();
    cy.add(getElements());

    // Run layout
    const layout = cy.layout(getLayoutConfig() as any);
    layout.run();
  }, [nodes, edges, getElements, getLayoutConfig]);

  // Update active node highlighting
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;

    // Remove active class from all nodes
    cy.nodes().removeClass('active');

    // Add active class to active node
    if (activeNodeId) {
      const activeNode = cy.getElementById(activeNodeId);
      if (activeNode.length > 0) {
        activeNode.addClass('active');
      }
    }
  }, [activeNodeId]);

  // Update layout when mode changes
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;

    const layout = cy.layout(getLayoutConfig() as any);
    layout.run();
  }, [mode, getLayoutConfig]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        height: '100%',
        minHeight: '400px',
        borderRadius: '8px',
        border: `1px solid ${COLORS.border}`,
      }}
    />
  );
}
