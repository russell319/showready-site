// ShowReady: welcome email, sent about an hour after a new user confirms their email.
// Called hourly by cron job showready-welcome. Each account gets it once (profiles.welcome_sent_at).
// Admin and demo accounts are skipped. Versions: supplier (and both), organiser, film.
// Preview: POST {"preview":"supplier"|"organiser"|"film","founding":true} sends a sample to hello@ only.
// Dec 2026 rewrite: ShowReady speaks, the founder signs. Problem first, industry background as the reason
// it exists, one clear action per email, no "if it doesn't work" wording.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import nodemailer from "npm:nodemailer@6.9.14";

const SITE = Deno.env.get("SITE_URL") ?? "https://beshowready.co.uk";
const FROM = Deno.env.get("SMTP_FROM") ?? "hello@beshowready.co.uk";
const HOST = Deno.env.get("SMTP_HOST") ?? "smtp.livemail.co.uk";
const PORT = Number(Deno.env.get("SMTP_PORT") ?? "465");
const USER = Deno.env.get("SMTP_USER") ?? FROM;

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const esc = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const BUSINESSY = /\b(ltd|limited|llp|plc|events?|event|council|club|festival|fete|show|shows|society|group|association|school|church|trust|services|hire|company|co|team|productions?|entertainment|uk|cic|charity|parish|committee|fc|amusements?|arts?|medical|catering|bars?|cafe|kitchen|security|toilets?|tents?|marquees?|studios?|media|design|music|sound|lighting|rides?|fairs?|food|foods|hospitality|first aid|ambulance)\b/i;
function firstName(name: string | null | undefined): string | null {
  const n = String(name ?? "").trim().replace(/\s+/g, " ");
  if (!n || /\d|@/.test(n) || BUSINESSY.test(n)) return null;
  const w = n.split(" ");
  if (w.length > 3) return null;
  if (w.length === 1 && /-/.test(n)) return null;
  const f = w[0];
  if (f.length < 2 || !/^[A-Za-zÀ-ÿ'’-]+$/.test(f)) return null;
  return f.charAt(0).toUpperCase() + f.slice(1);
}

// paras: opening; ask: the one thing to do (shown bold); after: closing lines; btn: button label
type Mail = { subject: string; paras: string[]; ask: string; after: string[]; btn: string };

function supplierMail(first: string | null, business: string | null, founding: boolean): Mail {
  return {
    subject: business ? `Welcome to ShowReady, ${business}` : "Welcome to ShowReady",
    paras: [
      `Hi ${first ?? "there"},`,
      `Welcome to ShowReady. ${business ? business + " is" : "You're"} now set up on the platform event organisers use to plan their events.`,
      "We built ShowReady after years supplying festivals, motorsport and equestrian events, where too much of the job was chasing organisers who didn't know what they needed until the week before. ShowReady gives organisers a clear plan from day one, and puts the right suppliers in front of them while they're still planning.",
      "One thing to do this week:",
    ],
    ask: "Finish your listing: what you supply, how far you travel, your insurance and a couple of photos. Those are what organisers search and filter on.",
    after: [
      "ShowReady never takes commission. Organisers contact you directly and you deal with them directly.",
      ...(founding ? ["As one of our first 100 founding suppliers, if you upgrade you get 6 months free, then 30% off for as long as you stay."] : []),
      "Questions? Reply to this email and a real person will answer.",
    ],
    btn: "Finish your listing",
  };
}

function organiserMail(first: string | null, founding: boolean): Mail {
  return {
    subject: "Welcome to ShowReady: your event plan starts here",
    paras: [
      `Hi ${first ?? "there"},`,
      "Welcome to ShowReady.",
      "We built it after years supplying festivals and shows, and watching good events get caught out by a licence or council deadline nobody mentioned. ShowReady works out what your event needs, from your council's permissions to the suppliers, and when each deadline falls.",
      "One thing to do first:",
    ],
    ask: "Describe your event in your own words: where, when, roughly how many people, and what's happening. Your plan, deadlines and council contacts build from that.",
    after: [
      "Planning is free, and so is the council side.",
      ...(founding ? ["As one of our first 100 founding organisers, if you upgrade you get 6 months free, then 30% off for as long as you stay."] : []),
      "Questions? Reply to this email and a real person will answer.",
    ],
    btn: "Start your plan",
  };
}

function filmMail(first: string | null, founding: boolean): Mail {
  return {
    subject: "Welcome to ShowReady Film",
    paras: [
      `Hi ${first ?? "there"},`,
      "Welcome to ShowReady Film.",
      "On a shoot, location paperwork is where time and money leak away: permits, clearances, risk assessments and deadlines spread across emails and spreadsheets. ShowReady Film brings them into one place, built on the same council and permissions data behind ShowReady for events.",
      "One thing to do first:",
    ],
    ask: "Add your first location with its postcode and shoot days. ShowReady finds the council, highway authority and police force, lists the permits and clearances, and gives you the latest date to apply.",
    after: [
      "Feedback from real productions shapes what we add next, so tell us what your shoots need.",
      ...(founding ? ["As one of our first 100 founding Film & TV accounts, if you upgrade you get 6 months free, then 30% off for as long as you stay."] : []),
      "Questions? Reply to this email and a real person will answer.",
    ],
    btn: "Add your first location",
  };
}

function render(m: Mail, link: string) {
  const sig = "Russell Bowers\nFounder, ShowReady · beshowready.co.uk";
  const foot = "You're getting this because you signed up at beshowready.co.uk.";
  const text = [...m.paras, m.ask, ...m.after, `${m.btn}: ${link}`, sig, foot].join("\n\n");
  const p = (s: string) => `<p style="margin:0 0 14px">${esc(s)}</p>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#15231C;max-width:560px">` +
    m.paras.map(p).join("") +
    `<p style="margin:0 0 14px;padding:12px 14px;background:#EEF4F0;border-left:4px solid #1E5A43;border-radius:6px"><b>${esc(m.ask)}</b></p>` +
    m.after.map(p).join("") +
    `<p style="margin:0 0 18px"><a href="${link}" style="display:inline-block;background:#1E5A43;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:bold">${esc(m.btn)}</a></p>` +
    `<p style="margin:0 0 18px">Russell Bowers<br>Founder, ShowReady · <a href="${SITE}" style="color:#1E5A43">beshowready.co.uk</a></p>` +
    `<p style="font-size:13px;color:#4B5A52;margin:0">${esc(foot)}</p></div>`;
  return { text, html };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ ok: false }, 405);
  const body = await req.json().catch(() => ({}));
  const pass = Deno.env.get("SMTP_PASS");
  if (!pass) return json({ ok: false, why: "SMTP_PASS not set" }, 500);
  const t = nodemailer.createTransport({ host: HOST, port: PORT, secure: PORT === 465, auth: { user: USER, pass } });
  const send = (to: string, m: Mail, link: string) => {
    const { text, html } = render(m, link);
    return t.sendMail({ from: `"Russell at ShowReady" <${FROM}>`, replyTo: FROM, to, subject: m.subject, text, html });
  };

  // Preview to ShowReady's own inbox only
  if (body.preview) {
    const to = FROM;
    const f = !!body.founding;
    const m = body.preview === "supplier" ? supplierMail("Russell", "Sample Hire Ltd", f) : body.preview === "film" ? filmMail("Russell", f) : organiserMail("Russell", f);
    await send(to, { ...m, subject: "[Preview] " + m.subject }, SITE + (body.preview === "supplier" ? "/suppliers/" : body.preview === "film" ? "/film/" : "/app/"));
    return json({ ok: true, preview: body.preview });
  }

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: due, error } = await sb.rpc("welcome_due");
  if (error) return json({ ok: false, why: error.message }, 500);
  let sent = 0, skipped = 0;
  for (const u of due || []) {
    const now = new Date().toISOString();
    // Claim first, so overlapping runs never send twice
    const { data: claimed } = await sb.from("profiles").update({ welcome_sent_at: now }).eq("id", u.id).is("welcome_sent_at", null).select("id");
    if (!claimed?.length) continue;
    if (!u.email) { skipped++; continue; }
    const isSup = u.role === "supplier" || u.role === "both";
    let m: Mail;
    if (isSup) {
      const [{ data: l }, { data: c }] = await Promise.all([
        sb.from("supplier_listings").select("business").eq("owner", u.id).maybeSingle(),
        sb.from("supplier_contacts").select("contact_name").eq("owner", u.id).maybeSingle(),
      ]);
      const business = (l?.business || u.display_name || "").trim() || null;
      m = supplierMail(firstName(c?.contact_name) ?? firstName(u.display_name), business, !!u.founding);
    } else if (u.role === "film") {
      m = filmMail(firstName(u.display_name), !!u.founding);
    } else {
      m = organiserMail(firstName(u.display_name), !!u.founding);
    }
    try {
      await send(u.email, m, SITE + (isSup ? "/suppliers/" : u.role === "film" ? "/film/" : "/app/"));
      sent++;
    } catch (err) {
      console.error("welcome send failed", u.id, String(err));
      await sb.from("profiles").update({ welcome_sent_at: null }).eq("id", u.id);
    }
  }
  return json({ ok: true, sent, skipped });
});
