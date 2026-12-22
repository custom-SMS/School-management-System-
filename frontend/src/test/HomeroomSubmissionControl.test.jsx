import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import HomeroomGradeReview from '../pages/teacher/HomeroomGradeReview';
import HomeroomReportCards from '../pages/teacher/HomeroomReportCards';
import axios from '../api/axios';
import { useAuth } from '../hooks/useAuth';
import { useBranch } from '../hooks/useBranch';
import { useSettings } from '../hooks/useSettings';
import { showDangerConfirmDialog } from '../utils/sweetAlert';
import {
  useActiveYearQuery,
  useGradingStructureQuery,
  useClassListQuery,
  useTeacherClassSummaryQuery,
  useHomeroomDataQuery,
  useInvalidateHomeroomData,
} from '../queries/homeroomQueries';

vi.mock('../api/axios', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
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

vi.mock('../utils/sweetAlert', () => ({
  showConfirmDialog: vi.fn().mockResolvedValue({ isConfirmed: true }),
  showDangerConfirmDialog: vi.fn().mockResolvedValue({ isConfirmed: true }),
}));

vi.mock('../queries/homeroomQueries', () => ({
  useActiveYearQuery: vi.fn(),
  useGradingStructureQuery: vi.fn(),
  useClassListQuery: vi.fn(),
  useTeacherClassSummaryQuery: vi.fn(),
  useHomeroomDataQuery: vi.fn(),
  useInvalidateHomeroomData: vi.fn(),
}));

vi.mock('../components/TeacherLayout', () => ({
  default: ({ children }) => <div>{children}</div>,
}));

vi.mock('react-toastify', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  },
}));

describe('Homeroom Report Card Submission Window Enforcement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({
      user: { _id: 'teacher-user-1', role: 'Teacher', name: 'Homeroom Teacher' },
    });
    useBranch.mockReturnValue({
      activeSemester: { id: 'sem-1', name: 'Semester 1' },
      selectedBranchId: 'branch-1',
    });
    useSettings.mockReturnValue({
      branding: { institutionNameEn: 'Biyyaf Academy' },
      logoUrl: 'https://example.com/logo.png',
      grading: { passMark: 50 },
    });
    useActiveYearQuery.mockReturnValue({ data: { id: 'year-1', year: '2026/2027' } });
    useGradingStructureQuery.mockReturnValue({ data: [{ name: 'Final', weight: 100 }] });
    useClassListQuery.mockReturnValue({ data: [{ id: 'cls-1', name: 'Grade 3', branchId: 'branch-1' }] });
    useTeacherClassSummaryQuery.mockReturnValue({ data: { classId: 'cls-1', className: 'Grade 3', branchId: 'branch-1' } });
    useInvalidateHomeroomData.mockReturnValue(vi.fn());
    useHomeroomDataQuery.mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        studentOrder: ['stu-1'],
        studentMap: {
          'stu-1': {
            student: { id: 'stu-1', studentId: 'STU/001', user: { name: 'Aadil' } },
            grades: [],
            rc: { id: 'rc-1', workflowStatus: 'HomeroomReview' },
          },
        },
      },
    });
  });

  it('disables Submit All to Branch Admin and shows closed banner on HomeroomGradeReview when closed', async () => {
    axios.get.mockImplementation((url) => {
      if (url === '/settings/public') {
        return Promise.resolve({ data: { grading: { gradeSubmissionOpen: true, homeroomSubmissionOpen: false } } });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={['/teacher/homeroom/grade-review?classId=cls-1']}>
        <HomeroomGradeReview />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Report card submission to Branch Admin is currently/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Submit All to Branch Admin/i })).toBeDisabled();
  });

  it('enables Submit All to Branch Admin on HomeroomGradeReview when SuperAdmin opens submission', async () => {
    axios.get.mockImplementation((url) => {
      if (url === '/settings/public') {
        return Promise.resolve({ data: { grading: { gradeSubmissionOpen: true, homeroomSubmissionOpen: true } } });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={['/teacher/homeroom/grade-review?classId=cls-1']}>
        <HomeroomGradeReview />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Submit All to Branch Admin/i })).toBeEnabled();
    });
    expect(screen.queryByText(/Report card submission to Branch Admin is currently/i)).not.toBeInTheDocument();
  });

  it('blocks Submit to Branch Admin and shows closed banner on HomeroomReportCards when closed', async () => {
    axios.get.mockImplementation((url) => {
      if (url === '/settings/public') {
        return Promise.resolve({ data: { grading: { homeroomSubmissionOpen: false } } });
      }
      if (url === '/academic-years') {
        return Promise.resolve({ data: [{ id: 'year-1', year: '2026/2027', isActive: true }] });
      }
      if (url === '/stats/teacher/me') {
        return Promise.resolve({ data: { classSummaries: [{ classId: 'cls-1', className: 'Grade 3' }] } });
      }
      if (url.startsWith('/report-cards/class/cls-1/year-1')) {
        return Promise.resolve({
          data: [
            {
              id: 'rc-1',
              grade: '3',
              workflowStatus: 'HomeroomReview',
              averageScore: 80,
              attendancePercentage: 95,
              status: 'Pass',
              student: { studentId: 'STU/001', user: { name: 'Aadil' } },
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={['/teacher/homeroom/report-cards?classId=cls-1']}>
        <HomeroomReportCards />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Report card submission to Branch Admin is currently/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Submit\s*to Branch Admin/i })).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Select Aadil'));
    expect(screen.getByRole('button', { name: /Submit 1 to Branch Admin/i })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Recall/i })).not.toBeInTheDocument();
  });

  it('allows SuperAdmin to recall BranchAdminReview report cards back to HomeroomReview', async () => {
    useAuth.mockReturnValue({
      user: { _id: 'super-1', role: 'SuperAdmin', name: 'Super Admin' },
    });
    useHomeroomDataQuery.mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        studentOrder: ['stu-1'],
        studentMap: {
          'stu-1': {
            student: { id: 'stu-1', studentId: 'STU/001', user: { name: 'Aadil' } },
            grades: [],
            rc: { id: 'rc-1', workflowStatus: 'BranchAdminReview' },
          },
        },
      },
    });
    axios.get.mockResolvedValue({
      data: { grading: { gradeSubmissionOpen: false, homeroomSubmissionOpen: false } },
    });
    axios.post.mockResolvedValue({ data: { message: 'Recalled 1 report card(s) back to Homeroom Review.' } });

    render(
      <MemoryRouter initialEntries={['/teacher/homeroom/grade-review?classId=cls-1']}>
        <HomeroomGradeReview />
      </MemoryRouter>
    );

    const recallBtn = await screen.findByRole('button', { name: /Recall 1 from Branch Admin/i });
    fireEvent.click(recallBtn);

    await waitFor(() => {
      expect(showDangerConfirmDialog).toHaveBeenCalled();
      expect(axios.post).toHaveBeenCalledWith('/report-cards/recall-from-admin', {
        reportCardIds: ['rc-1'],
      });
    });
  });

  it('shows unsubmitted registered courses in HomeroomGradeReview student breakdown', async () => {
    useAuth.mockReturnValue({
      user: { _id: 'teacher-user-1', role: 'Teacher', name: 'Homeroom Teacher' },
    });
    useHomeroomDataQuery.mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        studentOrder: ['stu-1'],
        registeredSubjects: ['Herrega', 'English'],
        studentMap: {
          'stu-1': {
            student: { id: 'stu-1', studentId: 'STU/001', user: { name: 'Aadil' } },
            grades: [
              {
                id: 'g-1',
                subject: 'Herrega',
                percentage: 75,
                submissionStatus: 'SubmittedToHomeroom',
                componentScores: { Final: 75 },
              },
            ],
            rc: { id: 'rc-1', workflowStatus: 'HomeroomReview' },
          },
        },
      },
    });
    axios.get.mockResolvedValue({
      data: { grading: { gradeSubmissionOpen: true, homeroomSubmissionOpen: true } },
    });

    render(
      <MemoryRouter initialEntries={['/teacher/homeroom/grade-review?classId=cls-1']}>
        <HomeroomGradeReview />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByText('Aadil'));

    await waitFor(() => {
      expect(screen.getByText('Herrega')).toBeInTheDocument();
      expect(screen.getByText('English')).toBeInTheDocument();
      expect(screen.getByText('Not Submitted')).toBeInTheDocument();
    });
  });
});
