// Weekly report aggregation and a small dependency free PDF writer.
// Layout is intentionally simple until the final design inspiration arrives.
import crypto from 'node:crypto';
export function weekRange(end = new Date()) {
  const day = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()));
  const start = new Date(day.getTime() - 6 * 86400000);
  const fmt = d => d.toISOString().slice(0, 10);
  return { start: fmt(start), end: fmt(day), key: fmt(start) };
}
export function buildWeeklyReport(diary, range = weekRange()) {
  const logs = Array.isArray(diary?.logs) ? diary.logs.filter(l => l.date >= range.start && l.date <= range.end) : [];
  const days = new Map();
  const foods = new Map();
  for (const log of logs) {
    const m = log.macros || {};
    const day = days.get(log.date) || { date: log.date, calories: 0, protein: 0, carbs: 0, fat: 0, meals: 0 };
    day.calories += m.calories || 0; day.protein += m.protein || 0; day.carbs += m.carbs || 0; day.fat += m.fat || 0; day.meals += 1;
    days.set(log.date, day);
    foods.set(log.name, (foods.get(log.name) || 0) + 1);
  }
  const loggedDays = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  const avg = key => loggedDays.length ? Math.round(loggedDays.reduce((s, d) => s + d[key], 0) / loggedDays.length) : 0;
  const water = Array.isArray(diary?.waterLogs) ? diary.waterLogs.filter(w => w.date >= range.start && w.date <= range.end) : [];
  const weights = Array.isArray(diary?.weights) ? diary.weights.filter(w => w.date >= range.start && w.date <= range.end).sort((a, b) => a.date.localeCompare(b.date)) : [];
  return {
    range,
    name: diary?.profile?.displayName || 'Friend',
    goals: diary?.goals || {},
    loggedDays: loggedDays.length,
    meals: logs.length,
    average: { calories: avg('calories'), protein: avg('protein'), carbs: avg('carbs'), fat: avg('fat') },
    days: loggedDays,
    topFoods: [...foods.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count })),
    waterAverageMl: water.length ? Math.round(water.reduce((s, w) => s + (w.amountMl || 0), 0) / 7) : 0,
    weightChangeKg: weights.length >= 2 ? Math.round((weights[weights.length - 1].weight - weights[0].weight) * 10) / 10 : null,
  };
}
export function reportLines(report) {
  const lines = [
    'Oakawol Calorie Tracker',
    'Your weekly report',
    `${report.range.start} to ${report.range.end}`,
    '',
    `Hello ${report.name},`,
    `You logged ${report.meals} meals on ${report.loggedDays} of 7 days.`,
    '',
    'Daily averages on logged days',
    `Calories: ${report.average.calories} kcal${report.goals.calories ? ` (goal ${report.goals.calories})` : ''}`,
    `Protein: ${report.average.protein} g${report.goals.protein ? ` (goal ${report.goals.protein} g)` : ''}`,
    `Carbs: ${report.average.carbs} g`,
    `Fat: ${report.average.fat} g`,
    `Water: ${report.waterAverageMl} ml a day across the week`,
  ];
  if (report.weightChangeKg !== null) lines.push(`Weight change this week: ${report.weightChangeKg > 0 ? '+' : ''}${report.weightChangeKg} kg`);
  lines.push('', 'Day by day');
  if (!report.days.length) lines.push('No meals logged this week. A fresh start is fine.');
  for (const day of report.days) lines.push(`${day.date}: ${Math.round(day.calories)} kcal, protein ${Math.round(day.protein)} g, ${day.meals} meals`);
  lines.push('', 'Foods you enjoyed most');
  if (!report.topFoods.length) lines.push('Nothing logged yet.');
  for (const food of report.topFoods) lines.push(`${food.name}: ${food.count} times`);
  lines.push('', 'Small steps still move you forward. Keep going at your pace.', '', 'Oakawol Calorie Tracker');
  return lines;
}
const esc = text => String(text).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/[^\x20-\x7E]/g, '');
export function makePdf(lines) {
  const perPage = 42;
  const pages = [];
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
  if (!pages.length) pages.push([]);
  const objects = [];
  const add = body => { objects.push(body); return objects.length; };
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const boldId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const pageIds = [];
  for (const pageLines of pages) {
    let stream = 'BT 56 780 Td 16 TL\n';
    pageLines.forEach((line, index) => {
      const font = index === 0 ? `/F2 20 Tf` : index === 1 ? `/F2 15 Tf` : `/F1 11.5 Tf`;
      stream += `${font} (${esc(line)}) Tj T*\n`;
    });
    stream += 'ET';
    const streamId = add(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
    pageIds.push(add(`<< /Type /Page /Parent PAGES_ID /MediaBox [0 0 595 842] /Resources << /ProcSet [/PDF /Text] /Font << /F1 ${fontId} 0 R /F2 ${boldId} 0 R >> >> /Contents ${streamId} 0 R >>`));
  }
  const pagesId = add(`<< /Type /Pages /Kids [${pageIds.map(id => id + ' 0 R').join(' ')}] /Count ${pageIds.length} >>`);
  const catalogId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  const infoId = add('<< /Title (Oakawol weekly report) /Producer (Oakawol Calorie Tracker) >>');
  // The binary comment line after the header tells mail and file tools to
  // treat this as a binary PDF. Without it some phone viewers refuse to
  // open the attachment even though desktop readers accept it.
  let pdf = '%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n';
  const offsets = [0];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    // Parent must be an indirect reference ("5 0 R"), not a bare number.
    // Desktop readers forgive a bare "/Parent 5", but iOS PDFKit rejects
    // the whole file with "something went wrong".
    pdf += `${index + 1} 0 obj\n${body.replace('PAGES_ID', `${pagesId} 0 R`)}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  const fileId = crypto.createHash('md5').update(pdf).digest('hex');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R /ID [<${fileId}><${fileId}>] >>\nstartxref\n${xref}\n%%EOF\n`;
  // Latin1 keeps the binary header comment as single bytes. All text in
  // the report is escaped to plain ASCII before it reaches this point.
  return Buffer.from(pdf, 'latin1');
}
// Email attachment shape for the provider API. The content type must be
// stated explicitly: without it some mail apps treat the file as unknown
// binary data and will not preview or open the PDF on the phone.
export function weeklyReportAttachment(pdf) {
  return {
    filename: 'oakawol-weekly-report.pdf',
    content: pdf.toString('base64'),
    content_type: 'application/pdf',
  };
}
export function weeklyReportPdf(diary, range) {
  const report = buildWeeklyReport(diary, range);
  return { report, pdf: makePdf(reportLines(report)) };
}
