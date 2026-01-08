# Quick Reference - User Management Features

## 🎯 New Features Added (2026-01-08)

### Super Admin Can Now:
1. ✅ **Edit Users** - Change username, email, full name, and role
2. ✅ **Delete Users** - Permanently remove users (with self-protection)
3. ✅ **Enhanced Updates** - Better validation and error messages

---

## 🔌 API Endpoints

### User Management (Super Admin Only)

#### Get All Users
```http
GET /api/users
Authorization: Bearer {token}

Response: [
  {
    id: "uuid",
    username: "john",
    email: "john@example.com",
    full_name: "John Doe",
    role: "pic",
    is_active: true,
    last_login: "2026-01-08T10:30:00Z",
    created_at: "2026-01-01T00:00:00Z",
    assignments: [
      { item_id: "uuid", item_name: "Server Assets IT", ... }
    ]
  }
]
```

#### Create User
```http
POST /api/users
Authorization: Bearer {token}
Content-Type: application/json

{
  "username": "newuser",
  "email": "user@example.com",
  "password": "password123",
  "fullName": "New User",
  "role": "pic",
  "assignments": ["item-id-1", "item-id-2"]  // Optional, for PIC only
}

Response: {
  "message": "User created",
  "user": { id, username, email, ... }
}
```

#### Update User ⭐ NEW/ENHANCED
```http
PUT /api/users/:id
Authorization: Bearer {token}
Content-Type: application/json

{
  "username": "newusername",     // ⭐ NOW SUPPORTED
  "email": "newemail@example.com",
  "fullName": "Updated Name",
  "role": "admin",
  "isActive": true
}

Response: {
  "message": "User updated successfully"
}

Errors:
- 400: Username already exists
- 400: Email already exists
- 400: Invalid role
- 404: User not found
```

#### Delete User ⭐ NEW
```http
DELETE /api/users/:id
Authorization: Bearer {token}

Response: {
  "message": "User deleted successfully"
}

Errors:
- 400: Cannot delete your own account
- 404: User not found
```

#### Reset Password
```http
POST /api/users/:id/reset-password
Authorization: Bearer {token}
Content-Type: application/json

{
  "newPassword": "newpassword123"
}

Response: {
  "message": "Password reset"
}
```

#### Manage PIC Assignments
```http
# Add Assignment
POST /api/users/:userId/assignments
Authorization: Bearer {token}
Content-Type: application/json

{
  "itemId": "item-uuid"
}

# Remove Assignment
DELETE /api/users/:userId/assignments/:itemId
Authorization: Bearer {token}
```

---

## 🖥️ Frontend Usage

### Open Edit Modal
```javascript
// Click "Edit" button in user table
// Opens modal with pre-filled user data
// User can edit: username, email, fullName, role
```

### Delete User
```javascript
// Click "Delete" button in user table
// Shows confirmation dialog
// Prevents deleting own account
```

### Form Validation
- Username: Required
- Email: Required, valid email format
- Full Name: Required
- Role: Must be one of: super_admin, admin, pic, viewer
- Password (create): Minimum 8 characters

---

## 🔐 Security Features

### Validations
- ✅ Duplicate username detection
- ✅ Duplicate email detection
- ✅ Role validation
- ✅ Self-deletion prevention
- ✅ Password strength (min 8 chars)
- ✅ Email format validation

### Audit Logging
All operations are logged in `audit_log` table:
- User creation
- User updates (with before/after values)
- User deletion
- Password resets
- Assignment changes

### Access Control
- All endpoints require authentication
- All endpoints require super_admin role
- Users cannot delete themselves

---

## 📋 User Roles

| Role | Code | Permissions |
|------|------|-------------|
| Super Admin | `super_admin` | Full control, manage users |
| Admin | `admin` | Manage data, request changes |
| PIC | `pic` | Update assigned areas only |
| Viewer | `viewer` | Read-only access |

---

## 🧪 Testing Checklist

### Create User
- [ ] Create PIC user with assignments
- [ ] Create Admin user
- [ ] Create Viewer user
- [ ] Try duplicate username (should fail)
- [ ] Try duplicate email (should fail)
- [ ] Try invalid role (should fail)
- [ ] Try weak password (should fail)

### Edit User
- [ ] Edit username successfully
- [ ] Edit email successfully
- [ ] Edit full name
- [ ] Change role (pic → admin)
- [ ] Try duplicate username (should fail)
- [ ] Try duplicate email (should fail)
- [ ] Verify audit log entry created

### Delete User
- [ ] Delete PIC user
- [ ] Delete Admin user
- [ ] Try delete self (should fail)
- [ ] Verify user removed from table
- [ ] Verify audit log entry created
- [ ] Verify related assignments deleted

### UI Testing
- [ ] Edit modal opens with correct data
- [ ] Edit modal closes on cancel
- [ ] Edit modal shows validation errors
- [ ] Delete shows confirmation dialog
- [ ] Delete removes user from table immediately
- [ ] Table updates after operations
- [ ] Success/error messages display

---

## 🐛 Common Issues & Solutions

### Issue: "Username already exists"
**Solution:** Choose a different username, usernames must be unique

### Issue: "Cannot delete your own account"
**Solution:** This is intentional security feature. Have another super admin delete the account if needed.

### Issue: "User not found"
**Solution:** User may have been deleted already. Refresh the page.

### Issue: Edit button does nothing
**Solution:** Check browser console for errors. Verify you're logged in as super admin.

### Issue: Changes not showing
**Solution:** Hard refresh the page (Ctrl+Shift+R or Cmd+Shift+R)

---

## 📊 Database Schema

### Users Table
```sql
users (
  id UUID PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL,  -- super_admin, admin, pic, viewer
  is_active BOOLEAN DEFAULT true,
  last_login TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW()
)
```

### Audit Log
```sql
audit_log (
  id UUID PRIMARY KEY,
  user_id UUID REFERENCES users(id),
  action TEXT NOT NULL,  -- create, update, delete, reset_password
  entity_type TEXT NOT NULL,  -- user, assignment, etc.
  entity_id UUID,
  old_values JSONB,
  new_values JSONB,
  created_at TIMESTAMP DEFAULT NOW()
)
```

---

## 🔧 Developer Notes

### Backend Files Changed
- `backend/server.js` lines 162-251

### Frontend Files Changed
- `frontend/src/App.jsx` lines 603-1040

### New Functions (Frontend)
- `openEditModal(user)` - Opens edit modal
- `handleEditUser(e)` - Submits edit form
- `handleDeleteUser(userId, username)` - Deletes user

### Modified Functions (Backend)
- `PUT /api/users/:id` - Enhanced with username support
- `POST /api/users/:id/reset-password` - Added audit logging

### New Endpoints (Backend)
- `DELETE /api/users/:id` - Delete user endpoint

---

## 🚀 Deployment

### To apply changes:
```bash
cd /opt/gpo-dashboard
docker-compose down
docker-compose build
docker-compose up -d
```

### Verify deployment:
1. Access http://localhost:8080
2. Login as superadmin / admin123
3. Go to Users tab
4. Try editing and deleting users

---

## 📞 Support

**Documentation:**
- Full changelog: [CHANGELOG.md](CHANGELOG.md)
- Todo list: [TODO.md](TODO.md)
- Status: [STATUS.md](STATUS.md)

**Default Credentials:**
- Username: superadmin
- Password: admin123
- Role: super_admin

⚠️ **Change default password in production!**

---

**Last Updated:** 2026-01-08
**Version:** 1.1.0 (User Management Complete)
