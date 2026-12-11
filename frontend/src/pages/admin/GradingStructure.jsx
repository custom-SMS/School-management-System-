import AdminLayout from '../../components/AdminLayout';
import GradingStructureCard from '../../components/GradingStructureCard';
import { useAuth } from '../../hooks/useAuth';

export default function GradingStructure() {
  const { isBranchAdmin, activeBranchId } = useAuth();
  const lockedBranchId = isBranchAdmin ? activeBranchId : null;

  return (
    <AdminLayout pageTitle="Grading Structure">
      <div className="max-w-4xl mx-auto space-y-4">
        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Academic Governance
          </p>
          <p className="text-sm text-slate-600 mt-1">
            {isBranchAdmin
              ? 'Customize assessment components, weights, and pass mark for your assigned branch.'
              : 'Configure the school-wide default grading structure or customize assessment weights and pass mark per branch.'}
          </p>
        </div>

        {isBranchAdmin && !activeBranchId ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm font-semibold text-rose-700">
            No branch is assigned to your account. Please contact your Super Admin.
          </div>
        ) : (
          <GradingStructureCard
            lockedBranchId={lockedBranchId}
            syncGlobalPassMark={false}
          />
        )}
      </div>
    </AdminLayout>
  );
}
