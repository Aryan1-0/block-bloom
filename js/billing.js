// Block Bloom — real-money purchases.
//
// No payment provider is connected yet, so purchase() shows a clearly marked TEST checkout
// that grants the item without charging anything. To go live, replace the body of purchase()
// with the store's billing call (Google Play Billing in the Android app, e.g. through the
// Digital Goods API in a Trusted Web Activity) and resolve true only once the store confirms
// the payment. Prices shown in the shop should then come from the store, not from PRODUCTS.

const $ = (id) => document.getElementById(id);

export function purchase({ title, price }) {
  return new Promise((resolve) => {
    $('co-title').textContent = title;
    $('co-price').textContent = price;
    const box = $('checkout');
    box.classList.remove('hidden');
    const done = (ok) => { box.classList.add('hidden'); $('co-buy').onclick = $('co-cancel').onclick = null; resolve(ok); };
    $('co-buy').onclick = () => done(true);
    $('co-cancel').onclick = () => done(false);
  });
}
