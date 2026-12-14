import nodemailer from 'nodemailer';
import { config } from '../config/env.js';

/**
 * Checks whether real SMTP credentials are configured in environment.
 */
export const isSmtpConfigured = () => {
  return Boolean(config.smtp.host && config.smtp.user && config.smtp.pass);
};

/**
 * Sends a password reset OTP email via configured SMTP server.
 */
export const sendPasswordResetEmail = async ({ toEmail, fullName, otpCode, expiresMinutes = 15 }) => {
  if (!isSmtpConfigured()) {
    const err = new Error('Layanan pengiriman email (SMTP) belum dikonfigurasi pada server');
    err.code = 'EMAIL_SERVICE_NOT_CONFIGURED';
    throw err;
  }

  const transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: {
      user: config.smtp.user,
      pass: config.smtp.pass,
    },
  });

  const safeName = fullName || 'Pengguna';
  const subject = 'Kode Reset Kata Sandi — SPK Periferal Lab Komputer';
  const textBody = [
    `Assalamu'alaikum ${safeName},`,
    '',
    'Anda menerima email ini karena ada permintaan pengaturan ulang kata sandi akun SPK Periferal Lab Komputer Ponpes Al Ihsan Baron.',
    '',
    `Kode Verifikasi Anda: ${otpCode}`,
    `Kode ini berlaku selama ${expiresMinutes} menit dan hanya dapat digunakan satu kali.`,
    '',
    'Jangan bagikan kode verifikasi ini kepada siapa pun. Jika Anda tidak merasa meminta reset kata sandi, abaikan email ini.',
    '',
    'Hormat kami,',
    'Tim Lab Komputer Ponpes Al Ihsan Baron',
  ].join('\n');

  const htmlBody = `
    <div style="font-family: Arial, Helvetica, sans-serif; max-width: 520px; margin: 0 auto; color: #0F172A; border: 1px solid #CBD5E1; border-radius: 12px; overflow: hidden;">
      <div style="background-color: #172554; color: #FFFFFF; padding: 18px 24px;">
        <h2 style="margin: 0; font-size: 16px;">SPK Periferal Lab Komputer</h2>
        <p style="margin: 4px 0 0 0; font-size: 12px; color: #CBD5E1;">Pondok Pesantren Al Ihsan Baron</p>
      </div>
      <div style="padding: 24px; background-color: #FFFFFF;">
        <p style="margin: 0 0 12px 0; font-size: 14px;">Assalamu'alaikum <strong>${safeName}</strong>,</p>
        <p style="margin: 0 0 16px 0; font-size: 13.5px; line-height: 1.6; color: #334155;">
          Kami menerima permintaan pengaturan ulang kata sandi untuk akun Anda. Masukkan kode verifikasi berikut pada halaman login aplikasi:
        </p>
        <div style="background-color: #EFF6FF; border: 1px dashed #3B82F6; border-radius: 10px; padding: 16px; text-align: center; margin: 18px 0;">
          <div style="font-size: 11px; color: #1D4ED8; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;">Kode Verifikasi Reset Sandi</div>
          <div style="font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #172554; margin-top: 6px;">${otpCode}</div>
        </div>
        <p style="margin: 0 0 10px 0; font-size: 12.5px; color: #475569;">
          • Kode ini berlaku selama <strong>${expiresMinutes} menit</strong> dan hanya dapat digunakan satu kali.<br/>
          • Demi keamanan, jangan bagikan kode ini kepada siapa pun.
        </p>
        <p style="margin: 16px 0 0 0; font-size: 12px; color: #64748B;">
          Jika Anda tidak mengajukan permintaan ini, silakan abaikan email ini.
        </p>
      </div>
    </div>
  `;

  await transporter.sendMail({
    from: config.smtp.from,
    to: toEmail,
    subject,
    text: textBody,
    html: htmlBody,
  });
};
