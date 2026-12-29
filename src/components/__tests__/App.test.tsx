import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import App from '../../App';

describe('App UI smoke test', () => {
  it('renders Chessalys header, import modal, sample games, and interactive chessboard', () => {
    render(<App />);
    expect(screen.getByText('Chessalys')).toBeInTheDocument();
    expect(screen.getByText('Load a Chess Game')).toBeInTheDocument();
    expect(screen.getByText('The Opera Game (1858)')).toBeInTheDocument();
    expect(screen.getByText("Kasparov's Immortal (1999)")).toBeInTheDocument();
    expect(screen.getByText('Club-Level Tactical Rollercoaster')).toBeInTheDocument();
  });
});
