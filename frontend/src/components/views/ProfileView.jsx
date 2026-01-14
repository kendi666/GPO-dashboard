import React, { useState, useEffect } from 'react';

const ProfileView = ({ api }) => {
  const [profile, setProfile] = useState(null);
  const [loginHistory, setLoginHistory] = useState([]);
  const [activeSessions, setActiveSessions] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Password change state
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [passwordLoading, setPasswordLoading] = useState(false);

  // Email change state
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailForm, setEmailForm] = useState({ newEmail: '', password: '' });
  const [emailLoading, setEmailLoading] = useState(false);

  // MFA state
  const [showMfaSetup, setShowMfaSetup] = useState(false);
  const [mfaSetupData, setMfaSetupData] = useState(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaLoading, setMfaLoading] = useState(false);
  const [backupCodes, setBackupCodes] = useState(null);
  const [showDisableMfa, setShowDisableMfa] = useState(false);
  const [disableMfaForm, setDisableMfaForm] = useState({ password: '', code: '' });

  useEffect(() => {
    loadProfile();
  }, []);

  const loadProfile = async () => {
    try {
      setLoading(true);
      const data = await api.fetch('/api/profile');
      setProfile(data.profile);
      setLoginHistory(data.loginHistory || []);
      setActiveSessions(data.activeSessions || 0);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    try {
      setPasswordLoading(true);
      await api.fetch('/api/profile/password', {
        method: 'PUT',
        body: JSON.stringify(passwordForm)
      });
      setSuccess('Password changed successfully. Please log in again.');
      setShowPasswordModal(false);
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      // Redirect to login after password change
      setTimeout(() => window.location.reload(), 2000);
    } catch (err) {
      setError(err.message);
    } finally {
      setPasswordLoading(false);
    }
  };

  const handleEmailChange = async (e) => {
    e.preventDefault();
    try {
      setEmailLoading(true);
      const data = await api.fetch('/api/profile/email', {
        method: 'PUT',
        body: JSON.stringify(emailForm)
      });
      setSuccess('Email updated successfully');
      setProfile({ ...profile, email: data.email });
      setShowEmailModal(false);
      setEmailForm({ newEmail: '', password: '' });
    } catch (err) {
      setError(err.message);
    } finally {
      setEmailLoading(false);
    }
  };

  const handleMfaSetup = async () => {
    try {
      setMfaLoading(true);
      const data = await api.fetch('/api/profile/mfa/setup', { method: 'POST' });
      setMfaSetupData(data);
      setShowMfaSetup(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setMfaLoading(false);
    }
  };

  const handleMfaVerify = async (e) => {
    e.preventDefault();
    try {
      setMfaLoading(true);
      const data = await api.fetch('/api/profile/mfa/verify', {
        method: 'POST',
        body: JSON.stringify({ code: mfaCode })
      });
      setBackupCodes(data.backupCodes);
      setProfile({ ...profile, mfaEnabled: true });
      setSuccess('MFA enabled successfully!');
      setMfaCode('');
    } catch (err) {
      setError(err.message);
    } finally {
      setMfaLoading(false);
    }
  };

  const handleMfaDisable = async (e) => {
    e.preventDefault();
    try {
      setMfaLoading(true);
      await api.fetch('/api/profile/mfa', {
        method: 'DELETE',
        body: JSON.stringify(disableMfaForm)
      });
      setProfile({ ...profile, mfaEnabled: false, backupCodesRemaining: 0 });
      setSuccess('MFA disabled successfully');
      setShowDisableMfa(false);
      setShowMfaSetup(false);
      setMfaSetupData(null);
      setBackupCodes(null);
      setDisableMfaForm({ password: '', code: '' });
    } catch (err) {
      setError(err.message);
    } finally {
      setMfaLoading(false);
    }
  };

  const handleLogoutAll = async () => {
    if (!confirm('This will log you out of all devices. Continue?')) return;
    try {
      await api.fetch('/api/profile/logout-all', { method: 'POST' });
      setSuccess('All sessions logged out. Redirecting...');
      setTimeout(() => window.location.reload(), 2000);
    } catch (err) {
      setError(err.message);
    }
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return 'Never';
    return new Date(dateStr).toLocaleString();
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'success': return 'text-emerald-400';
      case 'failed': return 'text-red-400';
      case 'mfa_required': return 'text-amber-400';
      case 'mfa_failed': return 'text-red-400';
      default: return 'text-gray-400';
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="animate-spin w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full" />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-6 py-8">
      {/* Alerts */}
      {error && (
        <div className="mb-6 p-4 bg-red-500/20 border border-red-500/50 rounded-lg text-red-400">
          {error}
          <button onClick={() => setError('')} className="float-right">&times;</button>
        </div>
      )}
      {success && (
        <div className="mb-6 p-4 bg-emerald-500/20 border border-emerald-500/50 rounded-lg text-emerald-400">
          {success}
          <button onClick={() => setSuccess('')} className="float-right">&times;</button>
        </div>
      )}

      {/* Profile Header */}
      <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-6 mb-6">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 bg-gradient-to-br from-blue-500 to-cyan-400 rounded-full flex items-center justify-center text-2xl font-bold">
              {profile?.fullName?.charAt(0) || profile?.username?.charAt(0) || '?'}
            </div>
            <div>
              <h1 className="text-2xl font-bold text-white">{profile?.fullName}</h1>
              <p className="text-gray-400">@{profile?.username}</p>
              <div className="flex items-center gap-2 mt-1">
                <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                  profile?.role === 'super_admin' ? 'bg-purple-500/20 text-purple-400' :
                  profile?.role === 'admin' ? 'bg-blue-500/20 text-blue-400' :
                  profile?.role === 'pic' ? 'bg-emerald-500/20 text-emerald-400' :
                  'bg-gray-500/20 text-gray-400'
                }`}>
                  {profile?.role?.replace('_', ' ').toUpperCase()}
                </span>
                {profile?.mfaEnabled && (
                  <span className="px-2 py-0.5 rounded text-xs font-medium bg-emerald-500/20 text-emerald-400">
                    MFA Enabled
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="text-right text-sm text-gray-400">
            <p>Last login: {formatDate(profile?.lastLogin)}</p>
            <p>Member since: {formatDate(profile?.createdAt)}</p>
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        {/* Account Settings */}
        <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-6">
          <h2 className="text-lg font-semibold text-white mb-4">Account Settings</h2>

          <div className="space-y-4">
            <div className="flex items-center justify-between py-3 border-b border-gray-700">
              <div>
                <p className="text-white">Email</p>
                <p className="text-sm text-gray-400">{profile?.email}</p>
              </div>
              <button
                onClick={() => setShowEmailModal(true)}
                className="px-3 py-1 text-sm bg-gray-700 hover:bg-gray-600 rounded-lg text-white"
              >
                Change
              </button>
            </div>

            <div className="flex items-center justify-between py-3 border-b border-gray-700">
              <div>
                <p className="text-white">Password</p>
                <p className="text-sm text-gray-400">Last updated: {formatDate(profile?.updatedAt)}</p>
              </div>
              <button
                onClick={() => setShowPasswordModal(true)}
                className="px-3 py-1 text-sm bg-gray-700 hover:bg-gray-600 rounded-lg text-white"
              >
                Change
              </button>
            </div>

            <div className="flex items-center justify-between py-3">
              <div>
                <p className="text-white">Active Sessions</p>
                <p className="text-sm text-gray-400">{activeSessions} device(s)</p>
              </div>
              <button
                onClick={handleLogoutAll}
                className="px-3 py-1 text-sm bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-lg"
              >
                Logout All
              </button>
            </div>
          </div>
        </div>

        {/* MFA Settings */}
        <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-6">
          <h2 className="text-lg font-semibold text-white mb-4">Two-Factor Authentication</h2>

          {!profile?.mfaEnabled ? (
            <div>
              <p className="text-gray-400 mb-4">
                Add an extra layer of security to your account by enabling two-factor authentication.
              </p>
              {!showMfaSetup ? (
                <button
                  onClick={handleMfaSetup}
                  disabled={mfaLoading}
                  className="w-full py-2 bg-blue-500 hover:bg-blue-600 rounded-lg text-white font-medium disabled:opacity-50"
                >
                  {mfaLoading ? 'Setting up...' : 'Enable MFA'}
                </button>
              ) : (
                <div className="space-y-4">
                  <div className="text-center">
                    <p className="text-sm text-gray-400 mb-2">Scan this QR code with your authenticator app:</p>
                    {mfaSetupData?.qrCode && (
                      <img src={mfaSetupData.qrCode} alt="MFA QR Code" className="mx-auto rounded-lg" />
                    )}
                    <p className="text-xs text-gray-500 mt-2">
                      Or enter manually: <code className="bg-gray-700 px-2 py-0.5 rounded">{mfaSetupData?.secret}</code>
                    </p>
                  </div>

                  {!backupCodes ? (
                    <form onSubmit={handleMfaVerify}>
                      <label className="block text-sm text-gray-400 mb-1">Enter verification code:</label>
                      <input
                        type="text"
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="000000"
                        className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white text-center text-2xl tracking-widest"
                        maxLength={6}
                      />
                      <button
                        type="submit"
                        disabled={mfaCode.length !== 6 || mfaLoading}
                        className="w-full mt-3 py-2 bg-emerald-500 hover:bg-emerald-600 rounded-lg text-white font-medium disabled:opacity-50"
                      >
                        {mfaLoading ? 'Verifying...' : 'Verify & Enable'}
                      </button>
                    </form>
                  ) : (
                    <div className="bg-amber-500/10 border border-amber-500/50 rounded-lg p-4">
                      <p className="text-amber-400 font-medium mb-2">Save your backup codes!</p>
                      <p className="text-xs text-gray-400 mb-3">
                        These codes can be used if you lose access to your authenticator app.
                        Each code can only be used once.
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        {backupCodes.map((code, i) => (
                          <code key={i} className="bg-gray-700 px-2 py-1 rounded text-center text-sm">
                            {code}
                          </code>
                        ))}
                      </div>
                      <button
                        onClick={() => { setShowMfaSetup(false); setBackupCodes(null); setMfaSetupData(null); }}
                        className="w-full mt-4 py-2 bg-gray-700 hover:bg-gray-600 rounded-lg text-white"
                      >
                        I've saved my codes
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 bg-emerald-500/20 rounded-full flex items-center justify-center">
                  <svg className="w-5 h-5 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                  </svg>
                </div>
                <div>
                  <p className="text-white font-medium">MFA is enabled</p>
                  <p className="text-sm text-gray-400">
                    Enabled: {formatDate(profile?.mfaVerifiedAt)}
                  </p>
                </div>
              </div>

              <p className="text-sm text-gray-400 mb-4">
                Backup codes remaining: <span className="text-white">{profile?.backupCodesRemaining || 0}</span>
              </p>

              {!showDisableMfa ? (
                <button
                  onClick={() => setShowDisableMfa(true)}
                  className="w-full py-2 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-lg"
                >
                  Disable MFA
                </button>
              ) : (
                <form onSubmit={handleMfaDisable} className="space-y-3">
                  <input
                    type="password"
                    value={disableMfaForm.password}
                    onChange={(e) => setDisableMfaForm({ ...disableMfaForm, password: e.target.value })}
                    placeholder="Your password"
                    className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white"
                    required
                  />
                  <input
                    type="text"
                    value={disableMfaForm.code}
                    onChange={(e) => setDisableMfaForm({ ...disableMfaForm, code: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                    placeholder="MFA code"
                    className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white"
                    maxLength={6}
                    required
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowDisableMfa(false)}
                      className="flex-1 py-2 bg-gray-700 hover:bg-gray-600 rounded-lg text-white"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={mfaLoading}
                      className="flex-1 py-2 bg-red-500 hover:bg-red-600 rounded-lg text-white disabled:opacity-50"
                    >
                      {mfaLoading ? 'Disabling...' : 'Disable'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Login History */}
      <div className="mt-6 bg-gray-800/50 rounded-xl border border-gray-700 p-6">
        <h2 className="text-lg font-semibold text-white mb-4">Recent Login Activity</h2>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="text-left text-gray-400 text-sm border-b border-gray-700">
                <th className="pb-3">Time</th>
                <th className="pb-3">Status</th>
                <th className="pb-3">IP Address</th>
                <th className="pb-3">Device</th>
              </tr>
            </thead>
            <tbody className="text-sm">
              {loginHistory.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-4 text-center text-gray-500">No login history</td>
                </tr>
              ) : (
                loginHistory.map((entry, i) => (
                  <tr key={i} className="border-b border-gray-700/50">
                    <td className="py-3 text-white">{formatDate(entry.login_at)}</td>
                    <td className={`py-3 ${getStatusColor(entry.status)}`}>
                      {entry.status.replace('_', ' ')}
                      {entry.failure_reason && <span className="text-gray-500 text-xs ml-1">({entry.failure_reason})</span>}
                    </td>
                    <td className="py-3 text-gray-400">{entry.ip_address || '-'}</td>
                    <td className="py-3 text-gray-400 max-w-xs truncate">{entry.user_agent?.slice(0, 50) || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Password Change Modal */}
      {showPasswordModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-gray-800 rounded-xl border border-gray-700 w-full max-w-md p-6">
            <h3 className="text-lg font-semibold text-white mb-4">Change Password</h3>
            <form onSubmit={handlePasswordChange} className="space-y-4">
              <div>
                <label className="block text-sm text-gray-400 mb-1">Current Password</label>
                <input
                  type="password"
                  value={passwordForm.currentPassword}
                  onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })}
                  className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white"
                  required
                />
              </div>
              <div>
                <label className="block text-sm text-gray-400 mb-1">New Password</label>
                <input
                  type="password"
                  value={passwordForm.newPassword}
                  onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
                  className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white"
                  minLength={8}
                  required
                />
              </div>
              <div>
                <label className="block text-sm text-gray-400 mb-1">Confirm New Password</label>
                <input
                  type="password"
                  value={passwordForm.confirmPassword}
                  onChange={(e) => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
                  className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white"
                  required
                />
              </div>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowPasswordModal(false)}
                  className="flex-1 py-2 bg-gray-700 hover:bg-gray-600 rounded-lg text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={passwordLoading}
                  className="flex-1 py-2 bg-blue-500 hover:bg-blue-600 rounded-lg text-white disabled:opacity-50"
                >
                  {passwordLoading ? 'Changing...' : 'Change Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Email Change Modal */}
      {showEmailModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-gray-800 rounded-xl border border-gray-700 w-full max-w-md p-6">
            <h3 className="text-lg font-semibold text-white mb-4">Change Email</h3>
            <form onSubmit={handleEmailChange} className="space-y-4">
              <div>
                <label className="block text-sm text-gray-400 mb-1">New Email</label>
                <input
                  type="email"
                  value={emailForm.newEmail}
                  onChange={(e) => setEmailForm({ ...emailForm, newEmail: e.target.value })}
                  className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white"
                  required
                />
              </div>
              <div>
                <label className="block text-sm text-gray-400 mb-1">Confirm with Password</label>
                <input
                  type="password"
                  value={emailForm.password}
                  onChange={(e) => setEmailForm({ ...emailForm, password: e.target.value })}
                  className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white"
                  required
                />
              </div>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowEmailModal(false)}
                  className="flex-1 py-2 bg-gray-700 hover:bg-gray-600 rounded-lg text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={emailLoading}
                  className="flex-1 py-2 bg-blue-500 hover:bg-blue-600 rounded-lg text-white disabled:opacity-50"
                >
                  {emailLoading ? 'Updating...' : 'Update Email'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProfileView;
