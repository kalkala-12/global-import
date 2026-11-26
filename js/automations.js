/**
 * מנוע אוטומציות — מאזין לשינויים בשכבת הנתונים ומפעיל את הכללים שב-core/automation-rules.js.
 * מצב לכל אוטומציה: כבוי / לשאול / אוטומטי. כל הפעולות פנימיות בלבד (משימות וסטטוסים).
 * אין שליחת הודעות ואין פעולות כספיות — בשום מצב.
 */
import { proposeActions, settingsWithDefaults } from './core/automation-rules.js';
import { localToday } from './core/rules.js';
import { confirmDialog, toast } from './ui/components.js';

let paused = 0;
/** השהיה זמנית (טעינת הדגמה, שחזור גיבוי) */
export async function withoutAutomations(fn) { paused++; try { return await fn(); } finally { paused--; } }

export async function loadAutomationSettings(store) {
  const rec = (await store.list('settings')).find((x) => x.key === 'automations');
  return { rec, settings: settingsWithDefaults(rec?.config || {}) };
}

export function installAutomations(store, onApplied) {
  let queue = Promise.resolve();
  store.onChange((evt) => {
    if (paused || !evt.record) return;
    if (!['create', 'update'].includes(evt.type)) return;
    const snapshot = { ...evt };
    queue = queue.then(() => handle(store, snapshot, onApplied)).catch((e) => console.error('automation', e));
  });
}

async function handle(store, evt, onApplied) {
  if (evt.collection === 'customer_requests' && evt.record.projectId) evt.project = await store.get('projects', evt.record.projectId);
  const { settings } = await loadAutomationSettings(store);
  const actions = proposeActions(evt, settings, localToday());
  if (!actions.length) return;
  const existing = new Set((await store.list('tasks')).map((t) => t.autoKey).filter(Boolean));
  let changed = false;
  for (const a of actions) {
    const tasks = a.tasks.filter((t) => !existing.has(t.autoKey));
    if (!tasks.length && !a.update) continue;
    const mode = settings[a.automation]?.mode;
    if (mode === 'off') continue;
    if (mode === 'ask' || a.askAlways) {
      if (!(await confirmDialog({ title: 'אוטומציה', text: a.prompt, confirmLabel: 'כן' }))) continue;
    }
    for (const t of tasks) { await store.create('tasks', { ...t, createdByAutomation: a.automation }); existing.add(t.autoKey); }
    if (a.update) await store.update(a.update.collection, a.update.id, a.update.patch);
    toast(tasks.length ? `אוטומציה: נוצרו ${tasks.length} משימות` : 'אוטומציה: העדכון בוצע');
    changed = true;
  }
  if (changed) onApplied?.();
}
