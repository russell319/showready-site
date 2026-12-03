// ShowReady: keeps Resend's marketing contacts in step with profiles.marketing_opt_in.
// Called hourly by cron job showready-resend-sync. Takes no input; it only reads the database.
// Opted in  -> contact created/updated in Resend, added to Suppliers and/or Organisers segment,
//              subscribed to the "ShowReady news and tips" topic, and on first opt-in sends the
//              showready.opted_in event, which starts the follow-up automation.
// Opted out -> contact marked unsubscribed in Resend.
// Someone who unsubscribes from an email link is handled by Resend itself; we never re-subscribe them
// unless they tick the box again in their ShowReady settings.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { Resend } from "npm:resend@6";

const SEG_SUPPLIERS = "7cd23aed-5d0a-45e9-9e73-8749272539a1";
const SEG_ORGANISERS = "8f3dc2bd-d679-4d32-b1ad-0d05fa08a54b";
const TOPIC_NEWS = "72de5ac3-f39a-4284-b28b-fb5c81e1162a";

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

const BUSINESSY = /\b(ltd|limited|llp|plc|events?|hire|services|company|productions?|entertainment|uk|catering|festival|show|club|group)\b/i;
function firstName(name: string | null | undefined): string | undefined {
  const n = String(name ?? "").trim().replace(/\s+/g, " ");
  if (!n || /\d|@/.test(n) || BUSINESSY.test(n)) return undefined;
  const f = n.split(" ")[0];
  if (f.length < 2 || !/^[A-Za-zÀ-ÿ'’-]+$/.test(f)) return undefined;
  return f.charAt(0).toUpperCase() + f.slice(1);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ ok: false }, 405);
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return json({ ok: false, why: "RESEND_API_KEY not set" }, 500);
  const resend = new Resend(key);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  const { data: due, error } = await sb.rpc("marketing_sync_due");
  if (error) return json({ ok: false, why: error.message }, 500);

  const pause = () => new Promise((r) => setTimeout(r, 250)); // stay well under 10 requests a second
  let synced = 0, failed = 0;
  for (const u of due || []) {
    if (!u.email) continue;
    try {
      if (u.opt_in) {
        const isSup = u.role === "supplier" || u.role === "both";
        const isOrg = u.role === "organiser" || u.role === "both";
        const segments = [...(isSup ? [{ id: SEG_SUPPLIERS }] : []), ...(isOrg ? [{ id: SEG_ORGANISERS }] : [])];
        const properties = { account_type: String(u.role || "organiser"), founding: u.founding ? "yes" : "no" };
        const existing = await resend.contacts.get({ email: u.email });
        await pause();
        let firstTime = false;
        if (existing.data?.id) {
          const r = await resend.contacts.update({ email: u.email, unsubscribed: false, properties });
          if (r.error) throw new Error(r.error.message);
          for (const s of segments) { await resend.contacts.segments.add({ contactId: existing.data.id, segmentId: s.id }); await pause(); }
          await resend.contacts.topics.update({ id: existing.data.id, topics: [{ id: TOPIC_NEWS, subscription: "opt_in" }] });
        } else {
          firstTime = true;
          const r = await resend.contacts.create({
            email: u.email, firstName: firstName(u.display_name), unsubscribed: false, properties,
            segments, topics: [{ id: TOPIC_NEWS, subscription: "opt_in" }],
          });
          if (r.error) throw new Error(r.error.message);
        }
        await pause();
        if (firstTime) {
          await resend.events.send({ event: "showready.opted_in", email: u.email, payload: { account_type: properties.account_type } });
          await pause();
        }
      } else {
        const r = await resend.contacts.update({ email: u.email, unsubscribed: true });
        if (r.error && !/not.?found/i.test(r.error.message)) throw new Error(r.error.message);
        await pause();
      }
      await sb.from("profiles").update({ marketing_synced: u.opt_in }).eq("id", u.id);
      synced++;
    } catch (err) {
      console.error("resend-sync failed", u.id, String(err));
      failed++;
    }
  }
  return json({ ok: true, synced, failed });
});
