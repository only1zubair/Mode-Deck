# Firestore Security Specification (`HfConnectionSecret`)

## Data Invariants
1. Only an authenticated, email-verified user (`request.auth.uid == userId && request.auth.token.email_verified == true`) may `get`, `create`, `update`, or `delete` their own `/users/{userId}/secrets/huggingface` document.
2. `list` queries are completely denied on `/users/{userId}/secrets/{secretId}` so tokens can never be enumerated.
3. All other paths match the top-level default-deny catch-all (`allow read, write: if false`).
4. `userId` and `createdAt` are immutable after creation; `createdAt` (on create) and `updatedAt` (on create & update) must equal `request.time`.
5. No unexpected keys (shadow fields) are permitted on create or update; `hfToken` is strictly bounded to `5..512` characters and `hfUsername` to `1..128` characters.

## Dirty Dozen Adversarial Payloads (all must fail with `PERMISSION_DENIED`)
1. **Unauthenticated read**: `get /users/alice/secrets/huggingface` with `auth == null`.
2. **Cross-user read**: `get /users/alice/secrets/huggingface` as verified user `bob`.
3. **Unverified email read/write**: `get` or `create` `/users/alice/secrets/huggingface` with `auth.uid == 'alice'`, `email_verified == false`.
4. **Collection list enumeration**: `list /users/alice/secrets` as verified user `alice`.
5. **Wrong secretId**: `create /users/alice/secrets/other_secret` as verified user `alice`.
6. **Oversized/poisoned userId path**: `create /users/<150-char-invalid-id>/secrets/huggingface`.
7. **Identity spoofing**: `create /users/alice/secrets/huggingface` with `data.userId = "bob"` as `alice`.
8. **Shadow/ghost field on create**: `create` with extra field `isAdmin: true`.
9. **Oversized token payload**: `create` with `hfToken` string length `> 512`.
10. **Forged client timestamp**: `create` with `createdAt` != `request.time`.
11. **Mutating immutable field**: `update` changing `userId` or `createdAt`.
12. **Type poisoning on update**: `update` setting `hfToken` to boolean `true` or `hfUsername` to empty string `""`.
