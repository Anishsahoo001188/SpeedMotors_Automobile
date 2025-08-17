/**
 * Service Routes
 * Handles service appointments, repairs, and maintenance
 */

const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const { v4: uuidv4 } = require('uuid');

// Import email service
const emailService = require('../../services/emailService');

// Import database connection
const { query, transaction } = require('../../../database/config');

// Import middleware
const auth = require('../middleware/auth.middleware');
const role = require('../middleware/role.middleware');

/**
 * @route   GET /api/service/appointments
 * @desc    Get all service appointments
 * @access  Private (Admin, Service)
 */
router.get('/appointments', [auth, role(['admin', 'service', 'customer'])], async (req, res) => {
  try {
    // Get query parameters for filtering
    const { status, date, customerId, vehicleId } = req.query;

    // Build WHERE clause
    let whereClause = '';
    const whereParams = [];
    const conditions = [];

    if (status) {
      conditions.push('a.status = ?');
      whereParams.push(status);
    }

    if (date) {
      conditions.push('DATE(a.appointment_date) = DATE(?)');
      whereParams.push(date);
    }

    if (customerId) {
      conditions.push('a.customer_id = ?');
      whereParams.push(customerId);
    }

    if (vehicleId) {
      conditions.push('a.vehicle_id = ?');
      whereParams.push(vehicleId);
    }

    if (conditions.length > 0) {
      whereClause = `WHERE ${conditions.join(' AND ')}`;
    }

    const appointments = await query(`
      SELECT a.*, 
        c.first_name as customer_first_name, c.last_name as customer_last_name,
        u.first_name as technician_first_name, u.last_name as technician_last_name,
        v.make, v.model, v.year, v.vin
      FROM service_jobs a
      LEFT JOIN customers cu ON a.customer_id = cu.customer_id
      LEFT JOIN users c ON cu.user_id = c.user_id
      LEFT JOIN users u ON a.technician_id = u.user_id
      LEFT JOIN vehicles v ON a.vehicle_id = v.vehicle_id
      ${whereClause}
      ORDER BY a.scheduled_date DESC
    `, whereParams);

    res.json(appointments.map(appointment => ({
      id: appointment.job_id,
      customer: {
        id: appointment.customer_id,
        name: `${appointment.customer_first_name || ''} ${appointment.customer_last_name || ''}`.trim()
      },
      vehicle: appointment.vehicle_id ? {
        id: appointment.vehicle_id,
        name: `${appointment.year} ${appointment.make} ${appointment.model}`,
        vin: appointment.vin
      } : null,
      technician: appointment.technician_id ? {
        id: appointment.technician_id,
        name: `${appointment.technician_first_name} ${appointment.technician_last_name}`
      } : null,
      appointmentDate: appointment.scheduled_date,
      serviceType: appointment.job_type,
      status: appointment.status,
      notes: appointment.description,
      createdAt: appointment.created_at,
      updatedAt: appointment.updated_at
    })));
  } catch (error) {
    console.error('Error fetching appointments:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   GET /api/service/appointments/:id
 * @desc    Get service appointment by ID
 * @access  Private (Admin, Service)
 */
router.get('/appointments/:id', [auth, role(['admin', 'service', 'customer'])], async (req, res) => {
  try {
    const appointments = await query(`
      SELECT a.*, 
        c.first_name as customer_first_name, c.last_name as customer_last_name,
        c.email as customer_email, c.phone as customer_phone,
        u.first_name as technician_first_name, u.last_name as technician_last_name,
        v.make, v.model, v.year, v.vin, v.color
      FROM service_jobs a
      LEFT JOIN customers cu ON a.customer_id = cu.customer_id
      LEFT JOIN users c ON cu.user_id = c.user_id
      LEFT JOIN users u ON a.technician_id = u.user_id
      LEFT JOIN vehicles v ON a.vehicle_id = v.vehicle_id
      WHERE a.job_id = ?
    `, [req.params.id]);

    if (appointments.length === 0) {
      return res.status(404).json({ error: 'Appointment not found' });
    }

    const appointment = appointments[0];

    // Get service items for this appointment
    const serviceItems = await query(
      'SELECT * FROM service_items WHERE job_id = ?',
      [req.params.id]
    );

    // Get parts used for this appointment
    const partsUsed = await query(`
      SELECT p.*, i.quantity, i.price as charged_price
      FROM service_parts p
      JOIN parts i ON p.part_id = i.part_id
      WHERE p.service_item_id IN (SELECT item_id FROM service_items WHERE job_id = ?)
    `, [req.params.id]);

    res.json({
      id: appointment.job_id,
      customer: {
        id: appointment.customer_id,
        name: `${appointment.customer_first_name || ''} ${appointment.customer_last_name || ''}`.trim(),
        email: appointment.customer_email,
        phone: appointment.customer_phone
      },
      vehicle: appointment.vehicle_id ? {
        id: appointment.vehicle_id,
        year: appointment.year,
        make: appointment.make,
        model: appointment.model,
        vin: appointment.vin,
        color: appointment.color
      } : null,
      technician: appointment.technician_id ? {
        id: appointment.technician_id,
        name: `${appointment.technician_first_name} ${appointment.technician_last_name}`
      } : null,
      appointmentDate: appointment.scheduled_date,
      serviceType: appointment.job_type,
      status: appointment.status,
      notes: appointment.description,
      serviceItems: serviceItems.map(item => ({
        id: item.service_item_id,
        description: item.description,
        laborHours: item.labor_hours,
        price: item.price,
        status: item.status
      })),
      partsUsed: partsUsed.map(part => ({
        id: part.part_id,
        name: part.name,
        partNumber: part.part_number,
        quantity: part.quantity,
        price: part.charged_price
      })),
      totalPrice: appointment.total_price,
      createdAt: appointment.created_at,
      updatedAt: appointment.updated_at
    });
  } catch (error) {
    console.error('Error fetching appointment:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   POST /api/service/appointments
 * @desc    Create a new service appointment
 * @access  Private (Admin, Service)
 */
router.post(
  '/appointments',
  [
    auth,
    role(['admin', 'service']),
    body('customerId').notEmpty().withMessage('Customer ID is required'),
    body('vehicleId').notEmpty().withMessage('Vehicle ID is required'),
    body('appointmentDate').isISO8601().withMessage('Valid appointment date is required'),
    body('serviceType').notEmpty().withMessage('Service type is required'),
    body('notes').optional(),
    body('technicianId').optional()
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { customerId, vehicleId, appointmentDate, serviceType, notes, technicianId } = req.body;

    try {
      // Check if customer exists
      const customers = await query('SELECT * FROM customers WHERE customer_id = ?', [customerId]);
      if (customers.length === 0) {
        return res.status(404).json({ error: 'Customer not found' });
      }

      // Check if vehicle exists
      const vehicles = await query('SELECT * FROM vehicles WHERE vehicle_id = ?', [vehicleId]);
      if (vehicles.length === 0) {
        return res.status(404).json({ error: 'Vehicle not found' });
      }

      // Check if technician exists if provided
      if (technicianId) {
        const technicians = await query(
          'SELECT * FROM users WHERE user_id = ? AND role IN ("admin", "service")',
          [technicianId]
        );
        if (technicians.length === 0) {
          return res.status(404).json({ error: 'Technician not found' });
        }
      }

      // Generate appointment ID
      const appointmentId = uuidv4();

      // Insert new appointment
      await query(
        `INSERT INTO service_appointments 
        (appointment_id, customer_id, vehicle_id, technician_id, appointment_date, service_type, status, notes) 
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          appointmentId,
          customerId,
          vehicleId,
          technicianId || null,
          appointmentDate,
          serviceType,
          'scheduled',
          notes || null
        ]
      );

      // Get the created appointment
      const appointments = await query(`
        SELECT a.*, 
          c.first_name as customer_first_name, c.last_name as customer_last_name,
          u.first_name as technician_first_name, u.last_name as technician_last_name,
          v.make, v.model, v.year, v.vin
        FROM service_appointments a
        LEFT JOIN customers cu ON a.customer_id = cu.customer_id
        LEFT JOIN users c ON cu.user_id = c.user_id
        LEFT JOIN users u ON a.technician_id = u.user_id
        LEFT JOIN vehicles v ON a.vehicle_id = v.vehicle_id
        WHERE a.appointment_id = ?
      `, [appointmentId]);

      const appointment = appointments[0];

      // Send confirmation email
      try {
        // Get customer email
        const customerData = await query('SELECT email FROM users u JOIN customers c ON u.user_id = c.user_id WHERE c.customer_id = ?', [customerId]);
        
        if (customerData.length > 0 && customerData[0].email) {
          // Prepare data for email
          const emailData = {
            id: appointment.appointment_id,
            name: `${appointment.customer_first_name || ''} ${appointment.customer_last_name || ''}`.trim(),
            email: customerData[0].email,
            serviceType: appointment.service_type,
            date: new Date(appointment.appointment_date).toLocaleDateString(),
            time: new Date(appointment.appointment_date).toLocaleTimeString(),
            notes: appointment.notes || 'None provided'
          };
          
          // Send email asynchronously (don't await to avoid delaying response)
          emailService.sendAppointmentConfirmation(emailData)
            .then(result => {
              console.log('Appointment confirmation email sent:', result);
            })
            .catch(err => {
              console.error('Failed to send appointment confirmation email:', err);
            });
        }
      } catch (emailError) {
        // Log error but don't fail the appointment creation
        console.error('Error sending confirmation email:', emailError);
      }

      res.status(201).json({
        message: 'Appointment created successfully',
        appointment: {
          id: appointment.appointment_id,
          customer: {
            id: appointment.customer_id,
            name: `${appointment.customer_first_name || ''} ${appointment.customer_last_name || ''}`.trim()
          },
          vehicle: {
            id: appointment.vehicle_id,
            name: `${appointment.year} ${appointment.make} ${appointment.model}`,
            vin: appointment.vin
          },
          technician: appointment.technician_id ? {
            id: appointment.technician_id,
            name: `${appointment.technician_first_name} ${appointment.technician_last_name}`
          } : null,
          appointmentDate: appointment.appointment_date,
          serviceType: appointment.service_type,
          status: appointment.status,
          notes: appointment.notes,
          createdAt: appointment.created_at,
          updatedAt: appointment.updated_at
        }
      });
    } catch (error) {
      console.error('Error creating appointment:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   PUT /api/service/appointments/:id
 * @desc    Update a service appointment
 * @access  Private (Admin, Service)
 */
router.put(
  '/appointments/:id',
  [
    auth,
    role(['admin', 'service']),
    body('appointmentDate').optional().isISO8601().withMessage('Valid appointment date is required'),
    body('serviceType').optional(),
    body('status').optional().isIn(['scheduled', 'in_progress', 'completed', 'cancelled'])
      .withMessage('Invalid status'),
    body('notes').optional(),
    body('technicianId').optional(),
    body('totalPrice').optional().isFloat({ min: 0 }).withMessage('Valid total price is required')
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { appointmentDate, serviceType, status, notes, technicianId, totalPrice } = req.body;

    try {
      // Check if appointment exists
      const appointments = await query('SELECT * FROM service_appointments WHERE appointment_id = ?', [req.params.id]);
      if (appointments.length === 0) {
        return res.status(404).json({ error: 'Appointment not found' });
      }

      // Check if technician exists if provided
      if (technicianId) {
        const technicians = await query(
          'SELECT * FROM users WHERE user_id = ? AND role IN ("admin", "service")',
          [technicianId]
        );
        if (technicians.length === 0) {
          return res.status(404).json({ error: 'Technician not found' });
        }
      }

      // Build update fields
      const updateFields = [];
      const values = [];

      if (appointmentDate) {
        updateFields.push('appointment_date = ?');
        values.push(appointmentDate);
      }

      if (serviceType) {
        updateFields.push('service_type = ?');
        values.push(serviceType);
      }

      if (status) {
        updateFields.push('status = ?');
        values.push(status);
      }

      if (notes !== undefined) {
        updateFields.push('notes = ?');
        values.push(notes || null);
      }

      if (technicianId !== undefined) {
        updateFields.push('technician_id = ?');
        values.push(technicianId || null);
      }

      if (totalPrice !== undefined) {
        updateFields.push('total_price = ?');
        values.push(totalPrice || 0);
      }

      // If no fields to update
      if (updateFields.length === 0) {
        return res.status(400).json({ error: 'No valid fields to update' });
      }

      // Add appointment ID to values array for WHERE clause
      values.push(req.params.id);

      // Update appointment
      await query(
        `UPDATE service_appointments SET ${updateFields.join(', ')} WHERE appointment_id = ?`,
        values
      );

      // Get updated appointment
      const updatedAppointments = await query(`
        SELECT a.*, 
          c.first_name as customer_first_name, c.last_name as customer_last_name,
          u.first_name as technician_first_name, u.last_name as technician_last_name,
          v.make, v.model, v.year, v.vin
        FROM service_appointments a
        LEFT JOIN customers cu ON a.customer_id = cu.customer_id
        LEFT JOIN users c ON cu.user_id = c.user_id
        LEFT JOIN users u ON a.technician_id = u.user_id
        LEFT JOIN vehicles v ON a.vehicle_id = v.vehicle_id
        WHERE a.appointment_id = ?
      `, [req.params.id]);

      const updatedAppointment = updatedAppointments[0];

      res.json({
        message: 'Appointment updated successfully',
        appointment: {
          id: updatedAppointment.appointment_id,
          customer: {
            id: updatedAppointment.customer_id,
            name: `${updatedAppointment.customer_first_name || ''} ${updatedAppointment.customer_last_name || ''}`.trim()
          },
          vehicle: {
            id: updatedAppointment.vehicle_id,
            name: `${updatedAppointment.year} ${updatedAppointment.make} ${updatedAppointment.model}`,
            vin: updatedAppointment.vin
          },
          technician: updatedAppointment.technician_id ? {
            id: updatedAppointment.technician_id,
            name: `${updatedAppointment.technician_first_name} ${updatedAppointment.technician_last_name}`
          } : null,
          appointmentDate: updatedAppointment.appointment_date,
          serviceType: updatedAppointment.service_type,
          status: updatedAppointment.status,
          notes: updatedAppointment.notes,
          totalPrice: updatedAppointment.total_price,
          createdAt: updatedAppointment.created_at,
          updatedAt: updatedAppointment.updated_at
        }
      });
    } catch (error) {
      console.error('Error updating appointment:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   POST /api/service/appointments/:id/items
 * @desc    Add service item to appointment
 * @access  Private (Admin, Service)
 */
router.post(
  '/appointments/:id/items',
  [
    auth,
    role(['admin', 'service']),
    body('description').notEmpty().withMessage('Description is required'),
    body('laborHours').isFloat({ min: 0 }).withMessage('Valid labor hours is required'),
    body('price').isFloat({ min: 0 }).withMessage('Valid price is required'),
    body('status').optional().isIn(['pending', 'in_progress', 'completed'])
      .withMessage('Invalid status')
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { description, laborHours, price, status } = req.body;

    try {
      // Check if appointment exists
      const appointments = await query('SELECT * FROM service_appointments WHERE appointment_id = ?', [req.params.id]);
      if (appointments.length === 0) {
        return res.status(404).json({ error: 'Appointment not found' });
      }

      // Generate service item ID
      const serviceItemId = uuidv4();

      // Insert new service item
      await query(
        `INSERT INTO service_items 
        (service_item_id, appointment_id, description, labor_hours, price, status) 
        VALUES (?, ?, ?, ?, ?, ?)`,
        [serviceItemId, req.params.id, description, laborHours, price, status || 'pending']
      );

      // Get the created service item
      const serviceItems = await query('SELECT * FROM service_items WHERE service_item_id = ?', [serviceItemId]);
      const serviceItem = serviceItems[0];

      // Update appointment total price
      await query(
        `UPDATE service_appointments SET 
        total_price = COALESCE(total_price, 0) + ? 
        WHERE appointment_id = ?`,
        [price, req.params.id]
      );

      res.status(201).json({
        message: 'Service item added successfully',
        serviceItem: {
          id: serviceItem.service_item_id,
          appointmentId: serviceItem.appointment_id,
          description: serviceItem.description,
          laborHours: serviceItem.labor_hours,
          price: serviceItem.price,
          status: serviceItem.status,
          createdAt: serviceItem.created_at,
          updatedAt: serviceItem.updated_at
        }
      });
    } catch (error) {
      console.error('Error adding service item:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   POST /api/service/appointments/:id/parts
 * @desc    Add part to service appointment
 * @access  Private (Admin, Service)
 */
router.post(
  '/appointments/:id/parts',
  [
    auth,
    role(['admin', 'service']),
    body('partId').notEmpty().withMessage('Part ID is required'),
    body('quantity').isInt({ min: 1 }).withMessage('Valid quantity is required'),
    body('price').optional().isFloat({ min: 0 }).withMessage('Valid price is required')
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { partId, quantity, price } = req.body;

    try {
      // Use transaction to ensure data consistency
      await transaction(async (connection) => {
        // Check if appointment exists
        const appointments = await connection.query(
          'SELECT * FROM service_appointments WHERE appointment_id = ?',
          [req.params.id]
        );
        if (appointments[0].length === 0) {
          throw new Error('Appointment not found');
        }

        // Check if part exists and has enough inventory
        const parts = await connection.query('SELECT * FROM parts WHERE part_id = ?', [partId]);
        if (parts[0].length === 0) {
          throw new Error('Part not found');
        }

        const part = parts[0][0];
        if (part.stock_quantity < quantity) {
          throw new Error('Not enough parts in inventory');
        }

        // Check if part already added to this appointment
        const existingParts = await connection.query(
          'SELECT * FROM service_parts WHERE appointment_id = ? AND part_id = ?',
          [req.params.id, partId]
        );

        let partPrice = price || part.price;
        let totalPartPrice = partPrice * quantity;

        if (existingParts[0].length > 0) {
          // Update existing service part record
          await connection.query(
            'UPDATE service_parts SET quantity = quantity + ? WHERE appointment_id = ? AND part_id = ?',
            [quantity, req.params.id, partId]
          );
        } else {
          // Insert new service part record
          await connection.query(
            'INSERT INTO service_parts (appointment_id, part_id, quantity, price) VALUES (?, ?, ?, ?)',
            [req.params.id, partId, quantity, partPrice]
          );
        }

        // Update part inventory
        await connection.query(
          'UPDATE parts SET stock_quantity = stock_quantity - ? WHERE part_id = ?',
          [quantity, partId]
        );

        // Update appointment total price
        await connection.query(
          'UPDATE service_appointments SET total_price = COALESCE(total_price, 0) + ? WHERE appointment_id = ?',
          [totalPartPrice, req.params.id]
        );

        // Get updated service part record
        const updatedParts = await connection.query(`
          SELECT sp.*, p.name, p.part_number
          FROM service_parts sp
          JOIN parts p ON sp.part_id = p.part_id
          WHERE sp.appointment_id = ? AND sp.part_id = ?
        `, [req.params.id, partId]);

        const updatedPart = updatedParts[0][0];

        return {
          message: 'Part added to service successfully',
          part: {
            id: updatedPart.part_id,
            name: updatedPart.name,
            partNumber: updatedPart.part_number,
            quantity: updatedPart.quantity,
            price: updatedPart.price
          }
        };
      }).then(result => {
        res.status(201).json(result);
      }).catch(error => {
        res.status(400).json({ error: error.message });
      });
    } catch (error) {
      console.error('Error adding part to service:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   GET /api/service/history/:vehicleId
 * @desc    Get service history for a vehicle
 * @access  Private (Admin, Service, Customer)
 */
router.get('/history/:vehicleId', [auth], async (req, res) => {
  try {
    // Check if vehicle exists
    const vehicles = await query('SELECT * FROM vehicles WHERE vehicle_id = ?', [req.params.vehicleId]);
    if (vehicles.length === 0) {
      return res.status(404).json({ error: 'Vehicle not found' });
    }

    // If user is a customer, verify they own the vehicle
    if (req.user.role === 'customer') {
      const customerVehicles = await query(`
        SELECT cv.* FROM customer_vehicles cv
        JOIN customers c ON cv.customer_id = c.customer_id
        WHERE cv.vehicle_id = ? AND c.user_id = ?
      `, [req.params.vehicleId, req.user.id]);

      if (customerVehicles.length === 0) {
        return res.status(403).json({ error: 'Not authorized to view this vehicle\'s service history' });
      }
    }

    // Get service history
    const serviceHistory = await query(`
      SELECT a.*, 
        c.first_name as customer_first_name, c.last_name as customer_last_name,
        u.first_name as technician_first_name, u.last_name as technician_last_name
      FROM service_appointments a
      LEFT JOIN customers cu ON a.customer_id = cu.customer_id
      LEFT JOIN users c ON cu.user_id = c.user_id
      LEFT JOIN users u ON a.technician_id = u.user_id
      WHERE a.vehicle_id = ? AND a.status = 'completed'
      ORDER BY a.appointment_date DESC
    `, [req.params.vehicleId]);

    // Get service items for each appointment
    const appointments = await Promise.all(serviceHistory.map(async (appointment) => {
      const serviceItems = await query(
        'SELECT * FROM service_items WHERE appointment_id = ?',
        [appointment.appointment_id]
      );

      const partsUsed = await query(`
        SELECT p.*, sp.quantity, sp.price as charged_price
        FROM service_parts sp
        JOIN parts p ON sp.part_id = p.part_id
        WHERE sp.appointment_id = ?
      `, [appointment.appointment_id]);

      return {
        id: appointment.appointment_id,
        customer: {
          id: appointment.customer_id,
          name: `${appointment.customer_first_name || ''} ${appointment.customer_last_name || ''}`.trim()
        },
        technician: appointment.technician_id ? {
          id: appointment.technician_id,
          name: `${appointment.technician_first_name} ${appointment.technician_last_name}`
        } : null,
        appointmentDate: appointment.appointment_date,
        serviceType: appointment.service_type,
        status: appointment.status,
        notes: appointment.notes,
        serviceItems: serviceItems.map(item => ({
          id: item.service_item_id,
          description: item.description,
          laborHours: item.labor_hours,
          price: item.price,
          status: item.status
        })),
        partsUsed: partsUsed.map(part => ({
          id: part.part_id,
          name: part.name,
          partNumber: part.part_number,
          quantity: part.quantity,
          price: part.charged_price
        })),
        totalPrice: appointment.total_price,
        createdAt: appointment.created_at,
        updatedAt: appointment.updated_at
      };
    }));

    res.json(appointments);
  } catch (error) {
    console.error('Error fetching service history:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;