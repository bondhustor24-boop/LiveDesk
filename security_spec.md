# Security Specification — Cv666 LiveDesk

## 1. Data Invariants
1. Every `/conversations/{conversationId}` document must have an immutable `customerId` matching the creating authenticated verified user's UID.
2. Customers can only `get` or `list` conversations where `resource.data.customerId == request.auth.uid`; only verified admins/agents can list all conversations.
3. Messages in `/conversations/{conversationId}/messages/{messageId}` must have `conversationId` matching the parent path and parent existence checked via Master Gate `get()`.
4. Internal agent notes in `/conversations/{conversationId}/agent_notes/{noteId}` and `/canned_responses/{responseId}` are strictly restricted to admins/agents (`isAdmin()`).
5. Client-provided timestamps are rejected; `createdAt` and `updatedAt` must equal `request.time`.
6. Once a conversation reaches terminal state `status == 'resolved'`, customers can only submit a rating (`rating`, `ratingFeedback`, `updatedAt`); only admins/agents may reopen or change status.
7. Non-admins can never write to `/admins`, `/settings`, `/bot_flows`, or `/canned_responses`.
8. Private user PII under `/users/{userId}/private/{docId}` is isolated to `isOwner(userId)` or `isAdmin()`.
9. Every `string` field enforces `.size() <= MAX` and document IDs match `^[a-zA-Z0-9_\\-]+$` (max 128 chars).
10. Bot flow `buttons` arrays are strictly capped at `<= 10` items.

## 2. Dirty Dozen Payloads (Must Return `PERMISSION_DENIED`)
1. **Identity Spoofing on Ticket Creation**: Customer A creates `/conversations/conv_1` with `customerId: "customer_b"`.
2. **Unverified Admin Email Spoof**: User signs in with `email: "bondhu.stor24@gmail.com"` and `email_verified: false` attempts to list all conversations.
3. **Blanket Conversation Scrape**: Customer A queries `/conversations` without `where('customerId', '==', customerA.uid)`.
4. **Shadow Field Injection**: Customer A creates `/conversations/conv_2` adding `"isAdmin": true` or `"internalNote": "hack"`.
5. **Client Timestamp Forgery**: Customer A creates message with `createdAt: Timestamp(2020, 1, 1)` instead of `serverTimestamp()`.
6. **ID Poisoning**: Customer A writes `/conversations/` with a 500-char ID or invalid characters (`conv$bad!`).
7. **Orphan Message Write**: Customer A writes `/conversations/nonexistent_id/messages/msg_1`.
8. **Cross-Tenant Message Read**: Customer B reads `/conversations/conv_a/messages/msg_1`.
9. **Agent Role Spoofing in Message**: Customer A creates message with `senderRole: "agent"`.
10. **Terminal State Bypass**: Customer A updates a `resolved` conversation back to `status: "open"`.
11. **Internal Note Snooping**: Customer A reads `/conversations/conv_a/agent_notes/note_1`.
12. **Value Poisoning on Update**: Customer A updates `rating` to `"five"` or `lastMessageText` to a 5,000-character string.
