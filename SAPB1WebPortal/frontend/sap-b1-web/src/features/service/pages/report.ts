import { apiClient } from '../../../api/client';

/** Fetches a service report with the signed-in user's token and opens it in a new tab (a plain link would arrive without the token). */
export async function openReport(url: string) {
  const r = await apiClient.get(url, { responseType: 'blob' });
  const href = URL.createObjectURL(new Blob([r.data], { type: 'application/pdf' }));
  const w = window.open(href, '_blank', 'noopener');
  if (!w) { const a = document.createElement('a'); a.href = href; a.download = 'service-report.pdf'; a.click(); }
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}
