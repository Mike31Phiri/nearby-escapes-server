import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { Resend } from 'resend';

/**
 * Shared email transport.
 * Notifications and receipts both use this service, so neither service
 * depends on the other to send an email.
 */
@Injectable()
export class MailService {
  private transporter!: nodemailer.Transporter;
  private resendClient: Resend | null = null;
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly config: ConfigService) {
    if (config.get<string>('NODE_ENV') !== 'production') {
      this.logger.log(
        'Email delivery is disabled outside production; auth codes and reset links will be logged for local development.',
      );
      return;
    }

    const rawApiKey =
      config.get<string>('RESEND_API_KEY') ||
      config.get<string>('MAIL_PASS') ||
      process.env.RESEND_API_KEY ||
      process.env.MAIL_PASS;
    const resendApiKey = rawApiKey?.trim().replace(/^["']|["']$/g, '');
    const host = (config.get<string>('MAIL_HOST') || 'smtp.gmail.com').trim();
    const port = Number(config.get('MAIL_PORT')) || 587;
    const user = (config.get<string>('MAIL_USER') || '').trim();
    const pass = (config.get<string>('MAIL_PASS') || '')
      .trim()
      .replace(/^["']|["']$/g, '');

    if (resendApiKey?.startsWith('re_')) {
      this.resendClient = new Resend(resendApiKey);
      this.logger.log(
        `Resend client initialized (${resendApiKey.substring(0, 7)}...)`,
      );
    } else {
      this.logger.log(`Using SMTP email transporter (${host}:${port})`);
    }

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: {
        user,
        pass,
      },
      tls: { rejectUnauthorized: false },
    });

    this.transporter.verify((err) => {
      if (err) this.logger.error(`Mail transporter error: ${err.message}`);
      else this.logger.log('Mail transporter ready');
    });
  }

  async sendReceiptEmail(
    to: string,
    subject: string,
    html: string,
    attachment: { filename: string; content: Buffer; contentType?: string },
  ) {
    await this.send(to, subject, html, [
      {
        filename: attachment.filename,
        content: attachment.content,
        contentType: attachment.contentType || 'application/pdf',
      },
    ]);
  }

  async send(
    to: string,
    subject: string,
    html: string,
    attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>,
  ) {
    if (this.config.get<string>('NODE_ENV') !== 'production') {
      this.logger.debug(`Email skipped in development: ${subject} -> ${to}`);
      return;
    }

    const from = (
      this.config.get<string>('MAIL_FROM') ||
      'Nearby Escapes <onboarding@resend.dev>'
    ).trim();
    const isTestDomain = from.includes('resend.dev');
    const mailOverride =
      this.config.get<string>('MAIL_DEV_OVERRIDE') ||
      process.env.MAIL_DEV_OVERRIDE;
    const isProd = this.config.get<string>('NODE_ENV') === 'production';

    // When using unverified onboarding@resend.dev, Resend ONLY allows sending to the account owner.
    // If sending to any other address with onboarding@resend.dev, Resend will reject with HTTP 403.
    // When using Gmail or custom SMTP, emails are sent directly to the recipient!
    let recipient = to;
    if (mailOverride && isTestDomain) {
      if (to.toLowerCase() !== mailOverride.toLowerCase()) {
        this.logger.warn(
          `[Test Sandbox Notice] Sender domain is ${from}. Re-routing email intended for "${to}" to verified email: "${mailOverride}".`,
        );
      }
      recipient = mailOverride;
    }

    // 1. Try sending via official Resend client if available
    if (this.resendClient) {
      try {
        const { data, error } = await this.resendClient.emails.send({
          from,
          to: recipient,
          subject,
          html,
          ...(attachments?.length
            ? {
                attachments: attachments.map((item) => ({
                  filename: item.filename,
                  content: item.content.toString('base64'),
                })),
              }
            : {}),
        });

        if (!error && data?.id) {
          this.logger.log(
            `Email successfully sent via Resend API to ${recipient} (id: ${data.id})`,
          );
          return;
        }

        if (error) {
          this.logger.error(
            `Resend API error for ${recipient}: ${error.message} (${error.name || (error as any).statusCode})`,
          );
          if (error.message?.includes('only send testing emails')) {
            this.logger.error(
              `CRITICAL: Resend test domain restriction. Verify your domain at resend.com/domains and set MAIL_FROM to an address with that domain, or test using your account owner email.`,
            );
          }
        }
      } catch (err: any) {
        this.logger.error(
          `Resend API request exception: ${err.message}. Attempting fallback to SMTP transporter.`,
        );
      }
    }

    // 2. Fallback to nodemailer transporter (smtp.resend.com)
    try {
      const info = await this.transporter.sendMail({
        from,
        to: recipient,
        subject,
        html,
        ...(attachments?.length ? { attachments } : {}),
      });
      this.logger.log(
        `Email successfully sent via SMTP transporter to ${recipient} (messageId: ${info?.messageId})`,
      );
    } catch (err: any) {
      this.logger.error(
        `Failed to send email to ${recipient} via SMTP: ${err.message}`,
      );
    }
  }
}
