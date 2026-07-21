/**
 * Email Service
 * AWS SES for sending emails
 */

import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import { config } from '../utils/config';
import { logger } from '../utils/logger';

const client = new SESClient({ region: config.get('REGION') });

const FROM_EMAIL = process.env.SES_FROM_EMAIL || 'noreply@example.com';
const APP_URL = process.env.APP_URL || 'https://app.example.com';

export class EmailService {
  /**
   * Send invitation email to new user
   */
  static async sendInvitationEmail(
    toEmail: string,
    firstName: string,
    role: string,
    invitationToken: string
  ): Promise<void> {
    const invitationUrl = `${APP_URL}/accept-invite?token=${invitationToken}`;

    const subject = 'Welcome to PH Tax App - Account Created';
    
    const htmlBody = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background-color: #0066cc; color: white; padding: 20px; text-align: center; }
          .content { padding: 20px; background-color: #f9f9f9; }
          .button { display: inline-block; padding: 12px 24px; background-color: #0066cc; color: white; text-decoration: none; border-radius: 4px; margin: 20px 0; }
          .details { background-color: white; padding: 15px; border-left: 4px solid #0066cc; margin: 20px 0; }
          .footer { padding: 20px; text-align: center; color: #666; font-size: 12px; }
          .requirements { background-color: white; padding: 15px; margin: 20px 0; }
          ul { margin: 10px 0; padding-left: 20px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>PH Tax App</h1>
            <p>Philippine Tax Invoicing & Sales Management</p>
          </div>
          
          <div class="content">
            <h2>Welcome, ${firstName}!</h2>
            
            <p>An administrator has created an account for you in the Philippine Tax Invoicing & Sales Management Application.</p>
            
            <div class="details">
              <p><strong>Your Account Details:</strong></p>
              <ul>
                <li><strong>Email:</strong> ${toEmail}</li>
                <li><strong>Role:</strong> ${role}</li>
              </ul>
            </div>
            
            <p>To activate your account and set your password, please click the button below:</p>
            
            <div style="text-align: center;">
              <a href="${invitationUrl}" class="button">Activate Account</a>
            </div>
            
            <p><small>Or copy this link: ${invitationUrl}</small></p>
            
            <p><strong>⚠️ This invitation link expires in 7 days.</strong></p>
            
            <div class="requirements">
              <p><strong>Password Requirements:</strong></p>
              <ul>
                <li>At least 12 characters long</li>
                <li>Include uppercase and lowercase letters</li>
                <li>Include numbers</li>
                <li>Include special characters (!@#$%^&*)</li>
              </ul>
            </div>
            
            <p>After signing in for the first time, you will be required to set up Multi-Factor Authentication (MFA) using an authenticator app before you can access the system.</p>
            
            <p>If you did not expect this email or have any questions, please contact your administrator.</p>
          </div>
          
          <div class="footer">
            <p>This is an automated message from PH Tax App</p>
            <p>Powered by AWS Cognito | Secure Authentication</p>
          </div>
        </div>
      </body>
      </html>
    `;

    const textBody = `
Welcome to PH Tax App, ${firstName}!

An administrator has created an account for you in the Philippine Tax Invoicing & Sales Management Application.

Your Account Details:
- Email: ${toEmail}
- Role: ${role}

To activate your account:
1. Click this link: ${invitationUrl}
2. The link expires in 7 days
3. You will be prompted to set your password

Password Requirements:
- At least 12 characters long
- Include uppercase and lowercase letters
- Include numbers and special characters

After signing in for the first time, you will be required to set up Multi-Factor Authentication (MFA) using an authenticator app before you can access the system.

If you did not expect this email, please contact your administrator.

---
PH Tax App
Powered by AWS Cognito
    `;

    try {
      const command = new SendEmailCommand({
        Source: FROM_EMAIL,
        Destination: {
          ToAddresses: [toEmail],
        },
        Message: {
          Subject: {
            Data: subject,
            Charset: 'UTF-8',
          },
          Body: {
            Html: {
              Data: htmlBody,
              Charset: 'UTF-8',
            },
            Text: {
              Data: textBody,
              Charset: 'UTF-8',
            },
          },
        },
      });

      await client.send(command);

      logger.info('Invitation email sent', { toEmail });
    } catch (error: any) {
      logger.error('Failed to send invitation email', error, { toEmail });
      // Don't throw - email failure shouldn't block user creation
    }
  }

  /**
   * Send password reset email
   */
  static async sendPasswordResetEmail(
    toEmail: string,
    firstName: string
  ): Promise<void> {
    const subject = 'PH Tax App - Password Reset';

    const htmlBody = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background-color: #0066cc; color: white; padding: 20px; text-align: center; }
          .content { padding: 20px; background-color: #f9f9f9; }
          .footer { padding: 20px; text-align: center; color: #666; font-size: 12px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>PH Tax App</h1>
          </div>
          
          <div class="content">
            <h2>Password Reset</h2>
            
            <p>Hi ${firstName},</p>
            
            <p>An administrator has reset your password. You will be prompted to set a new password when you next sign in.</p>
            
            <p>If you did not request this password reset, please contact your administrator immediately.</p>
          </div>
          
          <div class="footer">
            <p>This is an automated message from PH Tax App</p>
          </div>
        </div>
      </body>
      </html>
    `;

    const textBody = `
Password Reset

Hi ${firstName},

An administrator has reset your password. You will be prompted to set a new password when you next sign in.

If you did not request this password reset, please contact your administrator immediately.

---
PH Tax App
    `;

    try {
      const command = new SendEmailCommand({
        Source: FROM_EMAIL,
        Destination: {
          ToAddresses: [toEmail],
        },
        Message: {
          Subject: {
            Data: subject,
            Charset: 'UTF-8',
          },
          Body: {
            Html: {
              Data: htmlBody,
              Charset: 'UTF-8',
            },
            Text: {
              Data: textBody,
              Charset: 'UTF-8',
            },
          },
        },
      });

      await client.send(command);

      logger.info('Password reset email sent', { toEmail });
    } catch (error: any) {
      logger.error('Failed to send password reset email', error, { toEmail });
    }
  }
}
