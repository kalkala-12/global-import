/**
 * שיוך מוצר לספקים מתאימים (גם לפני שיש מחיר). נשמר באוסף supplier_products.
 * בשיוך, הספק משויך גם לתיק של המוצר (project_suppliers), כדי שיופיע בהזמנות.
 * נבדק ב-tests/guided.test.js.
 */
export async function productSuppliers(store, productId) {
  return (await store.listWhere('supplier_products', 'productId', productId)).filter((l) => !l.archivedAt);
}

export async function linkSupplier(store, productId, supplierId, note = '') {
  if (!supplierId) throw new Error('בוחרים ספק');
  const product = await store.get('products', productId);
  if (!product) throw new Error('המוצר לא נמצא');
  const existing = (await productSuppliers(store, productId)).find((l) => l.supplierId === supplierId);
  const link = existing || await store.create('supplier_products', { productId, supplierId, note: note || '' });
  if (product.projectId) {
    const ps = await store.listWhere('project_suppliers', 'projectId', product.projectId);
    if (!ps.some((l) => l.supplierId === supplierId && !l.archivedAt)) await store.create('project_suppliers', { projectId: product.projectId, supplierId, role: '' });
  }
  return link;
}

export async function unlinkSupplier(store, linkId) {
  return store.archive('supplier_products', linkId, 'הוסר מהמוצר');
}
