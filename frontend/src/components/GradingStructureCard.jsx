import { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import axios from '../api/axios';
import { showDangerConfirmDialog } from '../utils/sweetAlert';

const DEFAULT_COMPONENTS = [
  { name: 'Quiz', weight: 10 },
  { name: 'Assignment', weight: 20 },
  { name: 'Midterm', weight: 30 },
  { name: 'Final', weight: 40 },
];

const GradingStructureCard = forwardRef(function GradingStructureCard(
  { initialBranchId = '', lockedBranchId = null, syncGlobalPassMark = false, onDirtyChange, onPassMarkLoaded },
  ref
) {
  const queryClient = useQueryClient();

  const effectiveInitialBranch = lockedBranchId || initialBranchId || '';
  const [branches, setBranches] = useState([]);
  const [targetBranchId, setTargetBranchId] = useState(effectiveInitialBranch);
  const [isCustom, setIsCustom] = useState(false);
  const [isInherited, setIsInherited] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [resetting, setResetting] = useState(false);

  const [gradingComponents, setGradingComponents] = useState(DEFAULT_COMPONENTS);
  const [passMark, setPassMark] = useState(50);
  const [savingWeights, setSavingWeights] = useState(false);
  const [gradingDirty, setGradingDirty] = useState(false);

  // Inline add/edit state
  const [newCompName, setNewCompName] = useState('');
  const [newCompWeight, setNewCompWeight] = useState('');
  const [editingCompIdx, setEditingCompIdx] = useState(null);
  const [editingCompName, setEditingCompName] = useState('');
  const [editingCompWeight, setEditingCompWeight] = useState('');

  const totalWeight = gradingComponents.reduce((s, c) => s + Number(c.weight || 0), 0);
  const weightValid = Math.abs(totalWeight - 100) < 0.001;

  useEffect(() => {
    if (onDirtyChange) {
      onDirtyChange(gradingDirty || editingCompIdx !== null);
    }
  }, [gradingDirty, editingCompIdx, onDirtyChange]);

  useEffect(() => {
    axios
      .get('/branches')
      .then((res) => {
        const list = Array.isArray(res.data) ? res.data : res.data?.branches || [];
        setBranches(list);
      })
      .catch(() => {
        setBranches([]);
      });
  }, []);

  const fetchWeights = useCallback(
    async (branchId = targetBranchId) => {
      setLoading(true);
      setLoadError('');
      try {
        const res = await axios.get('/classroom/grading-structure', {
          ...(branchId ? { params: { branchId } } : {}),
          headers: { 'x-no-cache': '1' },
        });
        if (res.data?.components && Array.isArray(res.data.components)) {
          setGradingComponents(res.data.components);
          const loadedPassMark = res.data.passMark ?? 50;
          setPassMark(loadedPassMark);
          setIsCustom(Boolean(branchId && res.data.isCustom));
          setIsInherited(Boolean(branchId && res.data.isInherited));
          setGradingDirty(false);
          setEditingCompIdx(null);
          if (!branchId && onPassMarkLoaded) {
            onPassMarkLoaded(loadedPassMark);
          }
        }
      } catch (err) {
        console.error(err);
        setLoadError(err.response?.data?.message || 'Failed to load grading structure.');
      } finally {
        setLoading(false);
      }
    },
    [targetBranchId, onPassMarkLoaded]
  );

  useEffect(() => {
    if (lockedBranchId) {
      setTargetBranchId(lockedBranchId);
    } else {
      setTargetBranchId(initialBranchId || '');
    }
  }, [lockedBranchId, initialBranchId]);

  useEffect(() => {
    fetchWeights(targetBranchId);
  }, [targetBranchId]);

  const handleBranchChange = (nextBranchId) => {
    if (lockedBranchId) return;
    setTargetBranchId(nextBranchId);
    setEditingCompIdx(null);
    setGradingDirty(false);
  };

  // ── Grading component CRUD ───────────────────────────────────────────────
  const handleAddComponent = () => {
    const name = newCompName.trim();
    const weight = Number(newCompWeight);
    if (!name) {
      toast.error('Component name is required.');
      return;
    }
    if (isNaN(weight) || weight < 0 || weight > 100) {
      toast.error('Weight must be 0–100.');
      return;
    }
    if (gradingComponents.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      toast.error('A component with that name already exists.');
      return;
    }
    setGradingComponents((prev) => [...prev, { name, weight }]);
    setGradingDirty(true);
    setNewCompName('');
    setNewCompWeight('');
  };

  const handleDeleteComponent = (idx) => {
    setGradingComponents((prev) => prev.filter((_, i) => i !== idx));
    if (editingCompIdx === idx) setEditingCompIdx(null);
    setGradingDirty(true);
  };

  const handleStartEdit = (idx) => {
    setEditingCompIdx(idx);
    setEditingCompName(gradingComponents[idx].name);
    setEditingCompWeight(String(gradingComponents[idx].weight));
  };

  const validateAndBuildEditedComponents = () => {
    if (editingCompIdx === null) {
      return { components: gradingComponents, committedEdit: false };
    }
    const name = editingCompName.trim();
    const weight = Number(editingCompWeight);
    if (!name) {
      return { error: 'Component name is required.' };
    }
    if (isNaN(weight) || weight < 0 || weight > 100) {
      return { error: 'Weight must be 0–100.' };
    }
    if (
      gradingComponents.some(
        (c, i) => i !== editingCompIdx && c.name.toLowerCase() === name.toLowerCase()
      )
    ) {
      return { error: 'A component with that name already exists.' };
    }
    const updated = gradingComponents.map((c, i) =>
      i === editingCompIdx ? { ...c, name, weight } : c
    );
    return { components: updated, committedEdit: true };
  };

  const handleSaveEdit = (idx) => {
    if (editingCompIdx !== idx) return;
    const result = validateAndBuildEditedComponents();
    if (result.error) {
      toast.error(result.error);
      return;
    }
    setGradingComponents(result.components);
    setEditingCompIdx(null);
    setGradingDirty(true);
  };

  const handleMoveUp = (idx) => {
    if (idx === 0) return;
    setGradingComponents((prev) => {
      const arr = [...prev];
      [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
      return arr;
    });
    setGradingDirty(true);
  };

  const handleMoveDown = (idx) => {
    setGradingComponents((prev) => {
      if (idx === prev.length - 1) return prev;
      const arr = [...prev];
      [arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]];
      return arr;
    });
    setGradingDirty(true);
  };

  const saveStructure = async ({ showSuccessToast = true } = {}) => {
    const resolved = validateAndBuildEditedComponents();
    if (resolved.error) {
      toast.error(resolved.error);
      return false;
    }
    const componentsToSave = resolved.components;
    const total = componentsToSave.reduce((s, c) => s + Number(c.weight || 0), 0);
    if (Math.abs(total - 100) >= 0.001) {
      toast.error(`Weights must sum to 100%. Current total: ${total.toFixed(1)}%.`);
      return false;
    }
    const numericPassMark = Number(passMark === '' ? 50 : passMark);
    if (isNaN(numericPassMark) || numericPassMark < 0 || numericPassMark > 100) {
      toast.error('Pass mark must be between 0 and 100.');
      return false;
    }
    if (resolved.committedEdit) {
      setGradingComponents(componentsToSave);
      setEditingCompIdx(null);
    }

    setSavingWeights(true);
    try {
      const payload = {
        components: componentsToSave.map((c) => ({ name: c.name.trim(), weight: Number(c.weight) })),
        passMark: numericPassMark,
        ...(targetBranchId ? { branchId: targetBranchId } : {}),
      };
      const res = await axios.post('/classroom/grading-structure', payload);
      if (res.data?.components && Array.isArray(res.data.components)) {
        setGradingComponents(res.data.components);
        setPassMark(res.data.passMark ?? numericPassMark);
      }
      setIsCustom(Boolean(targetBranchId));
      setIsInherited(false);
      setEditingCompIdx(null);
      setGradingDirty(false);

      if (syncGlobalPassMark && !targetBranchId) {
        await axios.put('/settings', { grading: { passMark: numericPassMark } });
        queryClient.invalidateQueries({ queryKey: ['settings', 'public'] });
        if (onPassMarkLoaded) onPassMarkLoaded(numericPassMark);
      }

      queryClient.invalidateQueries({ queryKey: ['gradingStructure'] });
      if (showSuccessToast) {
        const branchLabel = targetBranchId
          ? branches.find((b) => b.id === targetBranchId)?.name || 'selected branch'
          : 'school-wide default';
        toast.success(`Grading structure saved for ${branchLabel}.`);
      }
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save grading structure.');
      return false;
    } finally {
      setSavingWeights(false);
    }
  };

  const handleSaveWeights = async (e) => {
    if (e) e.preventDefault();
    await saveStructure({ showSuccessToast: true });
  };

  const handleResetToDefault = async () => {
    if (!targetBranchId) return;
    const branchLabel = branches.find((b) => b.id === targetBranchId)?.name || 'this branch';
    const { isConfirmed } = await showDangerConfirmDialog({
      title: 'Reset to School Default?',
      text: `This will remove the custom grading structure for ${branchLabel} and revert it to the school-wide default.`,
      confirmButtonText: 'Yes, Reset to Default',
    });
    if (!isConfirmed) return;

    setResetting(true);
    try {
      const res = await axios.delete('/classroom/grading-structure', {
        params: { branchId: targetBranchId },
      });
      if (res.data?.components && Array.isArray(res.data.components)) {
        setGradingComponents(res.data.components);
        setPassMark(res.data.passMark ?? 50);
      }
      setIsCustom(false);
      setIsInherited(true);
      setEditingCompIdx(null);
      setGradingDirty(false);
      queryClient.invalidateQueries({ queryKey: ['gradingStructure'] });
      toast.success('Branch grading structure reset to school-wide default.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to reset grading structure.');
    } finally {
      setResetting(false);
    }
  };

  useImperativeHandle(ref, () => ({
    save: saveStructure,
    getPassMark: () => Number(passMark === '' ? 50 : passMark),
    isDirty: () => gradingDirty || editingCompIdx !== null,
    isGlobalScope: () => !targetBranchId,
  }));

  const selectedBranchName = branches.find((b) => b.id === targetBranchId)?.name;

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 mb-5">
        <div className="flex items-center gap-3">
          <span className="text-xl">📊</span>
          <div>
            <h3 className="text-lg font-bold text-slate-900">Grading Structure</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Define the assessment components and their weights. Total must equal 100%.
            </p>
          </div>
        </div>
        {/* Live total badge */}
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold border ${
            weightValid
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-rose-50 text-rose-700 border-rose-200'
          }`}
        >
          <span className={`w-2 h-2 rounded-full ${weightValid ? 'bg-emerald-500' : 'bg-rose-500'}`} />
          Total: {totalWeight.toFixed(totalWeight % 1 === 0 ? 0 : 1)}%
          {weightValid ? ' ✓' : ' — must equal 100%'}
        </span>
      </div>

      {/* Branch scope selector (or locked branch banner for BranchAdmin) */}
      {(lockedBranchId || branches.length > 0) && (
        <div className="mb-6 rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex-1 min-w-0">
            <label
              htmlFor="grading-branch-select"
              className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5"
            >
              {lockedBranchId ? 'Assigned Branch' : 'Applies To (Branch Scope)'}
            </label>
            {lockedBranchId ? (
              <p className="text-sm font-bold text-slate-900">
                {selectedBranchName || 'Your Assigned Branch'}
              </p>
            ) : (
              <select
                id="grading-branch-select"
                value={targetBranchId}
                onChange={(e) => handleBranchChange(e.target.value)}
                disabled={loading || savingWeights || resetting}
                className="w-full md:max-w-sm rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-slate-400"
              >
                <option value="">School-wide Default (All Branches)</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!targetBranchId && (
              <span className="inline-flex items-center rounded-full bg-slate-200/80 px-3 py-1 text-xs font-bold text-slate-700">
                School-wide Default
              </span>
            )}
            {targetBranchId && isInherited && (
              <span className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-bold text-amber-800">
                Inheriting School Default — saving creates a custom structure for {selectedBranchName || 'this branch'}
              </span>
            )}
            {targetBranchId && isCustom && (
              <>
                <span className="inline-flex items-center rounded-full bg-indigo-50 border border-indigo-200 px-3 py-1 text-xs font-bold text-indigo-700">
                  Custom Branch Structure
                </span>
                <button
                  type="button"
                  onClick={handleResetToDefault}
                  disabled={resetting || savingWeights}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 transition disabled:opacity-50"
                >
                  {resetting ? 'Resetting…' : 'Reset to Default'}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {loading ? (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-slate-200 bg-slate-50/70 p-8 flex flex-col items-center justify-center gap-3 text-center"
        >
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-slate-300 border-t-slate-800" />
          <p className="text-sm font-semibold text-slate-600">Loading grading structure…</p>
        </div>
      ) : loadError ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-rose-800">Unable to load grading structure</p>
            <p className="text-xs text-rose-600 mt-0.5">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={() => fetchWeights(targetBranchId)}
            className="rounded-xl bg-rose-700 px-4 py-2 text-xs font-bold text-white hover:bg-rose-800 transition shrink-0"
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          {/* Pass Mark */}
      <div className="mb-6 grid md:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
            Pass Mark (%)
          </label>
          <input
            type="number"
            min="0"
            max="100"
            value={passMark}
            onChange={(e) => {
              setPassMark(e.target.value === '' ? '' : Number(e.target.value));
              setGradingDirty(true);
            }}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none focus:border-slate-400 focus:bg-white text-sm"
          />
          <p className="text-xs text-slate-400">Minimum % to pass a subject — used on report cards.</p>
        </div>
      </div>

      {/* Components table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 mb-4">
        <table className="min-w-full border-collapse text-left text-sm">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-500">
              <th className="px-4 py-3">Order</th>
              <th className="px-4 py-3 w-full">Component Name</th>
              <th className="px-4 py-3 text-right whitespace-nowrap">Weight (%)</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {gradingComponents.map((comp, idx) => (
              <tr key={idx} className="hover:bg-slate-50/60 transition-colors group">
                {editingCompIdx === idx ? (
                  <>
                    <td className="px-4 py-3 text-slate-400 text-xs font-medium">{idx + 1}</td>
                    <td className="px-4 py-3">
                      <input
                        autoFocus
                        value={editingCompName}
                        onChange={(e) => setEditingCompName(e.target.value)}
                        className="w-full rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-indigo-500"
                        placeholder="Component name"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveEdit(idx);
                          if (e.key === 'Escape') setEditingCompIdx(null);
                        }}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={editingCompWeight}
                        onChange={(e) => setEditingCompWeight(e.target.value)}
                        className="w-20 ml-auto block rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-sm text-right text-slate-900 outline-none focus:border-indigo-500"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveEdit(idx);
                          if (e.key === 'Escape') setEditingCompIdx(null);
                        }}
                      />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(idx)}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 transition mr-1.5"
                      >
                        Apply
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingCompIdx(null)}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 transition"
                      >
                        Cancel
                      </button>
                    </td>
                  </>
                ) : (
                  <>
                    <td className="px-4 py-3">
                      <div className="flex gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleMoveUp(idx)}
                          disabled={idx === 0}
                          title="Move up"
                          className="rounded p-1 text-slate-300 hover:text-slate-600 hover:bg-slate-100 disabled:opacity-0 disabled:pointer-events-none transition"
                        >
                          ▲
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveDown(idx)}
                          disabled={idx === gradingComponents.length - 1}
                          title="Move down"
                          className="rounded p-1 text-slate-300 hover:text-slate-600 hover:bg-slate-100 disabled:opacity-0 disabled:pointer-events-none transition"
                        >
                          ▼
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-800">{comp.name}</td>
                    <td className="px-4 py-3 text-right">
                      <span className="inline-block rounded-full bg-slate-100 px-3 py-0.5 text-xs font-bold text-slate-700 border border-slate-200">
                        {comp.weight}%
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleStartEdit(idx)}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 transition mr-1.5"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteComponent(idx)}
                        className="rounded-lg border border-rose-100 px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50 transition"
                      >
                        Delete
                      </button>
                    </td>
                  </>
                )}
              </tr>
            ))}
            {gradingComponents.length === 0 && (
              <tr>
                <td colSpan="4" className="px-4 py-8 text-center text-slate-400 text-sm">
                  No components defined. Add one below.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Add new component row */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end mb-6">
        <div className="flex-1 space-y-1.5">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
            New Component Name
          </label>
          <input
            type="text"
            value={newCompName}
            onChange={(e) => setNewCompName(e.target.value)}
            placeholder="e.g. Practical, Project, Oral Exam…"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none focus:border-slate-400 focus:bg-white"
            onKeyDown={(e) => e.key === 'Enter' && handleAddComponent()}
          />
        </div>
        <div className="sm:w-28 space-y-1.5">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
            Weight (%)
          </label>
          <input
            type="number"
            min="0"
            max="100"
            value={newCompWeight}
            onChange={(e) => setNewCompWeight(e.target.value)}
            placeholder="0"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none focus:border-slate-400 focus:bg-white"
            onKeyDown={(e) => e.key === 'Enter' && handleAddComponent()}
          />
        </div>
        <button
          type="button"
          onClick={handleAddComponent}
          className="rounded-xl bg-slate-900 px-5 py-3 text-xs font-bold text-white hover:bg-slate-800 transition whitespace-nowrap flex-nowrap shrink-0 h-[46px] flex items-center justify-center"
        >
          + Add Component
        </button>
      </div>

      {/* Save bar */}
      <div
        className={`flex flex-col sm:flex-row gap-4 items-stretch sm:items-center justify-between rounded-xl px-5 py-4 border ${
          weightValid ? 'bg-emerald-50 border-emerald-200' : 'bg-rose-50 border-rose-100'
        }`}
      >
        <div>
          <p className={`text-sm font-bold ${weightValid ? 'text-emerald-800' : 'text-rose-800'}`}>
            {weightValid
              ? gradingDirty || editingCompIdx !== null
                ? 'Unsaved changes — click Save Grading Structure to save'
                : '✓ Ready to save — weights sum to exactly 100%'
              : `Total is ${totalWeight.toFixed(1)}% — adjust weights until they equal 100%`}
          </p>
          {!weightValid && (
            <p className="text-xs text-rose-600 mt-0.5">
              {totalWeight < 100
                ? `You need to add ${(100 - totalWeight).toFixed(1)}% more.`
                : `You need to remove ${(totalWeight - 100).toFixed(1)}%.`}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={handleSaveWeights}
          disabled={savingWeights || (!weightValid && editingCompIdx === null)}
          className="rounded-xl bg-slate-900 text-white px-6 py-2.5 text-xs font-bold hover:bg-slate-800 transition disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap flex-nowrap shrink-0 text-center"
        >
          {savingWeights ? 'Saving…' : 'Save Grading Structure'}
        </button>
      </div>
        </>
      )}
    </div>
  );
});

export default GradingStructureCard;
