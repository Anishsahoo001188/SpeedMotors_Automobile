/**
 * Customer Routes
 * Handles customer information and vehicles
 */

const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const { v4: uuidv4 } = require('uuid');

// Import database connection
const { query } = require('../../../database/config');

// Import middleware
const auth = require('../middleware/auth.middleware');
const role = require('../middleware/role.middleware');

/**
 * @route   GET /api/customers
 * @desc    Get all customers
 * @access  Private (Admin, Sales, Service)
 */
router.get('/', [auth, role(['admin', 'sales', 'service'])], async (req, res) => {
  try {
    // Get query parameters for filtering
    const { search, email, phone } = req.query;

    // Build WHERE clause
    let whereClause = '';
    const whereParams = [];
    const conditions = [];

    if (search) {
      conditions.push('(u.first_name LIKE ? OR u.last_name LIKE ? OR u.email LIKE ?)');
      whereParams.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    if (email) {
      conditions.push('u.email = ?');
      whereParams.push(email);
    }

    if (phone) {
      conditions.push('u.phone = ?');
      whereParams.push(phone);
    }

    if (conditions.length > 0) {
      whereClause = `WHERE ${conditions.join(' AND ')}`;
    }

    const customers = await query(`
      SELECT c.*, u.first_name, u.last_name, u.email, u.phone, u.created_at, u.updated_at,
        COUNT(cv.customer_vehicle_id) as vehicle_count
      FROM customers c
      JOIN users u ON c.user_id = u.user_id
      LEFT JOIN customer_vehicles cv ON c.customer_id = cv.customer_id
      ${whereClause}
      GROUP BY c.customer_id
      ORDER BY u.last_name, u.first_name
    `, whereParams);

    res.json(customers.map(customer => ({
      id: customer.customer_id,
      userId: customer.user_id,
      firstName: customer.first_name,
      lastName: customer.last_name,
      email: customer.email,
      phone: customer.phone,
      address: customer.address,
      city: customer.city,
      state: customer.state,
      zipCode: customer.zip_code,
      vehicleCount: customer.vehicle_count,
      createdAt: customer.created_at,
      updatedAt: customer.updated_at
    })));
  } catch (error) {
    console.error('Error fetching customers:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   GET /api/customers/:id
 * @desc    Get customer by ID
 * @access  Private (Admin, Sales, Service, Customer - self only)
 */
router.get('/:id', [auth], async (req, res) => {
  try {
    // Check if user is authorized to view this customer
    if (req.user.role === 'customer') {
      const customerCheck = await query(
        'SELECT * FROM customers WHERE customer_id = ? AND user_id = ?',
        [req.params.id, req.user.id]
      );
      if (customerCheck.length === 0) {
        return res.status(403).json({ error: 'Not authorized to view this customer' });
      }
    }

    const customers = await query(`
      SELECT c.*, u.first_name, u.last_name, u.email, u.phone, u.created_at, u.updated_at
      FROM customers c
      JOIN users u ON c.user_id = u.user_id
      WHERE c.customer_id = ?
    `, [req.params.id]);

    if (customers.length === 0) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const customer = customers[0];

    // Get customer vehicles
    const vehicles = await query(`
      SELECT cv.*, v.make, v.model, v.year, v.vin, v.color
      FROM customer_vehicles cv
      JOIN vehicles v ON cv.vehicle_id = v.vehicle_id
      WHERE cv.customer_id = ?
      ORDER BY cv.purchase_date DESC
    `, [req.params.id]);

    // Get service history
    const serviceHistory = await query(`
      SELECT a.appointment_id, a.appointment_date, a.service_type, a.status, a.total_price,
        v.make, v.model, v.year, v.vin
      FROM service_appointments a
      JOIN vehicles v ON a.vehicle_id = v.vehicle_id
      WHERE a.customer_id = ?
      ORDER BY a.appointment_date DESC
      LIMIT 10
    `, [req.params.id]);

    // Get sales history
    const salesHistory = await query(`
      SELECT s.sale_id, s.sale_date, s.sale_price, s.payment_method,
        v.make, v.model, v.year, v.vin
      FROM sales s
      JOIN vehicles v ON s.vehicle_id = v.vehicle_id
      WHERE s.customer_id = ?
      ORDER BY s.sale_date DESC
    `, [req.params.id]);

    res.json({
      id: customer.customer_id,
      userId: customer.user_id,
      firstName: customer.first_name,
      lastName: customer.last_name,
      email: customer.email,
      phone: customer.phone,
      address: customer.address,
      city: customer.city,
      state: customer.state,
      zipCode: customer.zip_code,
      vehicles: vehicles.map(vehicle => ({
        id: vehicle.customer_vehicle_id,
        vehicleId: vehicle.vehicle_id,
        make: vehicle.make,
        model: vehicle.model,
        year: vehicle.year,
        vin: vehicle.vin,
        color: vehicle.color,
        purchaseDate: vehicle.purchase_date,
        notes: vehicle.notes
      })),
      serviceHistory: serviceHistory.map(appointment => ({
        id: appointment.appointment_id,
        date: appointment.appointment_date,
        serviceType: appointment.service_type,
        status: appointment.status,
        totalPrice: appointment.total_price,
        vehicle: {
          make: appointment.make,
          model: appointment.model,
          year: appointment.year,
          vin: appointment.vin
        }
      })),
      salesHistory: salesHistory.map(sale => ({
        id: sale.sale_id,
        date: sale.sale_date,
        price: sale.sale_price,
        paymentMethod: sale.payment_method,
        vehicle: {
          make: sale.make,
          model: sale.model,
          year: sale.year,
          vin: sale.vin
        }
      })),
      createdAt: customer.created_at,
      updatedAt: customer.updated_at
    });
  } catch (error) {
    console.error('Error fetching customer:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   POST /api/customers
 * @desc    Create a new customer
 * @access  Private (Admin, Sales)
 */
router.post(
  '/',
  [
    auth,
    role(['admin', 'sales']),
    body('firstName').notEmpty().withMessage('First name is required'),
    body('lastName').notEmpty().withMessage('Last name is required'),
    body('email').isEmail().withMessage('Valid email is required'),
    body('phone').optional(),
    body('address').optional(),
    body('city').optional(),
    body('state').optional(),
    body('zipCode').optional(),
    body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters')
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { 
      firstName, lastName, email, phone, 
      address, city, state, zipCode, password 
    } = req.body;

    try {
      // Check if email already exists
      const existingUsers = await query('SELECT * FROM users WHERE email = ?', [email]);
      if (existingUsers.length > 0) {
        return res.status(400).json({ error: 'Email already in use' });
      }

      // Generate IDs
      const userId = uuidv4();
      const customerId = uuidv4();

      // Hash password
      const bcrypt = require('bcryptjs');
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(password, salt);

      // Use transaction to ensure data consistency
      const mysql = require('mysql2/promise');
      const pool = mysql.createPool({
        host: process.env.DB_HOST,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0
      });

      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();

        // Insert user
        await connection.query(
          `INSERT INTO users 
          (user_id, first_name, last_name, email, phone, password, role) 
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [userId, firstName, lastName, email, phone || null, hashedPassword, 'customer']
        );

        // Insert customer
        await connection.query(
          `INSERT INTO customers 
          (customer_id, user_id, address, city, state, zip_code) 
          VALUES (?, ?, ?, ?, ?, ?)`,
          [customerId, userId, address || null, city || null, state || null, zipCode || null]
        );

        await connection.commit();

        // Get the created customer
        const [customers] = await connection.query(`
          SELECT c.*, u.first_name, u.last_name, u.email, u.phone, u.created_at, u.updated_at
          FROM customers c
          JOIN users u ON c.user_id = u.user_id
          WHERE c.customer_id = ?
        `, [customerId]);

        const customer = customers[0];

        res.status(201).json({
          message: 'Customer created successfully',
          customer: {
            id: customer.customer_id,
            userId: customer.user_id,
            firstName: customer.first_name,
            lastName: customer.last_name,
            email: customer.email,
            phone: customer.phone,
            address: customer.address,
            city: customer.city,
            state: customer.state,
            zipCode: customer.zip_code,
            createdAt: customer.created_at,
            updatedAt: customer.updated_at
          }
        });
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    } catch (error) {
      console.error('Error creating customer:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   PUT /api/customers/:id
 * @desc    Update a customer
 * @access  Private (Admin, Sales, Customer - self only)
 */
router.put(
  '/:id',
  [
    auth,
    body('firstName').optional(),
    body('lastName').optional(),
    body('email').optional().isEmail().withMessage('Valid email is required'),
    body('phone').optional(),
    body('address').optional(),
    body('city').optional(),
    body('state').optional(),
    body('zipCode').optional()
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { 
      firstName, lastName, email, phone, 
      address, city, state, zipCode 
    } = req.body;

    try {
      // Check if customer exists
      const customers = await query(
        'SELECT c.*, u.user_id FROM customers c JOIN users u ON c.user_id = u.user_id WHERE c.customer_id = ?',
        [req.params.id]
      );
      if (customers.length === 0) {
        return res.status(404).json({ error: 'Customer not found' });
      }

      const customer = customers[0];

      // Check if user is authorized to update this customer
      if (req.user.role === 'customer' && req.user.id !== customer.user_id) {
        return res.status(403).json({ error: 'Not authorized to update this customer' });
      }

      // Check if email already exists if changing it
      if (email && email !== customer.email) {
        const existingUsers = await query(
          'SELECT * FROM users WHERE email = ? AND user_id != ?',
          [email, customer.user_id]
        );
        if (existingUsers.length > 0) {
          return res.status(400).json({ error: 'Email already in use' });
        }
      }

      // Build update fields for user
      const userUpdateFields = [];
      const userValues = [];

      if (firstName) {
        userUpdateFields.push('first_name = ?');
        userValues.push(firstName);
      }

      if (lastName) {
        userUpdateFields.push('last_name = ?');
        userValues.push(lastName);
      }

      if (email) {
        userUpdateFields.push('email = ?');
        userValues.push(email);
      }

      if (phone !== undefined) {
        userUpdateFields.push('phone = ?');
        userValues.push(phone || null);
      }

      // Build update fields for customer
      const customerUpdateFields = [];
      const customerValues = [];

      if (address !== undefined) {
        customerUpdateFields.push('address = ?');
        customerValues.push(address || null);
      }

      if (city !== undefined) {
        customerUpdateFields.push('city = ?');
        customerValues.push(city || null);
      }

      if (state !== undefined) {
        customerUpdateFields.push('state = ?');
        customerValues.push(state || null);
      }

      if (zipCode !== undefined) {
        customerUpdateFields.push('zip_code = ?');
        customerValues.push(zipCode || null);
      }

      // Use transaction to ensure data consistency
      const mysql = require('mysql2/promise');
      const pool = mysql.createPool({
        host: process.env.DB_HOST,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0
      });

      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();

        // Update user if there are fields to update
        if (userUpdateFields.length > 0) {
          userValues.push(customer.user_id);
          await connection.query(
            `UPDATE users SET ${userUpdateFields.join(', ')} WHERE user_id = ?`,
            userValues
          );
        }

        // Update customer if there are fields to update
        if (customerUpdateFields.length > 0) {
          customerValues.push(req.params.id);
          await connection.query(
            `UPDATE customers SET ${customerUpdateFields.join(', ')} WHERE customer_id = ?`,
            customerValues
          );
        }

        await connection.commit();

        // Get updated customer
        const [updatedCustomers] = await connection.query(`
          SELECT c.*, u.first_name, u.last_name, u.email, u.phone, u.created_at, u.updated_at
          FROM customers c
          JOIN users u ON c.user_id = u.user_id
          WHERE c.customer_id = ?
        `, [req.params.id]);

        const updatedCustomer = updatedCustomers[0];

        res.json({
          message: 'Customer updated successfully',
          customer: {
            id: updatedCustomer.customer_id,
            userId: updatedCustomer.user_id,
            firstName: updatedCustomer.first_name,
            lastName: updatedCustomer.last_name,
            email: updatedCustomer.email,
            phone: updatedCustomer.phone,
            address: updatedCustomer.address,
            city: updatedCustomer.city,
            state: updatedCustomer.state,
            zipCode: updatedCustomer.zip_code,
            createdAt: updatedCustomer.created_at,
            updatedAt: updatedCustomer.updated_at
          }
        });
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    } catch (error) {
      console.error('Error updating customer:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   POST /api/customers/:id/vehicles
 * @desc    Add a vehicle to a customer
 * @access  Private (Admin, Sales)
 */
router.post(
  '/:id/vehicles',
  [
    auth,
    role(['admin', 'sales']),
    body('vehicleId').notEmpty().withMessage('Vehicle ID is required'),
    body('purchaseDate').isISO8601().withMessage('Valid purchase date is required'),
    body('notes').optional()
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { vehicleId, purchaseDate, notes } = req.body;

    try {
      // Check if customer exists
      const customers = await query('SELECT * FROM customers WHERE customer_id = ?', [req.params.id]);
      if (customers.length === 0) {
        return res.status(404).json({ error: 'Customer not found' });
      }

      // Check if vehicle exists
      const vehicles = await query('SELECT * FROM vehicles WHERE vehicle_id = ?', [vehicleId]);
      if (vehicles.length === 0) {
        return res.status(404).json({ error: 'Vehicle not found' });
      }

      // Check if vehicle is already assigned to this customer
      const existingVehicles = await query(
        'SELECT * FROM customer_vehicles WHERE customer_id = ? AND vehicle_id = ?',
        [req.params.id, vehicleId]
      );
      if (existingVehicles.length > 0) {
        return res.status(400).json({ error: 'Vehicle already assigned to this customer' });
      }

      // Generate customer vehicle ID
      const customerVehicleId = uuidv4();

      // Insert customer vehicle
      await query(
        'INSERT INTO customer_vehicles (customer_vehicle_id, customer_id, vehicle_id, purchase_date, notes) VALUES (?, ?, ?, ?, ?)',
        [customerVehicleId, req.params.id, vehicleId, purchaseDate, notes || null]
      );

      // Get the created customer vehicle
      const customerVehicles = await query(`
        SELECT cv.*, v.make, v.model, v.year, v.vin, v.color
        FROM customer_vehicles cv
        JOIN vehicles v ON cv.vehicle_id = v.vehicle_id
        WHERE cv.customer_vehicle_id = ?
      `, [customerVehicleId]);

      const customerVehicle = customerVehicles[0];

      res.status(201).json({
        message: 'Vehicle added to customer successfully',
        vehicle: {
          id: customerVehicle.customer_vehicle_id,
          vehicleId: customerVehicle.vehicle_id,
          make: customerVehicle.make,
          model: customerVehicle.model,
          year: customerVehicle.year,
          vin: customerVehicle.vin,
          color: customerVehicle.color,
          purchaseDate: customerVehicle.purchase_date,
          notes: customerVehicle.notes
        }
      });
    } catch (error) {
      console.error('Error adding vehicle to customer:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   GET /api/customers/:id/vehicles
 * @desc    Get all vehicles for a customer
 * @access  Private (Admin, Sales, Service, Customer - self only)
 */
router.get('/:id/vehicles', [auth], async (req, res) => {
  try {
    // Check if user is authorized to view this customer's vehicles
    if (req.user.role === 'customer') {
      const customerCheck = await query(
        'SELECT * FROM customers WHERE customer_id = ? AND user_id = ?',
        [req.params.id, req.user.id]
      );
      if (customerCheck.length === 0) {
        return res.status(403).json({ error: 'Not authorized to view this customer\'s vehicles' });
      }
    }

    // Check if customer exists
    const customers = await query('SELECT * FROM customers WHERE customer_id = ?', [req.params.id]);
    if (customers.length === 0) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    // Get customer vehicles
    const vehicles = await query(`
      SELECT cv.*, v.make, v.model, v.year, v.vin, v.color, v.status
      FROM customer_vehicles cv
      JOIN vehicles v ON cv.vehicle_id = v.vehicle_id
      WHERE cv.customer_id = ?
      ORDER BY cv.purchase_date DESC
    `, [req.params.id]);

    res.json(vehicles.map(vehicle => ({
      id: vehicle.customer_vehicle_id,
      vehicleId: vehicle.vehicle_id,
      make: vehicle.make,
      model: vehicle.model,
      year: vehicle.year,
      vin: vehicle.vin,
      color: vehicle.color,
      status: vehicle.status,
      purchaseDate: vehicle.purchase_date,
      notes: vehicle.notes
    })));
  } catch (error) {
    console.error('Error fetching customer vehicles:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;