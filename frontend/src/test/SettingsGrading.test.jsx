import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Settings from '../pages/Settings';
import GradingStructure from '../pages/admin/GradingStructure';
import axios from '../api/axios';
import { useAuth } from '../hooks/useAuth';
import { useBranch } from '../hooks/useBranch';
import { showDangerConfirmDialog } from '../utils/sweetAlert';

vi.mock('../hooks/useAuth', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../hooks/useBranch', () => ({
  useBranch: vi.fn(),
}));

vi.mock('../utils/sweetAlert', () => ({
  showDangerConfirmDialog: vi.fn(),
}));

vi.mock('../api/axios', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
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

vi.mock('../components/AdminLayout', () => ({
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

function renderWithQuery(ui) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe('Settings & Per-Branch Grading Structure', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(showDangerConfirmDialog).mockResolvedValue({ isConfirmed: true });
    vi.mocked(useBranch).mockReturnValue({
      branches: [
        { id: 'branch-1', name: 'Main Campus' },
        { id: 'branch-2', name: 'East Campus' },
      ],
      selectedBranchId: null,
      selectedBranch: null,
      canSwitchBranch: true,
      switchBranch: vi.fn(),
    });
    vi.mocked(useAuth).mockReturnValue({
      user: { role: 'SuperAdmin' },
      isSuper: true,
      isSchoolAdmin: false,
      isBranchAdmin: false,
      activeBranchId: null,
    });
    axios.get.mockImplementation((url, config) => {
      if (url === '/branches') {
        return Promise.resolve({
          data: [
            { id: 'branch-1', name: 'Main Campus' },
            { id: 'branch-2', name: 'East Campus' },
          ],
        });
      }
      if (url === '/classroom/grading-structure') {
        const branchId = config?.params?.branchId;
        if (branchId === 'branch-2') {
          return Promise.resolve({
            data: {
              branchId: 'branch-2',
              requestedBranchId: 'branch-2',
              isCustom: true,
              isInherited: false,
              components: [
                { name: 'Lab', weight: 30 },
                { name: 'Exam', weight: 70 },
              ],
              passMark: 60,
            },
          });
        }
        return Promise.resolve({
          data: {
            branchId: null,
            requestedBranchId: branchId || null,
            isCustom: false,
            isInherited: Boolean(branchId),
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
    axios.post.mockImplementation((_url, body) =>
      Promise.resolve({
        data: {
          branchId: body.branchId || null,
          isCustom: Boolean(body.branchId),
          isInherited: false,
          components: body.components,
          passMark: body.passMark,
        },
      })
    );
    axios.put.mockResolvedValue({ data: { message: 'Settings saved successfully.' } });
    axios.delete.mockResolvedValue({
      data: {
        branchId: null,
        isCustom: false,
        isInherited: true,
        components: [
          { name: 'Quiz', weight: 10 },
          { name: 'Assignment', weight: 20 },
          { name: 'Midterm', weight: 30 },
          { name: 'Final', weight: 40 },
        ],
        passMark: 50,
      },
    });
  });

  it('edits a grading component and saves via Save Grading Structure', async () => {
    renderWithQuery(<Settings />);
    fireEvent.click(screen.getByRole('button', { name: /Grading/i }));

    await waitFor(() => {
      expect(screen.getByText('Assignment')).toBeInTheDocument();
    });

    const editButtons = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(editButtons[1]);

    const nameInput = screen.getByPlaceholderText('Component name');
    fireEvent.change(nameInput, { target: { value: 'Assignment2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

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
    renderWithQuery(<Settings />);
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

  it('allows SchoolAdmin to customize and reset a specific branch without calling /settings', async () => {
    renderWithQuery(<GradingStructure />);

    await waitFor(() => {
      expect(screen.getByLabelText(/Applies To \(Branch Scope\)/i)).toBeInTheDocument();
    });

    const select = screen.getByLabelText(/Applies To \(Branch Scope\)/i);
    fireEvent.change(select, { target: { value: 'branch-1' } });

    await waitFor(() => {
      expect(screen.getByText(/Inheriting School Default/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save Grading Structure' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith('/classroom/grading-structure', {
        branchId: 'branch-1',
        components: [
          { name: 'Quiz', weight: 10 },
          { name: 'Assignment', weight: 20 },
          { name: 'Midterm', weight: 30 },
          { name: 'Final', weight: 40 },
        ],
        passMark: 50,
      });
      expect(axios.put).not.toHaveBeenCalled();
    });

    fireEvent.change(select, { target: { value: 'branch-2' } });

    await waitFor(() => {
      expect(screen.getByText('Custom Branch Structure')).toBeInTheDocument();
      expect(screen.getByText('Lab')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Reset to Default' }));

    await waitFor(() => {
      expect(showDangerConfirmDialog).toHaveBeenCalled();
      expect(axios.delete).toHaveBeenCalledWith('/classroom/grading-structure', {
        params: { branchId: 'branch-2' },
      });
    });
  });

  it('locks BranchAdmin to their assigned branch without showing branch selector', async () => {
    vi.mocked(useAuth).mockReturnValue({
      user: { role: 'Admin', scopeType: 'BranchAdmin', branchId: 'branch-1' },
      isSuper: false,
      isSchoolAdmin: false,
      isBranchAdmin: true,
      activeBranchId: 'branch-1',
    });

    renderWithQuery(<GradingStructure />);

    await waitFor(() => {
      expect(screen.getByText('Main Campus')).toBeInTheDocument();
    });

    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save Grading Structure' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith('/classroom/grading-structure', {
        branchId: 'branch-1',
        components: [
          { name: 'Quiz', weight: 10 },
          { name: 'Assignment', weight: 20 },
          { name: 'Midterm', weight: 30 },
          { name: 'Final', weight: 40 },
        ],
        passMark: 50,
      });
      expect(axios.put).not.toHaveBeenCalled();
    });
  });

  it('shows a loading state while fetching and an error retry banner if loading fails', async () => {
    let rejectFetch;
    axios.get.mockImplementation((url) => {
      if (url === '/branches') return Promise.resolve({ data: [] });
      if (url === '/classroom/grading-structure') {
        return new Promise((_resolve, reject) => {
          rejectFetch = reject;
        });
      }
      return Promise.resolve({ data: {} });
    });

    renderWithQuery(<GradingStructure />);

    expect(screen.getByRole('status')).toHaveTextContent(/Loading grading structure/i);

    rejectFetch({ response: { data: { message: 'Network unavailable' } } });

    await waitFor(() => {
      expect(screen.getByText(/Unable to load grading structure/i)).toBeInTheDocument();
      expect(screen.getByText('Network unavailable')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    });
  });

  it('allows SuperAdmin to toggle Homeroom Report Card Submission Window in Settings', async () => {
    renderWithQuery(<Settings />);
    fireEvent.click(screen.getByRole('button', { name: /Grading/i }));

    await waitFor(() => {
      expect(screen.getByText('Homeroom Report Card Submission Window')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Open Homeroom Submission' }));

    await waitFor(() => {
      expect(axios.put).toHaveBeenCalledWith('/settings', {
        grading: { homeroomSubmissionOpen: true },
      });
    });

    expect(screen.getByRole('button', { name: 'Close Homeroom Submission' })).toBeInTheDocument();
  });
});
