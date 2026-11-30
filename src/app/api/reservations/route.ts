import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "crypto";
import { supabaseRpc } from "@/lib/supabase-admin";

export const runtime = "nodejs";

type ReservationResult = {
  id: string;
  reservation_date: string;
  start_time: string;
  end_time: string;
  guests: number;
  duration_minutes: number;
  guest_name: string;
};

const errorMessage = (error: string | null) => {
  if (!error) return "Reservation could not be completed.";
  if (error === "not_configured") return "Reservation service is not configured.";
  if (error.includes("PGRST202") || error.includes("schema cache") || error.includes("function public.create_reservation")) {
    return "Reservation database setup is incomplete. Please run the Supabase migration.";
  }
  if (error.includes("column reference") && error.includes("ambiguous")) {
    return "Reservation database needs a small update. Please run the latest reservation SQL migration.";
  }
  if (error.includes("capacity_exceeded") || error.includes("reservations_no_overlap")) {
    return "That time is no longer available. Please choose another time.";
  }
  if (error.includes("outside_hours") || error.includes("invalid_time_interval")) {
    return "Please choose a valid opening time.";
  }
  if (error.includes("invalid_guest_details") || error.includes("invalid_guests")) {
    return "Please check your details and guest count.";
  }
  return "Reservation could not be completed. Please try again.";
};

const isDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

const isTime = (value: unknown): value is string =>
  typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);

type ConfirmationEmailArgs = {
  locale: "de" | "en";
  reservation: ReservationResult;
  email: string;
  phone: string;
  specialRequests: unknown[];
  cancellationToken?: string;
};

const sendReservationConfirmation = async ({
  locale,
  reservation,
  email,
  phone,
  specialRequests,
  cancellationToken,
}: ConfirmationEmailArgs) => {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return;

  const from = process.env.RESEND_FROM_EMAIL ?? "reservations@leosburgerkuecknitz.de";
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL
    ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "https://leosburgerkuecknitz.de");
  const language = locale === "de"
    ? {
        subject: "Deine Reservierung bei Leo’s ist bestätigt",
        greeting: "Hallo",
        intro: "Deine Reservierung bei Leo’s Juice & Burger in Lübeck-Kücknitz ist bestätigt. Wir freuen uns auf deinen Besuch!",
        details: "DEINE RESERVIERUNGSDETAILS",
        name: "Name",
        date: "Datum",
        time: "Uhrzeit",
        guests: "Gäste",
        duration: "Aufenthaltsdauer",
        phone: "Telefon",
        email: "E-Mail",
        requests: "Besondere Wünsche",
        none: "Keine",
        closing: "Bis bald bei Leo’s!",
        questions: "Bei Fragen erreichst du uns unter",
        cancel: "Reservierung stornieren",
      }
    : {
        subject: "Your reservation at Leo’s is confirmed",
        greeting: "Hey",
        intro: "Your reservation at Leo’s Juice & Burger in Lübeck-Kücknitz is confirmed. We look forward to your visit!",
        details: "YOUR RESERVATION DETAILS",
        name: "Name",
        date: "Date",
        time: "Time",
        guests: "Guests",
        duration: "Length of stay",
        phone: "Phone",
        email: "Email",
        requests: "Special requests",
        none: "None",
        closing: "See you soon at Leo’s!",
        questions: "If you have any questions, reach us at",
        cancel: "Cancel reservation",
      };

  const dateLabel = new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-US", {
    timeZone: "Europe/Berlin",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${reservation.reservation_date}T12:00:00`));
  const durationLabel = locale === "de"
    ? reservation.duration_minutes === 60 ? "1 Stunde" : "1 Stunde 30 Minuten"
    : reservation.duration_minutes === 60 ? "1 hour" : "1 hour 30 minutes";
  const requestLabels: Record<string, string> = locale === "de"
    ? { children: "Kinder dabei / Hochstuhl", dog: "Hund dabei" }
    : { children: "Bringing children / high chair", dog: "Bringing a dog" };
  const requestLabel = specialRequests
    .filter((request): request is string => typeof request === "string")
    .map((request) => requestLabels[request] ?? request)
    .join(", ") || language.none;

  const rows = [
    [language.name, reservation.guest_name],
    [language.date, dateLabel],
    [language.time, reservation.start_time.slice(0, 5)],
    [language.guests, String(reservation.guests)],
    [language.duration, durationLabel],
    [language.phone, phone],
    [language.email, email],
    [language.requests, requestLabel],
  ].map(([label, value]) => `
    <tr>
      <td style="padding:11px 0;border-bottom:1px solid #303238;color:#9da0a7;font-size:14px;line-height:1.4;">${escapeHtml(label)}</td>
      <td style="padding:11px 0;border-bottom:1px solid #303238;color:#f7f7f8;font-size:14px;line-height:1.4;font-weight:700;text-align:right;">${escapeHtml(value)}</td>
    </tr>`).join("");

  const html = `<!doctype html>
<html lang="${locale}">
  <body bgcolor="#000000" style="margin:0;padding:0;background-color:#000000 !important;color:#f7f7f8;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#000000" style="width:100%;background-color:#000000 !important;"><tr><td align="center" bgcolor="#000000" style="padding:20px 12px;background-color:#000000 !important;">
    <div style="box-sizing:border-box;width:100%;max-width:640px;margin:0 auto;padding:32px 20px 36px;background-color:#000000 !important;border:1px solid #2c2d31;border-radius:12px;">
      <div style="text-align:center;padding:0 0 24px;">
        <img src="${escapeHtml(siteUrl)}/images/leo-logo.png" width="88" height="88" alt="Leo’s Juice &amp; Burger" style="display:inline-block;object-fit:contain;">
      </div>
      <h1 style="margin:0 0 16px;color:#ffffff;font-size:26px;line-height:1.25;">${escapeHtml(language.greeting)} ${escapeHtml(reservation.guest_name)},</h1>
      <p style="margin:0;color:#bfc1c6;font-size:16px;line-height:1.5;">
        ${escapeHtml(language.intro).replace("Leo’s Juice & Burger", "<span style=\"color:#f2d98b\">Leo’s Juice &amp; Burger</span>")}
      </p>
      <h2 style="margin:32px 0 14px;color:#2bb673;font-size:12px;letter-spacing:2px;">${escapeHtml(language.details)}</h2>
      <div style="border:1px solid #1b8b4f;border-radius:10px;padding:8px 20px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">${rows}</table>
      </div>
      <p style="margin:26px 0 0;color:#f7f7f8;font-size:16px;line-height:1.5;">${escapeHtml(language.closing)}</p>
      <p style="margin:14px 0 0;color:#9da0a7;font-size:14px;line-height:1.5;">${escapeHtml(language.questions)} <a href="tel:+4945170323040" style="color:#75a7ff;">+49 451 70323040</a>.</p>${cancellationToken ? `<p style="margin:24px 0 0;text-align:center;"><a href="${escapeHtml(`${siteUrl}/api/reservations/cancel?id=${encodeURIComponent(reservation.id)}&token=${encodeURIComponent(cancellationToken)}&locale=${locale}`)}" style="display:inline-block;padding:12px 18px;border:1px solid #e8693f;border-radius:999px;color:#f2d98b;text-decoration:none;font-size:13px;font-weight:700;">${escapeHtml(language.cancel)}</a></p>` : ""}
      <p style="margin:26px 0 0;color:#676a72;font-size:11px;">Leo’s Juice &amp; Burger · Lübeck-Kücknitz</p>
    </div></td></tr></table>
  </body>
</html>`;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: `Leo’s Juice & Burger <${from}>`,
      to: [email],
      subject: language.subject,
      html,
    }),
  });

  if (!response.ok) {
    console.error("Resend reservation email failed with status", response.status);
  }
};

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const date = body.date;
  const time = body.time;
  const guests = body.guests;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const specialRequests = Array.isArray(body.specialRequests) ? body.specialRequests : [];
  const locale = body.locale === "en" ? "en" : "de";

  const todayInBerlin = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).reduce<Record<string, string>>((values, part) => { values[part.type] = part.value; return values; }, {});
  const berlinToday = todayInBerlin.year + "-" + todayInBerlin.month + "-" + todayInBerlin.day;

  if (!isDate(date) || date < berlinToday || !isTime(time) || !Number.isInteger(guests) || (guests as number) < 1 || (guests as number) > 10) {
    return NextResponse.json({ error: "Please choose a current or future date, time, and guest count." }, { status: 400 });
  }
  if (name.length < 2 || email.length < 3 || !email.includes("@") || phone.length < 5) {
    return NextResponse.json({ error: "Please check your contact details." }, { status: 400 });
  }

  const { data, error } = await supabaseRpc<ReservationResult[]>("create_reservation", {
    p_date: date,
    p_time: time,
    p_guests: guests,
    p_name: name,
    p_email: email,
    p_phone: phone,
    p_special_requests: specialRequests,
    p_timezone: "Europe/Berlin",
  });

  if (error) {
    const status = error === "not_configured" ? 503 : error.includes("capacity_exceeded") || error.includes("reservations_no_overlap") ? 409 : 400;
    return NextResponse.json({ error: errorMessage(error) }, { status });
  }

  const reservation = Array.isArray(data) ? data[0] : data;
  if (!reservation) return NextResponse.json({ error: "Reservation could not be completed." }, { status: 500 });

  const cancellationToken = randomBytes(32).toString("hex");
  const cancellationTokenHash = createHash("sha256").update(cancellationToken).digest("hex");
  const cancellationTokenResult = await supabaseRpc("set_reservation_cancellation_token", {
    p_id: reservation.id,
    p_token_hash: cancellationTokenHash,
  });

  try {
    await sendReservationConfirmation({
      locale,
      reservation,
      email,
      phone,
      specialRequests,
      cancellationToken: cancellationTokenResult.error ? undefined : cancellationToken,
    });
  } catch (error) {
    console.error("Resend reservation email failed", error instanceof Error ? error.message : "unknown error");
  }

  return NextResponse.json({
    reservation: {
      id: reservation.id,
      date: reservation.reservation_date,
      time: reservation.start_time.slice(0, 5),
      guests: reservation.guests,
      durationMinutes: reservation.duration_minutes,
      name: reservation.guest_name,
    },
  });
}
