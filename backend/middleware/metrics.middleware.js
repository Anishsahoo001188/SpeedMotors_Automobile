/**
 * Metrics Middleware
 * Collects and exposes Prometheus metrics for the application
 */

const promClient = require('prom-client');
const collectDefaultMetrics = promClient.collectDefaultMetrics;

// Create a Registry to register the metrics
const register = new promClient.Registry();

// Add default metrics (CPU, memory, etc.)
collectDefaultMetrics({ register });

// Create custom metrics
const httpRequestDurationMicroseconds = new promClient.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duration of HTTP requests in seconds',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.01, 0.05, 0.1, 0.5, 1, 2, 5, 10]
});

const httpRequestCounter = new promClient.Counter({
  name: 'http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'route', 'status_code']
});

const databaseQueryDurationMicroseconds = new promClient.Histogram({
  name: 'database_query_duration_seconds',
  help: 'Duration of database queries in seconds',
  labelNames: ['query_type', 'table'],
  buckets: [0.01, 0.05, 0.1, 0.5, 1, 2, 5, 10]
});

// Register the custom metrics
register.registerMetric(httpRequestDurationMicroseconds);
register.registerMetric(httpRequestCounter);
register.registerMetric(databaseQueryDurationMicroseconds);

// Middleware to measure request duration and count
const metricsMiddleware = (req, res, next) => {
  // Skip metrics route to avoid circular measurements
  if (req.path === '/api/metrics') {
    return next();
  }

  // Start the timer
  const start = Date.now();
  
  // Record the original end method
  const originalEnd = res.end;
  
  // Override the end method to capture metrics before sending response
  res.end = function(...args) {
    // Calculate request duration
    const duration = (Date.now() - start) / 1000;
    
    // Simplify route by removing IDs for better metric grouping
    let route = req.route ? req.route.path : req.path;
    
    // Replace route parameters with placeholders
    route = route.replace(/\d+/g, ':id');
    
    // Record metrics
    httpRequestDurationMicroseconds
      .labels(req.method, route, res.statusCode)
      .observe(duration);
    
    httpRequestCounter
      .labels(req.method, route, res.statusCode)
      .inc();
    
    // Call the original end method
    return originalEnd.apply(res, args);
  };
  
  next();
};

// Database query timing wrapper
const measureDatabaseQuery = async (queryType, table, queryFn) => {
  const start = Date.now();
  try {
    return await queryFn();
  } finally {
    const duration = (Date.now() - start) / 1000;
    databaseQueryDurationMicroseconds
      .labels(queryType, table)
      .observe(duration);
  }
};

// Metrics endpoint handler
const getMetrics = async (req, res) => {
  try {
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  } catch (error) {
    res.status(500).end(error);
  }
};

module.exports = {
  metricsMiddleware,
  measureDatabaseQuery,
  getMetrics,
  register
};