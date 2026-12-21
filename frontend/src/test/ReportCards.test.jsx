import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ReportCards from '../pages/ReportCards';
import axios from '../api/axios';
import { useAuth } from '../hooks/useAuth';
import { useBranch } from '../hooks/useBranch';
import { useSettings } from '../hooks/useSettings';
import { printReportCard } from '../utils/printReportCard';

vi.mock('../api/axios', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
}));

vi.mock('../hooks/useAuth', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../hooks/useBranch', () => ({
  useBranch: vi.fn(),
}));

vi.mock('../hooks/useSettings', () => ({
  useSettings: vi.fn(),
}));

vi.mock('../components/AdminLayout', () => ({
  default: ({ children }) => <div>{children}</div>,
}));

vi.mock('../components/SuperAdminLayout', () => ({
  default: ({ children }) => <div>{children}</div>,
}));

vi.mock('../utils/printReportCard', () => ({
  printReportCard: vi.fn(),
}));

vi.mock('react-toastify', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  },
}));

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('ReportCards loading state', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({ user: { id: 'admin-1', role: 'Admin' } });
    useBranch.mockReturnValue({ activeSemester: { id: 'sem-1', name: 'Semester 1' }, selectedBranchId: null });
    useSettings.mockReturnValue({ branding: {}, logoUrl: '', grading: {} });
  });

  it('shows Loading... instead of empty message until academic years, classes, and class cards finish fetching', async () => {
    const yearsDeferred = deferred();
    const classesDeferred = deferred();
    const cardsDeferred = deferred();

    axios.get.mockImplementation((url) => {
      if (url === '/academic-years') return yearsDeferred.promise;
      if (url === '/students') return Promise.resolve({ data: [] });
      if (url === '/classroom/grading-structure') return Promise.resolve({ data: {} });
      if (url === '/classroom/classes') return classesDeferred.promise;
      if (url.startsWith('/report-cards/class/')) return cardsDeferred.promise;
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter>
        <ReportCards />
      </MemoryRouter>
    );

    // 1. While academic years are loading
    expect(screen.getAllByText('Loading…').length).toBeGreaterThan(0);
    expect(screen.queryByText('No report cards compiled yet for this class.')).not.toBeInTheDocument();
    expect(screen.queryByText('No classes available')).not.toBeInTheDocument();

    // 2. Resolve academic years; classes are still loading
    await act(async () => {
      yearsDeferred.resolve({
        data: [
          {
            id: 'yr-1',
            year: '2026/2027',
            isActive: true,
            semesters: [
              { id: 'sem-1', name: 'Semester 1', order: 1, isActive: true },
              { id: 'sem-2', name: 'Semester 2', order: 2, isActive: false },
            ],
          },
        ],
      });
    });

    await waitFor(() => {
      expect(screen.getByText('2026/2027')).toBeInTheDocument();
    });
    expect(screen.getAllByText('Loading…').length).toBeGreaterThan(0);
    expect(screen.queryByText('No report cards compiled yet for this class.')).not.toBeInTheDocument();
    expect(screen.queryByText('No classes available')).not.toBeInTheDocument();

    // 3. Resolve classes; class report cards are still loading
    await act(async () => {
      classesDeferred.resolve({
        data: [{ id: 'cls-1', name: 'Grade 9', sections: [] }],
      });
    });

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Grade 9' })).toBeInTheDocument();
    });
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByText('No report cards compiled yet for this class.')).not.toBeInTheDocument();

    // 4. Resolve class cards as empty -> now shows empty state
    await act(async () => {
      cardsDeferred.resolve({ data: [] });
    });

    await waitFor(() => {
      expect(screen.getByText('No report cards compiled yet for this class.')).toBeInTheDocument();
    });
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
  });

  it('shows No classes available message after loading completes with zero classes', async () => {
    axios.get.mockImplementation((url) => {
      if (url === '/academic-years') {
        return Promise.resolve({
          data: [{ id: 'yr-1', year: '2026/2027', isActive: true, semesters: [] }],
        });
      }
      if (url === '/classroom/classes') return Promise.resolve({ data: [] });
      if (url === '/students') return Promise.resolve({ data: [] });
      if (url === '/classroom/grading-structure') return Promise.resolve({ data: {} });
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter>
        <ReportCards />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('No classes available for this academic year.')).toBeInTheDocument();
    });
    expect(screen.getByRole('option', { name: 'No classes available' })).toBeInTheDocument();
  });

  it('passes branding, logoUrl, and passMark to printReportCard when printing a class report card', async () => {
    const mockBranding = { institutionNameEn: 'Biyyaf Academy', brandColor: '#203e4f' };
    const mockLogoUrl = 'https://cdn.example.com/biyyaf-logo.png';
    useSettings.mockReturnValue({
      branding: mockBranding,
      logoUrl: mockLogoUrl,
      grading: { passMark: 60 },
    });

    const mockPopup = {
      document: {
        write: vi.fn(),
        open: vi.fn(),
        close: vi.fn(),
        body: { innerHTML: '' },
      },
      close: vi.fn(),
    };
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(mockPopup);

    axios.get.mockImplementation((url) => {
      if (url === '/academic-years') {
        return Promise.resolve({
          data: [{ id: 'yr-1', year: '2026/2027', isActive: true, semesters: [{ id: 'sem-1', name: 'Semester 1', order: 1, isActive: true }] }],
        });
      }
      if (url === '/classroom/classes') {
        return Promise.resolve({ data: [{ id: 'cls-1', name: 'Grade 1', sections: [] }] });
      }
      if (url.startsWith('/report-cards/class/')) {
        return Promise.resolve({
          data: [
            {
              id: 'rc-1',
              studentId: 'stu-1',
              student: { studentId: 'STU/0518/19', user: { name: 'Aziizaa Jamaal' } },
              averageScore: null,
              attendancePercentage: 100,
              attendancePresent: 1,
              attendanceAbsent: 0,
              attendanceLate: 0,
              status: 'Incomplete',
              workflowStatus: 'Draft',
            },
          ],
        });
      }
      if (url === '/report-cards/full/stu-1/yr-1') {
        return Promise.resolve({ data: { student: { name: 'Aziizaa Jamaal' }, subjects: [], summary: {} } });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter>
        <ReportCards />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Aziizaa Jamaal')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));

    await waitFor(() => {
      expect(printReportCard).toHaveBeenCalledWith(
        expect.objectContaining({
          branding: mockBranding,
          logoUrl: mockLogoUrl,
          passMark: 60,
          preOpenedWindow: mockPopup,
        })
      );
    });

    openSpy.mockRestore();
  });

  it('paginates Class Overview at 15 students per page and filters by name or student ID', async () => {
    const cards = Array.from({ length: 18 }, (_, i) => {
      const n = i + 1;
      const padded = String(n).padStart(2, '0');
      return {
        id: `rc-${n}`,
        studentId: `stu-${n}`,
        student: {
          studentId: `STU/${padded}`,
          user: { name: `Student ${padded}` },
        },
        averageScore: 80,
        rank: n,
        attendancePercentage: 100,
        attendancePresent: 10,
        attendanceAbsent: 0,
        attendanceLate: 0,
        status: 'Pass',
        workflowStatus: 'Draft',
      };
    });

    axios.get.mockImplementation((url) => {
      if (url === '/academic-years') {
        return Promise.resolve({
          data: [{ id: 'yr-1', year: '2026/2027', isActive: true, semesters: [{ id: 'sem-1', name: 'Semester 1', order: 1, isActive: true }] }],
        });
      }
      if (url === '/classroom/classes') {
        return Promise.resolve({ data: [{ id: 'cls-1', name: 'Grade 1', sections: [] }] });
      }
      if (url.startsWith('/report-cards/class/')) {
        return Promise.resolve({ data: cards });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter>
        <ReportCards />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Student 01')).toBeInTheDocument();
    });

    // Page 1 shows 15 items; Student 16 is on page 2
    expect(screen.getByText('Student 15')).toBeInTheDocument();
    expect(screen.queryByText('Student 16')).not.toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();

    // Go to Page 2
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Student 16')).toBeInTheDocument();
    expect(screen.getByText('Student 18')).toBeInTheDocument();
    expect(screen.queryByText('Student 01')).not.toBeInTheDocument();
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();

    // Search by ID finds Student 03 (resets page & preserves /18 rank)
    const searchInput = screen.getByLabelText('Search class report cards');
    fireEvent.change(searchInput, { target: { value: 'STU/03' } });
    expect(screen.getByText('Student 03')).toBeInTheDocument();
    expect(screen.getByText('3/18')).toBeInTheDocument();
    expect(screen.getByText('1 of 18 students')).toBeInTheDocument();

    // Non-matching query
    fireEvent.change(searchInput, { target: { value: 'NoSuchStudent' } });
    expect(screen.getByText(/No students match/i)).toBeInTheDocument();

    // Clear search restores paginated list
    fireEvent.click(screen.getByLabelText('Clear search'));
    expect(screen.getByText('Student 01')).toBeInTheDocument();
    expect(screen.getByText('18 of 18 students')).toBeInTheDocument();
  });
});
