/** Sending email. Provider-neutral: SMTP today, another provider means one new adapter. */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  attachments?: Array<{ filename: string; content: Buffer; contentType: string }>;
}

export interface MailSender {
  /** False when no account is set up: nothing can be sent. */
  configured(): boolean;
  /** Resolves once the mail server has ACCEPTED the message (not that it reached the inbox). */
  send(message: MailMessage): Promise<void>;
}
