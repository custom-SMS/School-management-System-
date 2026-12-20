import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import GradesContent from '../components/GradesContent';
import axios from '../api/axios';
import { useBranch } from '../hooks/useBranch';
import { useAppSelector } from '../store/hooks';
import { useAcademicYear } from '../context/AcademicYearContext';

vi.mock('../api/axios', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

vi.mock('../hooks/useBranch', () => ({
  useBranch: vi.fn(),
}));

vi.mock('../store/hooks', () => ({
  useAppSelector: vi.fn(),
}));

vi.mock('../context/AcademicYearContext', () => ({
  useAcademicYear: vi.fn(),
}));

vi.mock('../utils/sweetAlert', () => ({
  showDangerConfirmDialog: vi.fn().mockResolvedValue({ isConfirmed: true }),
  showPromptDialog: vi.fn().mockResolvedValue({ isConfirmed: true, value: 'Correction reason text' }),
}));

vi.mock('react-toastify', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  },
}));

describe('GradesContent (SuperAdmin & BranchAdmin All Registered Courses)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useBranch.mockReturnValue({
      selectedBranchId: 'branch-1',
      branches: [{ id: 'branch-1', name: 'Main Branch' }],
      switchBranch: vi.fn(),
      canSwitchBranch: true,
      activeSemester: { id: 'sem-1', name: 'Semester 1' },
    });
    useAcademicYear.mockReturnValue({
      selectedYear: { id: 'year-1', year: '2026/2027' },
      isViewingHistory: false,
      activeYear: { id: 'year-1', year: '2026/2027' },
    });
    useAppSelector.mockImplementation((selector) =>
      selector({
        auth: {
          user: { id: 'sa-1', role: 'SuperAdmin', scopeType: 'SchoolAdmin' },
        },
      }),
    );

    axios.get.mockImplementation((url) => {
      if (url === '/classroom/grading-structure') {
        return Promise.resolve({
          data: {
            components: [
              { name: 'Quiz', weight: 10 },
              { name: 'Final', weight: 90 },
            ],
            passMark: 50,
          },
        });
      }
      if (url === '/classroom/options?lean=true') {
        return Promise.resolve({
          data: {
            classes: [
              {
                _id: 'cls-1',
                name: 'Grade 3',
                subject: 'General',
                sections: [{ _id: 'sec-a', id: 'sec-a', name: 'A' }],
              },
            ],
          },
        });
      }
      if (url === '/classroom/grades/class-summary/cls-1') {
        return Promise.resolve({
          data: {
            semester: { id: 'sem-1', name: 'Semester 1' },
            subjects: ['Amharic', 'English', 'Gadaa', 'Herrega'],
            students: [
              {
                _id: 'stu-1',
                studentId: 'STU/001',
                sectionId: 'sec-a',
                sectionName: 'A',
                user: { id: 'u-1', name: 'Salmaan Student' },
              },
            ],
            grades: [
              {
                _id: 'grade-herrega',
                student: 'stu-1',
                class: 'cls-1',
                subject: 'Herrega',
                marks: { Quiz: 0, Final: 0 },
                submissionStatus: 'Draft',
                isGraded: true,
                total: 0,
                percentage: 0,
                semester: { id: 'sem-1', name: 'Semester 1' },
              },
              {
                _id: 'grade-amharic',
                student: 'stu-1',
                class: 'cls-1',
                subject: 'Amharic',
                marks: { Quiz: 9, Final: 71 },
                submissionStatus: 'SubmittedToHomeroom',
                isGraded: true,
                total: 80,
                percentage: 80,
                semester: { id: 'sem-1', name: 'Semester 1' },
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: [] });
    });
  });

  it('displays all registered courses in class overview and when opening a specific student', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <GradesContent canEdit={true} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Salmaan Student')).toBeInTheDocument();
    });

    // Class table displays all 4 registered subjects as columns
    for (const subj of ['Amharic', 'English', 'Gadaa', 'Herrega']) {
      expect(screen.getByRole('columnheader', { name: subj })).toBeInTheDocument();
    }
    // Average across graded courses (80 + 0) / 2 = 40.0%
    expect(screen.getByText('40.0%')).toBeInTheDocument();

    // Open student detail view
    fireEvent.click(screen.getByRole('button', { name: 'Show Details' }));

    await waitFor(() => {
      expect(screen.getByText('Back to class')).toBeInTheDocument();
    });

    // Every registered course appears for the student, including ungraded English and Gadaa
    expect(screen.getByText('Amharic')).toBeInTheDocument();
    expect(screen.getByText('English')).toBeInTheDocument();
    expect(screen.getByText('Gadaa')).toBeInTheDocument();
    expect(screen.getByText('Herrega')).toBeInTheDocument();
    expect(screen.getAllByText('Not Graded')).toHaveLength(2);
    expect(screen.getAllByText('Pending')).toHaveLength(2);
  });
});
