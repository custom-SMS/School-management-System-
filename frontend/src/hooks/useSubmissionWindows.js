import { useEffect, useState } from 'react';
import axios from '../api/axios';

/**
 * Loads SuperAdmin-controlled submission window flags from /settings/public.
 * Defaults to closed (false) until loaded or when the request fails.
 */
export function useSubmissionWindows() {
  const [gradeSubmissionOpen, setGradeSubmissionOpen] = useState(false);
  const [homeroomSubmissionOpen, setHomeroomSubmissionOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    axios
      .get('/settings/public')
      .then((res) => {
        if (!active) return;
        const grading = res.data?.grading || {};
        setGradeSubmissionOpen(Boolean(grading.gradeSubmissionOpen));
        setHomeroomSubmissionOpen(Boolean(grading.homeroomSubmissionOpen));
      })
      .catch(() => {
        if (!active) return;
        setGradeSubmissionOpen(false);
        setHomeroomSubmissionOpen(false);
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  return { gradeSubmissionOpen, homeroomSubmissionOpen, loaded };
}
