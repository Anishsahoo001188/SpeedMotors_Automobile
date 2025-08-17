/**
 * Sales Routes
 * Handles sales leads, test drives, and vehicle sales
 */

const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const { v4: uuidv4 } = require('uuid');

// Import database connection
const { query, transaction } = require('../../../database/config');

// Import middleware
const auth = require('../middleware/auth.middleware');
const role = require('../middleware/role.middleware');

/**
 * @route   GET /api/sales/leads
 * @desc    Get all sales leads
 * @access  Private (Admin, Sales)
 */
router.get('/leads', [auth, role(['admin', 'sales'])], async (req, res) => {
  try {
    const leads = await query(`
      SELECT l.*, 
        c.first_name as customer_first_name, c.last_name as customer_last_name,
        u.first_name as sales_rep_first_name, u.last_name as sales_rep_last_name,
        v.make, v.model, v.year
      FROM sales_leads l
      LEFT JOIN customers cu ON l.customer_id = cu.customer_id
      LEFT JOIN users c ON cu.user_id = c.user_id
      LEFT JOIN users u ON l.sales_rep_id = u.user_id
      LEFT JOIN vehicles v ON l.vehicle_id = v.vehicle_id
      ORDER BY l.created_at DESC
    `);

    res.json(leads.map(lead => ({
      id: lead.lead_id,
      customer: {
        id: lead.customer_id,
        name: `${lead.customer_first_name || ''} ${lead.customer_last_name || ''}`.trim()
      },
      salesRep: {
        id: lead.sales_rep_id,
        name: lead.sales_rep_id ? `${lead.sales_rep_first_name} ${lead.sales_rep_last_name}` : null
      },
      vehicle: lead.vehicle_id ? {
        id: lead.vehicle_id,
        name: `${lead.year} ${lead.make} ${lead.model}`
      } : null,
      status: lead.status,
      source: lead.source,
      notes: lead.notes,
      createdAt: lead.created_at,
      updatedAt: lead.updated_at
    })));
  } catch (error) {
    console.error('Error fetching leads:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   GET /api/sales/leads/:id
 * @desc    Get sales lead by ID
 * @access  Private (Admin, Sales)
 */
router.get('/leads/:id', [auth, role(['admin', 'sales'])], async (req, res) => {
  try {
    const leads = await query(`
      SELECT l.*, 
        c.first_name as customer_first_name, c.last_name as customer_last_name,
        u.first_name as sales_rep_first_name, u.last_name as sales_rep_last_name,
        v.make, v.model, v.year, v.vin, v.color, v.price
      FROM sales_leads l
      LEFT JOIN customers cu ON l.customer_id = cu.customer_id
      LEFT JOIN users c ON cu.user_id = c.user_id
      LEFT JOIN users u ON l.sales_rep_id = u.user_id
      LEFT JOIN vehicles v ON l.vehicle_id = v.vehicle_id
      WHERE l.lead_id = ?
    `, [req.params.id]);

    if (leads.length === 0) {
      return res.status(404).json({ error: 'Lead not found' });
    }

    const lead = leads[0];

    // Get test drives for this lead
    const testDrives = await query(
      'SELECT * FROM test_drives WHERE lead_id = ? ORDER BY scheduled_date',
      [req.params.id]
    );

    res.json({
      id: lead.lead_id,
      customer: {
        id: lead.customer_id,
        name: `${lead.customer_first_name || ''} ${lead.customer_last_name || ''}`.trim()
      },
      salesRep: {
        id: lead.sales_rep_id,
        name: lead.sales_rep_id ? `${lead.sales_rep_first_name} ${lead.sales_rep_last_name}` : null
      },
      vehicle: lead.vehicle_id ? {
        id: lead.vehicle_id,
        year: lead.year,
        make: lead.make,
        model: lead.model,
        vin: lead.vin,
        color: lead.color,
        price: lead.price
      } : null,
      status: lead.status,
      source: lead.source,
      notes: lead.notes,
      testDrives: testDrives.map(td => ({
        id: td.test_drive_id,
        scheduledDate: td.scheduled_date,
        status: td.status,
        feedback: td.feedback,
        createdAt: td.created_at
      })),
      createdAt: lead.created_at,
      updatedAt: lead.updated_at
    });
  } catch (error) {
    console.error('Error fetching lead:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   POST /api/sales/leads
 * @desc    Create a new sales lead
 * @access  Private (Admin, Sales)
 */
router.post(
  '/leads',
  [
    auth,
    role(['admin', 'sales']),
    body('customerId').notEmpty().withMessage('Customer ID is required'),
    body('vehicleId').optional(),
    body('status').isIn(['new', 'contacted', 'qualified', 'proposal', 'closed_won', 'closed_lost'])
      .withMessage('Invalid status'),
    body('source').optional(),
    body('notes').optional()
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { customerId, vehicleId, status, source, notes } = req.body;

    try {
      // Check if customer exists
      const customers = await query('SELECT * FROM customers WHERE customer_id = ?', [customerId]);
      if (customers.length === 0) {
        return res.status(404).json({ error: 'Customer not found' });
      }

      // Check if vehicle exists if provided
      if (vehicleId) {
        const vehicles = await query('SELECT * FROM vehicles WHERE vehicle_id = ?', [vehicleId]);
        if (vehicles.length === 0) {
          return res.status(404).json({ error: 'Vehicle not found' });
        }
      }

      // Generate lead ID
      const leadId = uuidv4();

      // Insert new lead
      await query(
        `INSERT INTO sales_leads 
        (lead_id, customer_id, sales_rep_id, vehicle_id, status, source, notes) 
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [leadId, customerId, req.user.id, vehicleId || null, status || 'new', source || null, notes || null]
      );

      // Get the created lead
      const leads = await query(`
        SELECT l.*, 
          c.first_name as customer_first_name, c.last_name as customer_last_name,
          u.first_name as sales_rep_first_name, u.last_name as sales_rep_last_name,
          v.make, v.model, v.year
        FROM sales_leads l
        LEFT JOIN customers cu ON l.customer_id = cu.customer_id
        LEFT JOIN users c ON cu.user_id = c.user_id
        LEFT JOIN users u ON l.sales_rep_id = u.user_id
        LEFT JOIN vehicles v ON l.vehicle_id = v.vehicle_id
        WHERE l.lead_id = ?
      `, [leadId]);

      const lead = leads[0];

      res.status(201).json({
        message: 'Lead created successfully',
        lead: {
          id: lead.lead_id,
          customer: {
            id: lead.customer_id,
            name: `${lead.customer_first_name || ''} ${lead.customer_last_name || ''}`.trim()
          },
          salesRep: {
            id: lead.sales_rep_id,
            name: `${lead.sales_rep_first_name} ${lead.sales_rep_last_name}`
          },
          vehicle: lead.vehicle_id ? {
            id: lead.vehicle_id,
            name: `${lead.year} ${lead.make} ${lead.model}`
          } : null,
          status: lead.status,
          source: lead.source,
          notes: lead.notes,
          createdAt: lead.created_at,
          updatedAt: lead.updated_at
        }
      });
    } catch (error) {
      console.error('Error creating lead:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   PUT /api/sales/leads/:id
 * @desc    Update a sales lead
 * @access  Private (Admin, Sales)
 */
router.put(
  '/leads/:id',
  [
    auth,
    role(['admin', 'sales']),
    body('vehicleId').optional(),
    body('salesRepId').optional(),
    body('status').optional().isIn(['new', 'contacted', 'qualified', 'proposal', 'closed_won', 'closed_lost'])
      .withMessage('Invalid status'),
    body('source').optional(),
    body('notes').optional()
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { vehicleId, salesRepId, status, source, notes } = req.body;

    try {
      // Check if lead exists
      const leads = await query('SELECT * FROM sales_leads WHERE lead_id = ?', [req.params.id]);
      if (leads.length === 0) {
        return res.status(404).json({ error: 'Lead not found' });
      }

      // Check if vehicle exists if provided
      if (vehicleId) {
        const vehicles = await query('SELECT * FROM vehicles WHERE vehicle_id = ?', [vehicleId]);
        if (vehicles.length === 0) {
          return res.status(404).json({ error: 'Vehicle not found' });
        }
      }

      // Check if sales rep exists if provided
      if (salesRepId) {
        const users = await query('SELECT * FROM users WHERE user_id = ? AND role IN ("admin", "sales")', [salesRepId]);
        if (users.length === 0) {
          return res.status(404).json({ error: 'Sales representative not found' });
        }
      }

      // Build update fields
      const updateFields = [];
      const values = [];

      if (vehicleId !== undefined) {
        updateFields.push('vehicle_id = ?');
        values.push(vehicleId || null);
      }

      if (salesRepId !== undefined) {
        updateFields.push('sales_rep_id = ?');
        values.push(salesRepId || null);
      }

      if (status) {
        updateFields.push('status = ?');
        values.push(status);
      }

      if (source !== undefined) {
        updateFields.push('source = ?');
        values.push(source || null);
      }

      if (notes !== undefined) {
        updateFields.push('notes = ?');
        values.push(notes || null);
      }

      // If no fields to update
      if (updateFields.length === 0) {
        return res.status(400).json({ error: 'No valid fields to update' });
      }

      // Add lead ID to values array for WHERE clause
      values.push(req.params.id);

      // Update lead
      await query(
        `UPDATE sales_leads SET ${updateFields.join(', ')} WHERE lead_id = ?`,
        values
      );

      // Get updated lead
      const updatedLeads = await query(`
        SELECT l.*, 
          c.first_name as customer_first_name, c.last_name as customer_last_name,
          u.first_name as sales_rep_first_name, u.last_name as sales_rep_last_name,
          v.make, v.model, v.year
        FROM sales_leads l
        LEFT JOIN customers cu ON l.customer_id = cu.customer_id
        LEFT JOIN users c ON cu.user_id = c.user_id
        LEFT JOIN users u ON l.sales_rep_id = u.user_id
        LEFT JOIN vehicles v ON l.vehicle_id = v.vehicle_id
        WHERE l.lead_id = ?
      `, [req.params.id]);

      const updatedLead = updatedLeads[0];

      res.json({
        message: 'Lead updated successfully',
        lead: {
          id: updatedLead.lead_id,
          customer: {
            id: updatedLead.customer_id,
            name: `${updatedLead.customer_first_name || ''} ${updatedLead.customer_last_name || ''}`.trim()
          },
          salesRep: {
            id: updatedLead.sales_rep_id,
            name: updatedLead.sales_rep_id ? `${updatedLead.sales_rep_first_name} ${updatedLead.sales_rep_last_name}` : null
          },
          vehicle: updatedLead.vehicle_id ? {
            id: updatedLead.vehicle_id,
            name: `${updatedLead.year} ${updatedLead.make} ${updatedLead.model}`
          } : null,
          status: updatedLead.status,
          source: updatedLead.source,
          notes: updatedLead.notes,
          createdAt: updatedLead.created_at,
          updatedAt: updatedLead.updated_at
        }
      });
    } catch (error) {
      console.error('Error updating lead:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   POST /api/sales/test-drives
 * @desc    Schedule a test drive
 * @access  Private (Admin, Sales, Customer)
 */
router.post(
  '/test-drives',
  [
    auth,
    role(['admin', 'sales', 'customer']),
    body('vehicleId').notEmpty().withMessage('Vehicle ID is required'),
    body('scheduledDate').isISO8601().withMessage('Valid scheduled date is required'),
    body('customerName').optional(),
    body('customerEmail').optional().isEmail().withMessage('Valid email is required'),
    body('customerPhone').optional(),
    body('notes').optional(),
    body('status').optional().isIn(['scheduled', 'completed', 'cancelled', 'no_show'])
      .withMessage('Invalid status')
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { vehicleId, scheduledDate, customerName, customerEmail, customerPhone, notes, status } = req.body;

    try {
      // Check if vehicle exists
      const vehicles = await query('SELECT * FROM vehicles WHERE vehicle_id = ?', [vehicleId]);
      if (vehicles.length === 0) {
        return res.status(404).json({ error: 'Vehicle not found' });
      }
      
      // Start a transaction
      await transaction(async (connection) => {
        let customerId;
        let leadId;
        
        // If user is a customer, use their customer ID
        if (req.user.role === 'customer') {
          const customers = await connection.query('SELECT * FROM customers WHERE user_id = ?', [req.user.id]);
          if (customers[0].length === 0) {
            throw new Error('Customer record not found');
          }
          customerId = customers[0][0].customer_id;
        } else if (customerEmail) {
          // For non-customers, check if customer exists with the provided email
          const users = await connection.query('SELECT * FROM users WHERE email = ?', [customerEmail]);
          
          if (users[0].length === 0) {
            // Create new user and customer if not exists
            const userId = uuidv4();
            const newCustomerId = uuidv4();
            
            // Create temporary password (should be changed later)
            const salt = await bcrypt.genSalt(10);
            const tempPassword = await bcrypt.hash('ChangeMe123!', salt);
            
            // Insert new user
            await connection.query(
              'INSERT INTO users (user_id, email, password_hash, first_name, last_name, phone, role) VALUES (?, ?, ?, ?, ?, ?, ?)',
              [userId, customerEmail, tempPassword, customerName || 'New', 'Customer', customerPhone || null, 'customer']
            );
            
            // Insert new customer
            await connection.query(
              'INSERT INTO customers (customer_id, user_id) VALUES (?, ?)',
              [newCustomerId, userId]
            );
            
            customerId = newCustomerId;
          } else {
            // Get existing customer ID
            const customers = await connection.query('SELECT * FROM customers WHERE user_id = ?', [users[0][0].user_id]);
            if (customers[0].length === 0) {
              // Create customer record if not exists
              const newCustomerId = uuidv4();
              await connection.query(
                'INSERT INTO customers (customer_id, user_id) VALUES (?, ?)',
                [newCustomerId, users[0][0].user_id]
              );
              customerId = newCustomerId;
            } else {
              customerId = customers[0][0].customer_id;
            }
          }
        } else {
          throw new Error('Customer information required');
        }
        
        // Create a lead first
        leadId = uuidv4();
        
        // Get sales rep (assign to first available sales rep for now)
        const salesReps = await connection.query('SELECT * FROM users WHERE role = "sales" LIMIT 1');
        const salesRepId = salesReps[0].length > 0 ? salesReps[0][0].user_id : null;
        
        // Insert lead
        await connection.query(
          'INSERT INTO sales_leads (lead_id, customer_id, sales_rep_id, vehicle_id, status, source, notes) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [leadId, customerId, salesRepId, vehicleId, 'new', 'website', notes || 'Test drive request']
        );
        
        // Generate test drive ID
        const testDriveId = uuidv4();
        
        // Insert test drive
        await connection.query(
          'INSERT INTO test_drives (test_drive_id, lead_id, scheduled_date, status) VALUES (?, ?, ?, ?)',
          [testDriveId, leadId, scheduledDate, status || 'scheduled']
        );
        
        // Get the created test drive
        const testDrives = await connection.query('SELECT * FROM test_drives WHERE test_drive_id = ?', [testDriveId]);
        const testDrive = testDrives[0][0];
        
        // Return success response
        res.status(201).json({
          message: 'Test drive scheduled successfully',
          testDrive: {
            id: testDrive.test_drive_id,
            leadId: testDrive.lead_id,
            scheduledDate: testDrive.scheduled_date,
            status: testDrive.status,
            vehicle: {
              id: vehicleId,
              name: `${vehicles[0].year} ${vehicles[0].make} ${vehicles[0].model}`
            },
            createdAt: testDrive.created_at
          }
        });
      });
    } catch (error) {
      console.error('Error scheduling test drive:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   PUT /api/sales/test-drives/:id
 * @desc    Update a test drive
 * @access  Private (Admin, Sales)
 */
router.put(
  '/test-drives/:id',
  [
    auth,
    role(['admin', 'sales']),
    body('scheduledDate').optional().isISO8601().withMessage('Valid scheduled date is required'),
    body('status').optional().isIn(['scheduled', 'completed', 'cancelled', 'no_show'])
      .withMessage('Invalid status'),
    body('feedback').optional()
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { scheduledDate, status, feedback } = req.body;

    try {
      // Check if test drive exists
      const testDrives = await query('SELECT * FROM test_drives WHERE test_drive_id = ?', [req.params.id]);
      if (testDrives.length === 0) {
        return res.status(404).json({ error: 'Test drive not found' });
      }

      // Build update fields
      const updateFields = [];
      const values = [];

      if (scheduledDate) {
        updateFields.push('scheduled_date = ?');
        values.push(scheduledDate);
      }

      if (status) {
        updateFields.push('status = ?');
        values.push(status);
      }

      if (feedback !== undefined) {
        updateFields.push('feedback = ?');
        values.push(feedback || null);
      }

      // If no fields to update
      if (updateFields.length === 0) {
        return res.status(400).json({ error: 'No valid fields to update' });
      }

      // Add test drive ID to values array for WHERE clause
      values.push(req.params.id);

      // Update test drive
      await query(
        `UPDATE test_drives SET ${updateFields.join(', ')} WHERE test_drive_id = ?`,
        values
      );

      // Get updated test drive
      const updatedTestDrives = await query('SELECT * FROM test_drives WHERE test_drive_id = ?', [req.params.id]);
      const updatedTestDrive = updatedTestDrives[0];

      res.json({
        message: 'Test drive updated successfully',
        testDrive: {
          id: updatedTestDrive.test_drive_id,
          leadId: updatedTestDrive.lead_id,
          scheduledDate: updatedTestDrive.scheduled_date,
          status: updatedTestDrive.status,
          feedback: updatedTestDrive.feedback,
          createdAt: updatedTestDrive.created_at,
          updatedAt: updatedTestDrive.updated_at
        }
      });
    } catch (error) {
      console.error('Error updating test drive:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   GET /api/sales/vehicles
 * @desc    Get all vehicles
 * @access  Private (Admin, Sales, Customer)
 */
router.get('/vehicles', [auth, role(['admin', 'sales', 'customer'])], async (req, res) => {
  try {
    // Get query parameters for filtering
    const { status, make, model, year, minPrice, maxPrice } = req.query;

    // Build WHERE clause
    let whereClause = '';
    const whereParams = [];
    const conditions = [];

    if (status) {
      conditions.push('status = ?');
      whereParams.push(status);
    }

    if (make) {
      conditions.push('make = ?');
      whereParams.push(make);
    }

    if (model) {
      conditions.push('model = ?');
      whereParams.push(model);
    }

    if (year) {
      conditions.push('year = ?');
      whereParams.push(parseInt(year));
    }

    if (minPrice) {
      conditions.push('price >= ?');
      whereParams.push(parseFloat(minPrice));
    }

    if (maxPrice) {
      conditions.push('price <= ?');
      whereParams.push(parseFloat(maxPrice));
    }

    if (conditions.length > 0) {
      whereClause = `WHERE ${conditions.join(' AND ')}`;
    }

    // Get vehicles
    const vehicles = await query(
      `SELECT * FROM vehicles ${whereClause} ORDER BY make, model, year DESC`,
      whereParams
    );

    res.json(vehicles.map(vehicle => ({
      id: vehicle.vehicle_id,
      make: vehicle.make,
      model: vehicle.model,
      year: vehicle.year,
      vin: vehicle.vin,
      color: vehicle.color,
      price: vehicle.price,
      status: vehicle.status,
      createdAt: vehicle.created_at,
      updatedAt: vehicle.updated_at
    })));
  } catch (error) {
    console.error('Error fetching vehicles:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   GET /api/sales/vehicles/:id
 * @desc    Get vehicle details by ID
 * @access  Public
 */
router.get('/vehicles/:id', async (req, res) => {
  try {
    // Get vehicle by ID
    const vehicles = await query('SELECT * FROM vehicles WHERE vehicle_id = ?', [req.params.id]);
    
    if (vehicles.length === 0) {
      return res.status(404).json({ error: 'Vehicle not found' });
    }

    const vehicle = vehicles[0];

    let vehicleDetails = [];
    let vehicleImages = [];
    
    try {
      // Get additional vehicle details like features, images, etc.
      vehicleDetails = await query(
        'SELECT * FROM vehicle_details WHERE vehicle_id = ?', 
        [req.params.id]
      );
    } catch (error) {
      console.log('Vehicle details table may not exist:', error.message);
      // Continue without vehicle details
    }
    
    try {
      // Get vehicle images
      vehicleImages = await query(
        'SELECT * FROM vehicle_images WHERE vehicle_id = ? ORDER BY display_order', 
        [req.params.id]
      );
    } catch (error) {
      console.log('Vehicle images table may not exist:', error.message);
      // Continue without vehicle images
    }
    
    // Format response
    const response = {
      id: vehicle.vehicle_id,
      make: vehicle.make,
      model: vehicle.model,
      year: vehicle.year,
      vin: vehicle.vin,
      color: vehicle.color,
      price: vehicle.price,
      status: vehicle.status,
      mileage: vehicleDetails.length > 0 ? vehicleDetails[0].mileage : 0,
      description: vehicleDetails.length > 0 ? vehicleDetails[0].description : `${vehicle.year} ${vehicle.make} ${vehicle.model} in ${vehicle.color}`,
      features: vehicleDetails.length > 0 && vehicleDetails[0].features ? 
        (typeof vehicleDetails[0].features === 'string' ? 
          JSON.parse(vehicleDetails[0].features) : 
          vehicleDetails[0].features) : 
        ['Air Conditioning', 'Power Steering', 'Power Windows', 'Power Locks', 'Cruise Control'],
      image_url: vehicleDetails.length > 0 && vehicleDetails[0].image_url ? 
        vehicleDetails[0].image_url : 
        `/images/vehicles/${vehicle.make.toLowerCase()}_${vehicle.model.toLowerCase()}.jpg`,
      images: vehicleImages.length > 0 ? 
        vehicleImages.map(img => ({
          id: img.image_id,
          url: img.image_url,
          displayOrder: img.display_order,
          isPrimary: img.is_primary === 1
        })) : 
        [{
          id: 1,
          url: `/images/vehicles/${vehicle.make.toLowerCase()}_${vehicle.model.toLowerCase()}.jpg`,
          displayOrder: 1,
          isPrimary: true
        }],
      specifications: vehicleDetails.length > 0 && vehicleDetails[0].specifications ? 
        (typeof vehicleDetails[0].specifications === 'string' ? 
          JSON.parse(vehicleDetails[0].specifications) : 
          vehicleDetails[0].specifications) : 
        {
          'Engine': '2.0L 4-Cylinder',
          'Transmission': 'Automatic',
          'Drivetrain': 'FWD',
          'Fuel Economy': '25 city / 32 hwy',
          'Exterior Color': vehicle.color
        },
      createdAt: vehicle.created_at,
      updatedAt: vehicle.updated_at
    };

    res.json(response);
  } catch (error) {
    console.error('Error fetching vehicle details:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   POST /api/sales/vehicles
 * @desc    Add a new vehicle
 * @access  Private (Admin, Sales)
 */
router.post(
  '/vehicles',
  [
    auth,
    role(['admin', 'sales']),
    body('make').notEmpty().withMessage('Make is required'),
    body('model').notEmpty().withMessage('Model is required'),
    body('year').isInt({ min: 1900, max: 2100 }).withMessage('Valid year is required'),
    body('vin').optional().isLength({ min: 17, max: 17 }).withMessage('VIN must be 17 characters'),
    body('color').optional(),
    body('price').isFloat({ min: 0 }).withMessage('Valid price is required'),
    body('status').optional().isIn(['available', 'sold', 'reserved']).withMessage('Invalid status')
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { make, model, year, vin, color, price, status } = req.body;

    try {
      // Check if VIN already exists if provided
      if (vin) {
        const existingVehicles = await query('SELECT * FROM vehicles WHERE vin = ?', [vin]);
        if (existingVehicles.length > 0) {
          return res.status(400).json({ error: 'Vehicle with this VIN already exists' });
        }
      }

      // Generate vehicle ID
      const vehicleId = uuidv4();

      // Insert new vehicle
      await query(
        'INSERT INTO vehicles (vehicle_id, make, model, year, vin, color, price, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [vehicleId, make, model, year, vin || null, color || null, price, status || 'available']
      );

      // Get the created vehicle
      const vehicles = await query('SELECT * FROM vehicles WHERE vehicle_id = ?', [vehicleId]);
      const vehicle = vehicles[0];

      res.status(201).json({
        message: 'Vehicle added successfully',
        vehicle: {
          id: vehicle.vehicle_id,
          make: vehicle.make,
          model: vehicle.model,
          year: vehicle.year,
          vin: vehicle.vin,
          color: vehicle.color,
          price: vehicle.price,
          status: vehicle.status,
          createdAt: vehicle.created_at,
          updatedAt: vehicle.updated_at
        }
      });
    } catch (error) {
      console.error('Error adding vehicle:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   POST /api/sales/sales
 * @desc    Record a vehicle sale
 * @access  Private (Admin, Sales)
 */
router.post(
  '/sales',
  [
    auth,
    role(['admin', 'sales']),
    body('leadId').notEmpty().withMessage('Lead ID is required'),
    body('customerId').notEmpty().withMessage('Customer ID is required'),
    body('vehicleId').notEmpty().withMessage('Vehicle ID is required'),
    body('saleDate').isISO8601().withMessage('Valid sale date is required'),
    body('salePrice').isFloat({ min: 0 }).withMessage('Valid sale price is required'),
    body('paymentMethod').isIn(['cash', 'finance', 'lease']).withMessage('Invalid payment method')
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { leadId, customerId, vehicleId, saleDate, salePrice, paymentMethod } = req.body;

    try {
      // Use transaction to ensure data consistency
      await transaction(async (connection) => {
        // Check if lead exists
        const leads = await connection.query('SELECT * FROM sales_leads WHERE lead_id = ?', [leadId]);
        if (leads[0].length === 0) {
          throw new Error('Lead not found');
        }

        // Check if customer exists
        const customers = await connection.query('SELECT * FROM customers WHERE customer_id = ?', [customerId]);
        if (customers[0].length === 0) {
          throw new Error('Customer not found');
        }

        // Check if vehicle exists and is available
        const vehicles = await connection.query('SELECT * FROM vehicles WHERE vehicle_id = ?', [vehicleId]);
        if (vehicles[0].length === 0) {
          throw new Error('Vehicle not found');
        }

        const vehicle = vehicles[0][0];
        if (vehicle.status !== 'available' && vehicle.status !== 'reserved') {
          throw new Error('Vehicle is not available for sale');
        }

        // Generate sale ID
        const saleId = uuidv4();

        // Record the sale
        await connection.query(
          `INSERT INTO sales 
          (sale_id, lead_id, customer_id, vehicle_id, sales_rep_id, sale_date, sale_price, payment_method, status) 
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [saleId, leadId, customerId, vehicleId, req.user.id, saleDate, salePrice, paymentMethod, 'completed']
        );

        // Update vehicle status to sold
        await connection.query(
          'UPDATE vehicles SET status = ? WHERE vehicle_id = ?',
          ['sold', vehicleId]
        );

        // Update lead status to closed_won
        await connection.query(
          'UPDATE sales_leads SET status = ? WHERE lead_id = ?',
          ['closed_won', leadId]
        );

        // Create customer vehicle record
        const customerVehicleId = uuidv4();
        await connection.query(
          'INSERT INTO customer_vehicles (customer_vehicle_id, customer_id, vehicle_id, purchase_date) VALUES (?, ?, ?, ?)',
          [customerVehicleId, customerId, vehicleId, saleDate]
        );

        // Get the created sale
        const sales = await connection.query(`
          SELECT s.*, 
            c.first_name as customer_first_name, c.last_name as customer_last_name,
            u.first_name as sales_rep_first_name, u.last_name as sales_rep_last_name,
            v.make, v.model, v.year, v.vin
          FROM sales s
          JOIN customers cu ON s.customer_id = cu.customer_id
          JOIN users c ON cu.user_id = c.user_id
          JOIN users u ON s.sales_rep_id = u.user_id
          JOIN vehicles v ON s.vehicle_id = v.vehicle_id
          WHERE s.sale_id = ?
        `, [saleId]);

        const sale = sales[0][0];

        return {
          message: 'Sale recorded successfully',
          sale: {
            id: sale.sale_id,
            customer: {
              id: sale.customer_id,
              name: `${sale.customer_first_name} ${sale.customer_last_name}`
            },
            salesRep: {
              id: sale.sales_rep_id,
              name: `${sale.sales_rep_first_name} ${sale.sales_rep_last_name}`
            },
            vehicle: {
              id: sale.vehicle_id,
              name: `${sale.year} ${sale.make} ${sale.model}`,
              vin: sale.vin
            },
            saleDate: sale.sale_date,
            salePrice: sale.sale_price,
            paymentMethod: sale.payment_method,
            status: sale.status,
            createdAt: sale.created_at
          }
        };
      }).then(result => {
        res.status(201).json(result);
      }).catch(error => {
        res.status(400).json({ error: error.message });
      });
    } catch (error) {
      console.error('Error recording sale:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

module.exports = router;