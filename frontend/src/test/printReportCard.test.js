import { describe, it, expect, vi } from 'vitest';
import { printReportCard } from '../utils/printReportCard';

describe('printReportCard branding and logo rendering', () => {
  it('renders school branding name and absolute logo URL in the print HTML', () => {
    const written = [];
    const mockWin = {
      document: {
        open: vi.fn(),
        write: vi.fn((html) => written.push(html)),
        close: vi.fn(),
      },
    };

    printReportCard({
      reportCardData: {
        student: { name: 'Aziizaa Jamaal', studentId: 'STU/0518/19', grade: 'Grade 1', section: 'A', academicYear: '2026/2027' },
        subjects: [],
        summary: {},
        reportCard: {},
      },
      branding: { institutionNameEn: 'Biyyaf Academy', brandColor: '#203e4f' },
      logoUrl: '/uploads/biyyaf-logo.png',
      preOpenedWindow: mockWin,
    });

    expect(written).toHaveLength(1);
    const html = written[0];
    expect(html).toContain('Biyyaf Academy');
    expect(html).not.toContain('School Management System');
    expect(html).toContain(`${window.location.origin}/uploads/biyyaf-logo.png`);
  });

  it('falls back to initial letter circle when logoUrl is missing', () => {
    const written = [];
    const mockWin = {
      document: {
        open: vi.fn(),
        write: vi.fn((html) => written.push(html)),
        close: vi.fn(),
      },
    };

    printReportCard({
      reportCardData: {
        student: { name: 'Aziizaa Jamaal' },
        subjects: [],
        summary: {},
        reportCard: {},
      },
      branding: { institutionNameEn: 'Biyyaf Academy' },
      logoUrl: null,
      preOpenedWindow: mockWin,
    });

    const html = written[0];
    expect(html).toContain('Biyyaf Academy');
    expect(html).not.toContain('<img ');
    expect(html).toContain('>B</div>');
  });
});
