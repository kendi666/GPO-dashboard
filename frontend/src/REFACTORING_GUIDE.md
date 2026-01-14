# App.jsx Refactoring Guide

This guide outlines the steps to complete the refactoring of the monolithic App.jsx (3490 lines) into modular components.

## Current Structure

```
src/
├── contexts/
│   └── AuthContext.jsx    ✅ EXTRACTED
├── hooks/
│   └── useApi.js          ✅ EXTRACTED
├── components/
│   ├── common/
│   │   ├── CircularProgress.jsx  ✅ EXTRACTED
│   │   ├── Modal.jsx             ✅ EXTRACTED
│   │   ├── ScoreCard.jsx         ✅ EXTRACTED
│   │   └── index.js              ✅ CREATED
│   └── views/
│       ├── (TODO) DashboardView.jsx
│       ├── (TODO) UsersView.jsx
│       ├── (TODO) PICTasksView.jsx
│       ├── (TODO) AdminView.jsx
│       ├── (TODO) AuditTrailView.jsx
│       └── (TODO) LoginPage.jsx
└── App.jsx                        (needs update)
```

## Remaining Extraction Tasks

### 1. Header Component (lines 491-593)
Extract to: `src/components/common/Header.jsx`
- Includes AlertsModal
- Handles navigation and logout

### 2. LoginPage (lines 1071-1164)
Extract to: `src/components/views/LoginPage.jsx`
- Self-contained login form

### 3. UsersView (lines 598-1067)
Extract to: `src/components/views/UsersView.jsx`
- User management for super admin
- ~470 lines

### 4. PICTasksView (lines 1168-1965)
Extract to: `src/components/views/PICTasksView.jsx`
- Task management for PICs
- ~800 lines - consider breaking into sub-components

### 5. AdminView (lines 1969-2916)
Extract to: `src/components/views/AdminView.jsx`
- Admin functionality
- ~950 lines - consider breaking into sub-components

### 6. AuditTrailView (lines 2920-3203)
Extract to: `src/components/views/AuditTrailView.jsx`
- Audit log viewing
- ~280 lines

### 7. DashboardView (lines 3207-3430)
Extract to: `src/components/views/DashboardView.jsx`
- Main dashboard
- ~220 lines

## How to Extract a Component

1. Create new file in appropriate directory
2. Copy the component code
3. Add necessary imports (React, hooks, other components)
4. Export the component
5. Update App.jsx to import from new location
6. Test the application

## Example Extraction

```jsx
// src/components/views/LoginPage.jsx
import React, { useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';

const LoginPage = () => {
  // ... component code ...
};

export default LoginPage;
```

```jsx
// In App.jsx
import LoginPage from './components/views/LoginPage';
```

## Updated App.jsx Target Structure

```jsx
import React, { useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { createApiHelper } from './hooks/useApi';
import Header from './components/common/Header';
import LoginPage from './components/views/LoginPage';
import DashboardView from './components/views/DashboardView';
import UsersView from './components/views/UsersView';
import PICTasksView from './components/views/PICTasksView';
import AdminView from './components/views/AdminView';
import AuditTrailView from './components/views/AuditTrailView';

function GPODashboardApp() {
  // ... minimal routing logic ...
}

export default function App() {
  return (
    <AuthProvider>
      <GPODashboardApp />
    </AuthProvider>
  );
}
```

## Benefits of This Refactoring

1. **Code Organization**: Each view/component in its own file
2. **Maintainability**: Easier to find and modify specific features
3. **Testing**: Components can be tested in isolation
4. **Performance**: Potential for code splitting/lazy loading
5. **Collaboration**: Multiple developers can work on different views
