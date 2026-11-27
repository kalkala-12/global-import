/**
 * הגדרות ישויות, סטטוסים ומספור.
 * סטטוסים מוגדרים כאן בלבד, כדי שכל המסכים ישתמשו באותה רשימה.
 * tone: צבע התגית (neutral | info | warn | success | danger | muted)
 */

export const COLLECTIONS = [
  'users', 'customers', 'suppliers', 'contacts', 'projects', 'products', 'project_products',
  'project_suppliers', 'supplier_products', 'supplier_quotes', 'customer_quotes', 'orders', 'order_items',
  'customer_requests', 'approvals', 'tasks', 'communications', 'financial_transactions', 'commissions',
  'shipments', 'shipment_packages', 'documents', 'document_versions', 'activity_logs', 'notifications',
  'settings', 'exchange_rates', 'product_versions', 'whatsapp_chats', 'whatsapp_messages',
];

/** מספור עסקי קריא. {Y} = שנה נוכחית */
export const NUMBERING = {
  customers: { pattern: 'C-', pad: 4 },
  suppliers: { pattern: 'S-', pad: 4 },
  projects: { pattern: 'P-{Y}-', pad: 3 },
  customer_quotes: { pattern: 'Q-{Y}-', pad: 3 },
  orders: { pattern: 'O-{Y}-', pad: 3 },
  shipments: { pattern: 'SH-{Y}-', pad: 3 },
};

const s = (key, label, tone = 'neutral') => ({ key, label, tone });

export const STATUSES = {
  customers: [
    s('lead', 'ליד חדש', 'info'),
    s('contacted', 'נוצר קשר', 'info'),
    s('needs', 'בירור צרכים', 'info'),
    s('awaiting_quote', 'ממתין להצעת מחיר', 'warn'),
    s('quote_sent', 'הצעה נשלחה', 'warn'),
    s('negotiation', 'משא ומתן', 'warn'),
    s('active', 'לקוח פעיל', 'success'),
    s('inactive', 'לקוח לא פעיל', 'muted'),
    s('lost', 'עסקה לא נסגרה', 'danger'),
  ],
  projects: [
    s('new', 'חדש', 'info'), s('requirements', 'בירור דרישות', 'info'), s('sourcing', 'חיפוש ספק', 'info'),
    s('awaiting_supplier_quote', 'ממתין להצעת מחיר', 'warn'), s('quote_sent', 'הצעה נשלחה ללקוח', 'warn'),
    s('awaiting_approval', 'ממתין לאישור לקוח', 'warn'), s('approved', 'אושר', 'success'),
    s('ordering', 'בתהליך הזמנה', 'info'), s('sampling', 'בתהליך דוגמיות', 'info'),
    s('pre_production', 'בתהליך הכנה לייצור', 'info'), s('production', 'בייצור', 'info'),
    s('qc', 'בדיקת איכות', 'info'), s('ready_to_ship', 'מוכן לשילוח', 'info'), s('shipping', 'בשילוח', 'info'),
    s('arrived', 'הגיע לישראל', 'info'), s('delivered', 'נמסר ללקוח', 'success'),
    s('financial_close', 'ממתין לסגירה כספית', 'warn'), s('done', 'הושלם', 'success'),
    s('cancelled', 'בוטל', 'muted'), s('frozen', 'מוקפא', 'muted'),
  ],
  customer_requests: [
    s('new', 'חדשה', 'info'), s('untreated', 'לא טופלה', 'danger'), s('in_progress', 'בטיפול', 'info'),
    s('sent_to_supplier', 'נשלחה לספק', 'info'), s('awaiting_supplier', 'ממתינה לתשובת ספק', 'warn'),
    s('awaiting_customer', 'ממתינה לאישור לקוח', 'warn'), s('approved', 'אושרה', 'success'),
    s('done', 'בוצעה', 'success'), s('rejected', 'נדחתה', 'muted'), s('cancelled', 'בוטלה', 'muted'),
  ],
  tasks: [
    s('new', 'חדשה', 'info'), s('in_progress', 'בטיפול', 'info'), s('awaiting_reply', 'ממתינה לתשובה', 'warn'),
    s('awaiting_customer', 'ממתינה ללקוח', 'warn'), s('awaiting_supplier', 'ממתינה לספק', 'warn'),
    s('done', 'הושלמה', 'success'), s('cancelled', 'בוטלה', 'muted'),
  ],
  customer_quotes: [
    s('draft', 'טיוטה', 'neutral'), s('sent', 'נשלחה', 'info'), s('opened', 'נפתחה', 'info'),
    s('accepted', 'התקבלה', 'success'), s('rejected', 'נדחתה', 'danger'), s('expired', 'פג תוקף', 'muted'),
  ],
};

export const statusOf = (collection, key) =>
  (STATUSES[collection] || []).find((x) => x.key === key) || { key, label: key || '—', tone: 'neutral' };

export const CUSTOMER_TYPES = [
  { key: 'business', label: 'עסק' },
  { key: 'private', label: 'פרטי' },
  { key: 'reseller', label: 'משווק / סוחר' },
  { key: 'other', label: 'אחר' },
];

export const CUSTOMER_SOURCES = [
  { key: 'referral', label: 'המלצה' },
  { key: 'returning', label: 'לקוח חוזר' },
  { key: 'social', label: 'רשתות חברתיות' },
  { key: 'website', label: 'אתר' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'other', label: 'אחר' },
];

STATUSES.supplier_quotes = [
  s('received', 'התקבלה', 'info'), s('selected', 'נבחרה', 'success'), s('rejected', 'נדחתה', 'muted'),
  s('superseded', 'הוחלפה בגרסה חדשה', 'muted'), s('expired', 'פג תוקף', 'muted'),
];
STATUSES.orders = [
  s('draft', 'טיוטה', 'neutral'), s('placed', 'הוזמן מהספק', 'info'), s('deposit', 'ממתין למקדמה', 'warn'),
  s('production', 'בייצור', 'info'), s('ready', 'מוכן', 'success'), s('shipped', 'נשלח', 'info'),
  s('delivered', 'נמסר', 'success'), s('cancelled', 'בוטל', 'muted'),
];
STATUSES.income = [s('invoiced', 'חויבה — טרם התקבלה', 'warn'), s('received', 'התקבלה', 'success'), s('cancelled', 'בוטלה', 'muted')];
STATUSES.expense = [s('unpaid', 'טרם שולמה', 'warn'), s('paid', 'שולמה', 'success'), s('cancelled', 'בוטלה', 'muted')];
STATUSES.financial_transactions = [...STATUSES.income, ...STATUSES.expense.filter((x) => x.key !== 'cancelled')];

STATUSES.shipments = [
  s('planned', 'מתוכנן', 'neutral'), s('quoting', 'בהשוואת הצעות שילוח', 'info'), s('booked', 'הוזמן שילוח', 'info'),
  s('departed', 'יצא', 'info'), s('in_transit', 'בדרך', 'info'), s('arrived', 'הגיע לנמל', 'warn'),
  s('customs', 'בשחרור מכס', 'warn'), s('delivered', 'נמסר', 'success'), s('cancelled', 'בוטל', 'muted'),
];
export const SHIP_MODES = [
  { key: 'sea', label: 'ימי' }, { key: 'air', label: 'אווירי' }, { key: 'express', label: 'אקספרס' },
  { key: 'land', label: 'שילוח יבשתי' }, { key: 'other', label: 'אחר' },
];
export const DOC_TYPES = [
  { key: 'quote', label: 'הצעת מחיר' }, { key: 'invoice', label: 'חשבונית' }, { key: 'receipt', label: 'קבלה' },
  { key: 'po', label: 'הזמנת רכש' }, { key: 'spec', label: 'מפרט טכני' }, { key: 'photo', label: 'תמונות מוצר' },
  { key: 'video', label: 'סרטון בדיקה' }, { key: 'graphic', label: 'קובץ גרפי (AI / CDR / PDF)' }, { key: 'shipping', label: 'מסמכי שילוח' },
  { key: 'customs', label: 'מסמכי מכס' }, { key: 'production', label: 'אישור ייצור' }, { key: 'qc', label: 'דוח איכות' }, { key: 'other', label: 'אחר' },
];
export const COMM_CHANNELS = [
  { key: 'whatsapp', label: 'WhatsApp' }, { key: 'alibaba', label: 'Alibaba' }, { key: 'wechat', label: 'WeChat' },
  { key: 'email', label: 'דוא"ל' }, { key: 'phone', label: 'שיחת טלפון' }, { key: 'meeting', label: 'פגישה' }, { key: 'summary', label: 'סיכום שיחה' },
];

export const INCOME_CATEGORIES = [
  { key: 'commission_fixed', label: 'עמלה קבועה' }, { key: 'commission_percent', label: 'עמלה באחוזים' },
  { key: 'commission_unit', label: 'עמלה לפי יחידה' }, { key: 'service', label: 'תשלום שירות' }, { key: 'other', label: 'הכנסה אחרת' },
];
export const EXPENSE_CATEGORIES = [
  { key: 'samples', label: 'דוגמיות' }, { key: 'sample_shipping', label: 'משלוח דוגמיות' }, { key: 'qc', label: 'בדיקות איכות' },
  { key: 'translation', label: 'תרגום' }, { key: 'graphics', label: 'גרפיקה' }, { key: 'bank_fees', label: 'עמלות בנק' },
  { key: 'platform_fees', label: 'עמלות פלטפורמה' }, { key: 'travel', label: 'נסיעות' }, { key: 'shipping', label: 'שילוח' },
  { key: 'professional', label: 'שירותים מקצועיים' }, { key: 'general', label: 'הוצאות כלליות' },
];
export const PAYMENT_METHODS = [
  { key: 'bank', label: 'העברה בנקאית' }, { key: 'credit', label: 'כרטיס אשראי' }, { key: 'paypal', label: 'PayPal' },
  { key: 'alipay', label: 'Alipay / WeChat Pay' }, { key: 'cash', label: 'מזומן' }, { key: 'check', label: "צ'ק" }, { key: 'other', label: 'אחר' },
];
export const INCOTERMS = [
  { key: 'EXW', label: 'EXW' }, { key: 'FOB', label: 'FOB' }, { key: 'CIF', label: 'CIF' }, { key: 'CFR', label: 'CFR' },
  { key: 'DDP', label: 'DDP' }, { key: 'DAP', label: 'DAP' }, { key: 'other', label: 'אחר' },
];

export const SUPPLIER_KINDS = [
  { key: 'manufacturer', label: 'יצרן' },
  { key: 'trading', label: 'חברת מסחר' },
  { key: 'agent', label: 'מתווך' },
  { key: 'forwarder', label: 'חברת שילוח' },
  { key: 'services', label: 'ספק שירותים' },
];

export const SUPPLIER_STATUSES = [
  s('prospect', 'בבדיקה', 'info'), s('active', 'פעיל', 'success'),
  s('paused', 'מושהה', 'warn'), s('blocked', 'לא לעבוד איתו', 'danger'),
];
STATUSES.suppliers = SUPPLIER_STATUSES;

export const SUPPLIER_RATING_CRITERIA = [
  { key: 'price', label: 'מחיר' }, { key: 'quality', label: 'איכות' }, { key: 'availability', label: 'זמינות' },
  { key: 'reliability', label: 'אמינות' }, { key: 'responsiveness', label: 'מהירות תגובה' },
  { key: 'flexibility', label: 'גמישות' }, { key: 'professionalism', label: 'מקצועיות' },
];

export const URGENCY = [
  { key: 'low', label: 'נמוכה' }, { key: 'normal', label: 'רגילה' },
  { key: 'high', label: 'גבוהה' }, { key: 'critical', label: 'דחופה' },
];
export const PRIORITY = URGENCY;

export const SPEC_STAGES = [
  { key: 'initial', label: 'מפרט ראשוני' },
  { key: 'revised', label: 'מפרט לאחר שינויים' },
  { key: 'approved', label: 'מפרט מאושר' },
  { key: 'production', label: 'מפרט סופי לייצור' },
];

export const UNITS = [
  { key: 'pcs', label: 'יחידות' }, { key: 'sets', label: 'סטים' }, { key: 'boxes', label: 'קרטונים' },
  { key: 'kg', label: 'ק"ג' }, { key: 'm', label: 'מטרים' },
];

/** שדות לבדיקת כפילות בזמן יצירה */
export const DUPLICATE_KEYS = {
  customers: ['phone', 'email', 'companyId'],
  suppliers: ['nameEn', 'email', 'wechat', 'alibabaUrl'],
};

/** שדות לחיפוש חופשי */
export const SEARCH_FIELDS = {
  customers: ['number', 'name', 'businessName', 'contactName', 'phone', 'whatsapp', 'email', 'city', 'companyId'],
  suppliers: ['number', 'nameEn', 'nameZh', 'city', 'province', 'categories', 'products', 'email', 'wechat', 'phone'],
  projects: ['number', 'name', 'productType', 'description'],
  products: ['nameHe', 'nameEn', 'category', 'colors', 'materials'],
  tasks: ['title', 'description'],
  customer_requests: ['title', 'description'],
  contacts: ['name', 'phone', 'wechat', 'email', 'whatsapp'],
  supplier_quotes: ['reference', 'notes'],
  customer_quotes: ['number', 'title', 'notes'],
  orders: ['number', 'supplierRef', 'notes'],
  financial_transactions: ['description', 'reference', 'notes'],
  shipments: ['number', 'trackingNumber', 'forwarderName', 'originPort', 'destPort', 'notes'],
  documents: ['title', 'notes', 'currentFileName'],
  communications: ['content', 'translationHe', 'contactName', 'notes'],
  whatsapp_chats: ['title', 'participantNames', 'notes'],
};
