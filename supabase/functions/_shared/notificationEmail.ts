/** The plain alert email (a notification sent to someone's inbox). Pure; everything from a person is HTML-escaped. */
import { escapeHtml } from "./receiptEmail.ts";

export function notificationEmail(i: { title: string; body: string; link: string | null }): { subject: string; text: string; html: string } {
  const subject = i.title.replace(/\s+/g, " ").trim().slice(0, 120) || "TES update";
  const text = [i.title, "", i.body, ...(i.link ? ["", `Open in TES: ${i.link}`] : []), "", "You get this because email alerts are on in TES: Settings → Notifications."].join("\n");
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#f6f6f6;font-family:Arial,Helvetica,sans-serif;color:#111111">
<div style="max-width:520px;margin:0 auto;padding:24px"><div style="background:#ffffff;border:1px solid #d4d4d8;border-radius:12px;padding:24px">
<h1 style="margin:0 0 12px;font-size:18px">${escapeHtml(i.title)}</h1><p style="margin:0 0 16px;font-size:14px;line-height:1.5">${escapeHtml(i.body)}</p>
${i.link ? `<p style="margin:0"><a href="${escapeHtml(i.link)}" style="color:#15803d;font-size:14px">Open in TES</a></p>` : ""}
<p style="margin:20px 0 0;font-size:12px;color:#52525b">You get this because email alerts are on in TES: Settings → Notifications.</p>
</div></div></body></html>`;
  return { subject, text, html };
}
