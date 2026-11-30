import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import { supabaseRpc } from "@/lib/supabase-admin";

export const runtime = "nodejs";

type CancelledReservation = {
  id: string;
  reservation_date: string;
  start_time: string;
  guests: number;
  duration_minutes: number;
  guest_name: string;
  guest_email: string;
  guest_phone: string;
  special_requests: unknown[];
};

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);

const page = (title: string, body: string, status = 200) =>
  new NextResponse(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#000;color:#fff;font-family:Arial,Helvetica,sans-serif;"><main style="max-width:560px;margin:0 auto;padding:64px 24px;text-align:center;"><img src="https://leosburgerkuecknitz.de/images/leo-logo.png" width="88" height="88" alt="Leo’s Juice &amp; Burger" style="object-fit:contain;"><h1 style="font-size:26px;line-height:1.25;">${escapeHtml(title)}</h1>${body}</main></body></html>`, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });

const errorCopy = (error: string | null, locale: "de" | "en") => {
  if (locale === "de") {
    if (error?.includes("cancellation_window_closed")) return "Die Reservierung kann weniger als eine Stunde vor Beginn nicht mehr storniert werden.";
    if (error?.includes("already_cancelled")) return "Diese Reservierung wurde bereits storniert.";
    return "Der Stornierungslink ist ungültig oder abgelaufen.";
  }
  if (error?.includes("cancellation_window_closed")) return "Reservations can no longer be cancelled less than one hour before the start time.";
  if (error?.includes("already_cancelled")) return "This reservation has already been cancelled.";
  return "This cancellation link is invalid or has expired.";
};

const sendCancellationEmail = async (reservation: CancelledReservation, locale: "de" | "en") => {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return;
  const from = process.env.RESEND_FROM_EMAIL ?? "reservierung@leosburgerkuecknitz.de";
  const language = locale === "de"
    ? { subject: "Deine Reservierung bei Leo’s wurde storniert", greeting: "Hallo", intro: "Deine Reservierung bei Leo’s Juice & Burger in Lübeck-Kücknitz wurde erfolgreich storniert.", date: "Datum", time: "Uhrzeit", guests: "Gäste", closing: "Vielleicht sehen wir uns bald wieder bei Leo’s!" }
    : { subject: "Your reservation at Leo’s has been cancelled", greeting: "Hey", intro: "Your reservation at Leo’s Juice & Burger in Lübeck-Kücknitz has been cancelled successfully.", date: "Date", time: "Time", guests: "Guests", closing: "We hope to see you again at Leo’s soon!" };
  const dateLabel = new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-US", { timeZone: "Europe/Berlin", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${reservation.reservation_date}T12:00:00`));
  const html = `<!doctype html><html lang="${locale}"><body bgcolor="#000000" style="margin:0;padding:0;background:#000;color:#f7f7f8;font-family:Arial,Helvetica,sans-serif;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#000000"><tr><td align="center" style="padding:20px 12px;background:#000;"><div style="box-sizing:border-box;width:100%;max-width:640px;padding:32px 20px 36px;background:#000;border:1px solid #2c2d31;border-radius:12px;text-align:left;"><div style="text-align:center;padding-bottom:24px;"><img src="https://leosburgerkuecknitz.de/images/leo-logo.png" width="88" height="88" alt="Leo’s Juice &amp; Burger" style="object-fit:contain;"></div><h1 style="margin:0 0 16px;color:#fff;font-size:24px;line-height:1.25;">${escapeHtml(language.greeting)} ${escapeHtml(reservation.guest_name)},</h1><p style="margin:0;color:#bfc1c6;font-size:16px;line-height:1.5;">${escapeHtml(language.intro)}</p><div style="margin:28px 0 0;padding:8px 20px;border:1px solid #1b8b4f;border-radius:10px;"><p style="margin:11px 0;border-bottom:1px solid #303238;padding-bottom:11px;color:#9da0a7;font-size:14px;">${escapeHtml(language.date)} <strong style="float:right;color:#f7f7f8;">${escapeHtml(dateLabel)}</strong></p><p style="margin:11px 0;border-bottom:1px solid #303238;padding-bottom:11px;color:#9da0a7;font-size:14px;">${escapeHtml(language.time)} <strong style="float:right;color:#f7f7f8;">${escapeHtml(reservation.start_time.slice(0, 5))}</strong></p><p style="margin:11px 0;color:#9da0a7;font-size:14px;">${escapeHtml(language.guests)} <strong style="float:right;color:#f7f7f8;">${reservation.guests}</strong></p></div><p style="margin:26px 0 0;color:#f7f7f8;font-size:16px;line-height:1.5;">${escapeHtml(language.closing)}</p><p style="margin:26px 0 0;color:#676a72;font-size:11px;">Leo’s Juice &amp; Burger · Lübeck-Kücknitz</p></div></td></tr></table></body></html>`;
  const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ from: `Leo’s Juice & Burger <${from}>`, to: [reservation.guest_email], subject: language.subject, html }) });
  if (!response.ok) console.error("Resend cancellation email failed with status", response.status);
};

const validParams = (request: NextRequest) => {
  const params = request.nextUrl.searchParams;
  const id = params.get("id") ?? "";
  const token = params.get("token") ?? "";
  const locale: "de" | "en" = params.get("locale") === "en" ? "en" : "de";
  return { id, token, locale, valid: /^[0-9a-f-]{36}$/i.test(id) && /^[0-9a-f]{64}$/i.test(token) };
};

export async function GET(request: NextRequest) {
  const { id, token, locale, valid } = validParams(request);
  if (!valid) return page(locale === "de" ? "Stornierungslink ungültig" : "Invalid cancellation link", `<p style="color:#bfc1c6;">${escapeHtml(errorCopy("invalid", locale))}</p>`, 400);
  const title = locale === "de" ? "Reservierung stornieren?" : "Cancel your reservation?";
  const prompt = locale === "de" ? "Möchtest du diese Reservierung wirklich stornieren?" : "Are you sure you want to cancel this reservation?";
  const button = locale === "de" ? "Reservierung stornieren" : "Cancel reservation";
  return page(title, `<p style="color:#bfc1c6;font-size:16px;line-height:1.5;">${prompt}</p><form method="post"><input type="hidden" name="id" value="${escapeHtml(id)}"><input type="hidden" name="token" value="${escapeHtml(token)}"><input type="hidden" name="locale" value="${locale}"><button type="submit" style="margin-top:20px;padding:13px 22px;border:0;border-radius:999px;background:#e8693f;color:#1b100a;font-weight:700;cursor:pointer;">${escapeHtml(button)}</button></form>`);
}

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const id = String(form.get("id") ?? "");
  const token = String(form.get("token") ?? "");
  const locale = form.get("locale") === "en" ? "en" : "de";
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f]{64}$/i.test(token)) return page(locale === "de" ? "Stornierungslink ungültig" : "Invalid cancellation link", `<p style="color:#bfc1c6;">${escapeHtml(errorCopy("invalid", locale))}</p>`, 400);
  const { data, error } = await supabaseRpc<CancelledReservation[]>("cancel_reservation", { p_id: id, p_token_hash: createHash("sha256").update(token).digest("hex"), p_timezone: "Europe/Berlin" });
  if (error || !data?.[0]) return page(locale === "de" ? "Stornierung nicht möglich" : "Cancellation unavailable", `<p style="color:#bfc1c6;">${escapeHtml(errorCopy(error, locale))}</p>`, 400);
  try { await sendCancellationEmail(data[0], locale); } catch (sendError) { console.error("Resend cancellation email failed", sendError instanceof Error ? sendError.message : "unknown error"); }
  return page(locale === "de" ? "Reservierung storniert" : "Reservation cancelled", `<p style="color:#bfc1c6;">${locale === "de" ? "Deine Reservierung wurde erfolgreich storniert." : "Your reservation has been cancelled successfully."}</p>`);
}
