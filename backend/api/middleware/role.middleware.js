/**
 * Role-based Authorization Middleware
 * Restricts access to routes based on user roles
 */

/**
 * Middleware to check if user has required roles
 * @param {string[]} roles - Array of allowed roles
 * @returns {function} Middleware function
 */
module.exports = function(roles) {
  return function(req, res, next) {
    // Check if user exists in request (set by auth middleware)
    if (!req.user) {
      return res.status(401).json({ error: 'User not authenticated' });
    }

    // Check if user role is in the allowed roles
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ 
        error: 'Access denied. Insufficient permissions' 
      });
    }

    // User has required role, proceed
    next();
  };
};