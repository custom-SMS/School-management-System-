import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Settings from '../pages/Settings';
import axios from '../api/axios';

vi.mock('../api/axios', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
  },
}));

vi.mock('../components/SuperAdminLayout', () => ({
  default: ({ children, headerAction }) => (
    <div>
      <div>{headerAction}</div>
      <div>{children}</div>
    </div>
  ),
}));

vi.mock('react-toastify', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

function renderSettings() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <Settings />
    </QueryClientProvider>
  );
}

describe('Settings Grading Structure', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    axios.get.mockImplementation((url) => {
      if (url === '/classroom/grading-structure') {
        return Promise.resolve({
          data: {
            components: [
              { name: 'Quiz', weight: 10 },
              { name: 'Assignment', weight: 20 },
              { name: 'Midterm', weight: 30 },
              { name: 'Final', weight: 40 },
            ],
            passMark: 50,
          },
        });
      }
      if (url === '/settings') {
        return Promise.resolve({ data: { grading: { passMark: 50 } } });
      }
      return Promise.resolve({ data: [] });
    });
    axios.post.mockResolvedValue({
      data: {
        components: [
          { name: 'Quiz', weight: 10 },
          { name: 'Assignment2', weight: 20 },
          { name: 'Midterm', weight: 30 },
          { name: 'Final', weight: 40 },
        ],
        passMark: 50,
      },
    });
    axios.put.mockResolvedValue({ data: { message: 'Settings saved successfully.' } });
  });

  it('edits a grading component and saves via Save Grading Structure', async () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: /Grading/i }));

    await waitFor(() => {
      expect(screen.getByText('Assignment')).toBeInTheDocument();
    });

    const editButtons = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(editButtons[1]);

    const nameInput = screen.getByPlaceholderText('Component name');
    fireEvent.change(nameInput, { target: { value: 'Assignment2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    fireEvent.click(screen.getByRole('button', { name: 'Save Grading Structure' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith('/classroom/grading-structure', {
        components: [
          { name: 'Quiz', weight: 10 },
          { name: 'Assignment2', weight: 20 },
          { name: 'Midterm', weight: 30 },
          { name: 'Final', weight: 40 },
        ],
        passMark: 50,
      });
    });
  });

  it('auto-commits an open inline edit and saves via top-right Save Changes', async () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: /Grading/i }));

    await waitFor(() => {
      expect(screen.getByText('Assignment')).toBeInTheDocument();
    });

    const editButtons = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(editButtons[1]);

    const nameInput = screen.getByPlaceholderText('Component name');
    fireEvent.change(nameInput, { target: { value: 'Assignment2' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith('/classroom/grading-structure', {
        components: [
          { name: 'Quiz', weight: 10 },
          { name: 'Assignment2', weight: 20 },
          { name: 'Midterm', weight: 30 },
          { name: 'Final', weight: 40 },
        ],
        passMark: 50,
      });
      expect(axios.put).toHaveBeenCalled();
    });
  });
});
