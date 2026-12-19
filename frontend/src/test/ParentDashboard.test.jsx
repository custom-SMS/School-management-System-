import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ParentDashboard from '../pages/parent/ParentDashboard';
import { LanguageProvider } from '../context/LanguageContext';
import axios from '../api/axios';
import { useParentChildren } from '../hooks/useParentChildren';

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

describe('ParentDashboard Partial Semester Grade Guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    axios.get.mockResolvedValue({ data: { grading: { gpaEnabled: false, passMark: 50 } } });
  });

  it('shows Incomplete and pending notice instead of Fail status before all assessments end', async () => {
    useParentChildren.mockReturnValue({
      children: [{ profile: { _id: 'stu-1', user: { name: 'Aadil' } } }],
      childId: 'stu-1',
      setChildId: vi.fn(),
      loading: false,
      error: false,
      selectedChild: {
        profile: { _id: 'stu-1', user: { name: 'Aadil' } },
        assignedSubjectsCount: 6,
        allAssessmentsComplete: false,
        grades: [
          {
            _id: 'g-1',
            subject: 'Herrega',
            percentage: 28,
            isComplete: false,
            marks: { Test1: 6, 'Test 2': 8, Midterm1: 14, Final: null },
          },
        ],
        fees: [],
        attendance: [],
      },
    });

    render(
      <MemoryRouter>
        <LanguageProvider>
          <ParentDashboard />
        </LanguageProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Incomplete')).toBeInTheDocument();
    expect(screen.getByText('Available when all assessments are graded')).toBeInTheDocument();
    expect(screen.queryByText(/Status:\s*Fail/i)).not.toBeInTheDocument();
    expect(screen.queryByText('28%')).toBeInTheDocument(); // Still shown in Recent Grades per-subject row
  });
});
