# Security Specification — Aloha Tours & Safaris

## 1. Data Invariants
1. **Admin Authority**: Only verified staff accounts (`request.auth.token.email_verified == true` matching the bootstrapped operator `njerishadrack@gmail.com` or an existing `/admins/{uid}` document) may create, edit, or delete invoices and vouchers, list all client records, or dispatch/log overdue email reminders.
2. **Customer PII & Invoice Isolation**: Verified customers (`request.auth.token.email_verified == true`) can read and list **only** invoices and payments where `resource.data.customerEmail == request.auth.token.email`. No unauthenticated or cross-customer read access is permitted.
3. **Payment Atomicity & Integrity**: A payment document in `/payments/{paymentId}` can only be created alongside an atomic batch update (`getAfter()`) to its parent `/invoices/{invoiceId}`, ensuring `paidAmount` strictly increases and never exceeds `totalDue`, and `status` transitions only to `'partial'` or `'paid'`.
4. **Terminal Invoice Locking**: Once an invoice reaches `'paid'` or `'cancelled'`, non-admin customer updates are permanently blocked.
5. **Strict Schema & Bounds**: Every document ID matches `^[a-zA-Z0-9_-]+$` (`<= 128` chars), every string field enforces explicit `.size()` bounds, `lineItems` is bounded to `<= 25` entries, and `createdAt` / `updatedAt` are bound strictly to `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Email Spoof**: `{ auth: { email: "njerishadrack@gmail.com", email_verified: false } }` attempting to list `/invoices` -> `PERMISSION_DENIED`.
2. **Cross-Customer PII Read**: Customer A (`alice@example.com`) requesting `get` on Invoice belonging to `bob@example.com` -> `PERMISSION_DENIED`.
3. **Blanket List Scrape**: Customer A running unfiltered `collection(db, 'invoices')` without matching `customerEmail` -> `PERMISSION_DENIED`.
4. **Shadow Ghost Field Injection**: Admin or customer sending `{ ..., isVerifiedAdmin: true }` in `/invoices` create/update -> `PERMISSION_DENIED` (`hasOnly` rejection).
5. **Self-Assigned Admin Escalation**: Regular customer writing `/admins/{uid}` -> `PERMISSION_DENIED`.
6. **Negative or Over-Limit Payment**: Customer attempting to set `paidAmount: -500` or `paidAmount: totalDue + 100` -> `PERMISSION_DENIED`.
7. **Orphaned Payment Write**: Creating `/payments/{id}` pointing to non-existent `invoiceId: "nonexistent-999"` -> `PERMISSION_DENIED`.
8. **Non-Atomic Payment Fraud**: Creating `/payments/{id}` without updating `/invoices/{invoiceId}` `updatedAt == request.time` in the same batch -> `PERMISSION_DENIED`.
9. **Terminal State Tampering**: Customer updating an invoice that already has `status == 'paid'` -> `PERMISSION_DENIED`.
10. **ID Poisoning**: Creating `/vouchers/../../../etc/passwd` or 500-char document ID -> `PERMISSION_DENIED`.
11. **Timestamp Forgery**: Creating an invoice with backdated `createdAt` not equal to `request.time` -> `PERMISSION_DENIED`.
12. **Unbounded Array / Resource Exhaustion**: Creating an invoice with 50 `lineItems` or a 50KB `serviceRenderedSummary` -> `PERMISSION_DENIED`.
