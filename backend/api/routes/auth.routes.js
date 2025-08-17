/**
 * Authentication Routes
 * Handles user registration, login, and token management
 */

const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');

// Import database connection
const { query } = require('../../../database/config');

// Flag to track database availability
let isDatabaseAvailable = true;

// Function to handle database errors
const handleDatabaseError = (res, error) => {
  console.error('Database error:', error.message);
  isDatabaseAvailable = false;
  return res.status(503).json({ 
    error: 'Database service unavailable', 
    message: 'The database is currently unavailable. Please try again later.'
  });
};

// Import middleware
const auth = require('../middleware/auth.middleware');

/**
 * @route   POST /api/auth/register
 * @desc    Register a new user
 * @access  Public
 */
router.post(
  '/register',
  [
    // Validation middleware
    body('email').isEmail().withMessage('Please provide a valid email'),
    body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters long'),
    body('firstName').notEmpty().withMessage('First name is required'),
    body('lastName').notEmpty().withMessage('Last name is required'),
    body('role').isIn(['admin', 'sales', 'service', 'customer']).withMessage('Invalid role')
  ],
  async (req, res) => {
    // Log the request body for debugging
    console.log('Registration request body:', req.body);
    
    // Check if database is available
    if (!isDatabaseAvailable) {
      return res.status(503).json({
        error: 'Database service unavailable',
        message: 'Registration is currently unavailable due to database maintenance. Please try again later.'
      });
    }
    
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      console.log('Validation errors:', errors.array());
      return res.status(400).json({ errors: errors.array() });
    }

    const { email, password, firstName, lastName, role } = req.body;
    const phone = req.body.phone || null; // Set phone to null if not provided

    try {
      // Check if user already exists
      const existingUsers = await query('SELECT * FROM users WHERE email = ?', [email]);
      if (existingUsers.length > 0) {
        return res.status(400).json({ error: 'User already exists with this email' });
      }

      // Hash password
      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(password, salt);

      // Generate user ID
      const userId = uuidv4();

      // Import transaction functions
      const { beginTransaction, commit, rollback } = require('../../../database/config');
      
      try {
        // Begin transaction
        await beginTransaction();
        
        // Insert new user
        await query(
          'INSERT INTO users (user_id, email, password_hash, first_name, last_name, phone, role) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [userId, email, passwordHash, firstName, lastName, phone, role]
        );

        // If user is a customer, create customer record
        if (role === 'customer') {
          const customerId = uuidv4();
          await query(
            'INSERT INTO customers (customer_id, user_id) VALUES (?, ?)',
            [customerId, userId]
          );
        }
        
        // Commit transaction
        await commit();
      } catch (error) {
        // Rollback transaction on error
        await rollback();
        throw error;
      }

      // Generate JWT token
      const payload = {
        user: {
          id: userId,
          role: role
        }
      };

      jwt.sign(
        payload,
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '24h' },
        (err, token) => {
          if (err) throw err;
          res.status(201).json({
            message: 'User registered successfully',
            token,
            user: {
              id: userId,
              email,
              firstName,
              lastName,
              role
            }
          });
        }
      );
    } catch (error) {
      console.error('Registration error:', error.message);
      res.status(500).json({ error: 'Server error during registration' });
    }
  }
);

/**
 * @route   POST /api/auth/login
 * @desc    Authenticate user & get token
 * @access  Public
 */
router.post(
  '/login',
  [
    // Validation middleware
    body('email').isEmail().withMessage('Please provide a valid email'),
    body('password').exists().withMessage('Password is required')
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { email, password } = req.body;

    try {
      // Check if user exists
      const users = await query('SELECT * FROM users WHERE email = ?', [email]);
      if (users.length === 0) {
        return res.status(400).json({ error: 'Invalid credentials' });
      }

      const user = users[0];

      // Verify password
      const isMatch = await bcrypt.compare(password, user.password_hash);
      if (!isMatch) {
        return res.status(400).json({ error: 'Invalid credentials' });
      }

      // Generate JWT token
      const payload = {
        user: {
          id: user.user_id,
          role: user.role
        }
      };

      jwt.sign(
        payload,
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '24h' },
        (err, token) => {
          if (err) throw err;
          res.json({
            token,
            user: {
              id: user.user_id,
              email: user.email,
              firstName: user.first_name,
              lastName: user.last_name,
              role: user.role
            }
          });
        }
      );
    } catch (error) {
      console.error('Login error:', error.message);
      res.status(500).json({ error: 'Server error during login' });
    }
  }
);

/**
 * @route   GET /api/auth/me
 * @desc    Get current user info
 * @access  Private
 */
router.get('/me', auth, async (req, res) => {
  try {
    const users = await query('SELECT user_id, email, first_name, last_name, phone, role FROM users WHERE user_id = ?', [req.user.id]);
    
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
      role: user.role
    });
  } catch (error) {
    console.error('Error fetching user:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   POST /api/auth/refresh
 * @desc    Refresh JWT token
 * @access  Private
 */
router.post('/refresh', auth, (req, res) => {
  try {
    // Generate new JWT token
    const payload = {
      user: {
        id: req.user.id,
        role: req.user.role
      }
    };

    jwt.sign(
      payload,
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' },
      (err, token) => {
        if (err) throw err;
        res.json({ token });
      }
    );
  } catch (error) {
    console.error('Token refresh error:', error.message);
    res.status(500).json({ error: 'Server error during token refresh' });
  }
});

module.exports = router;