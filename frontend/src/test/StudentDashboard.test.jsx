import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import StudentDashboard from '../pages/student/StudentDashboard';
import axios from '../api/axios';
import { LanguageProvider } from '../context/LanguageContext';

vi.mock('../api/axios', () => ({
  default: {
    get: vi.fn(),
  },
}));

vi.mock('../components/StudentLayout', () => ({
  default: ({ children, headerAction }) => (
    <div>
      <div>{headerAction}</div>
      <div>{children}</div>
    </div>
  ),
}));

describe('StudentDashboard Timetable Table', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    axios.get.mockImplementation((url) => {
      if (url === '/stats/student/me') {
        return Promise.resolve({
          data: {
            profile: { user: { name: 'Aadil Student' } },
            grades: [],
            attendanceRate: 96,
            attendance: [],
          },
        });
      }
      if (url === '/timetables/student/me') {
        return Promise.resolve({
          data: {
            timetable: [
              { id: '1', dayOfWeek: 'Monday', startTime: '02:00', endTime: '02:40', room: '101', subject: { name: 'Og-Aartii' }, class: { name: 'Grade 3' } },
              { id: '2', dayOfWeek: 'Friday', startTime: '02:00', endTime: '02:40', room: '102', subject: { name: 'Herrega' }, class: { name: 'Grade 3' } },
              { id: '3', dayOfWeek: 'Friday', startTime: '02:40', endTime: '03:20', room: '102', subject: { name: 'Amharic' }, class: { name: 'Grade 3' } },
              { id: '4', dayOfWeek: 'Friday', startTime: '03:20', endTime: '04:00', room: '102', subject: { name: 'Gadaa' }, class: { name: 'Grade 3' } },
              { id: '5', dayOfWeek: 'Friday', startTime: '04:50', endTime: '05:25', room: '102', subject: { name: 'S/Naannoo' }, class: { name: 'Grade 3' } },
              { id: '6', dayOfWeek: 'Friday', startTime: '05:25', endTime: '06:00', room: '102', subject: { name: 'English' }, class: { name: 'Grade 3' } },
            ],
          },
        });
      }
      if (url === '/settings/public') {
        return Promise.resolve({ data: { grading: { gpaEnabled: false, passMark: 50 } } });
      }
      if (url === '/students/me/subjects') {
        return Promise.resolve({ data: { subjects: [] } });
      }
      return Promise.resolve({ data: {} });
    });
  });

  it('renders all assigned classes in a timetable table and omits the Full Timetable button', async () => {
    render(
      <MemoryRouter>
        <LanguageProvider>
          <StudentDashboard />
        </LanguageProvider>
      </MemoryRouter>
    );

    const heading = await screen.findByRole('heading', { name: 'Timetable' });
    const section = heading.closest('section');
    expect(section).toBeTruthy();

    const gradesHeading = screen.getByRole('heading', { name: 'Recent Grades' });
    const gradesSection = gradesHeading.closest('section');
    expect(gradesSection).toBeTruthy();
    expect(section.parentElement).toBe(gradesSection.parentElement);
    expect(section.parentElement.className).toContain('lg:grid-cols-2');

    expect(screen.queryByRole('link', { name: /Full Timetable/i })).not.toBeInTheDocument();

    const table = within(section).getByRole('table');
    for (const day of ['Time', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']) {
      expect(within(table).getByRole('columnheader', { name: day })).toBeInTheDocument();
    }

    for (const subject of ['Og-Aartii', 'Herrega', 'Amharic', 'Gadaa', 'S/Naannoo', 'English']) {
      expect(within(table).getByText(subject)).toBeInTheDocument();
    }
  });
});
