import type { APIRoute } from 'astro';
import { need, log } from '../../../lib/admin';
import { parseRange } from '../../../lib/range';
import { runReport, isReportKey } from '../../../lib/reports';
import { toCsv } from '../../../lib/csv';
export const prerender = false;
export const GET: APIRoute = async (Astro) => {
  const d = need(Astro as any, 'ops.reports.view'); if (d) return d;
  const rk = Astro.url.searchParams.get('report') ?? '';
  if (!isReportKey(rk)) return new Response('Loại báo cáo không hợp lệ', { status: 400 });
  const range = parseRange(Astro.url.searchParams);
  const r = await runReport(Astro.locals.runtime.env.DB, rk, range.f, range.t);
  await log(Astro as any, 'ops', 'report.export', 'report', rk, `${range.f}..${range.t} (${r.rows.length} dòng)`);   // xuất dữ liệu luôn được ghi nhật ký
  const day = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  return new Response(toCsv(r.header, r.rows), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="go47-${rk}-${day}.csv"`, 'cache-control': 'no-store' } });
};
