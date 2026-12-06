export const PALETTE_SIZE = 8;

// Chosen so the eight example bills each get a different colour.
const HASH_SEED = 2936;
const FNV_PRIME = 0x01000193;

export function billColorIndex(id) {
  let hash = HASH_SEED;
  for (const char of String(id)) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, FNV_PRIME);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return (hash >>> 0) % PALETTE_SIZE;
}

export function applyBillColor(node, bill) {
  const index = billColorIndex(bill.id);
  node.style.setProperty('--bill', `var(--bill-${index})`);
  node.style.setProperty('--bill-soft', `var(--bill-${index}-soft)`);
}
