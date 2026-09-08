// 

import { useState, useEffect, useMemo } from 'react';
import { showDangerConfirmDialog } from '../../utils/sweetAlert';
import { toast } from 'react-toastify';
import axios from '../../api/axios';
import AdminLayout from '../../components/AdminLayout';
import { GRADES } from '../../constants/school';

const ALLOWED_CLASS_NAMES = GRADES;

export default function Classes() {
  const [classes, setClasses] = useState([]);

  const [loading, setLoading] = useState(true);

  // Create-class modal
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingClassId, setDeletingClassId] = useState(null);
  const [editingClassId, setEditingClassId] = useState(null);
  const [error, setError] = useState(false);
  const [name, setName] = useState('');
  const [stream, setStream] = useState('');
  // const [subject, setSubject] = useState('');

  const availableClassOptions = useMemo(() => {
    const existingMap = classes.reduce((acc, klass) => {
      const name = (klass?.name || '').trim().toLowerCase();
      const stream = (klass?.stream || '').trim().toLowerCase();
      if (!acc[name]) acc[name] = new Set();
      acc[name].add(stream || 'none');
      return acc;
    }, {});

    return ALLOWED_CLASS_NAMES.filter(className => {
      const lowerName = className.toLowerCase();
      const streams = existingMap[lowerName];
      if (!streams) return true;
      
      if (lowerName.includes('11') || lowerName.includes('12')) {
        return !streams.has('natural') || !streams.has('social');
      }
      return false;
    });
  }, [classes]);

  const fetchClasses = async () => {
    setError(false);
    try {
      // noCache=true bypasses the Redis globalCacheMiddleware so we always
      // get fresh data instead of a stale empty-list cached response.
      const res = await axios.get('/classroom/classes?noCache=true');
      setClasses(res.data || []);
    } catch (err) {
      console.error(err);
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClasses();
  }, []);

  const resetForm = () => {
    setEditingClassId(null);
    setName('');
    setStream('');
  };

  const handleEditClick = (klass) => {
    setEditingClassId(klass.id);
    setName(klass.name || '');
    setStream(klass.stream || '');
    setShowModal(true);
  };

  const openCreateModal = () => {
    resetForm();
    if (availableClassOptions.length > 0) {
      setName(availableClassOptions[0]);
    }
    setShowModal(true);
  };

  const handleCreateClass = async (e) => {
    e.preventDefault();
    const normalizedName = name.trim();
    if (!normalizedName) {
      toast.error('Class name is required.');
      return;
    }

    // Only validate name against allowed list when creating (not editing — name is locked)
    if (!editingClassId && !ALLOWED_CLASS_NAMES.includes(normalizedName)) {
      toast.error('Please select a valid class from the dropdown.');
      return;
    }

    // For grade 11/12, stream is required
    const needsStream = normalizedName.includes('11') || normalizedName.includes('12');
    if (needsStream && !stream) {
      toast.error('Please select a stream (Natural or Social).');
      return;
    }

    if (!editingClassId) {
      const isDuplicate = classes.some(c => 
        (c?.name || '').trim().toLowerCase() === normalizedName.toLowerCase() && 
        (!needsStream || (c?.stream || '').trim().toLowerCase() === (stream || '').trim().toLowerCase())
      );
      
      if (isDuplicate) {
        toast.error(`Class "${normalizedName}"${needsStream ? ` (${stream})` : ''} already exists.`);
        return;
      }
    }

    setSaving(true);
    try {
      if (editingClassId) {
        // When editing, only stream can change (name is locked in dropdown)
        await axios.put(`/classroom/classes/${editingClassId}`, {
          stream: needsStream ? stream : null
        });
        toast.success(`Class "${normalizedName}" updated.`);
        resetForm();
        setShowModal(false);
        // Optimistically update the edited class in-place
        setClasses(prev => prev.map(c => c.id === editingClassId
          ? { ...c, stream: needsStream ? stream : null }
          : c
        ));
      } else {
        const res = await axios.post('/classroom/classes', {
          name: normalizedName,
          stream: needsStream ? stream : null
        });
        toast.success(`Class "${normalizedName}" created.`);
        resetForm();
        setShowModal(false);
        // Optimistically append the new class returned by the server
        setClasses(prev => [...prev, res.data]);
      }
      // Background refetch to sync full data (teacher name, sections, etc.)
      fetchClasses();
    } catch (err) {
      toast.error(err.response?.data?.message || (editingClassId ? 'Failed to update class.' : 'Failed to create class.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClass = async (klass) => {
    const classLabel = klass.stream ? `${klass.name} (${klass.stream})` : klass.name;
    const { isConfirmed } = await showDangerConfirmDialog({
      title: `Delete ${classLabel}?`,
      text: `This will permanently delete "${classLabel}". This cannot be undone.`,
      confirmButtonText: 'Delete',
    });
    if (!isConfirmed) return;

    setDeletingClassId(klass.id);
    try {
      await axios.delete(`/classroom/classes/${klass.id}`);
      // Immediately remove from UI — no waiting for re-fetch
      setClasses(prev => prev.filter(c => c.id !== klass.id));
      toast.success(`"${classLabel}" deleted successfully.`);
      // Background refetch to stay in sync (cache is now cleared server-side)
      fetchClasses();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete class.');
    } finally {
      setDeletingClassId(null);
    }
  };

  if (loading) return <AdminLayout pageTitle="Classes Management"><div className="p-8 text-center text-slate-400 font-medium">Loading...</div></AdminLayout>;

  return (
    <AdminLayout pageTitle="Classes Management">
      {/* Create Class Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-2xl">
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-xl font-bold text-gray-900">{editingClassId ? 'Edit Class' : 'Add New Class'}</h2>
              <button onClick={() => setShowModal(false)} className="text-gray-400 hover:text-gray-700 text-xl">✕</button>
            </div>
            <form onSubmit={handleCreateClass} className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-semibold text-gray-700">Class Name</label>
                <select
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={editingClassId || availableClassOptions.length === 0}
                  className="w-full rounded-lg border border-gray-300 p-3 text-sm focus:border-black focus:outline-none disabled:bg-gray-100 disabled:text-gray-500"
                >
                  <option value="">Select a class</option>
                  {(editingClassId ? [name] : availableClassOptions).map((className) => (
                    <option key={className} value={className}>
                      {className}
                    </option>
                  ))}
                </select>
                {!editingClassId && availableClassOptions.length === 0 && (
                  <p className="mt-2 text-xs font-medium text-amber-700">All classes from Nursery to Grade 12 have already been created.</p>
                )}
              </div>
              {(name.includes('11') || name.includes('12')) && (
                <div>
                  <label className="mb-1 block text-sm font-semibold text-gray-700">Stream <span className="text-red-500">*</span></label>
                  <select
                    required
                    value={stream}
                    onChange={(e) => setStream(e.target.value)}
                    className="w-full rounded-lg border border-gray-300 p-3 text-sm focus:border-black focus:outline-none"
                  >
                    <option value="">Select Stream</option>
                    <option value="Natural">🔬 Natural</option>
                    <option value="Social">📚 Social</option>
                  </select>
                </div>
              )}
              {/* <div>
                <label className="mb-1 block text-sm font-semibold text-gray-700">Subject</label>
                {subjects.length > 0 ? (
                  <select required value={subject} onChange={(e) => setSubject(e.target.value)} className="w-full rounded-lg border border-gray-300 p-3 text-sm focus:border-black focus:outline-none">
                    <option value="">Select a subject</option>
                    {subjects.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
                  </select>
                ) : (
                  <input type="text" required placeholder="e.g. General" value={subject} onChange={(e) => setSubject(e.target.value)} className="w-full rounded-lg border border-gray-300 p-3 text-sm focus:border-black focus:outline-none" />
                )}
              </div> */}
              <div className="flex justify-end gap-3 mt-2">
                <button type="button" onClick={() => setShowModal(false)} className="rounded-xl border border-gray-300 px-5 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition">Cancel</button>
                <button type="submit" disabled={saving} className="rounded-xl bg-[#203e4f] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#172d3a] transition shadow-xs disabled:opacity-50">
                  {saving ? (editingClassId ? 'Saving…' : 'Creating…') : (editingClassId ? 'Save Changes' : 'Create Class')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="bg-white border border-gray-200 rounded-xl shadow-sm">
        <div className="p-6 border-b border-gray-200 flex flex-wrap justify-between items-center gap-4 bg-white">
          <div>
            <h2 className="text-lg font-bold text-gray-900">Manage Classes</h2>
            <p className="text-sm font-medium text-gray-500">View and manage grade levels and their homeroom teachers.</p>
          </div>
          <button
            onClick={openCreateModal}
            disabled={availableClassOptions.length === 0}
            className="px-4 py-2 flex items-center gap-2 flex-nowrap whitespace-nowrap shrink-0 bg-[#203e4f] text-white text-sm font-bold rounded-xl hover:bg-[#172d3a] transition shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
          >
            + New Class
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className="bg-gray-100 border-b-2 border-gray-200">
              <tr>
                <th className="px-6 py-4 font-bold text-gray-500 uppercase tracking-wider text-xs">Class Name</th>
                <th className="px-6 py-4 font-bold text-gray-500 uppercase tracking-wider text-xs">Stream</th>
                <th className="px-6 py-4 font-bold text-gray-500 uppercase tracking-wider text-xs">Teacher</th>
                <th className="px-6 py-4 font-bold text-gray-500 uppercase tracking-wider text-xs">Sections</th>
                <th className="px-6 py-4 font-bold text-gray-500 uppercase tracking-wider text-xs text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-medium text-gray-700">
              {classes.map((c) => (
                <tr key={c.id} className="hover:bg-gray-50 transition">
                  <td className="px-6 py-4 font-bold text-gray-900">{c.name}</td>
                  <td className="px-6 py-4">
                    {c.stream ? (
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        c.stream === 'Natural' ? 'bg-green-50 text-green-700' : 'bg-blue-50 text-blue-700'
                      }`}>
                        {c.stream === 'Natural' ? '🔬' : '📚'} {c.stream}
                      </span>
                    ) : (
                      <span className="text-gray-400 text-xs">—</span>
                    )}
                  </td>
                  <td className="px-6 py-4 text-gray-500">{c.homeroomTeacher?.user?.name || c.teacher?.user?.name || 'Unassigned'}</td>
                  <td className="px-6 py-4">{c.sections?.length || 0}</td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex justify-end gap-2">
                      <button onClick={() => handleEditClick(c)} className="text-xs font-bold text-[#203e4f] hover:text-[#172d3a] bg-[#eaf2f6] px-3.5 py-1.5 rounded-lg transition">Edit</button>
                      <button
                        onClick={() => handleDeleteClass(c)}
                        disabled={deletingClassId === c.id}
                        className="text-xs font-bold text-red-700 hover:text-red-800 bg-red-50 px-3 py-1 rounded-md disabled:opacity-50"
                      >
                        {deletingClassId === c.id ? 'Deleting...' : 'Delete'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {error ? (
                <tr><td colSpan="5" className="p-4 text-center font-semibold text-rose-500">Failed to load classes.</td></tr>
              ) : classes.length === 0 && (
                <tr><td colSpan="5" className="p-4 text-center text-gray-500">No classes found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AdminLayout>
  );
}