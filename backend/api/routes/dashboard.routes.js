/**
 * Dashboard Routes
 * Provides summary data for the admin dashboard
 */

const express = require('express');
const router = express.Router();

// Import database connection
const { query } = require('../../../database/config');

// Import middleware
const auth = require('../middleware/auth.middleware');
const role = require('../middleware/role.middleware');

/**
 * @route   GET /api/dashboard/summary
 * @desc    Get dashboard summary data
 * @access  Private (Admin)
 */
router.get('/summary', [auth, role(['admin'])], async (req, res) => {
  try {
    // Get sales summary
    const salesSummary = await query(`
      SELECT 
        COUNT(*) as total_sales,
        SUM(sale_price) as total_revenue,
        AVG(sale_price) as average_sale_price,
        COUNT(DISTINCT customer_id) as unique_customers
      FROM sales
      WHERE sale_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
    `);

    // Get service summary
    const serviceSummary = await query(`
      SELECT 
        COUNT(*) as total_appointments,
        SUM(total_price) as total_revenue,
        AVG(total_price) as average_service_price,
        COUNT(DISTINCT customer_id) as unique_customers,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed_appointments
      FROM service_appointments
      WHERE appointment_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
    `);

    // Get inventory summary
    const inventorySummary = await query(`
      SELECT 
        COUNT(*) as total_parts,
        SUM(quantity) as total_stock,
        SUM(quantity * price) as inventory_value,
        COUNT(CASE WHEN quantity <= reorder_level THEN 1 END) as low_stock_count
      FROM parts
    `);

    // Get vehicle inventory summary
    const vehicleSummary = await query(`
      SELECT 
        COUNT(*) as total_vehicles,
        COUNT(CASE WHEN status = 'available' THEN 1 END) as available_vehicles,
        COUNT(CASE WHEN status = 'sold' THEN 1 END) as sold_vehicles,
        COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending_vehicles,
        AVG(price) as average_price
      FROM vehicles
    `);

    // Get customer summary
    const customerSummary = await query(`
      SELECT 
        COUNT(*) as total_customers,
        COUNT(CASE WHEN u.created_at >= DATE_SUB(CURDATE(), INTERVAL 30 DAY) THEN 1 END) as new_customers
      FROM customers c
      JOIN users u ON c.user_id = u.user_id
    `);

    // Get recent sales
    const recentSales = await query(`
      SELECT 
        s.sale_id, s.sale_date, s.sale_price, s.payment_method,
        v.make, v.model, v.year, v.vin,
        CONCAT(u.first_name, ' ', u.last_name) as customer_name
      FROM sales s
      JOIN vehicles v ON s.vehicle_id = v.vehicle_id
      JOIN customers c ON s.customer_id = c.customer_id
      JOIN users u ON c.user_id = u.user_id
      ORDER BY s.sale_date DESC
      LIMIT 5
    `);

    // Get upcoming service appointments
    const upcomingAppointments = await query(`
      SELECT 
        a.appointment_id, a.appointment_date, a.service_type, a.total_price,
        v.make, v.model, v.year, v.vin,
        CONCAT(u.first_name, ' ', u.last_name) as customer_name
      FROM service_appointments a
      JOIN vehicles v ON a.vehicle_id = v.vehicle_id
      JOIN customers c ON a.customer_id = c.customer_id
      JOIN users u ON c.user_id = u.user_id
      WHERE a.status = 'scheduled' AND a.appointment_date >= CURDATE()
      ORDER BY a.appointment_date ASC
      LIMIT 5
    `);

    // Get monthly sales data for chart
    const monthlySales = await query(`
      SELECT 
        DATE_FORMAT(sale_date, '%Y-%m') as month,
        COUNT(*) as sales_count,
        SUM(sale_price) as total_revenue
      FROM sales
      WHERE sale_date >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
      GROUP BY DATE_FORMAT(sale_date, '%Y-%m')
      ORDER BY month ASC
    `);

    // Get monthly service data for chart
    const monthlyService = await query(`
      SELECT 
        DATE_FORMAT(appointment_date, '%Y-%m') as month,
        COUNT(*) as appointment_count,
        SUM(total_price) as total_revenue
      FROM service_appointments
      WHERE appointment_date >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
      GROUP BY DATE_FORMAT(appointment_date, '%Y-%m')
      ORDER BY month ASC
    `);

    res.json({
      sales: {
        totalSales: salesSummary[0].total_sales,
        totalRevenue: salesSummary[0].total_revenue,
        averageSalePrice: salesSummary[0].average_sale_price,
        uniqueCustomers: salesSummary[0].unique_customers
      },
      service: {
        totalAppointments: serviceSummary[0].total_appointments,
        totalRevenue: serviceSummary[0].total_revenue,
        averageServicePrice: serviceSummary[0].average_service_price,
        uniqueCustomers: serviceSummary[0].unique_customers,
        completedAppointments: serviceSummary[0].completed_appointments
      },
      inventory: {
        totalParts: inventorySummary[0].total_parts,
        totalStock: inventorySummary[0].total_stock,
        inventoryValue: inventorySummary[0].inventory_value,
        lowStockCount: inventorySummary[0].low_stock_count
      },
      vehicles: {
        totalVehicles: vehicleSummary[0].total_vehicles,
        availableVehicles: vehicleSummary[0].available_vehicles,
        soldVehicles: vehicleSummary[0].sold_vehicles,
        pendingVehicles: vehicleSummary[0].pending_vehicles,
        averagePrice: vehicleSummary[0].average_price
      },
      customers: {
        totalCustomers: customerSummary[0].total_customers,
        newCustomers: customerSummary[0].new_customers
      },
      recentSales: recentSales.map(sale => ({
        id: sale.sale_id,
        date: sale.sale_date,
        price: sale.sale_price,
        paymentMethod: sale.payment_method,
        vehicle: `${sale.year} ${sale.make} ${sale.model}`,
        vin: sale.vin,
        customerName: sale.customer_name
      })),
      upcomingAppointments: upcomingAppointments.map(appointment => ({
        id: appointment.appointment_id,
        date: appointment.appointment_date,
        serviceType: appointment.service_type,
        price: appointment.total_price,
        vehicle: `${appointment.year} ${appointment.make} ${appointment.model}`,
        vin: appointment.vin,
        customerName: appointment.customer_name
      })),
      charts: {
        monthlySales: monthlySales.map(item => ({
          month: item.month,
          salesCount: item.sales_count,
          revenue: item.total_revenue
        })),
        monthlyService: monthlyService.map(item => ({
          month: item.month,
          appointmentCount: item.appointment_count,
          revenue: item.total_revenue
        }))
      }
    });
  } catch (error) {
    console.error('Error fetching dashboard data:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   GET /api/dashboard/sales-performance
 * @desc    Get sales performance data
 * @access  Private (Admin, Sales)
 */
router.get('/sales-performance', [auth, role(['admin', 'sales'])], async (req, res) => {
  try {
    // Get time period from query params (default to 30 days)
    const { period = '30' } = req.query;
    let dateFilter;
    
    switch(period) {
      case '7':
        dateFilter = 'DATE_SUB(CURDATE(), INTERVAL 7 DAY)';
        break;
      case '90':
        dateFilter = 'DATE_SUB(CURDATE(), INTERVAL 90 DAY)';
        break;
      case '365':
        dateFilter = 'DATE_SUB(CURDATE(), INTERVAL 365 DAY)';
        break;
      case 'all':
        dateFilter = '"1970-01-01"'; // All time
        break;
      default: // 30 days
        dateFilter = 'DATE_SUB(CURDATE(), INTERVAL 30 DAY)';
    }

    // Get sales by salesperson
    const salesBySalesperson = await query(`
      SELECT 
        s.salesperson_id,
        CONCAT(u.first_name, ' ', u.last_name) as salesperson_name,
        COUNT(*) as sales_count,
        SUM(s.sale_price) as total_revenue,
        AVG(s.sale_price) as average_sale_price
      FROM sales s
      JOIN users u ON s.salesperson_id = u.user_id
      WHERE s.sale_date >= ${dateFilter}
      GROUP BY s.salesperson_id
      ORDER BY total_revenue DESC
    `);

    // Get sales by vehicle type
    const salesByVehicleType = await query(`
      SELECT 
        v.vehicle_type,
        COUNT(*) as sales_count,
        SUM(s.sale_price) as total_revenue,
        AVG(s.sale_price) as average_sale_price
      FROM sales s
      JOIN vehicles v ON s.vehicle_id = v.vehicle_id
      WHERE s.sale_date >= ${dateFilter}
      GROUP BY v.vehicle_type
      ORDER BY total_revenue DESC
    `);

    // Get sales by make
    const salesByMake = await query(`
      SELECT 
        v.make,
        COUNT(*) as sales_count,
        SUM(s.sale_price) as total_revenue,
        AVG(s.sale_price) as average_sale_price
      FROM sales s
      JOIN vehicles v ON s.vehicle_id = v.vehicle_id
      WHERE s.sale_date >= ${dateFilter}
      GROUP BY v.make
      ORDER BY sales_count DESC
    `);

    // Get sales by payment method
    const salesByPaymentMethod = await query(`
      SELECT 
        s.payment_method,
        COUNT(*) as sales_count,
        SUM(s.sale_price) as total_revenue
      FROM sales s
      WHERE s.sale_date >= ${dateFilter}
      GROUP BY s.payment_method
      ORDER BY sales_count DESC
    `);

    // Get daily sales for the period
    const dailySales = await query(`
      SELECT 
        DATE(s.sale_date) as date,
        COUNT(*) as sales_count,
        SUM(s.sale_price) as total_revenue
      FROM sales s
      WHERE s.sale_date >= ${dateFilter}
      GROUP BY DATE(s.sale_date)
      ORDER BY date ASC
    `);

    res.json({
      salesBySalesperson: salesBySalesperson.map(item => ({
        salespersonId: item.salesperson_id,
        salespersonName: item.salesperson_name,
        salesCount: item.sales_count,
        totalRevenue: item.total_revenue,
        averageSalePrice: item.average_sale_price
      })),
      salesByVehicleType: salesByVehicleType.map(item => ({
        vehicleType: item.vehicle_type,
        salesCount: item.sales_count,
        totalRevenue: item.total_revenue,
        averageSalePrice: item.average_sale_price
      })),
      salesByMake: salesByMake.map(item => ({
        make: item.make,
        salesCount: item.sales_count,
        totalRevenue: item.total_revenue,
        averageSalePrice: item.average_sale_price
      })),
      salesByPaymentMethod: salesByPaymentMethod.map(item => ({
        paymentMethod: item.payment_method,
        salesCount: item.sales_count,
        totalRevenue: item.total_revenue
      })),
      dailySales: dailySales.map(item => ({
        date: item.date,
        salesCount: item.sales_count,
        totalRevenue: item.total_revenue
      }))
    });
  } catch (error) {
    console.error('Error fetching sales performance data:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   GET /api/dashboard/service-performance
 * @desc    Get service performance data
 * @access  Private (Admin, Service)
 */
router.get('/service-performance', [auth, role(['admin', 'service'])], async (req, res) => {
  try {
    // Get time period from query params (default to 30 days)
    const { period = '30' } = req.query;
    let dateFilter;
    
    switch(period) {
      case '7':
        dateFilter = 'DATE_SUB(CURDATE(), INTERVAL 7 DAY)';
        break;
      case '90':
        dateFilter = 'DATE_SUB(CURDATE(), INTERVAL 90 DAY)';
        break;
      case '365':
        dateFilter = 'DATE_SUB(CURDATE(), INTERVAL 365 DAY)';
        break;
      case 'all':
        dateFilter = '"1970-01-01"'; // All time
        break;
      default: // 30 days
        dateFilter = 'DATE_SUB(CURDATE(), INTERVAL 30 DAY)';
    }

    // Get service by technician
    const serviceByTechnician = await query(`
      SELECT 
        a.technician_id,
        CONCAT(u.first_name, ' ', u.last_name) as technician_name,
        COUNT(*) as appointment_count,
        SUM(a.total_price) as total_revenue,
        AVG(a.total_price) as average_service_price,
        SUM(CASE WHEN a.status = 'completed' THEN 1 ELSE 0 END) as completed_count
      FROM service_appointments a
      JOIN users u ON a.technician_id = u.user_id
      WHERE a.appointment_date >= ${dateFilter}
      GROUP BY a.technician_id
      ORDER BY total_revenue DESC
    `);

    // Get service by type
    const serviceByType = await query(`
      SELECT 
        a.service_type,
        COUNT(*) as appointment_count,
        SUM(a.total_price) as total_revenue,
        AVG(a.total_price) as average_service_price
      FROM service_appointments a
      WHERE a.appointment_date >= ${dateFilter}
      GROUP BY a.service_type
      ORDER BY appointment_count DESC
    `);

    // Get service by vehicle make
    const serviceByMake = await query(`
      SELECT 
        v.make,
        COUNT(*) as appointment_count,
        SUM(a.total_price) as total_revenue,
        AVG(a.total_price) as average_service_price
      FROM service_appointments a
      JOIN vehicles v ON a.vehicle_id = v.vehicle_id
      WHERE a.appointment_date >= ${dateFilter}
      GROUP BY v.make
      ORDER BY appointment_count DESC
    `);

    // Get most used parts
    const mostUsedParts = await query(`
      SELECT 
        p.part_id,
        p.name,
        p.part_number,
        COUNT(*) as usage_count,
        SUM(sp.quantity) as total_quantity,
        SUM(sp.quantity * p.price) as total_revenue
      FROM service_parts sp
      JOIN parts p ON sp.part_id = p.part_id
      JOIN service_appointments a ON sp.appointment_id = a.appointment_id
      WHERE a.appointment_date >= ${dateFilter}
      GROUP BY p.part_id
      ORDER BY usage_count DESC
      LIMIT 10
    `);

    // Get daily service appointments for the period
    const dailyService = await query(`
      SELECT 
        DATE(a.appointment_date) as date,
        COUNT(*) as appointment_count,
        SUM(a.total_price) as total_revenue
      FROM service_appointments a
      WHERE a.appointment_date >= ${dateFilter}
      GROUP BY DATE(a.appointment_date)
      ORDER BY date ASC
    `);

    res.json({
      serviceByTechnician: serviceByTechnician.map(item => ({
        technicianId: item.technician_id,
        technicianName: item.technician_name,
        appointmentCount: item.appointment_count,
        totalRevenue: item.total_revenue,
        averageServicePrice: item.average_service_price,
        completedCount: item.completed_count,
        completionRate: item.appointment_count > 0 ? 
          (item.completed_count / item.appointment_count) * 100 : 0
      })),
      serviceByType: serviceByType.map(item => ({
        serviceType: item.service_type,
        appointmentCount: item.appointment_count,
        totalRevenue: item.total_revenue,
        averageServicePrice: item.average_service_price
      })),
      serviceByMake: serviceByMake.map(item => ({
        make: item.make,
        appointmentCount: item.appointment_count,
        totalRevenue: item.total_revenue,
        averageServicePrice: item.average_service_price
      })),
      mostUsedParts: mostUsedParts.map(item => ({
        partId: item.part_id,
        name: item.name,
        partNumber: item.part_number,
        usageCount: item.usage_count,
        totalQuantity: item.total_quantity,
        totalRevenue: item.total_revenue
      })),
      dailyService: dailyService.map(item => ({
        date: item.date,
        appointmentCount: item.appointment_count,
        totalRevenue: item.total_revenue
      }))
    });
  } catch (error) {
    console.error('Error fetching service performance data:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * @route   GET /api/dashboard/inventory-status
 * @desc    Get inventory status data
 * @access  Private (Admin, Inventory)
 */
router.get('/inventory-status', [auth, role(['admin', 'inventory'])], async (req, res) => {
  try {
    // Get low stock parts
    const lowStockParts = await query(`
      SELECT 
        p.*,
        s.name as supplier_name,
        s.contact_email as supplier_email,
        s.contact_phone as supplier_phone
      FROM parts p
      LEFT JOIN suppliers s ON p.supplier_id = s.supplier_id
      WHERE p.quantity <= p.reorder_level
      ORDER BY (p.quantity / p.reorder_level) ASC
    `);

    // Get parts by category
    const partsByCategory = await query(`
      SELECT 
        p.category,
        COUNT(*) as part_count,
        SUM(p.quantity) as total_quantity,
        SUM(p.quantity * p.price) as total_value
      FROM parts p
      GROUP BY p.category
      ORDER BY total_value DESC
    `);

    // Get recent inventory adjustments
    const recentAdjustments = await query(`
      SELECT 
        ia.*,
        p.name as part_name,
        p.part_number,
        CONCAT(u.first_name, ' ', u.last_name) as adjusted_by_name
      FROM inventory_adjustments ia
      JOIN parts p ON ia.part_id = p.part_id
      JOIN users u ON ia.adjusted_by = u.user_id
      ORDER BY ia.adjustment_date DESC
      LIMIT 10
    `);

    // Get recent part orders
    const recentOrders = await query(`
      SELECT 
        po.*,
        s.name as supplier_name,
        CONCAT(u.first_name, ' ', u.last_name) as ordered_by_name
      FROM part_orders po
      JOIN suppliers s ON po.supplier_id = s.supplier_id
      JOIN users u ON po.ordered_by = u.user_id
      ORDER BY po.order_date DESC
      LIMIT 10
    `);

    // Get inventory value over time (last 12 months)
    const inventoryValueHistory = await query(`
      SELECT 
        DATE_FORMAT(ia.adjustment_date, '%Y-%m') as month,
        SUM(CASE WHEN ia.adjustment_type = 'add' THEN ia.quantity ELSE -ia.quantity END) as net_change
      FROM inventory_adjustments ia
      WHERE ia.adjustment_date >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
      GROUP BY DATE_FORMAT(ia.adjustment_date, '%Y-%m')
      ORDER BY month ASC
    `);

    res.json({
      lowStockParts: lowStockParts.map(part => ({
        id: part.part_id,
        name: part.name,
        partNumber: part.part_number,
        category: part.category,
        quantity: part.quantity,
        reorderLevel: part.reorder_level,
        price: part.price,
        supplier: {
          name: part.supplier_name,
          email: part.supplier_email,
          phone: part.supplier_phone
        }
      })),
      partsByCategory: partsByCategory.map(category => ({
        category: category.category,
        partCount: category.part_count,
        totalQuantity: category.total_quantity,
        totalValue: category.total_value
      })),
      recentAdjustments: recentAdjustments.map(adjustment => ({
        id: adjustment.adjustment_id,
        partId: adjustment.part_id,
        partName: adjustment.part_name,
        partNumber: adjustment.part_number,
        adjustmentType: adjustment.adjustment_type,
        quantity: adjustment.quantity,
        reason: adjustment.reason,
        adjustmentDate: adjustment.adjustment_date,
        adjustedBy: adjustment.adjusted_by_name
      })),
      recentOrders: recentOrders.map(order => ({
        id: order.order_id,
        supplierId: order.supplier_id,
        supplierName: order.supplier_name,
        orderDate: order.order_date,
        status: order.status,
        totalAmount: order.total_amount,
        orderedBy: order.ordered_by_name,
        receivedDate: order.received_date
      })),
      inventoryValueHistory: inventoryValueHistory.map(item => ({
        month: item.month,
        netChange: item.net_change
      }))
    });
  } catch (error) {
    console.error('Error fetching inventory status data:', error.message);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;