import React, { useState, useEffect, useContext, createContext, useCallback, useRef } from 'react';
import { LineChart, Line, XAxis, YAxis, ResponsiveContainer, AreaChart, Area, Tooltip } from 'recharts';
import ProfileView from './components/views/ProfileView';

// ============================================
// REFACTORING NOTE
// ============================================
// This file has been partially refactored. The following modules have been
// extracted and can be used in new code:
//   - contexts/AuthContext.jsx - Auth context with JWT refresh
//   - hooks/useApi.js - API helper with auto-refresh
//   - components/common/CircularProgress.jsx
//   - components/common/Modal.jsx
//   - components/common/ScoreCard.jsx
// See src/REFACTORING_GUIDE.md for the complete migration plan.
// ============================================

// ============================================
// AUTH CONTEXT WITH JWT REFRESH TOKEN
// ============================================
const AuthContext = createContext(null);

const useAuth = () => useContext(AuthContext);

// Token storage keys
const ACCESS_TOKEN_KEY = 'gpo_access_token';
const REFRESH_TOKEN_KEY = 'gpo_refresh_token';
const USER_KEY = 'gpo_user';

const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => {
    const stored = localStorage.getItem(USER_KEY);
    return stored ? JSON.parse(stored) : null;
  });
  const [loading, setLoading] = useState(true);
  const refreshTimeoutRef = useRef(null);

  // Get stored tokens
  const getAccessToken = () => localStorage.getItem(ACCESS_TOKEN_KEY);
  const getRefreshToken = () => localStorage.getItem(REFRESH_TOKEN_KEY);

  // Store tokens
  const storeTokens = (accessToken, refreshToken, userData) => {
    localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    if (userData) {
      localStorage.setItem(USER_KEY, JSON.stringify(userData));
      setUser(userData);
    }
  };

  // Clear tokens
  const clearTokens = () => {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setUser(null);
    if (refreshTimeoutRef.current) {
      clearTimeout(refreshTimeoutRef.current);
    }
  };

  // Refresh access token
  const refreshAccessToken = useCallback(async () => {
    const refreshToken = getRefreshToken();
    if (!refreshToken) {
      clearTokens();
      return null;
    }

    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken })
      });

      if (!res.ok) {
        clearTokens();
        return null;
      }

      const data = await res.json();
      storeTokens(data.accessToken, data.refreshToken, null);
      
      // Schedule next refresh (refresh 1 minute before expiry)
      scheduleRefresh(data.expiresIn);
      
      return data.accessToken;
    } catch (error) {
      console.error('Token refresh failed:', error);
      clearTokens();
      return null;
    }
  }, []);

  // Schedule token refresh
  const scheduleRefresh = useCallback((expiresIn) => {
    if (refreshTimeoutRef.current) {
      clearTimeout(refreshTimeoutRef.current);
    }
    
    // Refresh 1 minute before expiry (or at 80% of lifetime)
    const refreshTime = Math.max((expiresIn - 60) * 1000, expiresIn * 0.8 * 1000);
    
    refreshTimeoutRef.current = setTimeout(async () => {
      await refreshAccessToken();
    }, refreshTime);
  }, [refreshAccessToken]);

  // Initialize auth state
  useEffect(() => {
    const initAuth = async () => {
      const accessToken = getAccessToken();
      const refreshToken = getRefreshToken();
      
      if (!accessToken && !refreshToken) {
        setLoading(false);
        return;
      }

      // Try to validate current token or refresh
      try {
        const res = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${accessToken}` }
        });

        if (res.ok) {
          const userData = await res.json();
          setUser(userData);
          localStorage.setItem(USER_KEY, JSON.stringify(userData));
          scheduleRefresh(900); // Default 15 min
        } else if (res.status === 401) {
          // Try refresh
          const newToken = await refreshAccessToken();
          if (newToken) {
            const retryRes = await fetch('/api/auth/me', {
              headers: { Authorization: `Bearer ${newToken}` }
            });
            if (retryRes.ok) {
              const userData = await retryRes.json();
              setUser(userData);
              localStorage.setItem(USER_KEY, JSON.stringify(userData));
            }
          }
        }
      } catch (error) {
        console.error('Auth init error:', error);
        clearTokens();
      }
      
      setLoading(false);
    };

    initAuth();
    
    return () => {
      if (refreshTimeoutRef.current) {
        clearTimeout(refreshTimeoutRef.current);
      }
    };
  }, [refreshAccessToken, scheduleRefresh]);

  // Login
  const login = async (username, password, mfaCode = null) => {
    const body = { username, password };
    if (mfaCode) body.mfaCode = mfaCode;

    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    const data = await res.json();

    // Check if MFA is required
    if (data.mfaRequired) {
      return { mfaRequired: true };
    }

    if (!res.ok) {
      throw new Error(data.error || 'Login failed');
    }

    storeTokens(data.accessToken, data.refreshToken, data.user);
    scheduleRefresh(data.expiresIn);

    return data.user;
  };

  // Logout
  const logout = async () => {
    const refreshToken = getRefreshToken();
    const accessToken = getAccessToken();
    
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ refreshToken })
      });
    } catch (error) {
      console.error('Logout error:', error);
    }
    
    clearTokens();
  };

  // Logout from all devices
  const logoutAll = async () => {
    const accessToken = getAccessToken();
    
    try {
      await fetch('/api/auth/logout-all', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` }
      });
    } catch (error) {
      console.error('Logout all error:', error);
    }
    
    clearTokens();
  };

  return (
    <AuthContext.Provider value={{ 
      user, 
      login, 
      logout, 
      logoutAll,
      loading, 
      getAccessToken,
      refreshAccessToken 
    }}>
      {children}
    </AuthContext.Provider>
  );
};

// ============================================
// API HELPER WITH AUTO REFRESH
// ============================================
const createApiHelper = (getAccessToken, refreshAccessToken, logout) => ({
  fetch: async (url, options = {}) => {
    let token = getAccessToken();
    
    const makeRequest = async (accessToken) => {
      const res = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          ...options.headers
        }
      });
      return res;
    };

    let res = await makeRequest(token);
    
    // If unauthorized, try to refresh and retry
    if (res.status === 401) {
      const newToken = await refreshAccessToken();
      if (newToken) {
        res = await makeRequest(newToken);
      } else {
        logout();
        throw new Error('Session expired');
      }
    }
    
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Request failed' }));
      throw new Error(error.error || 'Request failed');
    }
    
    return res.json();
  }
});

// ============================================
// COMPONENTS
// ============================================

// Circular Progress
const CircularProgress = ({ value, max = 100, size = 140, strokeWidth = 12, color, showTarget, target }) => {
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const progress = Math.min(value / max, 1);
  const offset = circumference - (progress * circumference);
  
  const getStatusColor = (val, tgt) => {
    const ratio = val / tgt;
    if (ratio >= 0.95) return "#10B981";
    if (ratio >= 0.80) return "#F59E0B";
    return "#EF4444";
  };

  const displayColor = showTarget ? getStatusColor(value, target) : color;

  return (
    <div className="relative flex flex-col items-center">
      <svg width={size} height={size} className="transform -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth={strokeWidth} />
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={displayColor} strokeWidth={strokeWidth} strokeDasharray={circumference} strokeDashoffset={offset} strokeLinecap="round" style={{ transition: 'stroke-dashoffset 1s ease-out' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-bold text-white">{value?.toFixed(1)}%</span>
        {showTarget && <span className="text-xs text-gray-400">/ {target}%</span>}
      </div>
    </div>
  );
};

// Score Card
const ScoreCard = ({ title, icon, score, target, color, onClick, isSelected }) => {
  const ratio = score / target;
  const status = ratio >= 0.95 ? "on-track" : ratio >= 0.80 ? "at-risk" : "critical";
  const statusColors = {
    "on-track": "border-emerald-500/50 bg-emerald-500/10",
    "at-risk": "border-amber-500/50 bg-amber-500/10",
    "critical": "border-red-500/50 bg-red-500/10"
  };

  return (
    <div 
      onClick={onClick}
      className={`relative overflow-hidden rounded-xl border p-6 cursor-pointer transition-all duration-300 hover:scale-[1.02] hover:shadow-xl ${isSelected ? 'ring-2 ring-white/30' : ''} ${statusColors[status]}`}
    >
      <div className="flex items-start justify-between mb-4">
        <div>
          <span className="text-3xl mb-2 block">{icon}</span>
          <h3 className="text-lg font-semibold text-white">{title}</h3>
        </div>
        <div className={`px-2 py-1 rounded text-xs font-medium ${status === 'on-track' ? 'bg-emerald-500/20 text-emerald-400' : status === 'at-risk' ? 'bg-amber-500/20 text-amber-400' : 'bg-red-500/20 text-red-400'}`}>
          {status.replace('-', ' ').toUpperCase()}
        </div>
      </div>
      <div className="flex items-end gap-4">
        <div>
          <div className="text-4xl font-bold text-white">{score?.toFixed(1)}%</div>
          <div className="text-sm text-gray-400">Target: {target}%</div>
        </div>
        <div className="flex-1">
          <div className="h-2 bg-gray-700 rounded-full overflow-hidden">
            <div className="h-full rounded-full transition-all duration-1000" style={{ width: `${Math.min((score / target) * 100, 100)}%`, backgroundColor: color }} />
          </div>
        </div>
      </div>
    </div>
  );
};

// Modal Component
const Modal = ({ isOpen, onClose, title, children }) => {
  if (!isOpen) return null;
  
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="bg-gray-900 rounded-2xl border border-gray-700 w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="px-6 py-4 border-b border-gray-700 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">{title}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-white">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
};

// Alerts Modal
const AlertsModal = ({ api, onClose, onUpdateCount }) => {
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadAlerts();
  }, []);

  const loadAlerts = async () => {
    try {
      const data = await api.fetch('/api/alerts');
      setAlerts(data);
    } catch (error) {
      console.error('Failed to load alerts:', error);
    }
    setLoading(false);
  };

  const markAsRead = async (alertId) => {
    try {
      await api.fetch(`/api/alerts/${alertId}/read`, { method: 'PUT' });
      setAlerts(prev => prev.map(a => a.id === alertId ? { ...a, is_read: true } : a));
      onUpdateCount();
    } catch (error) {
      console.error('Failed to mark as read:', error);
    }
  };

  const markAllAsRead = async () => {
    try {
      await api.fetch('/api/alerts/mark-all-read', { method: 'PUT' });
      setAlerts(prev => prev.map(a => ({ ...a, is_read: true })));
      onUpdateCount();
    } catch (error) {
      console.error('Failed to mark all as read:', error);
    }
  };

  const getAlertIcon = (type) => {
    switch (type) {
      case 'deadline': return '⏰';
      case 'submission': return '✅';
      case 'assignment': return '📋';
      case 'overdue': return '⚠️';
      case 'status_change': return '🔄';
      default: return '📢';
    }
  };

  const getAlertColor = (type) => {
    switch (type) {
      case 'deadline': return 'border-amber-500/50 bg-amber-500/10';
      case 'submission': return 'border-emerald-500/50 bg-emerald-500/10';
      case 'assignment': return 'border-blue-500/50 bg-blue-500/10';
      case 'overdue': return 'border-red-500/50 bg-red-500/10';
      case 'status_change': return 'border-cyan-500/50 bg-cyan-500/10';
      default: return 'border-gray-500/50 bg-gray-500/10';
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-start justify-end p-4" onClick={onClose}>
      <div className="bg-gray-800 rounded-xl border border-gray-700 shadow-2xl w-full max-w-md max-h-[80vh] flex flex-col mt-16" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="p-4 border-b border-gray-700 flex items-center justify-between">
          <h3 className="text-lg font-semibold text-white">Notifications</h3>
          <div className="flex items-center gap-2">
            {alerts.some(a => !a.is_read) && (
              <button
                onClick={markAllAsRead}
                className="text-xs text-blue-400 hover:text-blue-300"
              >
                Mark all read
              </button>
            )}
            <button onClick={onClose} className="text-gray-400 hover:text-white">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Alerts List */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <div className="animate-spin w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full" />
            </div>
          ) : alerts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-gray-400">
              <svg className="w-16 h-16 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
              <p className="text-sm">No notifications</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-700">
              {alerts.map(alert => (
                <div
                  key={alert.id}
                  className={`p-4 transition-colors ${!alert.is_read ? 'bg-blue-500/5' : ''} hover:bg-gray-700/50 cursor-pointer`}
                  onClick={() => !alert.is_read && markAsRead(alert.id)}
                >
                  <div className="flex items-start gap-3">
                    <span className="text-2xl">{getAlertIcon(alert.type)}</span>
                    <div className="flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-sm font-medium text-white">{alert.title}</h4>
                        {!alert.is_read && (
                          <span className="w-2 h-2 bg-blue-500 rounded-full mt-1.5" />
                        )}
                      </div>
                      <p className="text-sm text-gray-400 mt-1">{alert.message}</p>
                      <div className="flex items-center gap-2 mt-2">
                        <span className="text-xs text-gray-500">
                          {new Date(alert.created_at).toLocaleDateString()} {new Date(alert.created_at).toLocaleTimeString()}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// Header
const Header = ({ user, onLogout, currentView, setCurrentView, api }) => {
  const roleColors = { super_admin: 'bg-purple-500', admin: 'bg-blue-500', pic: 'bg-emerald-500', viewer: 'bg-gray-500' };
  const [showAlerts, setShowAlerts] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const navItems = [
    { key: 'dashboard', label: 'Dashboard', roles: ['super_admin', 'admin', 'pic', 'viewer'] },
    { key: 'my-tasks', label: 'My Tasks', roles: ['pic'] },
    { key: 'users', label: 'Users', roles: ['super_admin'] },
    { key: 'admin', label: 'Admin', roles: ['admin', 'super_admin'] },
    { key: 'audit-trail', label: 'Audit Trail', roles: ['admin', 'super_admin'] },
    { key: 'profile', label: 'Profile', roles: ['super_admin', 'admin', 'pic', 'viewer'] },
  ];

  // Poll for unread alerts every 30 seconds
  useEffect(() => {
    loadUnreadCount();
    const interval = setInterval(loadUnreadCount, 30000);
    return () => clearInterval(interval);
  }, []);

  const loadUnreadCount = async () => {
    try {
      const data = await api.fetch('/api/alerts/unread-count');
      setUnreadCount(data.count || 0);
    } catch (error) {
      console.error('Failed to load unread count:', error);
    }
  };

  return (
    <>
      <header className="border-b border-gray-800 bg-gray-900/80 backdrop-blur-xl sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-cyan-400 flex items-center justify-center">
                <span className="text-xl">🛡️</span>
              </div>
              <div>
                <h1 className="text-xl font-bold text-white">GPO Security Posture</h1>
                <p className="text-xs text-gray-500">Governance • Protection • Operation</p>
              </div>
            </div>

            <nav className="flex items-center gap-2">
              {navItems
                .filter(item => item.roles.includes(user.role))
                .map(item => (
                  <button
                    key={item.key}
                    onClick={() => setCurrentView(item.key)}
                    className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${currentView === item.key ? 'bg-blue-500 text-white' : 'text-gray-400 hover:text-white hover:bg-gray-800'}`}
                  >
                    {item.label}
                  </button>
                ))}
            </nav>

            <div className="flex items-center gap-4">
              {/* Notification Bell */}
              <button
                onClick={() => setShowAlerts(!showAlerts)}
                className="relative p-2 text-gray-400 hover:text-white hover:bg-gray-800 rounded-lg transition-colors"
                title="Notifications"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                </svg>
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white text-xs font-bold rounded-full flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              <div className="text-right">
                <div className="text-sm text-white">{user.full_name || user.fullName}</div>
                <div className="flex items-center gap-2 justify-end">
                  <span className={`w-2 h-2 rounded-full ${roleColors[user?.role] || 'bg-gray-500'}`} />
                  <span className="text-xs text-gray-400 capitalize">{user?.role?.replace('_', ' ')}</span>
                </div>
              </div>
              <button onClick={onLogout} className="p-2 text-gray-400 hover:text-white hover:bg-gray-800 rounded-lg transition-colors" title="Logout">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Alerts Modal */}
      {showAlerts && (
        <AlertsModal
          api={api}
          onClose={() => setShowAlerts(false)}
          onUpdateCount={loadUnreadCount}
        />
      )}
    </>
  );
};

// ============================================
// USER MANAGEMENT VIEW (Super Admin)
// ============================================
const UsersView = ({ api }) => {
  const [users, setUsers] = useState([]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [selectedUser, setSelectedUser] = useState(null);
  const [formData, setFormData] = useState({
    username: '', email: '', password: '', fullName: '', role: 'pic', assignments: []
  });
  const [editFormData, setEditFormData] = useState({
    username: '', email: '', fullName: '', role: ''
  });
  const [error, setError] = useState('');

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const [usersData, itemsData] = await Promise.all([
        api.fetch('/api/users'),
        api.fetch('/api/items/assignable')
      ]);
      setUsers(usersData);
      setItems(itemsData);
      return usersData;
    } catch (error) {
      console.error('Failed to load data:', error);
      return [];
    } finally {
      setLoading(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setError('');
    
    try {
      await api.fetch('/api/users', {
        method: 'POST',
        body: JSON.stringify(formData)
      });
      setShowCreateModal(false);
      setFormData({ username: '', email: '', password: '', fullName: '', role: 'pic', assignments: [] });
      loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAssignment = async (userId, itemId, action) => {
    try {
      if (action === 'add') {
        await api.fetch(`/api/users/${userId}/assignments`, {
          method: 'POST',
          body: JSON.stringify({ itemId })
        });
      } else {
        await api.fetch(`/api/users/${userId}/assignments/${itemId}`, {
          method: 'DELETE'
        });
      }
      const updatedUsers = await loadData();
      // Update selectedUser with the refreshed data
      if (selectedUser) {
        const updatedUser = updatedUsers.find(u => u.id === selectedUser.id);
        if (updatedUser) {
          setSelectedUser(updatedUser);
        }
      }
    } catch (err) {
      console.error('Assignment error:', err);
    }
  };

  const handleToggleActive = async (userId, isActive) => {
    try {
      await api.fetch(`/api/users/${userId}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: !isActive })
      });
      loadData();
    } catch (err) {
      console.error('Toggle error:', err);
    }
  };

  const handleResetPassword = async (userId) => {
    const newPassword = prompt('Enter new password (min 8 characters):');
    if (!newPassword || newPassword.length < 8) {
      alert('Password must be at least 8 characters');
      return;
    }

    try {
      await api.fetch(`/api/users/${userId}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword })
      });
      alert('Password reset successfully');
    } catch (err) {
      alert('Failed to reset password: ' + err.message);
    }
  };

  const openEditModal = (user) => {
    setSelectedUser(user);
    setEditFormData({
      username: user.username,
      email: user.email,
      fullName: user.full_name,
      role: user.role
    });
    setError('');
    setShowEditModal(true);
  };

  const handleEditUser = async (e) => {
    e.preventDefault();
    setError('');

    try {
      await api.fetch(`/api/users/${selectedUser.id}`, {
        method: 'PUT',
        body: JSON.stringify(editFormData)
      });
      setShowEditModal(false);
      setSelectedUser(null);
      loadData();
      alert('User updated successfully');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteUser = async (userId, username) => {
    if (!confirm(`Are you sure you want to delete user "${username}"? This action cannot be undone.`)) {
      return;
    }

    try {
      await api.fetch(`/api/users/${userId}`, {
        method: 'DELETE'
      });
      loadData();
      alert('User deleted successfully');
    } catch (err) {
      alert('Failed to delete user: ' + err.message);
    }
  };

  if (loading) {
    return <div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full" /></div>;
  }

  return (
    <div className="max-w-7xl mx-auto px-6 py-8">
      <div className="mb-8 flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white mb-2">User Management</h2>
          <p className="text-gray-400">Create and manage users, assign PICs to areas</p>
        </div>
        <button
          onClick={() => setShowCreateModal(true)}
          className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 flex items-center gap-2"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
          Add User
        </button>
      </div>

      {/* Users Table */}
      <div className="bg-gray-800/50 rounded-xl border border-gray-700 overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="text-left text-xs text-gray-400 uppercase border-b border-gray-700">
              <th className="px-6 py-4">User</th>
              <th className="px-6 py-4">Role</th>
              <th className="px-6 py-4">Assignments</th>
              <th className="px-6 py-4">Status</th>
              <th className="px-6 py-4">Last Login</th>
              <th className="px-6 py-4">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-700">
            {users.map(u => (
              <tr key={u.id} className="text-sm hover:bg-gray-700/30">
                <td className="px-6 py-4">
                  <div className="text-white font-medium">{u.full_name}</div>
                  <div className="text-gray-500 text-xs">{u.username} • {u.email}</div>
                </td>
                <td className="px-6 py-4">
                  <span className={`px-2 py-1 rounded text-xs font-medium ${
                    u.role === 'super_admin' ? 'bg-purple-500/20 text-purple-400' :
                    u.role === 'admin' ? 'bg-blue-500/20 text-blue-400' :
                    u.role === 'pic' ? 'bg-emerald-500/20 text-emerald-400' :
                    'bg-gray-500/20 text-gray-400'
                  }`}>
                    {u?.role?.replace('_', ' ')}
                  </span>
                </td>
                <td className="px-6 py-4">
                  {u.role === 'pic' && (
                    <div className="flex flex-wrap gap-1">
                      {u.assignments?.filter(a => a.item_name).slice(0, 3).map((a, i) => (
                        <span key={i} className="px-2 py-0.5 bg-gray-700 rounded text-xs text-gray-300">
                          {a.item_name}
                        </span>
                      ))}
                      {u.assignments?.length > 3 && (
                        <span className="px-2 py-0.5 text-xs text-gray-500">+{u.assignments.length - 3} more</span>
                      )}
                      <button
                        onClick={() => { setSelectedUser(u); setShowAssignModal(true); }}
                        className="px-2 py-0.5 bg-blue-500/20 text-blue-400 rounded text-xs hover:bg-blue-500/30"
                      >
                        Manage
                      </button>
                    </div>
                  )}
                  {u.role !== 'pic' && <span className="text-gray-500">-</span>}
                </td>
                <td className="px-6 py-4">
                  <span className={`px-2 py-1 rounded text-xs ${u.is_active ? 'bg-emerald-500/20 text-emerald-400' : 'bg-red-500/20 text-red-400'}`}>
                    {u.is_active ? 'Active' : 'Inactive'}
                  </span>
                </td>
                <td className="px-6 py-4 text-gray-400 text-xs">
                  {u.last_login ? new Date(u.last_login).toLocaleString() : 'Never'}
                </td>
                <td className="px-6 py-4">
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => openEditModal(u)}
                      className="px-2 py-1 bg-blue-500/20 text-blue-400 rounded text-xs hover:bg-blue-500/30"
                      title="Edit user details"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => handleToggleActive(u.id, u.is_active)}
                      className={`px-2 py-1 rounded text-xs ${u.is_active ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30' : 'bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30'}`}
                    >
                      {u.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                    <button
                      onClick={() => handleResetPassword(u.id)}
                      className="px-2 py-1 bg-amber-500/20 text-amber-400 rounded text-xs hover:bg-amber-500/30"
                    >
                      Reset PWD
                    </button>
                    <button
                      onClick={() => handleDeleteUser(u.id, u.username)}
                      className="px-2 py-1 bg-red-600/20 text-red-300 rounded text-xs hover:bg-red-600/30"
                      title="Delete user permanently"
                    >
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Create User Modal */}
      <Modal isOpen={showCreateModal} onClose={() => setShowCreateModal(false)} title="Create New User">
        <form onSubmit={handleCreateUser} className="space-y-4">
          {error && <div className="p-3 bg-red-500/20 border border-red-500/50 rounded-lg text-red-400 text-sm">{error}</div>}
          
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm text-gray-400 mb-1">Username</label>
              <input
                type="text"
                value={formData.username}
                onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-none focus:border-blue-500"
                required
              />
            </div>
            <div>
              <label className="block text-sm text-gray-400 mb-1">Full Name</label>
              <input
                type="text"
                value={formData.fullName}
                onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-none focus:border-blue-500"
                required
              />
            </div>
          </div>
          
          <div>
            <label className="block text-sm text-gray-400 mb-1">Email</label>
            <input
              type="email"
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-none focus:border-blue-500"
              required
            />
          </div>
          
          <div>
            <label className="block text-sm text-gray-400 mb-1">Password (min 8 characters)</label>
            <input
              type="password"
              value={formData.password}
              onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-none focus:border-blue-500"
              minLength={8}
              required
            />
          </div>
          
          <div>
            <label className="block text-sm text-gray-400 mb-1">Role</label>
            <select
              value={formData.role}
              onChange={(e) => setFormData({ ...formData, role: e.target.value })}
              className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-none focus:border-blue-500"
            >
              <option value="viewer">Viewer (Read-only)</option>
              <option value="pic">PIC (Person In Charge)</option>
              <option value="admin">Admin</option>
              <option value="super_admin">Super Admin</option>
            </select>
          </div>

          {formData.role === 'pic' && (
            <div>
              <label className="block text-sm text-gray-400 mb-2">Assign Areas</label>
              <div className="max-h-48 overflow-y-auto bg-gray-800 rounded-lg border border-gray-700 p-2 space-y-1">
                {items.map(item => (
                  <label key={item.id} className="flex items-center gap-2 p-2 hover:bg-gray-700 rounded cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.assignments.includes(item.id)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setFormData({ ...formData, assignments: [...formData.assignments, item.id] });
                        } else {
                          setFormData({ ...formData, assignments: formData.assignments.filter(id => id !== item.id) });
                        }
                      }}
                      className="rounded border-gray-600"
                    />
                    <span className="text-white text-sm">{item.name}</span>
                    <span className="text-gray-500 text-xs">({item.category_name})</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-3 pt-4">
            <button type="button" onClick={() => setShowCreateModal(false)} className="flex-1 py-2 bg-gray-700 text-white rounded-lg hover:bg-gray-600">
              Cancel
            </button>
            <button type="submit" className="flex-1 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600">
              Create User
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit User Modal */}
      <Modal isOpen={showEditModal} onClose={() => setShowEditModal(false)} title={`Edit User: ${selectedUser?.full_name}`}>
        <form onSubmit={handleEditUser} className="space-y-4">
          {error && <div className="p-3 bg-red-500/20 border border-red-500/50 rounded-lg text-red-400 text-sm">{error}</div>}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm text-gray-400 mb-1">Username</label>
              <input
                type="text"
                value={editFormData.username}
                onChange={(e) => setEditFormData({ ...editFormData, username: e.target.value })}
                className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-none focus:border-blue-500"
                required
              />
            </div>
            <div>
              <label className="block text-sm text-gray-400 mb-1">Full Name</label>
              <input
                type="text"
                value={editFormData.fullName}
                onChange={(e) => setEditFormData({ ...editFormData, fullName: e.target.value })}
                className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-none focus:border-blue-500"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-sm text-gray-400 mb-1">Email</label>
            <input
              type="email"
              value={editFormData.email}
              onChange={(e) => setEditFormData({ ...editFormData, email: e.target.value })}
              className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-none focus:border-blue-500"
              required
            />
          </div>

          <div>
            <label className="block text-sm text-gray-400 mb-1">Role</label>
            <select
              value={editFormData.role}
              onChange={(e) => setEditFormData({ ...editFormData, role: e.target.value })}
              className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-none focus:border-blue-500"
            >
              <option value="viewer">Viewer (Read-only)</option>
              <option value="pic">PIC (Person In Charge)</option>
              <option value="admin">Admin</option>
              <option value="super_admin">Super Admin</option>
            </select>
          </div>

          <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
            <p className="text-amber-400 text-sm">
              Note: To change assignments for PIC users, use the "Manage" button in the Assignments column.
            </p>
          </div>

          <div className="flex gap-3 pt-4">
            <button type="button" onClick={() => setShowEditModal(false)} className="flex-1 py-2 bg-gray-700 text-white rounded-lg hover:bg-gray-600">
              Cancel
            </button>
            <button type="submit" className="flex-1 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600">
              Update User
            </button>
          </div>
        </form>
      </Modal>

      {/* Assignment Modal */}
      <Modal isOpen={showAssignModal} onClose={() => setShowAssignModal(false)} title={`Manage Assignments: ${selectedUser?.full_name}`}>
        <div className="space-y-3">
          {items.map(item => {
            const isAssigned = selectedUser?.assignments?.some(a => a.item_id === item.id);
            return (
              <div key={item.id} className={`flex items-center justify-between p-3 rounded-lg border ${isAssigned ? 'border-emerald-500/50 bg-emerald-500/10' : 'border-gray-700 bg-gray-800/50'}`}>
                <div>
                  <div className="text-white text-sm font-medium">{item.name}</div>
                  <div className="text-gray-500 text-xs">{item.category_name}</div>
                </div>
                <button
                  onClick={() => handleAssignment(selectedUser.id, item.id, isAssigned ? 'remove' : 'add')}
                  className={`px-3 py-1 rounded text-xs font-medium ${isAssigned ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30' : 'bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30'}`}
                >
                  {isAssigned ? 'Remove' : 'Assign'}
                </button>
              </div>
            );
          })}
        </div>
      </Modal>
    </div>
  );
};

// ============================================
// LOGIN PAGE
// ============================================
const LoginPage = () => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const result = await login(username, password, mfaRequired ? mfaCode : null);
      if (result?.mfaRequired) {
        setMfaRequired(true);
        setLoading(false);
        return;
      }
    } catch (err) {
      setError(err.message);
      if (err.message.includes('MFA')) {
        // Keep MFA screen visible on MFA errors
      } else {
        setMfaRequired(false);
        setMfaCode('');
      }
    }
    setLoading(false);
  };

  const handleBackToLogin = () => {
    setMfaRequired(false);
    setMfaCode('');
    setPassword('');
    setError('');
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-blue-950 to-slate-900 flex items-center justify-center p-4">
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-blue-500/10 rounded-full blur-3xl" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-cyan-500/10 rounded-full blur-3xl" />
      </div>

      <div className="relative z-10 w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-gradient-to-br from-blue-500 to-cyan-400 mb-4 shadow-lg shadow-blue-500/30">
            <span className="text-4xl">🛡️</span>
          </div>
          <h1 className="text-3xl font-bold text-white mb-2">GPO Dashboard</h1>
          <p className="text-gray-400">Governance • Protection • Operation</p>
        </div>

        <div className="bg-gray-900/50 backdrop-blur-xl rounded-2xl border border-gray-800 p-8 shadow-2xl">
          {!mfaRequired ? (
            <>
              <h2 className="text-xl font-semibold text-white mb-6">Sign In</h2>

              {error && <div className="mb-4 p-3 bg-red-500/20 border border-red-500/50 rounded-lg text-red-400 text-sm">{error}</div>}

              <form onSubmit={handleSubmit} className="space-y-5">
                <div>
                  <label className="block text-sm text-gray-400 mb-2">Username</label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full px-4 py-3 bg-gray-800/50 border border-gray-700 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                    placeholder="Enter your username"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm text-gray-400 mb-2">Password</label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-4 py-3 bg-gray-800/50 border border-gray-700 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                    placeholder="Enter your password"
                    required
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 bg-gradient-to-r from-blue-500 to-cyan-500 text-white font-semibold rounded-xl hover:from-blue-600 hover:to-cyan-600 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 focus:ring-offset-gray-900 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loading ? (
                    <span className="flex items-center justify-center gap-2">
                      <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                      </svg>
                      Signing in...
                    </span>
                  ) : 'Sign In'}
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="text-center mb-6">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-blue-500/20 mb-3">
                  <svg className="w-6 h-6 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                  </svg>
                </div>
                <h2 className="text-xl font-semibold text-white">Two-Factor Authentication</h2>
                <p className="text-sm text-gray-400 mt-1">Enter the code from your authenticator app</p>
              </div>

              {error && <div className="mb-4 p-3 bg-red-500/20 border border-red-500/50 rounded-lg text-red-400 text-sm">{error}</div>}

              <form onSubmit={handleSubmit} className="space-y-5">
                <div>
                  <input
                    type="text"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="w-full px-4 py-4 bg-gray-800/50 border border-gray-700 rounded-xl text-white text-center text-2xl tracking-widest placeholder-gray-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                    placeholder="000000"
                    maxLength={6}
                    autoFocus
                    required
                  />
                  <p className="text-xs text-gray-500 mt-2 text-center">Or enter a backup code</p>
                </div>

                <button
                  type="submit"
                  disabled={loading || mfaCode.length < 6}
                  className="w-full py-3 bg-gradient-to-r from-blue-500 to-cyan-500 text-white font-semibold rounded-xl hover:from-blue-600 hover:to-cyan-600 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 focus:ring-offset-gray-900 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loading ? 'Verifying...' : 'Verify'}
                </button>

                <button
                  type="button"
                  onClick={handleBackToLogin}
                  className="w-full py-2 text-gray-400 hover:text-white text-sm transition-colors"
                >
                  Back to login
                </button>
              </form>
            </>
          )}

          <div className="mt-6 pt-6 border-t border-gray-800">
            <p className="text-xs text-gray-500 text-center">
              GPO Security Posture Dashboard v2.0
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================
// FORCE PASSWORD CHANGE PAGE
// ============================================
const ForcePasswordChange = ({ onPasswordChanged }) => {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { getAccessToken, logout } = useAuth();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }

    setLoading(true);
    try {
      const token = getAccessToken();
      const res = await fetch('/api/auth/force-change-password', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ newPassword, confirmPassword })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to change password');
      }

      // Redirect to login after successful password change
      onPasswordChanged();
    } catch (err) {
      setError(err.message);
    }
    setLoading(false);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-blue-950 to-slate-900 flex items-center justify-center p-4">
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-orange-500/10 rounded-full blur-3xl" />
      </div>

      <div className="relative z-10 w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-400 mb-4 shadow-lg shadow-amber-500/30">
            <svg className="w-10 h-10 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
            </svg>
          </div>
          <h1 className="text-3xl font-bold text-white mb-2">Password Change Required</h1>
          <p className="text-gray-400">Please set a new password to continue</p>
        </div>

        <div className="bg-gray-900/50 backdrop-blur-xl rounded-2xl border border-gray-800 p-8 shadow-2xl">
          <div className="mb-6 p-4 bg-amber-500/20 border border-amber-500/50 rounded-lg">
            <div className="flex items-start gap-3">
              <svg className="w-5 h-5 text-amber-400 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <p className="text-amber-200 text-sm">
                For security reasons, you must change your password before accessing the dashboard.
              </p>
            </div>
          </div>

          {error && (
            <div className="mb-4 p-3 bg-red-500/20 border border-red-500/50 rounded-lg text-red-400 text-sm">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-sm text-gray-400 mb-2">New Password</label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-4 py-3 bg-gray-800/50 border border-gray-700 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-colors"
                placeholder="Enter new password (min 8 characters)"
                minLength={8}
                required
                autoFocus
              />
            </div>

            <div>
              <label className="block text-sm text-gray-400 mb-2">Confirm Password</label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-4 py-3 bg-gray-800/50 border border-gray-700 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-colors"
                placeholder="Confirm new password"
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-gradient-to-r from-amber-500 to-orange-500 text-white font-semibold rounded-xl hover:from-amber-600 hover:to-orange-600 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2 focus:ring-offset-gray-900 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  Changing Password...
                </span>
              ) : 'Change Password & Continue'}
            </button>
          </form>

          <div className="mt-4">
            <button
              onClick={logout}
              className="w-full py-2 text-gray-400 hover:text-white text-sm transition-colors"
            >
              Log out instead
            </button>
          </div>

          <div className="mt-6 pt-6 border-t border-gray-800">
            <p className="text-xs text-gray-500 text-center">
              GPO Security Posture Dashboard v2.0
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================
// PIC TASKS VIEW (Asset-by-Asset Entry)
// ============================================
const PICTasksView = ({ api, user }) => {
  const [assignments, setAssignments] = useState([]);
  const [selectedItem, setSelectedItem] = useState(null);
  const [selectedObject, setSelectedObject] = useState(null);
  const [assets, setAssets] = useState([]);
  const [weeklyPeriods, setWeeklyPeriods] = useState([]);
  const [selectedWeek, setSelectedWeek] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [evidenceModal, setEvidenceModal] = useState({ show: false, asset: null, mode: 'upload' });
  const [evidenceList, setEvidenceList] = useState([]);
  const [selectedAssets, setSelectedAssets] = useState(new Set());
  const [bulkActionOpen, setBulkActionOpen] = useState(false);
  const [dismantleModal, setDismantleModal] = useState({ show: false, asset: null });
  const [dismantleReason, setDismantleReason] = useState('');

  useEffect(() => {
    loadAssignments();
    loadWeeklyPeriods();
  }, []);

  const loadAssignments = async () => {
    try {
      const data = await api.fetch('/api/pic/my-assignments');
      setAssignments(data);
      if (data.length > 0) {
        setSelectedItem(data[0]);
        if (data[0].objects?.length > 0) {
          setSelectedObject(data[0].objects[0]);
        }
      }
    } catch (error) {
      console.error('Failed to load assignments:', error);
    }
    setLoading(false);
  };

  const loadWeeklyPeriods = async () => {
    try {
      const data = await api.fetch('/api/weekly-periods');
      setWeeklyPeriods(data);
      const currentWeek = data.find(w => !w.is_locked) || data[0];
      setSelectedWeek(currentWeek);
    } catch (error) {
      console.error('Failed to load weekly periods:', error);
    }
  };

  const loadAssets = async () => {
    if (!selectedObject || !selectedWeek) return;
    try {
      const data = await api.fetch(`/api/objects/${selectedObject.id}/assets?weekId=${selectedWeek.id}`);
      setAssets(data.assets || []);
    } catch (error) {
      console.error('Failed to load assets:', error);
    }
  };

  useEffect(() => {
    if (selectedObject && selectedWeek) {
      loadAssets();
    }
  }, [selectedObject, selectedWeek]);

  const handleStatusChange = async (assetId, newStatus) => {
    setSaving(true);
    try {
      await api.fetch(`/api/assets/${assetId}/security-status`, {
        method: 'PUT',
        body: JSON.stringify({
          objectId: selectedObject.id,
          weeklyPeriodId: selectedWeek.id,
          status: newStatus,
          coveragePercentage: newStatus === 'done' ? 100 : 0
        })
      });
      await loadAssets();
    } catch (error) {
      console.error('Failed to update status:', error);
      alert('Failed to update: ' + error.message);
    }
    setSaving(false);
  };

  const calculateScore = () => {
    const validAssets = assets.filter(a => a.status !== 'na');
    const doneAssets = assets.filter(a => a.status === 'done');
    if (validAssets.length === 0) return 0;
    return (doneAssets.length / validAssets.length) * 100;
  };

  const getStatusCounts = () => {
    return {
      done: assets.filter(a => a.status === 'done').length,
      inProgress: assets.filter(a => a.status === 'in_progress').length,
      notStarted: assets.filter(a => a.status === 'not_started' || !a.status).length,
      na: assets.filter(a => a.status === 'na').length,
      total: assets.length
    };
  };

  const openEvidenceModal = async (asset, mode = 'upload') => {
    setEvidenceModal({ show: true, asset, mode });
    if (mode === 'view') {
      await loadEvidence(asset.id);
    }
  };

  const closeEvidenceModal = () => {
    setEvidenceModal({ show: false, asset: null, mode: 'upload' });
    setEvidenceList([]);
  };

  const loadEvidence = async (assetId) => {
    if (!selectedObject || !selectedWeek) return;
    try {
      const data = await api.fetch(`/api/evidence/${assetId}/${selectedObject.id}/${selectedWeek.id}`);
      setEvidenceList(data);
    } catch (error) {
      console.error('Failed to load evidence:', error);
    }
  };

  const handleEvidenceUpload = async (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    formData.append('assetId', evidenceModal.asset.id);
    formData.append('objectId', selectedObject.id);
    formData.append('weeklyPeriodId', selectedWeek.id);

    setSaving(true);
    try {
      const response = await fetch('/api/evidence/upload', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('gpo_access_token')}`
        },
        body: formData
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Upload failed');
      }

      await response.json();
      alert('Evidence uploaded successfully!');
      closeEvidenceModal();
    } catch (error) {
      alert('Upload failed: ' + error.message);
    }
    setSaving(false);
  };

  const handleEvidenceDelete = async (evidenceId) => {
    if (!confirm('Are you sure you want to delete this evidence?')) return;

    try {
      await api.fetch(`/api/evidence/${evidenceId}`, { method: 'DELETE' });
      await loadEvidence(evidenceModal.asset.id);
      alert('Evidence deleted successfully');
    } catch (error) {
      alert('Failed to delete evidence: ' + error.message);
    }
  };

  const downloadEvidence = (evidenceId) => {
    window.open(`/api/evidence/download/${evidenceId}?token=${localStorage.getItem('gpo_access_token')}`, '_blank');
  };

  // Bulk selection functions
  const handleSelectAll = (checked) => {
    if (checked) {
      setSelectedAssets(new Set(assets.map(a => a.id)));
    } else {
      setSelectedAssets(new Set());
    }
  };

  const handleSelectAsset = (assetId, checked) => {
    const newSelected = new Set(selectedAssets);
    if (checked) {
      newSelected.add(assetId);
    } else {
      newSelected.delete(assetId);
    }
    setSelectedAssets(newSelected);
  };

  const handleBulkStatusChange = async (newStatus) => {
    if (selectedAssets.size === 0) {
      alert('No assets selected');
      return;
    }

    const confirmMsg = `Update ${selectedAssets.size} asset(s) to "${newStatus.replace('_', ' ')}"?`;
    if (!confirm(confirmMsg)) return;

    setSaving(true);
    try {
      await api.fetch('/api/assets/bulk-status', {
        method: 'PUT',
        body: JSON.stringify({
          assetIds: Array.from(selectedAssets),
          objectId: selectedObject.id,
          weeklyPeriodId: selectedWeek.id,
          status: newStatus
        })
      });
      await loadAssets();
      setSelectedAssets(new Set());
      setBulkActionOpen(false);
      alert(`Successfully updated ${selectedAssets.size} assets`);
    } catch (error) {
      console.error('Bulk update failed:', error);
      alert('Bulk update failed: ' + error.message);
    }
    setSaving(false);
  };

  // Clear selection when object or week changes
  useEffect(() => {
    setSelectedAssets(new Set());
  }, [selectedObject, selectedWeek]);

  // Asset deletion/dismantle request
  const openDismantleModal = (asset) => {
    setDismantleModal({ show: true, asset });
    setDismantleReason('');
  };

  const closeDismantleModal = () => {
    setDismantleModal({ show: false, asset: null });
    setDismantleReason('');
  };

  const handleDismantleRequest = async () => {
    if (!dismantleReason.trim()) {
      alert('Please provide a reason for the dismantle request');
      return;
    }

    setSaving(true);
    try {
      await api.fetch('/api/assets/dismantle-request', {
        method: 'POST',
        body: JSON.stringify({
          assetId: dismantleModal.asset.id,
          reason: dismantleReason
        })
      });
      alert('Dismantle request submitted successfully. Waiting for admin approval.');
      closeDismantleModal();
    } catch (error) {
      console.error('Dismantle request failed:', error);
      alert('Failed to submit request: ' + error.message);
    }
    setSaving(false);
  };

  // Bulk dismantle request
  const handleBulkDismantleRequest = async () => {
    if (selectedAssets.size === 0) {
      alert('No assets selected');
      return;
    }

    const reason = prompt(`Enter reason for dismantling ${selectedAssets.size} asset(s):`);
    if (!reason || !reason.trim()) {
      return;
    }

    setSaving(true);
    try {
      await api.fetch('/api/assets/bulk-dismantle-request', {
        method: 'POST',
        body: JSON.stringify({
          assetIds: Array.from(selectedAssets),
          reason: reason
        })
      });
      alert(`Dismantle request for ${selectedAssets.size} assets submitted. Waiting for admin approval.`);
      setSelectedAssets(new Set());
      setBulkActionOpen(false);
    } catch (error) {
      console.error('Bulk dismantle request failed:', error);
      alert('Failed to submit request: ' + error.message);
    }
    setSaving(false);
  };

  if (loading) {
    return <div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full" /></div>;
  }

  const score = calculateScore();
  const counts = getStatusCounts();
  const targetScore = selectedObject?.target_score || 90;
  const isOnTrack = score >= targetScore;

  return (
    <div className="max-w-7xl mx-auto px-6 py-8">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-white mb-2">My Tasks</h2>
        <p className="text-gray-400">Submit weekly security compliance scores for your assigned areas</p>
      </div>

      <div className="grid grid-cols-12 gap-6">
        {/* Left Sidebar - Assignments */}
        <div className="col-span-3">
          <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-4">
            <h3 className="text-sm font-medium text-gray-400 uppercase mb-3">My Assignments</h3>
            <div className="space-y-2">
              {assignments.map(item => (
                <button
                  key={item.item_id}
                  onClick={() => {
                    setSelectedItem(item);
                    if (item.objects?.length > 0) setSelectedObject(item.objects[0]);
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
                    selectedItem?.item_id === item.item_id 
                      ? 'bg-blue-500/20 text-blue-400 border border-blue-500/50' 
                      : 'text-gray-300 hover:bg-gray-700'
                  }`}
                >
                  <div className="font-medium">{item.item_name}</div>
                  <div className="text-xs text-gray-500">{item.category_name}</div>
                </button>
              ))}
            </div>

            {/* Week Selector */}
            <div className="mt-6 pt-4 border-t border-gray-700">
              <h3 className="text-sm font-medium text-gray-400 uppercase mb-3">Week</h3>
              <select
                value={selectedWeek?.id || ''}
                onChange={(e) => setSelectedWeek(weeklyPeriods.find(w => w.id === parseInt(e.target.value)))}
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white text-sm"
              >
                {weeklyPeriods.map(week => (
                  <option key={week.id} value={week.id} disabled={week.is_locked}>
                    Week {week.week_number} {week.is_locked ? '🔒' : ''}
                  </option>
                ))}
              </select>
              {selectedWeek && (
                <p className="text-xs text-gray-500 mt-2">
                  Deadline: {new Date(selectedWeek.collection_deadline).toLocaleDateString()} 5PM
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Main Content - Object Selection & Assets */}
        <div className="col-span-9">
          {selectedItem && (
            <>
              {/* Object Tabs */}
              <div className="flex gap-2 mb-4 overflow-x-auto pb-2">
                {selectedItem.objects?.map(obj => (
                  <button
                    key={obj.id}
                    onClick={() => setSelectedObject(obj)}
                    className={`px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                      selectedObject?.id === obj.id
                        ? 'bg-blue-500 text-white'
                        : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                    }`}
                  >
                    {obj.name}
                  </button>
                ))}
              </div>

              {/* Score Summary */}
              <div className={`rounded-xl p-4 mb-4 border ${isOnTrack ? 'bg-emerald-500/10 border-emerald-500/50' : 'bg-amber-500/10 border-amber-500/50'}`}>
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-semibold text-white">Auto-Calculated Score</h3>
                    <div className="flex gap-4 mt-2 text-sm">
                      <span className="text-emerald-400">✅ Done: {counts.done}</span>
                      <span className="text-amber-400">🔄 WIP: {counts.inProgress}</span>
                      <span className="text-gray-400">⬜ Not Started: {counts.notStarted}</span>
                      <span className="text-gray-500">❌ N/A: {counts.na}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className={`text-3xl font-bold ${isOnTrack ? 'text-emerald-400' : 'text-amber-400'}`}>
                      {score.toFixed(1)}%
                    </div>
                    <div className="text-sm text-gray-400">Target: {targetScore}%</div>
                    <div className={`text-xs font-medium ${isOnTrack ? 'text-emerald-400' : 'text-amber-400'}`}>
                      {isOnTrack ? '✅ ON TRACK' : '⚠️ BELOW TARGET'}
                    </div>
                  </div>
                </div>
                <div className="mt-3 text-xs text-gray-500">
                  Formula: (Done Assets / (Total - N/A)) × 100 = ({counts.done} / {counts.total - counts.na}) × 100
                </div>
              </div>

              {/* Bulk Action Toolbar */}
              {assets.length > 0 && (
                <div className="mb-4 flex items-center justify-between bg-gray-800/50 rounded-xl border border-gray-700 px-4 py-3">
                  <div className="flex items-center gap-4">
                    <span className="text-sm text-gray-400">
                      {selectedAssets.size > 0 ? (
                        <span className="text-blue-400 font-medium">{selectedAssets.size} of {assets.length} selected</span>
                      ) : (
                        <span>Select assets for bulk actions</span>
                      )}
                    </span>
                    {selectedAssets.size > 0 && (
                      <button
                        onClick={() => setSelectedAssets(new Set())}
                        className="text-xs text-gray-500 hover:text-gray-300"
                      >
                        Clear selection
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="relative">
                      <button
                        onClick={() => setBulkActionOpen(!bulkActionOpen)}
                        disabled={selectedAssets.size === 0 || saving || selectedWeek?.is_locked}
                        className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                      >
                        <span>Bulk Actions</span>
                        <svg className={`w-4 h-4 transition-transform ${bulkActionOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                        </svg>
                      </button>
                      {bulkActionOpen && (
                        <div className="absolute right-0 top-full mt-2 w-48 bg-gray-800 border border-gray-700 rounded-lg shadow-xl z-10">
                          <button
                            onClick={() => handleBulkStatusChange('done')}
                            className="w-full px-4 py-2 text-left text-sm hover:bg-gray-700 text-emerald-400 flex items-center gap-2"
                          >
                            <span>✅</span> Mark as Done
                          </button>
                          <button
                            onClick={() => handleBulkStatusChange('in_progress')}
                            className="w-full px-4 py-2 text-left text-sm hover:bg-gray-700 text-amber-400 flex items-center gap-2"
                          >
                            <span>🔄</span> Mark In Progress
                          </button>
                          <button
                            onClick={() => handleBulkStatusChange('not_started')}
                            className="w-full px-4 py-2 text-left text-sm hover:bg-gray-700 text-gray-300 flex items-center gap-2"
                          >
                            <span>⬜</span> Mark Not Started
                          </button>
                          <button
                            onClick={() => handleBulkStatusChange('na')}
                            className="w-full px-4 py-2 text-left text-sm hover:bg-gray-700 text-gray-400 flex items-center gap-2"
                          >
                            <span>❌</span> Mark as N/A
                          </button>
                          <button
                            onClick={handleBulkDismantleRequest}
                            className="w-full px-4 py-2 text-left text-sm hover:bg-gray-700 text-red-400 flex items-center gap-2 border-t border-gray-700"
                          >
                            <span>🗑️</span> Request Dismantle
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Assets Table */}
              <div className="bg-gray-800/50 rounded-xl border border-gray-700 overflow-hidden">
                <table className="w-full">
                  <thead>
                    <tr className="text-left text-xs text-gray-400 uppercase border-b border-gray-700 bg-gray-800/50">
                      <th className="px-4 py-3 w-10">
                        <input
                          type="checkbox"
                          checked={assets.length > 0 && selectedAssets.size === assets.length}
                          onChange={(e) => handleSelectAll(e.target.checked)}
                          disabled={selectedWeek?.is_locked}
                          className="w-4 h-4 rounded border-gray-600 bg-gray-700 text-blue-500 focus:ring-blue-500 focus:ring-offset-gray-800"
                        />
                      </th>
                      <th className="px-4 py-3">Hostname</th>
                      <th className="px-4 py-3">IP Address</th>
                      <th className="px-4 py-3">OS</th>
                      <th className="px-4 py-3">Segment</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Evidence</th>
                      <th className="px-4 py-3">Notes</th>
                      <th className="px-4 py-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-700">
                    {assets.length === 0 ? (
                      <tr>
                        <td colSpan="9" className="px-4 py-8 text-center text-gray-500">
                          No assets found for this object. Contact admin to add assets.
                        </td>
                      </tr>
                    ) : (
                      assets.map(asset => (
                        <tr key={asset.id} className={`hover:bg-gray-700/30 ${selectedAssets.has(asset.id) ? 'bg-blue-500/10' : ''}`}>
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              checked={selectedAssets.has(asset.id)}
                              onChange={(e) => handleSelectAsset(asset.id, e.target.checked)}
                              disabled={selectedWeek?.is_locked}
                              className="w-4 h-4 rounded border-gray-600 bg-gray-700 text-blue-500 focus:ring-blue-500 focus:ring-offset-gray-800"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <div className="text-white font-medium">{asset.hostname}</div>
                            {asset.is_critical && <span className="text-xs text-red-400">Critical</span>}
                          </td>
                          <td className="px-4 py-3 text-gray-400 font-mono text-sm">{asset.ip_address}</td>
                          <td className="px-4 py-3 text-gray-400 text-sm">{asset.os}</td>
                          <td className="px-4 py-3 text-gray-400 text-sm">{asset.segment_name}</td>
                          <td className="px-4 py-3">
                            <select
                              value={asset.status || 'not_started'}
                              onChange={(e) => handleStatusChange(asset.id, e.target.value)}
                              disabled={saving || selectedWeek?.is_locked}
                              className={`px-2 py-1 rounded text-sm font-medium border-0 cursor-pointer ${
                                asset.status === 'done' ? 'bg-emerald-500/20 text-emerald-400' :
                                asset.status === 'in_progress' ? 'bg-amber-500/20 text-amber-400' :
                                asset.status === 'na' ? 'bg-gray-500/20 text-gray-400' :
                                'bg-gray-700 text-gray-300'
                              }`}
                            >
                              <option value="not_started">⬜ Not Started</option>
                              <option value="in_progress">🔄 In Progress</option>
                              <option value="done">✅ Done</option>
                              <option value="na">❌ N/A</option>
                            </select>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex gap-2">
                              <button
                                onClick={() => openEvidenceModal(asset, 'upload')}
                                disabled={selectedWeek?.is_locked}
                                className="text-blue-400 hover:text-blue-300 text-sm disabled:opacity-50"
                              >
                                📤 Upload
                              </button>
                              <button
                                onClick={() => openEvidenceModal(asset, 'view')}
                                className="text-gray-400 hover:text-gray-300 text-sm"
                              >
                                📎 View
                              </button>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <input
                              type="text"
                              placeholder="Add notes..."
                              defaultValue={asset.notes || ''}
                              className="bg-transparent border-0 text-sm text-gray-400 placeholder-gray-600 w-full focus:outline-none focus:text-white"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <button
                              onClick={() => openDismantleModal(asset)}
                              className="text-red-400 hover:text-red-300 text-sm"
                              title="Request to dismantle this asset"
                            >
                              🗑️ Dismantle
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Submit Button */}
              <div className="mt-4 flex justify-end gap-3">
                <button className="px-4 py-2 bg-gray-700 text-white rounded-lg hover:bg-gray-600">
                  💾 Save Progress
                </button>
                <button 
                  disabled={selectedWeek?.is_locked}
                  className="px-6 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  ✓ Submit Week {selectedWeek?.week_number}
                </button>
              </div>
            </>
          )}

          {!selectedItem && (
            <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-12 text-center">
              <div className="text-6xl mb-4">📋</div>
              <h3 className="text-xl text-white mb-2">No Assignments</h3>
              <p className="text-gray-400">You don't have any areas assigned yet. Contact your Super Admin.</p>
            </div>
          )}
        </div>
      </div>

      {/* Evidence Modal */}
      {evidenceModal.show && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={closeEvidenceModal}>
          <div className="bg-gray-800 rounded-xl border border-gray-700 p-6 max-w-2xl w-full mx-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-xl font-bold text-white">
                {evidenceModal.mode === 'upload' ? '📤 Upload Evidence' : '📎 View Evidence'}
              </h3>
              <button onClick={closeEvidenceModal} className="text-gray-400 hover:text-white text-2xl">×</button>
            </div>

            <div className="mb-4 p-3 bg-gray-700/50 rounded-lg">
              <div className="text-sm text-gray-400">Asset</div>
              <div className="text-white font-medium">{evidenceModal.asset?.hostname}</div>
              <div className="text-xs text-gray-500">{evidenceModal.asset?.ip_address}</div>
            </div>

            {evidenceModal.mode === 'upload' ? (
              <form onSubmit={handleEvidenceUpload} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-2">
                    Upload File <span className="text-gray-500">(Optional - evidence not mandatory)</span>
                  </label>
                  <input
                    type="file"
                    name="file"
                    accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx,.zip"
                    required
                    className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white text-sm"
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Supported: PDF, Images, Documents, Spreadsheets, ZIP (Max 50MB)
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-2">Description (Optional)</label>
                  <textarea
                    name="description"
                    rows="3"
                    placeholder="Add notes about this evidence..."
                    className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white text-sm placeholder-gray-500"
                  />
                </div>

                <div className="flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={closeEvidenceModal}
                    className="px-4 py-2 bg-gray-700 text-white rounded-lg hover:bg-gray-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:opacity-50"
                  >
                    {saving ? 'Uploading...' : 'Upload Evidence'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-3">
                {evidenceList.length === 0 ? (
                  <div className="text-center py-8 text-gray-500">
                    <div className="text-4xl mb-2">📭</div>
                    <p>No evidence uploaded yet</p>
                    <button
                      onClick={() => setEvidenceModal({ ...evidenceModal, mode: 'upload' })}
                      className="mt-4 px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 text-sm"
                    >
                      Upload Evidence
                    </button>
                  </div>
                ) : (
                  evidenceList.map((evidence) => (
                    <div key={evidence.id} className="p-4 bg-gray-700/50 rounded-lg border border-gray-600">
                      <div className="flex justify-between items-start">
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-white font-medium">{evidence.file_name}</span>
                            <span className={`px-2 py-0.5 rounded text-xs ${
                              evidence.status === 'verified' ? 'bg-green-500/20 text-green-400' :
                              evidence.status === 'rejected' ? 'bg-red-500/20 text-red-400' :
                              'bg-yellow-500/20 text-yellow-400'
                            }`}>
                              {evidence.status}
                            </span>
                          </div>
                          {evidence.description && (
                            <p className="text-sm text-gray-400 mt-1">{evidence.description}</p>
                          )}
                          <div className="text-xs text-gray-500 mt-2">
                            Uploaded by {evidence.uploaded_by_name} on {new Date(evidence.uploaded_at).toLocaleString()}
                          </div>
                          {evidence.verified_by_name && (
                            <div className="text-xs text-gray-500">
                              Verified by {evidence.verified_by_name} on {new Date(evidence.verified_at).toLocaleString()}
                            </div>
                          )}
                        </div>
                        <div className="flex gap-2 ml-4">
                          <button
                            onClick={() => downloadEvidence(evidence.id)}
                            className="px-3 py-1 bg-blue-500 text-white rounded text-sm hover:bg-blue-600"
                          >
                            Download
                          </button>
                          <button
                            onClick={() => handleEvidenceDelete(evidence.id)}
                            className="px-3 py-1 bg-red-500 text-white rounded text-sm hover:bg-red-600"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
                <div className="flex justify-end">
                  <button
                    onClick={closeEvidenceModal}
                    className="px-4 py-2 bg-gray-700 text-white rounded-lg hover:bg-gray-600"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dismantle Request Modal */}
      {dismantleModal.show && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={closeDismantleModal}>
          <div className="bg-gray-800 rounded-xl border border-gray-700 p-6 max-w-md w-full mx-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-xl font-bold text-white">🗑️ Request Asset Dismantle</h3>
              <button onClick={closeDismantleModal} className="text-gray-400 hover:text-white text-2xl">&times;</button>
            </div>

            <div className="mb-4 p-3 bg-gray-700/50 rounded-lg">
              <div className="text-sm text-gray-400">Asset to dismantle:</div>
              <div className="text-white font-medium">{dismantleModal.asset?.hostname}</div>
              <div className="text-sm text-gray-500">{dismantleModal.asset?.ip_address}</div>
            </div>

            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-300 mb-2">
                Reason for dismantle <span className="text-red-400">*</span>
              </label>
              <textarea
                value={dismantleReason}
                onChange={(e) => setDismantleReason(e.target.value)}
                rows="3"
                placeholder="e.g., Server decommissioned, Hardware replaced, Migrated to cloud..."
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white text-sm placeholder-gray-500"
              />
            </div>

            <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg mb-4">
              <div className="text-amber-400 text-sm">
                ⚠️ This request will be sent to Admin for approval. The asset will not be deleted until approved.
              </div>
            </div>

            <div className="flex justify-end gap-3">
              <button
                onClick={closeDismantleModal}
                className="px-4 py-2 bg-gray-700 text-white rounded-lg hover:bg-gray-600"
              >
                Cancel
              </button>
              <button
                onClick={handleDismantleRequest}
                disabled={saving || !dismantleReason.trim()}
                className="px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? 'Submitting...' : 'Submit Request'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================
// ADMIN VIEW
// ============================================
const AdminView = ({ api, user }) => {
  const [activeTab, setActiveTab] = useState('assets');
  const [requests, setRequests] = useState([]);
  const [assets, setAssets] = useState([]);
  const [segments, setSegments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [assetCategory, setAssetCategory] = useState('server');
  const [dismantleRequests, setDismantleRequests] = useState([]);
  const [processingRequest, setProcessingRequest] = useState(null);

  // Targets state
  const [targets, setTargets] = useState([]);
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [objects, setObjects] = useState([]);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [showTargetModal, setShowTargetModal] = useState(false);
  const [editingTarget, setEditingTarget] = useState(null);
  const [targetType, setTargetType] = useState('object');

  useEffect(() => {
    loadRequests();
    loadAssets();
    loadSegments();
    loadDismantleRequests();
  }, []);

  const loadRequests = async () => {
    try {
      const data = await api.fetch('/api/admin/requests');
      setRequests(data);
    } catch (error) {
      console.error('Failed to load requests:', error);
    }
    setLoading(false);
  };

  const loadDismantleRequests = async () => {
    try {
      const data = await api.fetch('/api/admin/dismantle-requests');
      setDismantleRequests(data);
    } catch (error) {
      console.error('Failed to load dismantle requests:', error);
    }
  };

  const handleDismantleRequestAction = async (requestId, status, reviewNotes = '') => {
    setProcessingRequest(requestId);
    try {
      await api.fetch(`/api/admin/dismantle-requests/${requestId}`, {
        method: 'PUT',
        body: JSON.stringify({ status, reviewNotes })
      });
      alert(`Request ${status} successfully`);
      await loadDismantleRequests();
      await loadAssets();
    } catch (error) {
      console.error('Failed to process request:', error);
      alert('Failed to process request: ' + error.message);
    }
    setProcessingRequest(null);
  };

  const loadAssets = async () => {
    try {
      const data = await api.fetch('/api/assets');
      setAssets(data);
    } catch (error) {
      console.error('Failed to load assets:', error);
    }
  };

  const loadSegments = async () => {
    try {
      const data = await api.fetch('/api/segments');
      setSegments(data);
    } catch (error) {
      console.error('Failed to load segments:', error);
    }
  };

  const loadTargets = async (year) => {
    try {
      const data = await api.fetch(`/api/targets?year=${year || selectedYear}`);
      setTargets(data);
    } catch (error) {
      console.error('Failed to load targets:', error);
    }
  };

  const loadObjects = async () => {
    try {
      const data = await api.fetch('/api/objects');
      setObjects(data);
    } catch (error) {
      console.error('Failed to load objects:', error);
    }
  };

  const loadCategories = async () => {
    try {
      const data = await api.fetch('/api/categories');
      setCategories(data);
    } catch (error) {
      console.error('Failed to load categories:', error);
    }
  };

  const loadItems = async () => {
    try {
      // Get all items from categories
      const categoriesData = await api.fetch('/api/categories');
      const allItems = [];
      categoriesData.forEach(category => {
        if (category.items) {
          category.items.forEach(item => {
            allItems.push({
              ...item,
              category_name: category.name,
              category_id: category.id
            });
          });
        }
      });
      setItems(allItems);
    } catch (error) {
      console.error('Failed to load items:', error);
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      const ext = file.name.split('.').pop().toLowerCase();
      if (ext !== 'xlsx' && ext !== 'xls' && ext !== 'csv') {
        alert('Please upload an Excel (.xlsx, .xls) or CSV file');
        return;
      }
      setUploadFile(file);
    }
  };

  const handleUpload = async () => {
    if (!uploadFile) {
      alert('Please select a file to upload');
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', uploadFile);
      formData.append('category', assetCategory);

      const response = await fetch('/api/admin/assets/upload', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('gpo_access_token')}`
        },
        body: formData
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Upload failed');
      }

      const result = await response.json();
      alert(`Successfully uploaded ${result.count} assets!`);
      setUploadFile(null);
      loadAssets();
    } catch (error) {
      alert('Upload failed: ' + error.message);
    }
    setUploading(false);
  };

  const handleAction = async (requestId, status) => {
    try {
      await api.fetch(`/api/admin/requests/${requestId}`, {
        method: 'PUT',
        body: JSON.stringify({ status, reviewNotes: '' })
      });
      loadRequests();
    } catch (error) {
      alert('Failed to process request: ' + error.message);
    }
  };

  if (loading) {
    return <div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full" /></div>;
  }

  return (
    <div className="max-w-7xl mx-auto px-6 py-8">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-white mb-2">Admin Panel</h2>
        <p className="text-gray-400">Manage assets and review requests</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 mb-6 border-b border-gray-700">
        <button
          onClick={() => setActiveTab('assets')}
          className={`px-4 py-2 font-medium transition-colors ${
            activeTab === 'assets'
              ? 'text-blue-400 border-b-2 border-blue-400'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          Asset Management
        </button>
        <button
          onClick={() => setActiveTab('requests')}
          className={`px-4 py-2 font-medium transition-colors ${
            activeTab === 'requests'
              ? 'text-blue-400 border-b-2 border-blue-400'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          Requests {requests.filter(r => r.status === 'pending').length > 0 && (
            <span className="ml-2 px-2 py-0.5 bg-red-500 text-white text-xs rounded-full">
              {requests.filter(r => r.status === 'pending').length}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab('dismantle')}
          className={`px-4 py-2 font-medium transition-colors ${
            activeTab === 'dismantle'
              ? 'text-blue-400 border-b-2 border-blue-400'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          Dismantle Requests {dismantleRequests.filter(r => r.status === 'pending').length > 0 && (
            <span className="ml-2 px-2 py-0.5 bg-red-500 text-white text-xs rounded-full">
              {dismantleRequests.filter(r => r.status === 'pending').length}
            </span>
          )}
        </button>
        <button
          onClick={() => {
            setActiveTab('targets');
            loadTargets();
            loadObjects();
          }}
          className={`px-4 py-2 font-medium transition-colors ${
            activeTab === 'targets'
              ? 'text-blue-400 border-b-2 border-blue-400'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          Quarterly Targets {targets.filter(t => t.status === 'pending').length > 0 && (
            <span className="ml-2 px-2 py-0.5 bg-amber-500 text-white text-xs rounded-full">
              {targets.filter(t => t.status === 'pending').length}
            </span>
          )}
        </button>
      </div>

      {/* Asset Management Tab */}
      {activeTab === 'assets' && (
        <div>
          {/* Upload Section */}
          <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-6 mb-6">
            <h3 className="text-lg font-semibold text-white mb-4">Upload Assets Inventory</h3>

            {/* Asset Category Selector */}
            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-300 mb-2">Asset Type</label>
              <select
                value={assetCategory}
                onChange={(e) => setAssetCategory(e.target.value)}
                className="w-full bg-gray-700 border border-gray-600 text-white rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="server">Server / Generic Assets</option>
                <option value="euc">EUC (End User Computing)</option>
                <option value="network_device">Network Devices</option>
                <option value="cloud">Cloud Services</option>
              </select>
            </div>

            {/* Required Fields Info */}
            <div className="mb-4 p-3 bg-gray-900/50 rounded-lg">
              <p className="text-sm font-medium text-gray-300 mb-2">Required Columns:</p>
              {assetCategory === 'server' && (
                <p className="text-sm text-gray-400">
                  <strong className="text-white">Hostname, IP Address, OS, Segment</strong>
                </p>
              )}
              {assetCategory === 'euc' && (
                <p className="text-sm text-gray-400">
                  <strong className="text-white">Username, Device, OS/Device Type, Department, Segment</strong>
                </p>
              )}
              {assetCategory === 'network_device' && (
                <p className="text-sm text-gray-400">
                  <strong className="text-white">Device Name, IP Address, Device Type, Location, Segment</strong>
                </p>
              )}
              {assetCategory === 'cloud' && (
                <p className="text-sm text-gray-400">
                  <strong className="text-white">Service Name, Provider, Region, Cost Center, Segment</strong>
                </p>
              )}
              <p className="text-xs text-gray-500 mt-1">Supported segments: IT, BSS, TELCO, EUC</p>
            </div>

            <div className="flex items-center gap-4">
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileChange}
                className="flex-1 text-sm text-gray-400 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-blue-500 file:text-white hover:file:bg-blue-600 file:cursor-pointer"
              />
              <button
                onClick={handleUpload}
                disabled={!uploadFile || uploading}
                className="px-6 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {uploading ? (
                  <>
                    <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full" />
                    Uploading...
                  </>
                ) : (
                  <>
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                    </svg>
                    Upload
                  </>
                )}
              </button>
            </div>
            {uploadFile && (
              <p className="mt-2 text-sm text-emerald-400">Selected: {uploadFile.name} ({assetCategory})</p>
            )}
          </div>

          {/* Assets Table */}
          <div className="bg-gray-800/50 rounded-xl border border-gray-700 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-700 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">Current Assets ({assets.length})</h3>
              <div className="flex gap-2">
                {segments.map(seg => (
                  <span key={seg.id} className="px-2 py-1 bg-gray-700 text-gray-300 text-xs rounded">
                    {seg.name}: {assets.filter(a => a.segment_id === seg.id).length}
                  </span>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto max-h-96">
              <table className="w-full">
                <thead className="bg-gray-900 sticky top-0">
                  <tr className="text-left text-xs text-gray-400 uppercase">
                    <th className="px-6 py-3">Hostname</th>
                    <th className="px-6 py-3">IP Address</th>
                    <th className="px-6 py-3">OS</th>
                    <th className="px-6 py-3">Segment</th>
                    <th className="px-6 py-3">Critical</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-700">
                  {assets.length === 0 ? (
                    <tr>
                      <td colSpan="5" className="px-6 py-8 text-center text-gray-500">
                        No assets uploaded yet
                      </td>
                    </tr>
                  ) : (
                    assets.map(asset => (
                      <tr key={asset.id} className="hover:bg-gray-700/30">
                        <td className="px-6 py-3 text-white">{asset.hostname}</td>
                        <td className="px-6 py-3 text-gray-400">{asset.ip_address}</td>
                        <td className="px-6 py-3 text-gray-400">{asset.os}</td>
                        <td className="px-6 py-3">
                          <span className="px-2 py-1 bg-blue-500/20 text-blue-400 text-xs rounded">
                            {asset.segment_name}
                          </span>
                        </td>
                        <td className="px-6 py-3">
                          {asset.is_critical && (
                            <span className="px-2 py-1 bg-red-500/20 text-red-400 text-xs rounded">Critical</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Requests Tab */}
      {activeTab === 'requests' && (
        <div className="bg-gray-800/50 rounded-xl border border-gray-700 overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="text-left text-xs text-gray-400 uppercase border-b border-gray-700">
                <th className="px-6 py-4">Requester</th>
                <th className="px-6 py-4">Type</th>
                <th className="px-6 py-4">Reason</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {requests.length === 0 ? (
                <tr>
                  <td colSpan="5" className="px-6 py-8 text-center text-gray-500">
                    No pending requests
                  </td>
                </tr>
              ) : (
                requests.map(req => (
                  <tr key={req.id} className="hover:bg-gray-700/30">
                    <td className="px-6 py-4 text-white">{req.requester_name}</td>
                    <td className="px-6 py-4 text-gray-400">{req.request_type}</td>
                    <td className="px-6 py-4 text-gray-400">{req.reason}</td>
                    <td className="px-6 py-4">
                      <span className={`px-2 py-1 rounded text-xs ${
                        req?.status === 'pending' ? 'bg-amber-500/20 text-amber-400' :
                        req?.status === 'approved' ? 'bg-emerald-500/20 text-emerald-400' :
                        'bg-red-500/20 text-red-400'
                      }`}>
                        {req?.status}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      {req?.status === 'pending' && (
                        <div className="flex gap-2">
                          <button
                            onClick={() => handleAction(req.id, 'approved')}
                            className="px-3 py-1 bg-emerald-500/20 text-emerald-400 rounded text-xs hover:bg-emerald-500/30"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => handleAction(req.id, 'rejected')}
                            className="px-3 py-1 bg-red-500/20 text-red-400 rounded text-xs hover:bg-red-500/30"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Dismantle Requests Tab */}
      {activeTab === 'dismantle' && (
        <div className="bg-gray-800/50 rounded-xl border border-gray-700 overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-700">
            <h3 className="text-lg font-bold text-white">Asset Dismantle Requests</h3>
            <p className="text-sm text-gray-400">Review and approve asset decommissioning requests from PICs</p>
          </div>
          <table className="w-full">
            <thead>
              <tr className="text-left text-xs text-gray-400 uppercase border-b border-gray-700">
                <th className="px-6 py-4">Requester</th>
                <th className="px-6 py-4">Asset(s)</th>
                <th className="px-6 py-4">Reason</th>
                <th className="px-6 py-4">Date</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {dismantleRequests.length === 0 ? (
                <tr>
                  <td colSpan="6" className="px-6 py-8 text-center text-gray-500">
                    No dismantle requests
                  </td>
                </tr>
              ) : (
                dismantleRequests.map(req => {
                  const data = req.submission_data;
                  const isBulk = req.submission_type === 'bulk_dismantle';
                  const assetDisplay = isBulk
                    ? `${data.assets?.length} assets: ${data.assets?.map(a => a.hostname).join(', ').substring(0, 50)}${data.assets?.map(a => a.hostname).join(', ').length > 50 ? '...' : ''}`
                    : `${data.hostname} (${data.ip_address})`;

                  return (
                    <tr key={req.id} className="hover:bg-gray-700/30">
                      <td className="px-6 py-4 text-white">{req.requester_name}</td>
                      <td className="px-6 py-4">
                        <div className="text-white font-medium">
                          {isBulk && <span className="text-xs bg-purple-500/20 text-purple-400 px-2 py-0.5 rounded mr-2">Bulk</span>}
                          {assetDisplay}
                        </div>
                        {isBulk && data.assets && (
                          <details className="mt-1">
                            <summary className="text-xs text-gray-500 cursor-pointer hover:text-gray-400">View all assets</summary>
                            <ul className="mt-1 text-xs text-gray-400 pl-2">
                              {data.assets.map((a, i) => (
                                <li key={i}>{a.hostname} - {a.ip_address}</li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </td>
                      <td className="px-6 py-4 text-gray-400 max-w-xs">
                        <div className="truncate" title={data.reason}>{data.reason}</div>
                      </td>
                      <td className="px-6 py-4 text-gray-400 text-sm">
                        {new Date(req.created_at).toLocaleDateString()}
                      </td>
                      <td className="px-6 py-4">
                        <span className={`px-2 py-1 rounded text-xs ${
                          req.status === 'pending' ? 'bg-amber-500/20 text-amber-400' :
                          req.status === 'approved' ? 'bg-emerald-500/20 text-emerald-400' :
                          'bg-red-500/20 text-red-400'
                        }`}>
                          {req.status}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        {req.status === 'pending' ? (
                          <div className="flex gap-2">
                            <button
                              onClick={() => {
                                if (confirm(`Approve dismantling ${isBulk ? data.assets.length + ' assets' : data.hostname}? This will deactivate the asset(s).`)) {
                                  handleDismantleRequestAction(req.id, 'approved');
                                }
                              }}
                              disabled={processingRequest === req.id}
                              className="px-3 py-1 bg-emerald-500/20 text-emerald-400 rounded text-xs hover:bg-emerald-500/30 disabled:opacity-50"
                            >
                              {processingRequest === req.id ? '...' : 'Approve'}
                            </button>
                            <button
                              onClick={() => {
                                const reason = prompt('Enter rejection reason (optional):');
                                handleDismantleRequestAction(req.id, 'rejected', reason || '');
                              }}
                              disabled={processingRequest === req.id}
                              className="px-3 py-1 bg-red-500/20 text-red-400 rounded text-xs hover:bg-red-500/30 disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-gray-500">
                            {req.reviewer_name && `by ${req.reviewer_name}`}
                            {req.review_notes && `: ${req.review_notes}`}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Targets Tab */}
      {activeTab === 'targets' && (
        <div>
          {/* Header with Year Selector and Create Button */}
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-4">
              <h3 className="text-xl font-bold text-white">Quarterly Targets</h3>
              <select
                value={selectedYear}
                onChange={(e) => {
                  setSelectedYear(parseInt(e.target.value));
                  loadTargets(parseInt(e.target.value));
                }}
                className="bg-gray-700 border border-gray-600 text-white rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {[...Array(5)].map((_, i) => {
                  const year = new Date().getFullYear() + i;
                  return <option key={year} value={year}>{year}</option>;
                })}
              </select>
            </div>
            <button
              onClick={() => {
                setEditingTarget(null);
                setTargetType('object');
                loadCategories();
                loadItems();
                loadObjects();
                setShowTargetModal(true);
              }}
              className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 flex items-center gap-2"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
              </svg>
              Propose Targets
            </button>
          </div>

          {/* Targets Table */}
          <div className="bg-gray-800/50 rounded-xl border border-gray-700 overflow-hidden">
            <table className="w-full">
              <thead className="bg-gray-900">
                <tr className="text-left text-xs text-gray-400 uppercase">
                  <th className="px-6 py-4">Type</th>
                  <th className="px-6 py-4">Target</th>
                  <th className="px-6 py-4 text-center">Q1</th>
                  <th className="px-6 py-4 text-center">Q2</th>
                  <th className="px-6 py-4 text-center">Q3</th>
                  <th className="px-6 py-4 text-center">Q4</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4">Created By</th>
                  <th className="px-6 py-4">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-700">
                {targets.length === 0 ? (
                  <tr>
                    <td colSpan="9" className="px-6 py-8 text-center text-gray-500">
                      No targets for {selectedYear}. Click "Propose Targets" to create new targets.
                    </td>
                  </tr>
                ) : (
                  targets.map(target => (
                    <tr key={target.id} className="hover:bg-gray-700/30">
                      <td className="px-6 py-4">
                        <span className={`px-2 py-1 rounded text-xs font-medium ${
                          target.target_type === 'category' ? 'bg-purple-500/20 text-purple-400' :
                          target.target_type === 'item' ? 'bg-blue-500/20 text-blue-400' :
                          'bg-green-500/20 text-green-400'
                        }`}>
                          {target.target_type === 'category' ? 'Category' :
                           target.target_type === 'item' ? 'Sub-Cat' :
                           'Requirement'}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <div>
                          <div className="text-white font-medium">{target.target_name}</div>
                          {target.target_type === 'object' && (
                            <div className="text-xs text-gray-400">{target.category_name} → {target.item_name}</div>
                          )}
                          {target.target_type === 'item' && (
                            <div className="text-xs text-gray-400">{target.category_name}</div>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-center text-white">{target.target_q1}%</td>
                      <td className="px-6 py-4 text-center text-white">{target.target_q2}%</td>
                      <td className="px-6 py-4 text-center text-white">{target.target_q3}%</td>
                      <td className="px-6 py-4 text-center text-white">{target.target_q4}%</td>
                      <td className="px-6 py-4">
                        <span className={`px-2 py-1 rounded text-xs ${
                          target.status === 'pending' ? 'bg-amber-500/20 text-amber-400' :
                          target.status === 'approved' ? 'bg-emerald-500/20 text-emerald-400' :
                          'bg-red-500/20 text-red-400'
                        }`}>
                          {target.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-gray-400">{target.created_by_name}</td>
                      <td className="px-6 py-4">
                        {target.status === 'pending' && (
                          <div className="flex gap-2">
                            {user?.role === 'super_admin' && (
                              <>
                                <button
                                  onClick={async () => {
                                    try {
                                      await api.fetch(`/api/targets/${target.id}/approve`, { method: 'PUT' });
                                      loadTargets();
                                      alert('Target approved successfully');
                                    } catch (error) {
                                      alert('Failed to approve: ' + error.message);
                                    }
                                  }}
                                  className="px-3 py-1 bg-emerald-500/20 text-emerald-400 rounded text-xs hover:bg-emerald-500/30"
                                >
                                  Approve
                                </button>
                                <button
                                  onClick={async () => {
                                    const reason = prompt('Reason for rejection (optional):');
                                    try {
                                      await api.fetch(`/api/targets/${target.id}/reject`, {
                                        method: 'PUT',
                                        body: JSON.stringify({ reason })
                                      });
                                      loadTargets();
                                      alert('Target rejected');
                                    } catch (error) {
                                      alert('Failed to reject: ' + error.message);
                                    }
                                  }}
                                  className="px-3 py-1 bg-red-500/20 text-red-400 rounded text-xs hover:bg-red-500/30"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            <button
                              onClick={() => {
                                setEditingTarget(target);
                                setShowTargetModal(true);
                              }}
                              className="px-3 py-1 bg-blue-500/20 text-blue-400 rounded text-xs hover:bg-blue-500/30"
                            >
                              Edit
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Target Modal */}
      {showTargetModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowTargetModal(false)}>
          <div className="bg-gray-800 rounded-xl border border-gray-700 p-6 max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-xl font-bold text-white mb-4">
              {editingTarget ? 'Edit Target' : 'Propose New Target'}
            </h3>

            <form onSubmit={async (e) => {
              e.preventDefault();
              const formData = new FormData(e.target);
              const selectedTargetType = formData.get('targetType');

              // Build data object with only the relevant ID based on target type
              const data = {
                year: selectedYear,
                targetType: selectedTargetType,
                targetQ1: parseFloat(formData.get('targetQ1')),
                targetQ2: parseFloat(formData.get('targetQ2')),
                targetQ3: parseFloat(formData.get('targetQ3')),
                targetQ4: parseFloat(formData.get('targetQ4'))
              };

              // Add only the relevant ID based on target type
              if (selectedTargetType === 'category') {
                data.categoryId = formData.get('categoryId');
              } else if (selectedTargetType === 'item') {
                data.itemId = formData.get('itemId');
              } else if (selectedTargetType === 'object') {
                data.objectId = formData.get('objectId');
              }

              try {
                await api.fetch('/api/targets', {
                  method: 'POST',
                  body: JSON.stringify(data)
                });
                setShowTargetModal(false);
                loadTargets();
                alert(editingTarget ? 'Target updated successfully' : 'Target proposal created');
              } catch (error) {
                alert('Failed to save target: ' + error.message);
              }
            }}>
              <div className="space-y-4">
                {/* Target Type Selector */}
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-2">
                    Target Level
                  </label>
                  <select
                    name="targetType"
                    value={targetType}
                    onChange={(e) => setTargetType(e.target.value)}
                    className="w-full bg-gray-700 border border-gray-600 text-white rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="category">Category (Governance, Protection, Operation)</option>
                    <option value="item">Sub-Category / Item (e.g., Server Assets IT, Application Security)</option>
                    <option value="object">Security Requirement (e.g., Host Protection, VA Scan)</option>
                  </select>
                </div>

                {/* Category Selector */}
                {targetType === 'category' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-300 mb-2">
                      Select Category
                    </label>
                    <select
                      name="categoryId"
                      defaultValue={editingTarget?.category_id || ''}
                      required
                      className="w-full bg-gray-700 border border-gray-600 text-white rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">Select a category...</option>
                      {categories.map(cat => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name} - Weight: {(cat.weight * 100).toFixed(0)}%
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Item Selector */}
                {targetType === 'item' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-300 mb-2">
                      Select Sub-Category / Item
                    </label>
                    <select
                      name="itemId"
                      defaultValue={editingTarget?.item_id || ''}
                      required
                      className="w-full bg-gray-700 border border-gray-600 text-white rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">Select an item...</option>
                      {items.map(item => (
                        <option key={item.id} value={item.id}>
                          {item.category_name} → {item.name} - Weight: {(item.weight * 100).toFixed(0)}%
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Object Selector */}
                {targetType === 'object' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-300 mb-2">
                      Select Security Requirement
                    </label>
                    <select
                      name="objectId"
                      defaultValue={editingTarget?.object_id || ''}
                      required
                      className="w-full bg-gray-700 border border-gray-600 text-white rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">Select a security requirement...</option>
                      {objects.map(obj => (
                        <option key={obj.id} value={obj.id}>
                          {obj.category_name} → {obj.item_name} → {obj.name} (Current: {obj.target_score}%, Weight: {(obj.weight * 100).toFixed(0)}%)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Quarterly Targets */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-300 mb-2">
                      Q1 Target (%)
                    </label>
                    <input
                      type="number"
                      name="targetQ1"
                      defaultValue={editingTarget?.target_q1 || ''}
                      step="0.01"
                      min="0"
                      max="100"
                      required
                      className="w-full bg-gray-700 border border-gray-600 text-white rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-300 mb-2">
                      Q2 Target (%)
                    </label>
                    <input
                      type="number"
                      name="targetQ2"
                      defaultValue={editingTarget?.target_q2 || ''}
                      step="0.01"
                      min="0"
                      max="100"
                      required
                      className="w-full bg-gray-700 border border-gray-600 text-white rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-300 mb-2">
                      Q3 Target (%)
                    </label>
                    <input
                      type="number"
                      name="targetQ3"
                      defaultValue={editingTarget?.target_q3 || ''}
                      step="0.01"
                      min="0"
                      max="100"
                      required
                      className="w-full bg-gray-700 border border-gray-600 text-white rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-300 mb-2">
                      Q4 Target (%)
                    </label>
                    <input
                      type="number"
                      name="targetQ4"
                      defaultValue={editingTarget?.target_q4 || ''}
                      step="0.01"
                      min="0"
                      max="100"
                      required
                      className="w-full bg-gray-700 border border-gray-600 text-white rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <div className="text-sm text-gray-400 p-3 bg-blue-500/10 rounded">
                  Note: Targets will be submitted for SuperAdmin approval before being applied.
                </div>
              </div>

              <div className="flex gap-3 mt-6">
                <button
                  type="submit"
                  className="flex-1 px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600"
                >
                  {editingTarget ? 'Update' : 'Submit for Approval'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowTargetModal(false)}
                  className="flex-1 px-4 py-2 bg-gray-700 text-white rounded-lg hover:bg-gray-600"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================
// AUDIT TRAIL VIEW (Admin & SuperAdmin only)
// ============================================
const AuditTrailView = ({ api }) => {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [limit] = useState(50);
  const [offset, setOffset] = useState(0);
  const [filters, setFilters] = useState({ action: '', entityType: '', userId: '' });
  const [users, setUsers] = useState([]);

  useEffect(() => {
    loadUsers();
    loadAuditLogs();
  }, [offset, filters]);

  const loadUsers = async () => {
    try {
      const data = await api.fetch('/api/users');
      setUsers(data);
    } catch (error) {
      console.error('Failed to load users:', error);
    }
  };

  const loadAuditLogs = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit, offset });
      if (filters.action) params.append('action', filters.action);
      if (filters.entityType) params.append('entityType', filters.entityType);
      if (filters.userId) params.append('userId', filters.userId);

      const data = await api.fetch(`/api/audit-trail?${params.toString()}`);
      setLogs(data.logs);
      setTotal(data.total);
    } catch (error) {
      console.error('Failed to load audit logs:', error);
    }
    setLoading(false);
  };

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  };

  const getActionBadge = (action) => {
    const badges = {
      submit: 'bg-green-500/20 text-green-400',
      update: 'bg-blue-500/20 text-blue-400',
      upload: 'bg-purple-500/20 text-purple-400',
      assign: 'bg-emerald-500/20 text-emerald-400',
      unassign: 'bg-orange-500/20 text-orange-400',
      approve: 'bg-green-500/20 text-green-400',
      reject: 'bg-red-500/20 text-red-400',
      create: 'bg-blue-500/20 text-blue-400',
      delete: 'bg-red-500/20 text-red-400',
      login: 'bg-gray-500/20 text-gray-400',
      logout: 'bg-gray-500/20 text-gray-400'
    };
    return badges[action] || 'bg-gray-500/20 text-gray-400';
  };

  const getRoleBadge = (role) => {
    const badges = {
      super_admin: 'bg-purple-500/20 text-purple-400',
      admin: 'bg-blue-500/20 text-blue-400',
      pic: 'bg-emerald-500/20 text-emerald-400',
      viewer: 'bg-gray-500/20 text-gray-400'
    };
    return badges[role] || 'bg-gray-500/20 text-gray-400';
  };

  const currentPage = Math.floor(offset / limit) + 1;
  const totalPages = Math.ceil(total / limit);

  return (
    <div className="max-w-7xl mx-auto px-6 py-8">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-white mb-2">Audit Trail</h2>
        <p className="text-gray-400">Complete system activity log - Who did what, when</p>
      </div>

      {/* Filters */}
      <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-4 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">Action</label>
            <select
              value={filters.action}
              onChange={(e) => { setFilters({ ...filters, action: e.target.value }); setOffset(0); }}
              className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white text-sm"
            >
              <option value="">All Actions</option>
              <option value="submit">Submit</option>
              <option value="update">Update</option>
              <option value="upload">Upload</option>
              <option value="assign">Assign</option>
              <option value="unassign">Unassign</option>
              <option value="approve">Approve</option>
              <option value="reject">Reject</option>
              <option value="create">Create</option>
              <option value="delete">Delete</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">Entity Type</label>
            <select
              value={filters.entityType}
              onChange={(e) => { setFilters({ ...filters, entityType: e.target.value }); setOffset(0); }}
              className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white text-sm"
            >
              <option value="">All Types</option>
              <option value="asset_security_status">Asset Status</option>
              <option value="evidence">Evidence</option>
              <option value="pic_assignment">PIC Assignment</option>
              <option value="admin_request">Admin Request</option>
              <option value="user">User</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">User</label>
            <select
              value={filters.userId}
              onChange={(e) => { setFilters({ ...filters, userId: e.target.value }); setOffset(0); }}
              className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white text-sm"
            >
              <option value="">All Users</option>
              {users.map(user => (
                <option key={user.id} value={user.id}>{user.full_name} ({user.username})</option>
              ))}
            </select>
          </div>
        </div>

        {(filters.action || filters.entityType || filters.userId) && (
          <button
            onClick={() => { setFilters({ action: '', entityType: '', userId: '' }); setOffset(0); }}
            className="mt-4 px-4 py-2 bg-gray-700 text-white rounded-lg hover:bg-gray-600 text-sm"
          >
            Clear Filters
          </button>
        )}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-4">
          <div className="text-gray-400 text-sm">Total Logs</div>
          <div className="text-2xl font-bold text-white">{total.toLocaleString()}</div>
        </div>
        <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-4">
          <div className="text-gray-400 text-sm">Showing</div>
          <div className="text-2xl font-bold text-white">{logs.length}</div>
        </div>
        <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-4">
          <div className="text-gray-400 text-sm">Current Page</div>
          <div className="text-2xl font-bold text-white">{currentPage} / {totalPages}</div>
        </div>
        <div className="bg-gray-800/50 rounded-xl border border-gray-700 p-4">
          <div className="text-gray-400 text-sm">Active Filters</div>
          <div className="text-2xl font-bold text-white">
            {[filters.action, filters.entityType, filters.userId].filter(f => f).length}
          </div>
        </div>
      </div>

      {/* Audit Log Table */}
      <div className="bg-gray-800/50 rounded-xl border border-gray-700 overflow-hidden">
        {loading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full" />
          </div>
        ) : logs.length === 0 ? (
          <div className="text-center py-12 text-gray-500">
            <div className="text-4xl mb-2">📋</div>
            <p>No audit logs found</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="text-left text-xs text-gray-400 uppercase border-b border-gray-700 bg-gray-800/50">
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Details</th>
                  <th className="px-4 py-3">IP Address</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-700">
                {logs.map(log => (
                  <tr key={log.id} className="hover:bg-gray-700/30">
                    <td className="px-4 py-3 text-sm text-gray-400 whitespace-nowrap">
                      {formatDate(log.created_at)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-white font-medium">{log.user_name || 'System'}</div>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-xs text-gray-500">@{log.username || 'system'}</span>
                        {log.user_role && (
                          <span className={`px-2 py-0.5 rounded text-xs ${getRoleBadge(log.user_role)}`}>
                            {log.user_role.replace('_', ' ')}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-1 rounded text-xs font-medium ${getActionBadge(log.action)}`}>
                        {log.action.toUpperCase()}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-400">
                      {log.entity_type.replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-300 max-w-md">
                      {log.new_values && (
                        <div className="space-y-1">
                          {Object.entries(log.new_values).map(([key, value]) => (
                            <div key={key} className="flex gap-2">
                              <span className="text-gray-500">{key}:</span>
                              <span className="text-white font-mono text-xs">
                                {typeof value === 'object' ? JSON.stringify(value) : value}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                      {log.old_values && (
                        <div className="mt-1 text-xs text-gray-500">
                          <span>Previous: {JSON.stringify(log.old_values)}</span>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500 font-mono">
                      {log.ip_address || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="mt-6 flex items-center justify-between">
          <div className="text-sm text-gray-400">
            Showing {offset + 1} to {Math.min(offset + limit, total)} of {total} entries
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setOffset(Math.max(0, offset - limit))}
              disabled={offset === 0}
              className="px-4 py-2 bg-gray-700 text-white rounded-lg hover:bg-gray-600 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            <span className="px-4 py-2 bg-gray-800 text-white rounded-lg">
              Page {currentPage} of {totalPages}
            </span>
            <button
              onClick={() => setOffset(offset + limit)}
              disabled={offset + limit >= total}
              className="px-4 py-2 bg-gray-700 text-white rounded-lg hover:bg-gray-600 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================
// DASHBOARD VIEW
// ============================================
const DashboardView = ({ api }) => {
  const [dashboardData, setDashboardData] = useState(null);
  const [categories, setCategories] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [expandedItems, setExpandedItems] = useState(new Set());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadDashboard();
  }, []);

  const loadDashboard = async () => {
    try {
      const [summaryData, categoriesData] = await Promise.all([
        api.fetch('/api/dashboard/summary'),
        api.fetch('/api/categories')
      ]);
      setDashboardData(summaryData);
      setCategories(categoriesData);
    } catch (error) {
      console.error('Failed to load dashboard:', error);
    }
    setLoading(false);
  };

  // Calculate IT+TELCO+BSS average
  const calculateServerAverage = () => {
    const protectionCat = categories.find(c => c.code === 'protection');
    if (!protectionCat) return null;

    const serverItems = protectionCat.items?.filter(i =>
      ['server_assets_it', 'server_assets_bss', 'server_assets_telco'].includes(i.code)
    ) || [];

    if (serverItems.length === 0) return null;

    // This would need actual score data - placeholder for now
    return {
      it: 68.0,
      telco: 91.71,
      bss: 49.14,
      average: ((68.0 + 91.71 + 49.14) / 3).toFixed(2)
    };
  };

  // Toggle sub-category expansion
  const toggleItemExpansion = (itemId) => {
    setExpandedItems(prev => {
      const newSet = new Set(prev);
      if (newSet.has(itemId)) {
        newSet.delete(itemId);
      } else {
        newSet.add(itemId);
      }
      return newSet;
    });
  };

  if (loading) {
    return <div className="flex items-center justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full" /></div>;
  }

  const current = dashboardData?.current || { governance_score: 0, protection_score: 0, operation_score: 0, total_score: 0 };
  const target = dashboardData?.current?.quarter_target || 90;
  const serverAvg = calculateServerAverage();

  return (
    <div className="max-w-7xl mx-auto px-6 py-8">
      <section className="mb-8">
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          <div className="bg-gradient-to-br from-gray-800/50 to-gray-900/50 rounded-2xl p-8 border border-gray-700/50 flex flex-col items-center justify-center">
            <h2 className="text-sm font-medium text-gray-400 mb-4 uppercase tracking-wider">Overall GPO Score</h2>
            <CircularProgress value={current.total_score || 0} max={100} size={160} strokeWidth={12} color="#3B82F6" showTarget target={target} />
            <div className="mt-4 flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${(current.total_score || 0) >= target * 0.95 ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              <span className="text-sm text-gray-400">Target: {target}%</span>
            </div>
          </div>

          <div className="lg:col-span-3 bg-gradient-to-br from-gray-800/50 to-gray-900/50 rounded-2xl p-6 border border-gray-700/50">
            <h2 className="text-sm font-medium text-gray-400 mb-4 uppercase tracking-wider">Quarterly Trend</h2>
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={dashboardData?.trend || []}>
                <defs>
                  <linearGradient id="colorOverall" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.3}/>
                    <stop offset="95%" stopColor="#3B82F6" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <XAxis dataKey="quarter" stroke="#6B7280" fontSize={12} />
                <YAxis stroke="#6B7280" fontSize={12} domain={[70, 100]} />
                <Tooltip contentStyle={{ backgroundColor: '#1F2937', border: '1px solid #374151', borderRadius: '8px' }} />
                <Area type="monotone" dataKey="overall" stroke="#3B82F6" fill="url(#colorOverall)" strokeWidth={3} />
                <Line type="monotone" dataKey="governance" stroke="#10B981" strokeWidth={2} dot={{ fill: '#10B981' }} />
                <Line type="monotone" dataKey="protection" stroke="#3B82F6" strokeWidth={2} dot={{ fill: '#3B82F6' }} />
                <Line type="monotone" dataKey="operation" stroke="#F59E0B" strokeWidth={2} dot={{ fill: '#F59E0B' }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      <section className="mb-8">
        <h2 className="text-sm font-medium text-gray-400 mb-4 uppercase tracking-wider">Security Pillars</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <ScoreCard title="Governance" icon="📋" score={current.governance_score || 0} target={target} color="#10B981"
            onClick={() => setSelectedCategory(categories.find(c => c.code === 'governance'))} isSelected={selectedCategory?.code === 'governance'} />
          <ScoreCard title="Protection" icon="🛡️" score={current.protection_score || 0} target={target} color="#3B82F6"
            onClick={() => setSelectedCategory(categories.find(c => c.code === 'protection'))} isSelected={selectedCategory?.code === 'protection'} />
          <ScoreCard title="Operation" icon="⚙️" score={current.operation_score || 0} target={target} color="#F59E0B"
            onClick={() => setSelectedCategory(categories.find(c => c.code === 'operation'))} isSelected={selectedCategory?.code === 'operation'} />
        </div>
      </section>

      {/* Category Detail Section */}
      {selectedCategory && (
        <section className="mb-8">
          <div className="bg-gray-800/50 rounded-xl border border-gray-700 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-700 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">{selectedCategory.name} - Sub-Categories</h3>
              <span className="text-sm text-gray-400">Weight: {(selectedCategory.weight * 100).toFixed(0)}%</span>
            </div>
            <div className="p-6">
              <div className="grid gap-4">
                {selectedCategory.items?.map((item, idx) => {
                  const isExpanded = expandedItems.has(item.id);
                  return (
                    <div key={item.id} className="bg-gray-900/50 rounded-lg border border-gray-700/50 overflow-hidden">
                      <div
                        className="flex items-center justify-between p-4 cursor-pointer hover:bg-gray-800/50 transition-colors"
                        onClick={() => toggleItemExpansion(item.id)}
                      >
                        <div className="flex items-center gap-3 flex-1">
                          <svg
                            className={`w-5 h-5 text-gray-400 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                          </svg>
                          <div>
                            <h4 className="text-white font-medium">{item.name}</h4>
                            <span className="text-xs text-gray-500">Weight: {(item.weight * 100).toFixed(2)}%</span>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-lg font-bold text-blue-400">--.--%</div>
                          <span className="text-xs text-gray-500">Score</span>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="px-4 pb-4">
                          {/* Objects list */}
                          {item.objects && item.objects.length > 0 && (
                            <div className="mt-3 space-y-2">
                              {item.objects.map(obj => (
                                <div key={obj.id} className="flex items-center justify-between text-sm py-2 px-3 bg-gray-800/30 rounded border-l-2 border-blue-500/50">
                                  <span className="text-gray-300">{obj.name}</span>
                                  <span className="text-gray-500">Target: {obj.target_score}%</span>
                                </div>
                              ))}
                            </div>
                          )}
                          {/* PIC info */}
                          {item.pics?.length > 0 && (
                            <div className="mt-3 pt-3 border-t border-gray-800">
                              <span className="text-xs text-gray-500">PIC: </span>
                              {item.pics.map((p, i) => (
                                <span key={i} className="text-xs text-blue-400">{p.full_name}{i < item.pics.length - 1 ? ', ' : ''}</span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* IT + TELCO + BSS Average (only for Protection) */}
              {selectedCategory.code === 'protection' && serverAvg && (
                <div className="mt-6 p-4 bg-blue-500/10 border border-blue-500/30 rounded-xl">
                  <h4 className="text-blue-400 font-medium mb-3">📊 Server Assets Summary (IT + TELCO + BSS)</h4>
                  <div className="grid grid-cols-4 gap-4 text-center">
                    <div className="bg-gray-900/50 rounded-lg p-3">
                      <div className="text-2xl font-bold text-white">{serverAvg.it}%</div>
                      <div className="text-xs text-gray-400">IT</div>
                    </div>
                    <div className="bg-gray-900/50 rounded-lg p-3">
                      <div className="text-2xl font-bold text-white">{serverAvg.telco}%</div>
                      <div className="text-xs text-gray-400">TELCO</div>
                    </div>
                    <div className="bg-gray-900/50 rounded-lg p-3">
                      <div className="text-2xl font-bold text-white">{serverAvg.bss}%</div>
                      <div className="text-xs text-gray-400">BSS</div>
                    </div>
                    <div className="bg-blue-500/20 rounded-lg p-3 border border-blue-500/50">
                      <div className="text-2xl font-bold text-blue-400">{serverAvg.average}%</div>
                      <div className="text-xs text-blue-300">AVERAGE</div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      <section className="mt-8">
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4">
          <h3 className="text-amber-400 font-medium mb-2 flex items-center gap-2">📋 Data Collection Notes</h3>
          <ul className="text-sm text-gray-400 space-y-1">
            <li>• Data asset taken every <strong className="text-white">first week</strong> in every quarter</li>
            <li>• Data collected every <strong className="text-white">Friday 5PM</strong> to be consolidated</li>
            <li>• Red line items: Do not edit!</li>
          </ul>
        </div>
      </section>
    </div>
  );
};

// ============================================
// MAIN APP
// ============================================
function GPODashboardApp() {
  const { user, logout, loading, getAccessToken, refreshAccessToken } = useAuth();
  const [currentView, setCurrentView] = useState('dashboard');

  const api = createApiHelper(getAccessToken, refreshAccessToken, logout);

  // Handler for after password change - forces re-login
  const handlePasswordChanged = () => {
    logout();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full" />
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  // Check if user must change password before accessing dashboard
  if (user.mustChangePassword) {
    return <ForcePasswordChange onPasswordChanged={handlePasswordChanged} />;
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-950 via-gray-900 to-slate-900 text-white">
      <div className="fixed inset-0 opacity-30 pointer-events-none">
        <div className="absolute inset-0" style={{
          backgroundImage: `radial-gradient(circle at 1px 1px, rgba(255,255,255,0.05) 1px, transparent 0)`,
          backgroundSize: '40px 40px'
        }} />
      </div>

      <div className="relative z-10">
        <Header user={user} onLogout={logout} currentView={currentView} setCurrentView={setCurrentView} api={api} />
        
        {currentView === 'dashboard' && <DashboardView api={api} />}
        {currentView === 'my-tasks' && user.role === 'pic' && <PICTasksView api={api} user={user} />}
        {currentView === 'users' && user.role === 'super_admin' && <UsersView api={api} />}
        {currentView === 'admin' && ['admin', 'super_admin'].includes(user.role) && <AdminView api={api} user={user} />}
        {currentView === 'audit-trail' && ['admin', 'super_admin'].includes(user.role) && <AuditTrailView api={api} />}
        {currentView === 'profile' && <ProfileView api={api} />}

        <footer className="border-t border-gray-800 mt-12">
          <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between text-sm text-gray-500">
            <div>GPO Security Posture Dashboard • {new Date().getFullYear()}</div>
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
              <span>JWT + Refresh Token Auth</span>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <GPODashboardApp />
    </AuthProvider>
  );
}
