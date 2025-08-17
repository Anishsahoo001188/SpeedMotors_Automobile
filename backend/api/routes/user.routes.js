/**
 * User Routes
 * Handles user management operations
 */

const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const bcrypt = require('bcryptjs');

// Import database connection
const { query } = require('../../../database/config');

// Import middleware
const auth = require('../middleware/auth.middleware');
const role = require('../middleware/role.middleware');

/**
 * @route   GET /api/users
 * @desc    Get all users
 * @access  Private (Admin only)
 */
router.get('/', [auth, role(['admin'])], async (req, res) => {
  try {
    const users = await query(
      'SELECT user_id, email, first_name, last_name, phone, role, created_at, updated_at FROM users'
    );

    res.json(users.map(user => ({
      id: user.user_id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      phone: user.phone,
      role: user.role,
      createdAt: user.created_at,
      updatedAt: user.updated_at
    })));
  } catch (error) {
    console.error('Error fetching users:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   GET /api/users/:id
 * @desc    Get user by ID
 * @access  Private (Admin or own user)
 */
router.get('/:id', auth, async (req, res) => {
  try {
    // Check if user is admin or requesting their own data
    if (req.user.role !== 'admin' && req.user.id !== req.params.id) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const users = await query(
      'SELECT user_id, email, first_name, last_name, phone, role, created_at, updated_at FROM users WHERE user_id = ?',
      [req.params.id]
    );

    if (users.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const user = users[0];

    res.json({
      id: user.user_id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      phone: user.phone,
      role: user.role,
      createdAt: user.created_at,
      updatedAt: user.updated_at
    });
  } catch (error) {
    console.error('Error fetching user:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   PUT /api/users/:id
 * @desc    Update user
 * @access  Private (Admin or own user)
 */
router.put(
  '/:id',
  [
    auth,
    body('firstName').optional().notEmpty().withMessage('First name cannot be empty'),
    body('lastName').optional().notEmpty().withMessage('Last name cannot be empty'),
    body('email').optional().isEmail().withMessage('Please provide a valid email'),
    body('phone').optional(),
    body('role').optional().isIn(['admin', 'sales', 'service', 'customer']).withMessage('Invalid role')
  ],
  async (req, res) => {
    // Check if user is admin or updating their own data
    if (req.user.role !== 'admin' && req.user.id !== req.params.id) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Only admin can change roles
    if (req.body.role && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Only administrators can change user roles' });
    }

    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    try {
      // Check if user exists
      const users = await query('SELECT * FROM users WHERE user_id = ?', [req.params.id]);
      if (users.length === 0) {
        return res.status(404).json({ error: 'User not found' });
      }

      // Build update fields
      const updateFields = [];
      const values = [];

      if (req.body.firstName) {
        updateFields.push('first_name = ?');
        values.push(req.body.firstName);
      }

      if (req.body.lastName) {
        updateFields.push('last_name = ?');
        values.push(req.body.lastName);
      }

      if (req.body.email) {
        // Check if email is already in use by another user
        const emailCheck = await query('SELECT * FROM users WHERE email = ? AND user_id != ?', [req.body.email, req.params.id]);
        if (emailCheck.length > 0) {
          return res.status(400).json({ error: 'Email is already in use' });
        }

        updateFields.push('email = ?');
        values.push(req.body.email);
      }

      if (req.body.phone) {
        updateFields.push('phone = ?');
        values.push(req.body.phone);
      }

      if (req.body.role) {
        updateFields.push('role = ?');
        values.push(req.body.role);
      }

      // If no fields to update
      if (updateFields.length === 0) {
        return res.status(400).json({ error: 'No valid fields to update' });
      }

      // Add user ID to values array for WHERE clause
      values.push(req.params.id);

      // Update user
      await query(
        `UPDATE users SET ${updateFields.join(', ')} WHERE user_id = ?`,
        values
      );

      // Get updated user
      const updatedUsers = await query(
        'SELECT user_id, email, first_name, last_name, phone, role FROM users WHERE user_id = ?',
        [req.params.id]
      );

      const updatedUser = updatedUsers[0];

      res.json({
        message: 'User updated successfully',
        user: {
          id: updatedUser.user_id,
          email: updatedUser.email,
          firstName: updatedUser.first_name,
          lastName: updatedUser.last_name,
          phone: updatedUser.phone,
          role: updatedUser.role
        }
      });
    } catch (error) {
      console.error('Error updating user:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   PUT /api/users/:id/password
 * @desc    Update user password
 * @access  Private (Admin or own user)
 */
router.put(
  '/:id/password',
  [
    auth,
    body('currentPassword').exists().withMessage('Current password is required'),
    body('newPassword').isLength({ min: 6 }).withMessage('New password must be at least 6 characters long')
  ],
  async (req, res) => {
    // Check if user is updating their own password
    if (req.user.id !== req.params.id) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { currentPassword, newPassword } = req.body;

    try {
      // Get user with password
      const users = await query('SELECT * FROM users WHERE user_id = ?', [req.params.id]);
      if (users.length === 0) {
        return res.status(404).json({ error: 'User not found' });
      }

      const user = users[0];

      // Verify current password
      const isMatch = await bcrypt.compare(currentPassword, user.password_hash);
      if (!isMatch) {
        return res.status(400).json({ error: 'Current password is incorrect' });
      }

      // Hash new password
      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(newPassword, salt);

      // Update password
      await query(
        'UPDATE users SET password_hash = ? WHERE user_id = ?',
        [passwordHash, req.params.id]
      );

      res.json({ message: 'Password updated successfully' });
    } catch (error) {
      console.error('Error updating password:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   DELETE /api/users/:id
 * @desc    Delete user
 * @access  Private (Admin only)
 */
router.delete('/:id', [auth, role(['admin'])], async (req, res) => {
  try {
    // Check if user exists
    const users = await query('SELECT * FROM users WHERE user_id = ?', [req.params.id]);
    if (users.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Prevent deleting the last admin
    if (users[0].role === 'admin') {
      const adminCount = await query('SELECT COUNT(*) as count FROM users WHERE role = "admin"');
      if (adminCount[0].count <= 1) {
        return res.status(400).json({ error: 'Cannot delete the last administrator' });
      }
    }

    // Delete user
    await query('DELETE FROM users WHERE user_id = ?', [req.params.id]);

    res.json({ message: 'User deleted successfully' });
  } catch (error) {
    console.error('Error deleting user:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;