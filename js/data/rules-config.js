/** חיבור הכללים העסקיים לשכבת הנתונים. */
import { canSetRequestStatus } from '../core/rules.js';

export const STORE_RULES = {
  customer_requests: (next, current) => {
    if (current && current.status === next.status) return { ok: true };
    return canSetRequestStatus(next, next.status);
  },
};
