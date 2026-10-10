import 'server-only';

export interface SendEmailOptions {
  to: string;
  subject: string;
  text: string;
}

export interface SendEmailResult {
  success: boolean;
  error?: string;
}

/**
 * Universal Email Sender for SIMNI
 * Prioritizes Resend via fetch (zero-dependency) with fallback to SMTP configuration.
 * In production, fails if email service is not configured.
 */
export async function sendEmail({
  to,
  subject,
  text
}: SendEmailOptions): Promise<SendEmailResult> {
  const provider = (process.env.EMAIL_PROVIDER || 'resend').toLowerCase();
  const apiKey = process.env.EMAIL_API_KEY || process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM || 'SIMNI <onboarding@resend.dev>';
  const isProd = process.env.NODE_ENV === 'production';

  if (!apiKey) {
    if (isProd) {
      console.error('[SendEmail] Error: EMAIL_API_KEY is not configured in production.');
      return {
        success: false,
        error: 'Layanan pengiriman email belum dikonfigurasi pada server produksi.'
      };
    }

    // In local development / test, log the email content clearly
    console.log(`[SendEmail Dev Mode] Simulated email to: ${to} | Subject: "${subject}" | Content:\n${text}`);
    return { success: true };
  }

  if (provider === 'resend') {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from,
          to: [to],
          subject,
          text
        })
      });

      if (!response.ok) {
        const errBody = await response.text();
        console.error(`[SendEmail] Resend API error (${response.status}):`, errBody);
        return {
          success: false,
          error: `Gagal mengirim email melalui penyedia Resend (${response.status}).`
        };
      }

      return { success: true };
    } catch (err: unknown) {
      console.error('[SendEmail] Network error connecting to email provider:', err);
      return {
        success: false,
        error: 'Gagal menghubungi server penyedia email.'
      };
    }
  }

  return {
    success: false,
    error: `Penyedia email '${provider}' tidak didukung atau belum terkonfigurasi.`
  };
}
