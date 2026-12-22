import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  KeyRound,
  Plus,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserX,
  XCircle,
} from 'lucide-react';
import { apiCreateUser, apiDeleteUser, apiSendPasswordReset, apiUpdateUser } from '../api/client';
import {
  ALL_PERMISSIONS,
  AppPermission,
  Contact,
  DEFAULT_ROLE_PERMISSIONS,
  ErpUser,
  ROLE_LABELS,
  Tenant,
  UserRole,
} from '../types';

interface UsersManagementViewProps {
  tenant: Tenant;
  currentUser: ErpUser;
  users: ErpUser[];
  contacts: Contact[];
  onRefresh: () => Promise<void>;
}

export const UsersManagementView: React.FC<UsersManagementViewProps> = ({
  tenant,
  currentUser,
  users,
  contacts,
  onRefresh,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Add / Edit User Modal state
  const [showModal, setShowModal] = useState(false);
  const [editingUser, setEditingUser] = useState<ErpUser | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    prefix: 'Mr.',
    firstName: '',
    lastName: '',
    email: '',
    username: '',
    password: '',
    confirmPassword: '',
    role: 'reservations' as UserRole,
    customRoleName: '',
    permissions: [...DEFAULT_ROLE_PERMISSIONS.reservations] as AppPermission[],
    allUnits: true,
    unitCodes: tenant.businessUnits.map((b) => b.code),
    defaultUnitCode: tenant.businessUnits[0]?.code || 'ATS',
    isActive: true,
    contactId: '',
  });

  // Send Password Reset Email Modal state
  const [resetTarget, setResetTarget] = useState<ErpUser | null>(null);
  const [resetting, setResetting] = useState(false);

  const clientContacts = useMemo(() => contacts.filter((c) => c.type === 'client'), [contacts]);

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (statusFilter === 'active' && !u.isActive) return false;
      if (statusFilter === 'inactive' && u.isActive) return false;
      if (!searchTerm.trim()) return true;
      const q = searchTerm.trim().toLowerCase();
      return (
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q)
      );
    });
  }, [users, roleFilter, statusFilter, searchTerm]);

  const openCreateModal = () => {
    setEditingUser(null);
    setFeedback(null);
    setForm({
      prefix: 'Mr.',
      firstName: '',
      lastName: '',
      email: '',
      username: '',
      password: '',
      confirmPassword: '',
      role: 'reservations',
      customRoleName: '',
      permissions: [...DEFAULT_ROLE_PERMISSIONS.reservations],
      allUnits: true,
      unitCodes: tenant.businessUnits.map((b) => b.code),
      defaultUnitCode: tenant.businessUnits[0]?.code || 'ATS',
      isActive: true,
      contactId: clientContacts[0]?.id || '',
    });
    setShowModal(true);
  };

  const openEditModal = (u: ErpUser) => {
    setEditingUser(u);
    setFeedback(null);
    const safeUnits = Array.isArray(u.allowedUnitCodes) ? u.allowedUnitCodes : ['ALL'];
    const allUnits = safeUnits.length === 0 || safeUnits.includes('ALL');
    setForm({
      prefix: u.prefix || 'Mr.',
      firstName: u.firstName,
      lastName: u.lastName,
      email: u.email || '',
      username: u.username,
      password: '',
      confirmPassword: '',
      role: u.role,
      customRoleName: u.customRoleName || '',
      permissions: u.permissions?.length ? [...u.permissions] : [...DEFAULT_ROLE_PERMISSIONS[u.role]],
      allUnits,
      unitCodes: allUnits ? tenant.businessUnits.map((b) => b.code) : [...safeUnits],
      defaultUnitCode: u.defaultUnitCode || tenant.businessUnits[0]?.code || 'ATS',
      isActive: u.isActive,
      contactId: u.contactId || clientContacts[0]?.id || '',
    });
    setShowModal(true);
  };

  const handleRoleChange = (nextRole: UserRole) => {
    setForm((prev) => ({
      ...prev,
      role: nextRole,
      permissions: [...DEFAULT_ROLE_PERMISSIONS[nextRole]],
    }));
  };

  const togglePermission = (perm: AppPermission) => {
    setForm((prev) => {
      const has = prev.permissions.includes(perm);
      return {
        ...prev,
        permissions: has ? prev.permissions.filter((p) => p !== perm) : [...prev.permissions, perm],
      };
    });
  };

  const toggleUnitCode = (code: string) => {
    setForm((prev) => {
      const exists = prev.unitCodes.includes(code);
      const next = exists ? prev.unitCodes.filter((c) => c !== code) : [...prev.unitCodes, code];
      return {
        ...prev,
        allUnits: false,
        unitCodes: next.length > 0 ? next : [code],
      };
    });
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!form.email.trim() || !form.email.trim().includes('@')) {
      setFeedback({
        type: 'err',
        text: 'A valid email address is required so the user can sign in with Google or Email/Password.',
      });
      return;
    }

    if (!form.username.trim() || !/^[a-zA-Z0-9._-]{3,40}$/.test(form.username.trim())) {
      setFeedback({
        type: 'err',
        text: 'Username handle must be 3–40 characters (letters, numbers, dot, underscore, or hyphen).',
      });
      return;
    }

    const allowedUnitCodes = form.allUnits
      ? ['ALL']
      : form.unitCodes.length > 0
      ? form.unitCodes
      : [tenant.businessUnits[0]?.code || 'ATS'];

    setSaving(true);
    try {
      if (!editingUser) {
        await apiCreateUser({
          prefix: form.prefix,
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          email: form.email.trim().toLowerCase(),
          username: form.username.trim(),
          role: form.role,
          customRoleName: form.role === 'custom' ? form.customRoleName.trim() : undefined,
          permissions: form.permissions,
          allowedUnitCodes,
          defaultUnitCode: form.defaultUnitCode,
          isActive: form.isActive,
          contactId: form.role === 'client' ? form.contactId : undefined,
        });
        setFeedback({
          type: 'ok',
          text: `Invited "${form.email.trim().toLowerCase()}" (@${form.username.trim()}). When they sign in with this email, they will join ${tenant.name} automatically.`,
        });
      } else {
        await apiUpdateUser(editingUser.id, {
          prefix: form.prefix,
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          email: form.email.trim().toLowerCase(),
          username: form.username.trim(),
          role: form.role,
          customRoleName: form.role === 'custom' ? form.customRoleName.trim() : undefined,
          permissions: form.permissions,
          allowedUnitCodes,
          defaultUnitCode: form.defaultUnitCode,
          isActive: form.isActive,
          contactId: form.role === 'client' ? form.contactId : '',
        });
        setFeedback({ type: 'ok', text: `Updated user "${form.username.trim()}".` });
      }
      setShowModal(false);
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save user.' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (u: ErpUser) => {
    setFeedback(null);
    try {
      await apiUpdateUser(u.id, { isActive: !u.isActive });
      setFeedback({
        type: 'ok',
        text: `${u.username} is now ${!u.isActive ? 'Active' : 'Inactive'}.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to change status.' });
    }
  };

  const handleDeleteUser = async (u: ErpUser) => {
    setFeedback(null);
    try {
      await apiDeleteUser(u.id);
      setFeedback({ type: 'ok', text: `Removed user "${u.username}".` });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete user.' });
    }
  };

  const handleCommitResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget || !resetTarget.email) {
      setFeedback({ type: 'err', text: 'This user does not have an email address on file.' });
      return;
    }
    setResetting(true);
    setFeedback(null);
    try {
      await apiSendPasswordReset(resetTarget.email);
      setFeedback({
        type: 'ok',
        text: `Password reset email sent to ${resetTarget.email}. (Google Sign-In users manage their password through Google.)`,
      });
      setResetTarget(null);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to send reset email.' });
    } finally {
      setResetting(false);
    }
  };

  const activeUsersCount = useMemo(() => users.filter((u) => u.isActive).length, [users]);
  const userQuotaReached = tenant.maxUsers > 0 && activeUsersCount >= tenant.maxUsers;
  const userCapLabel = tenant.maxUsers === 0 ? 'Unlimited' : String(tenant.maxUsers);

  return (
    <div className="space-y-6">
      {userQuotaReached && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-xs font-medium text-amber-950">
          User seat limit ({activeUsersCount}/{tenant.maxUsers}) reached on your{' '}
          <span className="font-semibold">{tenant.packageName}</span> plan. Deactivate an unused login or
          upgrade your subscription in Settings &amp; Plans to add more users.
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {/* Header & Filters */}
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-950 font-display">User Management — Users</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Admin-provisioned staff &amp; client logins for {tenant.name} ({activeUsersCount} / {userCapLabel} active seats)
            </p>
          </div>
          <button
            type="button"
            disabled={userQuotaReached}
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add User
          </button>
        </div>

        <div className="px-5 py-3 bg-stone-50 border-b border-slate-200 flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search username, name, email..."
              className="pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white w-64"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white text-slate-800"
          >
            <option value="all">All Roles</option>
            <option value="admin">Admin</option>
            <option value="reservations">Reservations</option>
            <option value="accounts">Accounts</option>
            <option value="driver_guide">Driver / Guide</option>
            <option value="client">Client Portal</option>
            <option value="custom">Custom Role</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white text-slate-800"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        {feedback && (
          <div
            className={`px-5 py-2.5 border-b text-xs font-medium ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50/70 border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="text-left py-2.5 px-4">Username</th>
                <th className="text-left py-2.5 px-4">Full Name</th>
                <th className="text-left py-2.5 px-4">Role</th>
                <th className="text-left py-2.5 px-4">Allowed Branches</th>
                <th className="text-left py-2.5 px-4">Email</th>
                <th className="text-left py-2.5 px-4">Status</th>
                <th className="text-right py-2.5 px-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                    No users match this filter.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const isSelf = u.id === currentUser.id;
                  const roleTitle =
                    u.role === 'custom' && u.customRoleName
                      ? u.customRoleName
                      : ROLE_LABELS[u.role] || u.role;
                  const safeUnits = Array.isArray(u.allowedUnitCodes) ? u.allowedUnitCodes : ['ALL'];
                  const branchLabel =
                    safeUnits.length === 0 || safeUnits.includes('ALL')
                      ? 'All Units'
                      : safeUnits.join(', ');
                  const linkedClient = u.contactId
                    ? clientContacts.find((c) => c.id === u.contactId)?.name
                    : '';

                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono-nums font-semibold text-slate-900 whitespace-nowrap">
                        {u.username}
                        {isSelf && <span className="ml-1.5 text-[11px] font-sans text-emerald-800">(You)</span>}
                      </td>
                      <td className="py-2.5 px-4 text-slate-800">
                        <div>{u.displayName}</div>
                        {linkedClient && (
                          <div className="text-[11px] text-slate-500">Client Scope: {linkedClient}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-medium text-slate-700 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <Shield className="w-3.5 h-3.5 text-emerald-700" />
                          {roleTitle}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-mono-nums text-xs text-slate-600 whitespace-nowrap">
                        {branchLabel}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">{u.email || '—'}</td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        {u.lastLoginAt === 'INVITED' ? (
                          <span className="inline-flex items-center gap-1.5 font-medium text-amber-800">
                            <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                            Invited (Pending)
                          </span>
                        ) : u.isActive ? (
                          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-800">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 font-medium text-slate-500">
                            <XCircle className="w-3.5 h-3.5 text-slate-400" />
                            Inactive
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border border-slate-200 rounded text-slate-700 hover:bg-slate-50"
                            title="Edit User"
                          >
                            <Edit3 className="w-3 h-3" />
                            Edit
                          </button>
                          {u.lastLoginAt !== 'INVITED' && (
                            <button
                              type="button"
                              onClick={() => setResetTarget(u)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border border-slate-200 rounded text-slate-700 hover:bg-slate-50"
                              title="Send Password Reset Email"
                            >
                              <KeyRound className="w-3 h-3" />
                              Reset Link
                            </button>
                          )}
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => void handleToggleActive(u)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border border-slate-200 rounded text-slate-700 hover:bg-slate-50"
                              title={u.isActive ? 'Deactivate User' : 'Activate User'}
                            >
                              {u.isActive ? (
                                <>
                                  <UserX className="w-3 h-3 text-amber-700" />
                                  Deactivate
                                </>
                              ) : (
                                <>
                                  <UserCheck className="w-3 h-3 text-emerald-700" />
                                  Activate
                                </>
                              )}
                            </button>
                          )}
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteUser(u)}
                              className="p-1.5 text-slate-400 hover:text-rose-700 rounded hover:bg-rose-50"
                              title="Delete User"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit User Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-slate-900/45 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveUser}
            className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-5 shadow-lg my-8"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-slate-950 font-display">
                  {editingUser ? `Edit User: ${editingUser.username}` : 'Add Staff or Client User'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure login credentials, role permissions, and allowed branch units.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
              <div className="sm:col-span-1">
                <label className="block text-xs font-medium text-slate-700 mb-1">Prefix</label>
                <select
                  value={form.prefix}
                  onChange={(e) => setForm({ ...form, prefix: e.target.value })}
                  className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="Mr.">Mr.</option>
                  <option value="Ms.">Ms.</option>
                  <option value="Mrs.">Mrs.</option>
                  <option value="Dr.">Dr.</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">First Name *</label>
                <input
                  type="text"
                  required
                  value={form.firstName}
                  onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Last Name</label>
                <input
                  type="text"
                  value={form.lastName}
                  onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Display Username Handle *
                </label>
                <input
                  type="text"
                  required
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  placeholder="e.g. reservations1"
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Sign-In Email * <span className="text-slate-400 font-normal">(Google or Email)</span>
                </label>
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="staff@agency.com"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="sm:col-span-6 bg-emerald-50/60 border border-emerald-200 rounded-md px-3.5 py-2.5 text-xs text-emerald-950">
                No password is stored in the database. Tell this person to open the app and sign in with{' '}
                <span className="font-semibold">{form.email || 'their email address'}</span> using{' '}
                <span className="font-semibold">Continue with Google</span> (or Email/Password if enabled) — they will automatically see an{' '}
                <span className="font-semibold">Accept &amp; Join</span> button for <span className="font-semibold">{tenant.name}</span>.
              </div>
            </div>

            {/* Role & Status */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Role *</label>
                <select
                  value={form.role}
                  onChange={(e) => handleRoleChange(e.target.value as UserRole)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="admin">Admin</option>
                  <option value="reservations">Reservations</option>
                  <option value="accounts">Accounts</option>
                  <option value="driver_guide">Driver / Guide</option>
                  <option value="client">Client (Portal Only)</option>
                  <option value="custom">Custom Role</option>
                </select>
              </div>

              {form.role === 'custom' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Custom Role Name</label>
                  <input
                    type="text"
                    value={form.customRoleName}
                    onChange={(e) => setForm({ ...form, customRoleName: e.target.value })}
                    placeholder="e.g. Operations Manager"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
              )}

              {form.role === 'client' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Scoped Client Account</label>
                  <select
                    value={form.contactId}
                    onChange={(e) => setForm({ ...form, contactId: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="">Match by Email</option>
                    {clientContacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Account Status</label>
                <select
                  value={form.isActive ? 'active' : 'inactive'}
                  onChange={(e) => setForm({ ...form, isActive: e.target.value === 'active' })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>

            {/* Allowed Business Units / Branches */}
            <div className="bg-stone-50 border border-slate-200 rounded-lg p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">Allowed Business Units / Branches</span>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.allUnits}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        allUnits: e.target.checked,
                        unitCodes: tenant.businessUnits.map((b) => b.code),
                      })
                    }
                    className="rounded border-slate-300"
                  />
                  All Units
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {tenant.businessUnits.map((u) => {
                  const checked = form.allUnits || form.unitCodes.includes(u.code);
                  return (
                    <label key={u.code} className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={form.allUnits}
                        onChange={() => toggleUnitCode(u.code)}
                        className="rounded border-slate-300"
                      />
                      <span className="font-mono-nums font-semibold">{u.code}</span> ({u.name})
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Granular Module Permissions (Visible for Staff / Custom Roles) */}
            {form.role !== 'client' && form.role !== 'admin' && (
              <div className="bg-stone-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
                <div className="text-xs font-semibold text-slate-800">Module Permissions</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {ALL_PERMISSIONS.filter((p) => p.id !== 'users').map((perm) => (
                    <label
                      key={perm.id}
                      className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={form.permissions.includes(perm.id)}
                        onChange={() => togglePermission(perm.id)}
                        className="rounded border-slate-300"
                      />
                      {perm.label}
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
              >
                {saving ? 'Saving...' : editingUser ? 'Update User' : 'Create User'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 bg-slate-900/45 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCommitResetPassword}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-950 font-display">
                Send Password Reset Email — <span className="font-mono-nums">{resetTarget.username}</span>
              </h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Send a secure password reset link to <span className="font-semibold text-slate-900">{resetTarget.email}</span> via Firebase Authentication.
              Users who sign in with Google can update their password in their Google account.
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resetting}
                className="px-4 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
              >
                {resetting ? 'Sending...' : 'Send Reset Link'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
