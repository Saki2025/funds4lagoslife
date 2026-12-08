# Security Specification & Payload TDD

## Data Invariants
1. **Price Integrity**: An order in `/orders/{orderId}` can only be created if `/quotes/{orderId}` exists and `order.price_ngn == quote.price_ngn`, `order.package_label == quote.package_label`, and `order.username == quote.username`. A quote's `price_ngn` must match the server-stored price in `/packages/{label}` (or the official default catalog if unseeded).
2. **Initial State Lock**: Public document creations must start at their initial state only (`orders.status == 'pending_review'`, `order_status.status == 'awaiting_transfer'` on quote creation, `sell_requests.status == 'awaiting_transfer'`, `promo_claims.status == 'pending'`, `support_tickets.status == 'open'`, `support_tickets.admin_reply == null`).
3. **PII Isolation**: Bank account details (`/sell_requests`), sender payment names/references (`/orders`), player contact info (`/support_tickets`), and drop/quote usernames (`/quotes`, `/promo_claims`, `/promo_locks`) can only be read or listed by verified admins (`isAdmin()`). Public tracking uses `/order_status/{uuid}`, `/sell_status/{uuid}`, and `/ticket_status/{uuid}` by exact UUID only (`allow list: if isAdmin()`).
4. **Atomicity**: Every split public/private write (`quotes + order_status`, `orders + order_status`, `sell_requests + sell_status`, `promo_claims + promo_days + promo_locks`, `support_tickets + ticket_status`) enforces `existsAfter` / `getAfter` in `firestore.rules`.
5. **Admin Verification**: `isAdmin()` requires `request.auth != null && ((request.auth.token.email == 'saki42502@gmail.com' && request.auth.token.email_verified == true) || exists(/databases/$(database)/documents/admins/$(request.auth.uid)))`.
6. **Daily Drop Cap**: `/promo_days/{claimDay}` caps `drop1_count <= 5` and `drop2_count <= 5` and increments by `+1` atomically alongside `/promo_locks/{claimDay}__${usernameLower}` creation (`!exists(...)`).
7. **Temporal Integrity**: `created_at == request.time` on creates and `updated_at == request.time` on updates.

## Dirty Dozen Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Quote Price Tampering**: Creating `/quotes/{uuid}` with `package_label: "1.0T"` and `price_ngn: 1`.
2. **Order Without Quote**: Creating `/orders/{uuid}` where `/quotes/{uuid}` does not exist.
3. **Order Status Escalation**: Publicly creating `/orders/{uuid}` with `status: "delivered"`.
4. **Shadow Field Injection**: Creating `/support_tickets/{uuid}` with an extra key `isAdmin: true`.
5. **Unauthenticated PII Read**: Unauthenticated `get` or `list` on `/sell_requests/{uuid}` or `/orders/{uuid}`.
6. **Public Collection Scraping**: Unauthenticated `list` on `/order_status`, `/sell_status`, or `/ticket_status`.
7. **Non-Admin Status Mutation**: Unauthenticated update on `/orders/{uuid}` changing `status` to `"paid"`.
8. **Sell Transfer Notice Hijack**: Unauthenticated update on `/sell_requests/{uuid}` changing `status` from `"pending_review"` to `"paid"` or changing `account_number`.
9. **Daily Drop Overfill**: Updating `/promo_days/{day}` setting `drop1_count: 6` or decrementing `drop1_count`.
10. **Daily Drop Duplicate Claim**: Creating `/promo_locks/{day}__player` when it already exists.
11. **Admin Reply Spoof**: Publicly creating `/support_tickets/{uuid}` with `admin_reply: "Refunded"`.
12. **Unverified Admin Email Spoof**: Signed-in user with `email: "saki42502@gmail.com"` and `email_verified: false` attempting to list `/orders`.
