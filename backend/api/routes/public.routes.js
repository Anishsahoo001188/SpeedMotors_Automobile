/**
 * Public Routes
 * Handles public-facing API endpoints that don't require authentication
 */

const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const { v4: uuidv4 } = require('uuid');

// Import email service
const emailService = require('../../services/emailService');

/**
 * @route   POST /api/public/appointments
 * @desc    Create a new service appointment request (public)
 * @access  Public
 */
router.post(
  '/appointments',
  [
    body('name').notEmpty().withMessage('Name is required'),
    body('email').isEmail().withMessage('Valid email is required'),
    body('phone').notEmpty().withMessage('Phone number is required'),
    body('serviceType').notEmpty().withMessage('Service type is required'),
    body('date').notEmpty().withMessage('Preferred date is required'),
    body('time').notEmpty().withMessage('Preferred time is required'),
    body('notes').optional()
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { name, email, phone, serviceType, date, time, notes } = req.body;

    try {
      // Generate appointment ID
      const appointmentId = uuidv4();
      
      // In a real implementation, you would save this to a database
      // For now, we'll just simulate success and send an email
      
      // Prepare data for email
      const appointmentData = {
        id: appointmentId,
        name,
        email,
        phone,
        serviceType,
        date,
        time,
        notes: notes || 'None provided'
      };
      
      // Send confirmation email
      const emailResult = await emailService.sendAppointmentConfirmation(appointmentData);
      
      // Return success response
      res.status(201).json({
        success: true,
        message: 'Appointment request received successfully',
        data: {
          appointmentId,
          emailSent: emailResult.success
        }
      });
    } catch (error) {
      console.error('Error creating appointment request:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to create appointment request',
        error: error.message
      });
    }
  }
);

module.exports = router;