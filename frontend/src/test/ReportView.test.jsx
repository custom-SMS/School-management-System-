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
});
