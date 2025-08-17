const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const { v4: uuidv4 } = require('uuid');
const emailService = require('../services/emailService');

// In-memory storage for appointments (replace with database in production)
let appointments = [];

/**
 * @route POST /api/appointments
 * @desc Create a new service appointment and send confirmation email
 * @access Public
 */
router.post('/', [
  // Validate request body
  body('name').notEmpty().withMessage('Name is required'),
  body('email').isEmail().withMessage('Valid email is required'),
  body('phone').notEmpty().withMessage('Phone number is required'),
  body('serviceType').notEmpty().withMessage('Service type is required'),
  body('date').notEmpty().withMessage('Preferred date is required'),
  body('time').notEmpty().withMessage('Preferred time is required')
], async (req, res) => {
  // Check for validation errors
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  try {
    // Create appointment object
    const appointment = {
      id: uuidv4(),
      name: req.body.name,
      email: req.body.email,
      phone: req.body.phone,
      serviceType: req.body.serviceType,
      date: req.body.date,
      time: req.body.time,
      notes: req.body.notes || '',
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    // Save appointment (to database in production)
    appointments.push(appointment);

    // Send confirmation email
    const emailResult = await emailService.sendAppointmentConfirmation(appointment);

    // Return success response
    res.status(201).json({
      success: true,
      message: 'Appointment created successfully',
      data: {
        appointment,
        emailSent: emailResult.success
      }
    });
  } catch (error) {
    console.error('Error creating appointment:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create appointment',
      error: error.message
    });
  }
});

/**
 * @route GET /api/appointments/:id
 * @desc Get appointment by ID
 * @access Public
 */
router.get('/:id', (req, res) => {
  const appointment = appointments.find(a => a.id === req.params.id);
  
  if (!appointment) {
    return res.status(404).json({
      success: false,
      message: 'Appointment not found'
    });
  }

  res.json({
    success: true,
    data: appointment
  });
});

/**
 * @route PUT /api/appointments/:id/confirm
 * @desc Confirm an appointment
 * @access Public
 */
router.put('/:id/confirm', (req, res) => {
  const appointmentIndex = appointments.findIndex(a => a.id === req.params.id);
  
  if (appointmentIndex === -1) {
    return res.status(404).json({
      success: false,
      message: 'Appointment not found'
    });
  }

  // Update appointment status
  appointments[appointmentIndex].status = 'confirmed';
  appointments[appointmentIndex].confirmedAt = new Date().toISOString();

  res.json({
    success: true,
    message: 'Appointment confirmed successfully',
    data: appointments[appointmentIndex]
  });
});

module.exports = router;