const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');

// Load environment variables
require('dotenv').config();

// Create a transporter object
const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST || 'smtp.example.com',
  port: process.env.EMAIL_PORT || 587,
  secure: process.env.EMAIL_SECURE === 'true',
  auth: {
    user: process.env.EMAIL_USER || 'user@example.com',
    pass: process.env.EMAIL_PASSWORD || 'password'
  }
});

/**
 * Read email template from file
 * @param {string} templateName - Name of the template file without extension
 * @param {string} format - Format of the template (html or txt)
 * @returns {Promise<string>} - Template content
 */
const readTemplate = (templateName, format = 'html') => {
  return new Promise((resolve, reject) => {
    const templatePath = path.join(__dirname, '..', 'templates', `${templateName}.${format}`);
    fs.readFile(templatePath, 'utf8', (err, data) => {
      if (err) {
        console.error(`Error reading template: ${templatePath}`, err);
        reject(err);
        return;
      }
      resolve(data);
    });
  });
};

/**
 * Replace placeholders in template with actual values
 * @param {string} template - Email template with placeholders
 * @param {Object} data - Object containing values to replace placeholders
 * @returns {string} - Processed template
 */
const processTemplate = (template, data) => {
  let processedTemplate = template;
  
  // Replace all placeholders with format {{key}} with corresponding values
  Object.keys(data).forEach(key => {
    const placeholder = new RegExp(`\\{\\{${key}\\}\\}`, 'g');
    processedTemplate = processedTemplate.replace(placeholder, data[key] || '');
  });
  
  return processedTemplate;
};

/**
 * Send appointment confirmation email
 * @param {Object} appointmentData - Appointment details
 * @returns {Promise<Object>} - Email sending result
 */
const sendAppointmentConfirmation = async (appointmentData) => {
  try {
    // Generate a confirmation link (this would typically include a token)
    const confirmationLink = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/confirm-appointment?id=${appointmentData.id}`;
    
    // Prepare data for template
    const templateData = {
      ...appointmentData,
      confirmationLink
    };
    
    // Read HTML and text templates
    const [htmlTemplate, textTemplate] = await Promise.all([
      readTemplate('appointmentConfirmation', 'html'),
      readTemplate('appointmentConfirmation', 'txt')
    ]);
    
    // Process templates
    const htmlContent = processTemplate(htmlTemplate, templateData);
    const textContent = processTemplate(textTemplate, templateData);
    
    // Send email
    const mailOptions = {
      from: process.env.EMAIL_FROM || '"SpeedMotors Service" <service@speedmotors.com>',
      to: appointmentData.email,
      subject: 'Your Service Appointment Confirmation',
      text: textContent,
      html: htmlContent
    };
    
    const info = await transporter.sendMail(mailOptions);
    console.log('Email sent successfully:', info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error('Error sending confirmation email:', error);
    return { success: false, error: error.message };
  }
};

module.exports = {
  sendAppointmentConfirmation
};