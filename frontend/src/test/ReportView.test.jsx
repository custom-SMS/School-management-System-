import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ReportView from '../pages/admin/ReportView';
import axios from '../api/axios';

vi.mock('../api/axios', () => ({
  default: {
    get: vi.fn(),
  },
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
  },
}));

describe('ReportView Attendance Drill-Down', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    axios.get.mockImplementation((url) => {
      if (url === '/reports/attendance') {
        return Promise.resolve({
          data: {
            summary: {
              totalSessions: 1,
              totalRecords: 183,
              present: 181,
              absent: 2,
              late: 0,
              attendanceRate: 98.91,
              absenteeismRate: 1.09,
              tardinessRate: 0,
            },
            byClass: [
              {
                classId: 'class-9',
                className: 'Grade 9',
                subject: 'General',
                sessions: 1,
                present: 181,
                absent: 2,
                late: 0,
                attendanceRate: 98.91,
                tardinessRate: 0,
              },
            ],
          },
        });
      }
      if (url === '/reports/attendance/class-9') {
        return Promise.resolve({
          data: {
            class: { id: 'class-9', name: 'Grade 9', subject: 'General', branchName: 'Main Campus' },
            hasSections: true,
            sections: [
              { id: 'sec-a', name: 'Section A', present: 0, absent: 1, late: 0, total: 1, attendanceRate: 0 },
              { id: 'sec-b', name: 'Section B', present: 1, absent: 0, late: 0, total: 1, attendanceRate: 100 },
            ],
            summary: { totalSessions: 1, present: 1, absent: 1, late: 0, attendanceRate: 50 },
            sessions: [
              {
                id: 'att-1',
                date: '2026-12-14T08:00:00.000Z',
                recordedByName: 'Mr. Dawit',
                present: 1,
                absent: 1,
                late: 0,
                attendanceRate: 50,
                records: [
                  { id: 'r2', studentCode: 'STU-002', studentName: 'Bekele', grade: 'Grade 9', sectionName: 'Section A', status: 'Absent' },
                  { id: 'r1', studentCode: 'STU-001', studentName: 'Abebe', grade: 'Grade 9', sectionName: 'Section B', status: 'Present' },
                ],
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
  });

  it('opens class attendance details drawer when clicking a class row and filters by status', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/reports/attendance']}>
        <Routes>
          <Route path="/admin/reports/:type" element={<ReportView />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Grade 9')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Grade 9'));

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText('Bekele')).toBeInTheDocument();
      expect(screen.getByText('Abebe')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Absent' }));
    expect(screen.getByText('Bekele')).toBeInTheDocument();
    expect(screen.queryByText('Abebe')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    fireEvent.click(screen.getByRole('button', { name: /Section B/i }));
    expect(screen.getByText('Abebe')).toBeInTheDocument();
    expect(screen.queryByText('Bekele')).not.toBeInTheDocument();
  });

  it('paginates class attendance by month, 5 sessions per page, and 50 student records per page', async () => {
    const makeRecords = (count, prefix, namePrefix = 'Student') =>
      Array.from({ length: count }, (_, i) => {
        const num = String(i + 1).padStart(2, '0');
        return {
          id: `${prefix}-${num}`,
          studentCode: `STU-${prefix}-${num}`,
          studentName: `${namePrefix} ${num}`,
          grade: 'Grade 9',
          sectionName: 'Section A',
          status: 'Present',
        };
      });

    const decSessions = Array.from({ length: 6 }, (_, i) => ({
      id: `dec-${i + 1}`,
      date: `2026-12-${String(20 - i).padStart(2, '0')}T08:00:00.000Z`,
      recordedByName: 'Mr. Dawit',
      present: i === 0 ? 55 : 2,
      absent: 0,
      late: 0,
      attendanceRate: 100,
      records: i === 0 ? makeRecords(55, 'dec1', 'Student') : makeRecords(2, `dec${i + 1}`, `Day${i + 1}Student`),
    }));

    const novSessions = [
      {
        id: 'nov-1',
        date: '2026-11-15T08:00:00.000Z',
        recordedByName: 'Mr. Dawit',
        present: 1,
        absent: 0,
        late: 0,
        attendanceRate: 100,
        records: [{ id: 'nov-r1', studentCode: 'STU-99', studentName: 'Nov Student', grade: 'Grade 9', sectionName: 'Section A', status: 'Present' }],
      },
    ];

    axios.get.mockImplementation((url, config) => {
      if (url === '/reports/attendance') {
        return Promise.resolve({
          data: {
            summary: { totalSessions: 7, totalRecords: 66, present: 66, absent: 0, late: 0, attendanceRate: 100, absenteeismRate: 0, tardinessRate: 0 },
            byClass: [{ classId: 'class-9', className: 'Grade 9', subject: 'General', sessions: 7, present: 66, absent: 0, late: 0, attendanceRate: 100, tardinessRate: 0 }],
          },
        });
      }
      if (url === '/reports/attendance/class-9') {
        const month = config?.params?.month;
        if (month === '2026-11') {
          return Promise.resolve({
            data: {
              class: { id: 'class-9', name: 'Grade 9', subject: 'General' },
              selectedMonth: '2026-11',
              availableMonths: ['2026-12', '2026-11'],
              hasSections: true,
              sections: [{ id: 'sec-a', name: 'Section A', attendanceRate: 100 }],
              summary: { totalSessions: 1, present: 1, absent: 0, late: 0, attendanceRate: 100 },
              sessions: novSessions,
            },
          });
        }
        return Promise.resolve({
          data: {
            class: { id: 'class-9', name: 'Grade 9', subject: 'General' },
            selectedMonth: '2026-12',
            availableMonths: ['2026-12', '2026-11'],
            hasSections: true,
            sections: [{ id: 'sec-a', name: 'Section A', attendanceRate: 100 }],
            summary: { totalSessions: 6, present: 65, absent: 0, late: 0, attendanceRate: 100 },
            sessions: decSessions,
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <MemoryRouter initialEntries={['/admin/reports/attendance']}>
        <Routes>
          <Route path="/admin/reports/:type" element={<ReportView />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Grade 9')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Grade 9'));

    // Latest month (December 2026) loads with only newest day expanded and 50 records on page 1
    await waitFor(() => {
      expect(screen.getByText('Student 01')).toBeInTheDocument();
    });
    expect(screen.getByText('Student 50')).toBeInTheDocument();
    expect(screen.queryByText('Student 51')).not.toBeInTheDocument();
    expect(screen.queryByText('Day2Student 01')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Select attendance month')).toHaveValue('2026-12');

    // Switch to page 2 of records inside session 1
    const nextButtons = screen.getAllByRole('button', { name: 'Next' });
    fireEvent.click(nextButtons[0]);
    expect(screen.getByText('Student 51')).toBeInTheDocument();
    expect(screen.getByText('Student 55')).toBeInTheDocument();
    expect(screen.queryByText('Student 01')).not.toBeInTheDocument();

    // Clicking another day header expands that day and collapses the previous one
    fireEvent.click(screen.getByRole('button', { name: /Dec 19, 2026/i }));
    expect(screen.getByText('Day2Student 01')).toBeInTheDocument();
    expect(screen.queryByText('Student 51')).not.toBeInTheDocument();

    // Switch to page 2 of sessions (6th session)
    expect(screen.getByText(/Showing sessions/i)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Next' }).at(-1));
    expect(screen.getByText('Dec 15, 2026')).toBeInTheDocument();
    expect(screen.getByText('Day6Student 01')).toBeInTheDocument();

    // Switch to Previous Month (November 2026) -> fetches ?month=2026-11
    fireEvent.click(screen.getByRole('button', { name: 'Previous Month' }));
    await waitFor(() => {
      expect(screen.getByText('Nov Student')).toBeInTheDocument();
    });
    expect(axios.get).toHaveBeenCalledWith('/reports/attendance/class-9', { params: { month: '2026-11' } });
  });
});
