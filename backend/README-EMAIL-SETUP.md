# Email Confirmation Setup for SpeedMotors

This document provides instructions for setting up and testing the email confirmation functionality for service appointments.

## Setup Instructions

1. **Configure Environment Variables**

   Copy the `.env.example` file to a new file named `.env` and update the email configuration:

   ```
   cp .env.example .env
   ```

   Edit the `.env` file and update the following variables with your email provider details:

   ```
   EMAIL_HOST=smtp.example.com     # Your SMTP server (e.g., smtp.gmail.com)
   EMAIL_PORT=587                  # SMTP port (typically 587 for TLS)
   EMAIL_SECURE=false              # Set to true for 465 port, false for other ports
   EMAIL_USER=user@example.com     # Your email address
   EMAIL_PASSWORD=your_password    # Your email password or app password
   EMAIL_FROM="SpeedMotors Service <service@speedmotors.com>"
   FRONTEND_URL=http://localhost:3000
   ```

   **Note for Gmail users**: If you're using Gmail, you'll need to create an "App Password" instead of using your regular password. See [Google's documentation](https://support.google.com/accounts/answer/185833) for details.

2. **Restart the Server**

   After configuring the environment variables, restart the server to apply the changes:

   ```
   npm run dev
   ```

## Testing the Email Functionality

1. **Using the Frontend**

   - Navigate to the Services page at http://localhost:3000/services
   - Fill out the appointment form with valid information
   - Submit the form
   - You should receive a confirmation email at the address you provided

2. **Using API Directly**

   You can also test the API directly using tools like Postman or curl:

   ```bash
   curl -X POST http://localhost:3001/api/public/appointments \
     -H "Content-Type: application/json" \
     -d '{
       "name": "Test User",
       "email": "your-email@example.com",
       "phone": "555-123-4567",
       "serviceType": "Oil Change",
       "date": "2023-12-01",
       "time": "10:00 AM",
       "notes": "Test appointment"
     }'
   ```

## Troubleshooting

1. **Check Server Logs**

   If emails are not being sent, check the server logs for error messages.

2. **Email Provider Settings**

   - Ensure your email provider allows SMTP access
   - For Gmail, make sure "Less secure app access" is enabled or use an App Password
   - Check if your email provider has daily sending limits

3. **Firewall/Network Issues**

   Ensure your server can connect to the SMTP server (ports 587 or 465 should be open)

## Customizing Email Templates

Email templates are located in the `backend/templates` directory:

- `appointmentConfirmation.html` - HTML version of the confirmation email
- `appointmentConfirmation.txt` - Plain text version of the confirmation email

You can modify these templates to change the appearance and content of the confirmation emails. The templates use placeholders in the format `{{placeholder}}` that will be replaced with actual values when the email is sent.