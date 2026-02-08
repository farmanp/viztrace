import type { TreeSitterNode, TreeSitterTree } from './treeSitter';
import type { Node, Edge, Graph } from '../types';
import type { Language } from './languageConfig';
import { IMPORTANT_TYPES, getNodeLabel } from './languageConfig';

export function convertToGraph(tree: TreeSitterTree, language: Language): Graph {
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const importantTypes = IMPORTANT_TYPES[language];

  function generateId(node: TreeSitterNode): string {
    return `${node.type}_${node.startPosition.row + 1}_${node.startPosition.column}`;
  }

  function getTextPreview(node: TreeSitterNode): string {
    // Get a short preview of the node's text for the label
    const text = node.text;
    const firstLine = text.split('\n')[0];
    return firstLine.length > 50 ? firstLine.slice(0, 47) + '...' : firstLine;
  }

  function visit(node: TreeSitterNode, parentId: string | null): void {
    const isImportant = importantTypes.has(node.type);

    if (isImportant) {
      const id = generateId(node);
      const textPreview = getTextPreview(node);
      const label = getNodeLabel(node.type, textPreview, language);

      nodes.push({
        id,
        type: node.type,
        label,
        line: node.startPosition.row + 1,
        column: node.startPosition.column,
        start_offset: node.startIndex,
        end_offset: node.endIndex,
      });

      if (parentId) {
        edges.push({
          source: parentId,
          target: id,
          type: 'contains',
        });
      }

      // Visit children with this node as parent
      for (const child of node.namedChildren) {
        visit(child, id);
      }
    } else {
      // Skip this node but continue to its children with same parent
      for (const child of node.namedChildren) {
        visit(child, parentId);
      }
    }
  }

  // Start traversal from root
  visit(tree.rootNode, null);

  return { nodes, edges };
}

// Get all nodes from the tree (for debugging/exploration)
export function getAllNodes(tree: TreeSitterTree): Array<{ type: string; text: string; line: number }> {
  const result: Array<{ type: string; text: string; line: number }> = [];

  function visit(node: TreeSitterNode): void {
    const firstLine = node.text.split('\n')[0];
    result.push({
      type: node.type,
      text: firstLine.length > 40 ? firstLine.slice(0, 37) + '...' : firstLine,
      line: node.startPosition.row + 1,
    });

    for (const child of node.namedChildren) {
      visit(child);
    }
  }

  visit(tree.rootNode);
  return result;
}
