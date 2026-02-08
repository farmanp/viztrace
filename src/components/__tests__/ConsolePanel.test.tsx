import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import ConsolePanel from '../ConsolePanel';

describe('ConsolePanel', () => {
  it('renders "No output" when empty', () => {
    render(<ConsolePanel stdout="" stderr="" onClear={() => {}} />);
    expect(screen.getByText('No output')).toBeInTheDocument();
  });

  it('renders stdout content', () => {
    render(<ConsolePanel stdout="Hello World" stderr="" onClear={() => {}} />);
    expect(screen.getByText('Hello World')).toBeInTheDocument();
    expect(screen.queryByText('No output')).not.toBeInTheDocument();
  });

  it('renders stderr content', () => {
    render(<ConsolePanel stdout="" stderr="Error occurred" onClear={() => {}} />);
    expect(screen.getByText('Error occurred')).toBeInTheDocument();
  });

  it('renders both stdout and stderr', () => {
    render(<ConsolePanel stdout="Output" stderr="Error" onClear={() => {}} />);
    expect(screen.getByText('Output')).toBeInTheDocument();
    expect(screen.getByText('Error')).toBeInTheDocument();
  });

  it('calls onClear when clear button is clicked', () => {
    const handleClear = vi.fn();
    render(<ConsolePanel stdout="foo" stderr="" onClear={handleClear} />);
    
    const button = screen.getByRole('button', { name: /clear/i });
    fireEvent.click(button);
    
    expect(handleClear).toHaveBeenCalledTimes(1);
  });
});
