/** הורדת קבצים מהדפדפן + תפריט ייצוא (Excel / CSV). */
import { h } from './dom.js';
import { modal, toast } from './components.js';
import { buildXlsx, buildCsv } from '../core/export.js';

export function downloadBytes(data, fileName, mime) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: fileName });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast(`הקובץ ${fileName} ירד`);
}

const stamp = () => new Date().toISOString().slice(0, 10);
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function downloadXlsx(sheets, baseName) { downloadBytes(buildXlsx(sheets), `${baseName}-${stamp()}.xlsx`, XLSX_MIME); }
export function downloadCsv(rows, baseName) { downloadBytes(buildCsv(rows), `${baseName}-${stamp()}.csv`, 'text/csv;charset=utf-8'); }

/** תפריט ייצוא. getSheets: async () => [{ name, rows }] */
export function exportMenu(title, baseName, getSheets) {
  let m;
  m = modal({
    title,
    body: h('div', { class: 'quick-grid' },
      h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => { m.close(); downloadXlsx(await getSheets(), baseName); } }, 'Excel (xlsx)'),
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => { m.close(); downloadCsv((await getSheets())[0].rows, baseName); } }, 'CSV'),
      h('p', { class: 'muted small', style: 'grid-column:1/-1' }, 'הקבצים נפתחים בעברית ובכיוון ימין-לשמאל. לייצוא PDF — דרך מסך הדוחות (הדפסה).')),
  });
}
