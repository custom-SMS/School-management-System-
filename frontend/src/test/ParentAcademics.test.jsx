import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ParentAcademics from '../pages/parent/ParentAcademics';
import { useParentChildren } from '../hooks/useParentChildren';
import axios from '../api/axios';

vi.mock('../api/axios', () => ({
  default: {
    get: vi.fn(),
  },
}));

vi.mock('../hooks/useParentChildren', () => ({
  useParentChildren: vi.fn(),
}));

vi.mock('../components/ParentLayout', () => ({
  default: ({ children }) => <div>{children}</div>,
}));

describe('ParentAcademics Minimalist Expandable Subjects', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    axios.get.mockResolvedValue({
      data: {
        assessments: [
          { id: '1', name: 'Test1', score: 10, max: 10, percentage: 100 },
          { id: '2', name: 'Midterm1', score: 22, max: 30, percentage: 73.33 },
          { id: '3', name: 'Final', score: null, max: 60, percentage: null },
        ],
        summary: {
          totalMarks: 32,
          maxTotal: 40,
          percentage: 80,
        },
      },
    });
  });

  it('renders minimalist subject rows and expands assessment details when clicked', async () => {
    useParentChildren.mockReturnValue({
      children: [{ profile: { _id: 'stu-1', grade: 'Grade 3', studentId: 'STU/001', user: { name: 'Aadil' } } }],
      childId: 'stu-1',
      setChildId: vi.fn(),
      loading: false,
      error: '',
      selectedChild: {
        profile: { _id: 'stu-1', grade: 'Grade 3', studentId: 'STU/001', user: { name: 'Aadil' } },
        assignedSubjectsCount: 3,
        allAssessmentsComplete: false,
        subjects: [
          {
            subjectKey: 'sub-1',
            subjectName: 'Herrega',
            percentage: 32,
            isComplete: false,
            marks: { Test1: 10, Midterm1: 22, Final: null },
          },
          {
            subjectKey: 'sub-2',
            subjectName: 'FJQ',
            percentage: null,
            isComplete: false,
            marks: null,
          },
          {
            subjectKey: 'sub-3',
            subjectName: 'English',
            percentage: 84,
            isComplete: true,
            marks: { Test1: 18, Midterm1: 26, Final: 40 },
          },
        ],
        grades: [],
      },
    });

    render(
      <MemoryRouter>
        <ParentAcademics />
      </MemoryRouter>
    );

    expect(screen.getByText('Incomplete')).toBeInTheDocument();
    expect(screen.getByText('1/3')).toBeInTheDocument();
    expect(screen.getByText('Herrega')).toBeInTheDocument();
    expect(screen.getByText('FJQ')).toBeInTheDocument();
    expect(screen.getByText('English')).toBeInTheDocument();
    expect(screen.getByText('In Progress')).toBeInTheDocument();
    expect(screen.getByText('Pending')).toBeInTheDocument();
    expect(screen.getByText('Completed')).toBeInTheDocument();

    // Assessment details are hidden until the row is clicked
    expect(screen.queryByText('Midterm1')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Herrega/i }));

    expect(await screen.findByText('Test1')).toBeInTheDocument();
    expect(screen.getByText('10/10')).toBeInTheDocument();
    expect(screen.getByText('22/30')).toBeInTheDocument();
    expect(screen.getByText('Final')).toBeInTheDocument();
    expect(screen.getByText('32/40')).toBeInTheDocument();
    expect(axios.get).toHaveBeenCalledWith('/students/me/subjects/sub-1/results?childStudentId=stu-1');

    // Clicking again collapses it
    fireEvent.click(screen.getByRole('button', { name: /Herrega/i }));
    expect(screen.queryByText('Midterm1')).not.toBeInTheDocument();
  });
});
