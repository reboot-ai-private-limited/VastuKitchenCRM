import nodemailer, { type Transporter } from 'nodemailer';
import type { MailMessage, MailSender } from './mail.port.js';

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  fromName: () => Promise<string>;
}

export class SmtpMailSender implements MailSender {
  private readonly transport: Transporter;

  constructor(private readonly config: SmtpConfig) {
    this.transport = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      // 465 is TLS from the first byte; other ports must upgrade with STARTTLS.
      secure: config.port === 465,
      // Only a relay on this machine may be spoken to in the clear.
      requireTLS: config.port !== 465 && !['localhost', '127.0.0.1'].includes(config.host),
      auth: { user: config.user, pass: config.pass },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
  }

  configured() {
    return true;
  }

  async send(message: MailMessage) {
    await this.transport.sendMail({
      from: { name: await this.config.fromName(), address: this.config.user },
      ...message,
    });
  }
}

export const NO_MAIL: MailSender = {
  configured: () => false,
  send: () => Promise.reject(new Error('Email is not set up on the server.')),
};
