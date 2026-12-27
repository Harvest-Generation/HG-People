// <!-- AGENT: BACKEND -->
import 'server-only';
import nodemailer from 'nodemailer';
import { escapeHtml } from '@/lib/email/html';
import { logOperationalEvent, OPERATIONAL_EVENTS } from '@/lib/observability/logger';
import { formatChurchRange, type RoomBookingView } from '@/lib/rooms/shared';

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp-relay.brevo.com',
  port: Number(process.env.SMTP_PORT) || 587,
  secure: false,
  auth: {
    user: process.env.BREVO_SMTP_USER || '',
    pass: process.env.BREVO_SMTP_KEY || '',
  },
});

export type RoomBookingUpdate = 'approved' | 'declined' | 'changed' | 'cancelled';

const COPY: Record<RoomBookingUpdate, { subject: string; heading: string; line: string }> = {
  approved: { subject: 'Your room booking is confirmed', heading: 'Your booking is confirmed', line: 'Your room booking has been approved.' },
  declined: { subject: 'Your room booking request was declined', heading: 'Your booking request was declined', line: 'Sorry, we could not approve this room booking.' },
  changed: { subject: 'Your room booking was changed', heading: 'Your booking was changed', line: 'An administrator changed your room booking. The new details are below.' },
  cancelled: { subject: 'Your room booking was cancelled', heading: 'Your booking was cancelled', line: 'An administrator cancelled your room booking.' },
};

/** Tells the person who booked what an admin decided. Bookings without a requester email are skipped. */
export async function sendRoomBookingUpdate(input: {
  update: RoomBookingUpdate;
  booking: RoomBookingView;
  roomNames: string[];
  note?: string | null;
}): Promise<{ sent: boolean; error?: string }> {
  const { update, booking, roomNames, note } = input;
  if (!booking.requester_email) return { sent: false, error: 'No requester email' };
  if (!process.env.BREVO_SMTP_USER || !process.env.BREVO_SMTP_KEY) {
    return { sent: false, error: 'Brevo SMTP is not configured' };
  }

  const copy = COPY[update];
  const rooms = booking.whole_church ? 'Whole church' : roomNames.join(', ');
  try {
    await transporter.sendMail({
      from: '"Harvest Generation Church" <noreply@harvestgen.org>',
      to: booking.requester_email,
      subject: copy.subject,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#0f1f17">
          <h2 style="color:#047857">Harvest Generation Church</h2>
          <h1 style="font-weight:400">${escapeHtml(copy.heading)}</h1>
          <p>Hi ${escapeHtml(booking.requester_name ?? 'there')},</p>
          <p>${escapeHtml(copy.line)}</p>
          <table style="border-collapse:collapse;margin:16px 0">
            <tr><td style="padding:4px 16px 4px 0;color:#5b6b62">Rooms</td><td>${escapeHtml(rooms)}</td></tr>
            <tr><td style="padding:4px 16px 4px 0;color:#5b6b62">When</td><td>${escapeHtml(formatChurchRange(booking.start_at, booking.end_at))}</td></tr>
            ${booking.purpose ? `<tr><td style="padding:4px 16px 4px 0;color:#5b6b62">Purpose</td><td>${escapeHtml(booking.purpose)}</td></tr>` : ''}
          </table>
          ${note ? `<p><strong>Note from the church:</strong> ${escapeHtml(note)}</p>` : ''}
          <p style="color:#5b6b62;font-size:13px">Questions? Reply to the church office.</p>
        </div>`,
    });
    return { sent: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logOperationalEvent({
      event: OPERATIONAL_EVENTS.emailSendFailed,
      severity: 'warning',
      resourceType: 'room_booking',
      resourceId: booking.id,
      metadata: { update },
    }, error);
    return { sent: false, error: message };
  }
}
