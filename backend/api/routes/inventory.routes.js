/**
 * Inventory Routes
 * Handles parts inventory, suppliers, and stock management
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
 * @route   GET /api/inventory/parts
 * @desc    Get all parts
 * @access  Private (Admin, Service)
 */
router.get('/parts', [auth, role(['admin', 'service'])], async (req, res) => {
  try {
    // Get query parameters for filtering
    const { name, partNumber, category, minStock, maxStock } = req.query;

    // Build WHERE clause
    let whereClause = '';
    const whereParams = [];
    const conditions = [];

    if (name) {
      conditions.push('name LIKE ?');
      whereParams.push(`%${name}%`);
    }

    if (partNumber) {
      conditions.push('part_number LIKE ?');
      whereParams.push(`%${partNumber}%`);
    }

    if (category) {
      conditions.push('category = ?');
      whereParams.push(category);
    }

    if (minStock) {
      conditions.push('stock_quantity >= ?');
      whereParams.push(parseInt(minStock));
    }

    if (maxStock) {
      conditions.push('stock_quantity <= ?');
      whereParams.push(parseInt(maxStock));
    }

    if (conditions.length > 0) {
      whereClause = `WHERE ${conditions.join(' AND ')}`;
    }

    // Get parts
    const parts = await query(
      `SELECT p.*, s.name as supplier_name 
       FROM parts p
       LEFT JOIN suppliers s ON p.supplier_id = s.supplier_id
       ${whereClause} 
       ORDER BY p.name`,
      whereParams
    );

    res.json(parts.map(part => ({
      id: part.part_id,
      name: part.name,
      partNumber: part.part_number,
      description: part.description,
      category: part.category,
      price: part.price,
      stockQuantity: part.stock_quantity,
      reorderLevel: part.reorder_level,
      supplier: part.supplier_id ? {
        id: part.supplier_id,
        name: part.supplier_name
      } : null,
      location: part.location,
      createdAt: part.created_at,
      updatedAt: part.updated_at
    })));
  } catch (error) {
    console.error('Error fetching parts:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   GET /api/inventory/parts/:id
 * @desc    Get part by ID
 * @access  Private (Admin, Service)
 */
router.get('/parts/:id', [auth, role(['admin', 'service'])], async (req, res) => {
  try {
    const parts = await query(
      `SELECT p.*, s.name as supplier_name, s.contact_name, s.email, s.phone 
       FROM parts p
       LEFT JOIN suppliers s ON p.supplier_id = s.supplier_id
       WHERE p.part_id = ?`,
      [req.params.id]
    );

    if (parts.length === 0) {
      return res.status(404).json({ error: 'Part not found' });
    }

    const part = parts[0];

    // Get order history for this part
    const orderHistory = await query(
      `SELECT po.*, s.name as supplier_name 
       FROM part_orders po
       LEFT JOIN suppliers s ON po.supplier_id = s.supplier_id
       WHERE po.part_id = ?
       ORDER BY po.order_date DESC`,
      [req.params.id]
    );

    // Get usage history for this part
    const usageHistory = await query(
      `SELECT sp.*, sa.appointment_date, v.make, v.model, v.year, v.vin 
       FROM service_parts sp
       JOIN service_appointments sa ON sp.appointment_id = sa.appointment_id
       LEFT JOIN vehicles v ON sa.vehicle_id = v.vehicle_id
       WHERE sp.part_id = ?
       ORDER BY sa.appointment_date DESC`,
      [req.params.id]
    );

    res.json({
      id: part.part_id,
      name: part.name,
      partNumber: part.part_number,
      description: part.description,
      category: part.category,
      price: part.price,
      stockQuantity: part.stock_quantity,
      reorderLevel: part.reorder_level,
      supplier: part.supplier_id ? {
        id: part.supplier_id,
        name: part.supplier_name,
        contactName: part.contact_name,
        email: part.email,
        phone: part.phone
      } : null,
      location: part.location,
      orderHistory: orderHistory.map(order => ({
        id: order.order_id,
        orderDate: order.order_date,
        quantity: order.quantity,
        price: order.price,
        status: order.status,
        supplier: {
          id: order.supplier_id,
          name: order.supplier_name
        },
        receivedDate: order.received_date,
        createdAt: order.created_at
      })),
      usageHistory: usageHistory.map(usage => ({
        appointmentId: usage.appointment_id,
        appointmentDate: usage.appointment_date,
        quantity: usage.quantity,
        price: usage.price,
        vehicle: usage.vin ? {
          make: usage.make,
          model: usage.model,
          year: usage.year,
          vin: usage.vin
        } : null
      })),
      createdAt: part.created_at,
      updatedAt: part.updated_at
    });
  } catch (error) {
    console.error('Error fetching part:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   POST /api/inventory/parts
 * @desc    Create a new part
 * @access  Private (Admin, Service)
 */
router.post(
  '/parts',
  [
    auth,
    role(['admin', 'service']),
    body('name').notEmpty().withMessage('Name is required'),
    body('partNumber').notEmpty().withMessage('Part number is required'),
    body('description').optional(),
    body('category').optional(),
    body('price').isFloat({ min: 0 }).withMessage('Valid price is required'),
    body('stockQuantity').isInt({ min: 0 }).withMessage('Valid stock quantity is required'),
    body('reorderLevel').optional().isInt({ min: 0 }).withMessage('Valid reorder level is required'),
    body('supplierId').optional(),
    body('location').optional()
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { 
      name, partNumber, description, category, price, 
      stockQuantity, reorderLevel, supplierId, location 
    } = req.body;

    try {
      // Check if part number already exists
      const existingParts = await query('SELECT * FROM parts WHERE part_number = ?', [partNumber]);
      if (existingParts.length > 0) {
        return res.status(400).json({ error: 'Part number already exists' });
      }

      // Check if supplier exists if provided
      if (supplierId) {
        const suppliers = await query('SELECT * FROM suppliers WHERE supplier_id = ?', [supplierId]);
        if (suppliers.length === 0) {
          return res.status(404).json({ error: 'Supplier not found' });
        }
      }

      // Generate part ID
      const partId = uuidv4();

      // Insert new part
      await query(
        `INSERT INTO parts 
        (part_id, name, part_number, description, category, price, stock_quantity, reorder_level, supplier_id, location) 
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          partId,
          name,
          partNumber,
          description || null,
          category || null,
          price,
          stockQuantity || 0,
          reorderLevel || 5,
          supplierId || null,
          location || null
        ]
      );

      // Get the created part
      const parts = await query(
        `SELECT p.*, s.name as supplier_name 
         FROM parts p
         LEFT JOIN suppliers s ON p.supplier_id = s.supplier_id
         WHERE p.part_id = ?`,
        [partId]
      );

      const part = parts[0];

      res.status(201).json({
        message: 'Part created successfully',
        part: {
          id: part.part_id,
          name: part.name,
          partNumber: part.part_number,
          description: part.description,
          category: part.category,
          price: part.price,
          stockQuantity: part.stock_quantity,
          reorderLevel: part.reorder_level,
          supplier: part.supplier_id ? {
            id: part.supplier_id,
            name: part.supplier_name
          } : null,
          location: part.location,
          createdAt: part.created_at,
          updatedAt: part.updated_at
        }
      });
    } catch (error) {
      console.error('Error creating part:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   PUT /api/inventory/parts/:id
 * @desc    Update a part
 * @access  Private (Admin, Service)
 */
router.put(
  '/parts/:id',
  [
    auth,
    role(['admin', 'service']),
    body('name').optional(),
    body('partNumber').optional(),
    body('description').optional(),
    body('category').optional(),
    body('price').optional().isFloat({ min: 0 }).withMessage('Valid price is required'),
    body('stockQuantity').optional().isInt({ min: 0 }).withMessage('Valid stock quantity is required'),
    body('reorderLevel').optional().isInt({ min: 0 }).withMessage('Valid reorder level is required'),
    body('supplierId').optional(),
    body('location').optional()
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { 
      name, partNumber, description, category, price, 
      stockQuantity, reorderLevel, supplierId, location 
    } = req.body;

    try {
      // Check if part exists
      const parts = await query('SELECT * FROM parts WHERE part_id = ?', [req.params.id]);
      if (parts.length === 0) {
        return res.status(404).json({ error: 'Part not found' });
      }

      // Check if part number already exists if changing it
      if (partNumber && partNumber !== parts[0].part_number) {
        const existingParts = await query(
          'SELECT * FROM parts WHERE part_number = ? AND part_id != ?', 
          [partNumber, req.params.id]
        );
        if (existingParts.length > 0) {
          return res.status(400).json({ error: 'Part number already exists' });
        }
      }

      // Check if supplier exists if provided
      if (supplierId) {
        const suppliers = await query('SELECT * FROM suppliers WHERE supplier_id = ?', [supplierId]);
        if (suppliers.length === 0) {
          return res.status(404).json({ error: 'Supplier not found' });
        }
      }

      // Build update fields
      const updateFields = [];
      const values = [];

      if (name) {
        updateFields.push('name = ?');
        values.push(name);
      }

      if (partNumber) {
        updateFields.push('part_number = ?');
        values.push(partNumber);
      }

      if (description !== undefined) {
        updateFields.push('description = ?');
        values.push(description || null);
      }

      if (category !== undefined) {
        updateFields.push('category = ?');
        values.push(category || null);
      }

      if (price !== undefined) {
        updateFields.push('price = ?');
        values.push(price);
      }

      if (stockQuantity !== undefined) {
        updateFields.push('stock_quantity = ?');
        values.push(stockQuantity);
      }

      if (reorderLevel !== undefined) {
        updateFields.push('reorder_level = ?');
        values.push(reorderLevel);
      }

      if (supplierId !== undefined) {
        updateFields.push('supplier_id = ?');
        values.push(supplierId || null);
      }

      if (location !== undefined) {
        updateFields.push('location = ?');
        values.push(location || null);
      }

      // If no fields to update
      if (updateFields.length === 0) {
        return res.status(400).json({ error: 'No valid fields to update' });
      }

      // Add part ID to values array for WHERE clause
      values.push(req.params.id);

      // Update part
      await query(
        `UPDATE parts SET ${updateFields.join(', ')} WHERE part_id = ?`,
        values
      );

      // Get updated part
      const updatedParts = await query(
        `SELECT p.*, s.name as supplier_name 
         FROM parts p
         LEFT JOIN suppliers s ON p.supplier_id = s.supplier_id
         WHERE p.part_id = ?`,
        [req.params.id]
      );

      const updatedPart = updatedParts[0];

      res.json({
        message: 'Part updated successfully',
        part: {
          id: updatedPart.part_id,
          name: updatedPart.name,
          partNumber: updatedPart.part_number,
          description: updatedPart.description,
          category: updatedPart.category,
          price: updatedPart.price,
          stockQuantity: updatedPart.stock_quantity,
          reorderLevel: updatedPart.reorder_level,
          supplier: updatedPart.supplier_id ? {
            id: updatedPart.supplier_id,
            name: updatedPart.supplier_name
          } : null,
          location: updatedPart.location,
          createdAt: updatedPart.created_at,
          updatedAt: updatedPart.updated_at
        }
      });
    } catch (error) {
      console.error('Error updating part:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   POST /api/inventory/parts/:id/adjust
 * @desc    Adjust part inventory
 * @access  Private (Admin, Service)
 */
router.post(
  '/parts/:id/adjust',
  [
    auth,
    role(['admin', 'service']),
    body('quantity').isInt().withMessage('Valid quantity is required'),
    body('reason').notEmpty().withMessage('Reason is required')
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { quantity, reason } = req.body;

    try {
      // Check if part exists
      const parts = await query('SELECT * FROM parts WHERE part_id = ?', [req.params.id]);
      if (parts.length === 0) {
        return res.status(404).json({ error: 'Part not found' });
      }

      const part = parts[0];
      const newQuantity = part.stock_quantity + quantity;

      // Ensure stock doesn't go negative
      if (newQuantity < 0) {
        return res.status(400).json({ error: 'Adjustment would result in negative stock' });
      }

      // Generate inventory adjustment ID
      const adjustmentId = uuidv4();

      // Use transaction to ensure data consistency
      await transaction(async (connection) => {
        // Record inventory adjustment
        await connection.query(
          `INSERT INTO inventory_adjustments 
          (adjustment_id, part_id, quantity, previous_quantity, new_quantity, reason, adjusted_by) 
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            adjustmentId,
            req.params.id,
            quantity,
            part.stock_quantity,
            newQuantity,
            reason,
            req.user.id
          ]
        );

        // Update part stock quantity
        await connection.query(
          'UPDATE parts SET stock_quantity = ? WHERE part_id = ?',
          [newQuantity, req.params.id]
        );

        // Get updated part
        const updatedParts = await connection.query(
          `SELECT p.*, s.name as supplier_name 
           FROM parts p
           LEFT JOIN suppliers s ON p.supplier_id = s.supplier_id
           WHERE p.part_id = ?`,
          [req.params.id]
        );

        const updatedPart = updatedParts[0][0];

        return {
          message: 'Inventory adjusted successfully',
          adjustment: {
            id: adjustmentId,
            partId: req.params.id,
            quantity,
            previousQuantity: part.stock_quantity,
            newQuantity,
            reason,
            adjustedBy: req.user.id,
            createdAt: new Date()
          },
          part: {
            id: updatedPart.part_id,
            name: updatedPart.name,
            partNumber: updatedPart.part_number,
            stockQuantity: updatedPart.stock_quantity,
            reorderLevel: updatedPart.reorder_level
          }
        };
      }).then(result => {
        res.status(201).json(result);
      }).catch(error => {
        res.status(400).json({ error: error.message });
      });
    } catch (error) {
      console.error('Error adjusting inventory:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   POST /api/inventory/orders
 * @desc    Create a part order
 * @access  Private (Admin, Service)
 */
router.post(
  '/orders',
  [
    auth,
    role(['admin', 'service']),
    body('partId').notEmpty().withMessage('Part ID is required'),
    body('supplierId').notEmpty().withMessage('Supplier ID is required'),
    body('quantity').isInt({ min: 1 }).withMessage('Valid quantity is required'),
    body('price').isFloat({ min: 0 }).withMessage('Valid price is required'),
    body('orderDate').isISO8601().withMessage('Valid order date is required'),
    body('expectedDeliveryDate').optional().isISO8601().withMessage('Valid expected delivery date is required')
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { partId, supplierId, quantity, price, orderDate, expectedDeliveryDate } = req.body;

    try {
      // Check if part exists
      const parts = await query('SELECT * FROM parts WHERE part_id = ?', [partId]);
      if (parts.length === 0) {
        return res.status(404).json({ error: 'Part not found' });
      }

      // Check if supplier exists
      const suppliers = await query('SELECT * FROM suppliers WHERE supplier_id = ?', [supplierId]);
      if (suppliers.length === 0) {
        return res.status(404).json({ error: 'Supplier not found' });
      }

      // Generate order ID
      const orderId = uuidv4();

      // Insert new order
      await query(
        `INSERT INTO part_orders 
        (order_id, part_id, supplier_id, quantity, price, order_date, expected_delivery_date, status, ordered_by) 
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderId,
          partId,
          supplierId,
          quantity,
          price,
          orderDate,
          expectedDeliveryDate || null,
          'pending',
          req.user.id
        ]
      );

      // Get the created order
      const orders = await query(`
        SELECT po.*, p.name as part_name, p.part_number, s.name as supplier_name 
        FROM part_orders po
        JOIN parts p ON po.part_id = p.part_id
        JOIN suppliers s ON po.supplier_id = s.supplier_id
        WHERE po.order_id = ?
      `, [orderId]);

      const order = orders[0];

      res.status(201).json({
        message: 'Order created successfully',
        order: {
          id: order.order_id,
          part: {
            id: order.part_id,
            name: order.part_name,
            partNumber: order.part_number
          },
          supplier: {
            id: order.supplier_id,
            name: order.supplier_name
          },
          quantity: order.quantity,
          price: order.price,
          totalPrice: order.quantity * order.price,
          orderDate: order.order_date,
          expectedDeliveryDate: order.expected_delivery_date,
          status: order.status,
          createdAt: order.created_at
        }
      });
    } catch (error) {
      console.error('Error creating order:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   PUT /api/inventory/orders/:id/receive
 * @desc    Mark a part order as received
 * @access  Private (Admin, Service)
 */
router.put(
  '/orders/:id/receive',
  [
    auth,
    role(['admin', 'service']),
    body('receivedDate').isISO8601().withMessage('Valid received date is required'),
    body('receivedQuantity').optional().isInt({ min: 1 }).withMessage('Valid received quantity is required'),
    body('notes').optional()
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { receivedDate, receivedQuantity, notes } = req.body;

    try {
      // Use transaction to ensure data consistency
      await transaction(async (connection) => {
        // Check if order exists and is pending
        const orders = await connection.query(
          'SELECT * FROM part_orders WHERE order_id = ?',
          [req.params.id]
        );

        if (orders[0].length === 0) {
          throw new Error('Order not found');
        }

        const order = orders[0][0];
        if (order.status === 'received') {
          throw new Error('Order has already been received');
        }

        // Get part information
        const parts = await connection.query(
          'SELECT * FROM parts WHERE part_id = ?',
          [order.part_id]
        );

        if (parts[0].length === 0) {
          throw new Error('Part not found');
        }

        const part = parts[0][0];
        const actualReceivedQuantity = receivedQuantity || order.quantity;

        // Update order status
        await connection.query(
          `UPDATE part_orders SET 
          status = ?, received_date = ?, received_quantity = ?, notes = ?, received_by = ? 
          WHERE order_id = ?`,
          ['received', receivedDate, actualReceivedQuantity, notes || null, req.user.id, req.params.id]
        );

        // Update part stock quantity
        const newStockQuantity = part.stock_quantity + actualReceivedQuantity;
        await connection.query(
          'UPDATE parts SET stock_quantity = ? WHERE part_id = ?',
          [newStockQuantity, order.part_id]
        );

        // Record inventory adjustment
        const adjustmentId = uuidv4();
        await connection.query(
          `INSERT INTO inventory_adjustments 
          (adjustment_id, part_id, quantity, previous_quantity, new_quantity, reason, adjusted_by) 
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            adjustmentId,
            order.part_id,
            actualReceivedQuantity,
            part.stock_quantity,
            newStockQuantity,
            `Order received: ${req.params.id}`,
            req.user.id
          ]
        );

        // Get updated order
        const updatedOrders = await connection.query(`
          SELECT po.*, p.name as part_name, p.part_number, p.stock_quantity,
            s.name as supplier_name 
          FROM part_orders po
          JOIN parts p ON po.part_id = p.part_id
          JOIN suppliers s ON po.supplier_id = s.supplier_id
          WHERE po.order_id = ?
        `, [req.params.id]);

        const updatedOrder = updatedOrders[0][0];

        return {
          message: 'Order marked as received successfully',
          order: {
            id: updatedOrder.order_id,
            part: {
              id: updatedOrder.part_id,
              name: updatedOrder.part_name,
              partNumber: updatedOrder.part_number,
              stockQuantity: updatedOrder.stock_quantity
            },
            supplier: {
              id: updatedOrder.supplier_id,
              name: updatedOrder.supplier_name
            },
            quantity: updatedOrder.quantity,
            receivedQuantity: updatedOrder.received_quantity,
            price: updatedOrder.price,
            orderDate: updatedOrder.order_date,
            receivedDate: updatedOrder.received_date,
            status: updatedOrder.status,
            notes: updatedOrder.notes,
            createdAt: updatedOrder.created_at,
            updatedAt: updatedOrder.updated_at
          }
        };
      }).then(result => {
        res.json(result);
      }).catch(error => {
        res.status(400).json({ error: error.message });
      });
    } catch (error) {
      console.error('Error receiving order:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   GET /api/inventory/suppliers
 * @desc    Get all suppliers
 * @access  Private (Admin, Service)
 */
router.get('/suppliers', [auth, role(['admin', 'service'])], async (req, res) => {
  try {
    const suppliers = await query('SELECT * FROM suppliers ORDER BY name');

    res.json(suppliers.map(supplier => ({
      id: supplier.supplier_id,
      name: supplier.name,
      contactName: supplier.contact_name,
      email: supplier.email,
      phone: supplier.phone,
      address: supplier.address,
      createdAt: supplier.created_at,
      updatedAt: supplier.updated_at
    })));
  } catch (error) {
    console.error('Error fetching suppliers:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   POST /api/inventory/suppliers
 * @desc    Create a new supplier
 * @access  Private (Admin, Service)
 */
router.post(
  '/suppliers',
  [
    auth,
    role(['admin', 'service']),
    body('name').notEmpty().withMessage('Name is required'),
    body('contactName').optional(),
    body('email').optional().isEmail().withMessage('Valid email is required'),
    body('phone').optional(),
    body('address').optional()
  ],
  async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { name, contactName, email, phone, address } = req.body;

    try {
      // Generate supplier ID
      const supplierId = uuidv4();

      // Insert new supplier
      await query(
        `INSERT INTO suppliers 
        (supplier_id, name, contact_name, email, phone, address) 
        VALUES (?, ?, ?, ?, ?, ?)`,
        [supplierId, name, contactName || null, email || null, phone || null, address || null]
      );

      // Get the created supplier
      const suppliers = await query('SELECT * FROM suppliers WHERE supplier_id = ?', [supplierId]);
      const supplier = suppliers[0];

      res.status(201).json({
        message: 'Supplier created successfully',
        supplier: {
          id: supplier.supplier_id,
          name: supplier.name,
          contactName: supplier.contact_name,
          email: supplier.email,
          phone: supplier.phone,
          address: supplier.address,
          createdAt: supplier.created_at,
          updatedAt: supplier.updated_at
        }
      });
    } catch (error) {
      console.error('Error creating supplier:', error.message);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

/**
 * @route   GET /api/inventory/low-stock
 * @desc    Get parts with stock below reorder level
 * @access  Private (Admin, Service)
 */
router.get('/low-stock', [auth, role(['admin', 'service'])], async (req, res) => {
  try {
    const lowStockParts = await query(`
      SELECT p.*, s.name as supplier_name 
      FROM parts p
      LEFT JOIN suppliers s ON p.supplier_id = s.supplier_id
      WHERE p.stock_quantity <= p.reorder_level
      ORDER BY (p.reorder_level - p.stock_quantity) DESC
    `);

    res.json(lowStockParts.map(part => ({
      id: part.part_id,
      name: part.name,
      partNumber: part.part_number,
      category: part.category,
      stockQuantity: part.stock_quantity,
      reorderLevel: part.reorder_level,
      deficit: part.reorder_level - part.stock_quantity,
      price: part.price,
      supplier: part.supplier_id ? {
        id: part.supplier_id,
        name: part.supplier_name
      } : null,
      location: part.location
    })));
  } catch (error) {
    console.error('Error fetching low stock parts:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;