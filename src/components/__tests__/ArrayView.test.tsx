import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import ArrayView, { extractIndexVariables } from '../ArrayView';

describe('ArrayView', () => {
  const mockData = [10, 20, 30];
  const mockIndices = [
    { name: 'i', value: 1, color: '#3b82f6' }
  ];

  it('renders empty state', () => {
    render(<ArrayView data={[]} variableName="arr" activeIndices={[]} />);
    expect(screen.getByText('empty')).toBeInTheDocument();
    expect(screen.getByText('[ ]')).toBeInTheDocument();
  });

  it('renders array elements', () => {
    render(<ArrayView data={mockData} variableName="arr" activeIndices={[]} />);
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.getByText('20')).toBeInTheDocument();
    expect(screen.getByText('30')).toBeInTheDocument();
    expect(screen.getByText('3 elements')).toBeInTheDocument();
  });

  it('renders pointers', () => {
    render(<ArrayView data={mockData} variableName="arr" activeIndices={mockIndices} />);
    const pointer = screen.getByText('i');
    expect(pointer).toBeInTheDocument();
    expect(pointer).toHaveStyle({ backgroundColor: '#3b82f6' });
  });

  it('handles null and undefined values', () => {
    const data = [null, undefined, "text"];
    render(<ArrayView data={data} variableName="arr" activeIndices={[]} />);
    expect(screen.getByText('null')).toBeInTheDocument();
    expect(screen.getByText('-')).toBeInTheDocument();
    expect(screen.getByText('"text"')).toBeInTheDocument();
  });

  it('truncates long arrays', () => {
    const longData = Array(60).fill(0).map((_, i) => i);
    render(<ArrayView data={longData} variableName="large" activeIndices={[]} />);
    const ellipses = screen.getAllByText('...');
    expect(ellipses).toHaveLength(2); // One for elements, one for indices
    expect(screen.queryByText('59')).not.toBeInTheDocument(); // Last element shouldn't be rendered
  });
});

describe('extractIndexVariables', () => {
  it('identifies integer variables as indices', () => {
    const locals = {
      i: 0,
      j: 5,
      count: 10,
      name: 'foo',
      pi: 3.14
    };
    const indices = extractIndexVariables(locals);
    
    const names = indices.map(idx => idx.name).sort();
    // 'count' is ignored because it's not in the allowlist and length > 3
    expect(names).toEqual(['i', 'j']);
  });

  it('ignores negative numbers and non-integers', () => {
    const locals = {
      i: -1,
      f: 1.5
    };
    const indices = extractIndexVariables(locals);
    expect(indices).toHaveLength(0);
  });
});
