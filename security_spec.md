# Firestore Security Specification (`HfConnectionSecret` & `UserProfile`)

## Data Invariants
1. Only an authenticated, email-verified user (`request.auth.uid == userId && request.auth.token.email_verified == true`) may `get`, `create`, `update`, or `delete` their own `/users/{userId}/secrets/huggingface` or `/users/{userId}/profile/default` document.
2. `list` queries are completely denied on both `/users/{userId}/secrets/{secretId}` and `/users/{userId}/profile/{profileId}` so tokens and profiles can never be enumerated.
3. All other paths match the top-level default-deny catch-all (`allow read, write: if false`).
4. `userId` and `createdAt` are immutable after creation; `createdAt` (on create) and `updatedAt` (on create & update) must equal `request.time`.
5. No unexpected keys (shadow fields) are permitted on create or update:
   - `HfConnectionSecret`: `hfToken` bounded to `5..512`, `hfUsername` bounded to `1..128`.
   - `UserProfile`: `displayName` `1..80`, `handle` `0..40` matching `^[a-z0-9_\-]*$`, `role` `0..64`, `organization` `0..80`, `bio` `0..280`, optional `photoUrl` `0..512` matching `^(https://[^\s]+)?$` (no `data:` blobs, `http:`, or `javascript:` URLs), `defaultTheme` in `['system', 'light', 'dark']`, `defaultTab` in `['overview', 'system-prompt', 'model-card', 'benchmarks', 'assistant']`.

## Dirty Dozen Adversarial Payloads (all must fail with `PERMISSION_DENIED`)
1. **Unauthenticated read**: `get /users/alice/secrets/huggingface` or `get /users/alice/profile/default` with `auth == null`.
2. **Cross-user read**: `get /users/alice/profile/default` as verified user `bob`.
3. **Unverified email read/write**: `get` or `create` `/users/alice/profile/default` with `auth.uid == 'alice'`, `email_verified == false`.
4. **Collection list enumeration**: `list /users/alice/profile` or `list /users/alice/secrets` as verified user `alice`.
5. **Wrong document ID**: `create /users/alice/profile/other` or `/users/alice/secrets/other_secret` as verified user `alice`.
6. **Oversized/poisoned userId path**: `create /users/<150-char-invalid-id>/profile/default`.
7. **Identity spoofing**: `create /users/alice/profile/default` with `data.userId = "bob"` as `alice`.
8. **Shadow/ghost field on create**: `create` with extra field `isAdmin: true` or `plan: "pro"`.
9. **Oversized text, bad handle, or unsafe avatar URL**: `create` with `bio` length `> 280`, `handle: "Bad Handle!"`, `photoUrl: "javascript:alert(1)"`, `photoUrl: "data:image/png;base64,..."`, or `photoUrl` length `> 512`.
10. **Forged client timestamp**: `create` or `update` with `createdAt`/`updatedAt` != `request.time`.
11. **Mutating immutable field**: `update` changing `userId` or `createdAt`.
12. **Invalid enum / type poisoning on update**: `update` setting `defaultTheme: "neon"`, `defaultTab: "admin"`, `photoUrl: 123`, or `hfToken: true`.
