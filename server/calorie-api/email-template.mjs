// Warm yellow email style shared by weekly report and login code mail.
// Table layout with inline styles so mail apps render it the same way.

// The one app logo asset. Email and the unsubscribe page share it.
export const EMAIL_LOGO_URL = 'https://oakawol.online/email-logo.png';
const LOGO_URL = EMAIL_LOGO_URL;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function headerHtml(titleTop, titleMain, titleBottom) {
  return `<tr><td bgcolor="#ffd98a" style="background-color:#ffd98a;background-image:linear-gradient(120deg,#fff3d6,#ffd98a 55%,#ffb347);padding:34px 34px 30px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="padding-right:12px"><img src="${LOGO_URL}" width="52" height="52" alt="Oakawol Calorie Tracker logo" style="display:block;border:0;border-radius:14px"></td>
<td style="font-family:Arial,sans-serif;font-size:20px;font-weight:bold;color:#3a2410">Oakawol Calorie Tracker</td>
</tr></table>
<div style="font-family:Arial,sans-serif;font-size:22px;color:#7a5a35;padding-top:26px">${titleTop}</div>
<div style="font-family:Arial,sans-serif;font-size:46px;line-height:1.05;font-weight:bold;color:#d97706">${titleMain}</div>
<div style="font-family:Arial,sans-serif;font-size:22px;color:#7a5a35;padding-top:6px">${titleBottom}</div>
</td></tr>`;
}

function shellHtml(header, body) {
  return `<div style="background-color:#120c07;padding:24px 12px">
<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" width="620" style="width:620px;max-width:100%;background-color:#1c140d;border:1px solid #4a3420;border-radius:24px;overflow:hidden">
${header}
<tr><td style="padding:30px 34px;font-family:Arial,sans-serif;font-size:17px;line-height:1.65;color:#fff7e8">
${body}
</td></tr>
</table></div>`;
}

function statCardHtml(value, label) {
  return `<td width="33%" style="padding:0 6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#2b1d12;border:1px solid #5a3d22;border-radius:16px"><tr><td style="padding:16px 18px;font-family:Arial,sans-serif">
<div style="font-size:28px;font-weight:bold;color:#ffb347">${escapeHtml(value)}</div>
<div style="font-size:14px;color:#d8c3a5">${escapeHtml(label)}</div>
</td></tr></table></td>`;
}

export function weeklyReportEmailHtml({ name, range, report, unsubscribe }) {
  const safeName = escapeHtml(name || 'there');
  const body = `<p style="margin:0 0 16px">Hey ${safeName},</p>
<p style="margin:0 0 16px">Your weekly progress report for ${escapeHtml(range.start)} to ${escapeHtml(range.end)} is ready. The full PDF is attached with your food and protein and water and sleep and weight for the past week.</p>
<p style="margin:0 0 16px">You logged ${escapeHtml(report.meals)} meals on ${escapeHtml(report.loggedDays)} of 7 days.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0"><tr>
${statCardHtml(report.meals, 'meals logged')}
${statCardHtml(report.average.calories, 'avg kcal')}
${statCardHtml(`${report.average.protein} g`, 'avg protein')}
</tr></table>
<p style="margin:0 0 16px">You are moving in the right direction. Keep logging and keep pushing and small steps will add up.</p>
<p style="margin:26px 0 0">Regards,<br><b>Team Oakawol</b></p>
<p style="color:#a98f73;font-size:13px;margin:24px 0 0">Do not want these emails? <a href="${escapeHtml(unsubscribe)}" style="color:#ffb347">Turn off weekly report emails</a>. You can also change this in Profile.</p>`;
  return shellHtml(headerHtml('Your', 'Weekly Report', 'is here'), body);
}

export function loginCodeEmailHtml(code) {
  const body = `<p style="margin:0 0 16px">Hey,</p>
<p style="margin:0 0 16px">Your sign in code is below. It expires in 10 minutes.</p>
<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:22px auto;background-color:#2b1d12;border:1px solid #5a3d22;border-radius:16px"><tr><td style="padding:20px 34px;font-family:Arial,sans-serif;font-size:38px;letter-spacing:10px;font-weight:bold;color:#ffb347">${escapeHtml(code)}</td></tr></table>
<p style="margin:0 0 16px">If you did not request this then ignore this email.</p>
<p style="margin:26px 0 0">Regards,<br><b>Team Oakawol</b></p>`;
  return shellHtml(headerHtml('Your', 'Sign In Code', 'is here'), body);
}
