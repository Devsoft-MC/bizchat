# Nexochat Device-First Privacy Architecture

## Decision

Nexochat is a company-scoped, device-first communication system. Message, attachment,
voice-note, and call content is permanently retained only on participant devices.
The backend is an identity directory, authorization boundary, encrypted delivery relay,
and realtime call-signalling service. It must not have the keys needed to decrypt user
content.

This document is the source of truth for the migration. Existing plaintext data must not
be deleted until the new clients have received, stored, and verified their local copies.

## Company Boundary

- Every user and device belongs to an immutable `company_id`.
- Company `name` is stored for display; a unique slug/domain is used during enrollment.
- Names and domains may change, so authorization always uses `company_id`.
- Direct conversations and groups may contain only active members of the same company.
- External collaboration requires a future explicit federation design and is denied by default.

## Permanent Server Data

- Company ID, name, slug/domain, status, and privacy settings
- User phone number, display profile, role, status, and company membership
- Group identity and membership, without message content
- Device identity, push token, public identity key, signed prekey, and one-time public prekeys
- Minimal security records required to detect abuse and protect accounts

## Temporary Server Data

- Opaque end-to-end-encrypted message envelopes addressed to a specific recipient device
- Encrypted attachment blobs whose decryption keys exist only inside encrypted envelopes
- Delivery state required to retry an offline recipient
- Call invitations and room authorization required for an active call

Temporary encrypted messages expire after 30 days even if undelivered. Delivered envelopes
are removed promptly after acknowledgement. Encrypted files use the same maximum retention
and may be removed earlier after every recipient device acknowledges download.

## Device-Only Data

- Decrypted text, photos, videos, documents, and voice notes
- Conversation history, message search index, delivery/read presentation, and call history
- Private identity keys, session keys, attachment keys, and LiveKit E2EE keys

Native clients must use an encrypted local database protected by operating-system key storage.
The web client uses browser-local storage and must clearly warn that clearing site data removes
local history.

## Content Rules

- Do not place plaintext message previews in push notifications.
- Do not log message bodies, filenames, attachment keys, media keys, or decrypted payloads.
- Do not create call recordings, transcriptions, or server-side media exports.
- Do not build administrator chat access or a master decryption key.
- Do not implement custom cryptographic primitives; use an audited end-to-end protocol and
  platform cryptography libraries.

## Call Privacy

LiveKit remains the realtime media relay, but every client must enable LiveKit E2EE. Call keys
must be established through the participants' encrypted device sessions so the backend and
LiveKit server never receive the plaintext key. Call signalling records must expire after the
call ends; durable call history belongs on devices.

## Migration Sequence

1. Register device public-key bundles and one-time prekeys.
2. Add encrypted local content storage to Android, iOS, and web.
3. Add per-device encrypted message delivery alongside the existing message API.
4. Add client-side attachment encryption and temporary ciphertext storage.
5. Enable client-side LiveKit E2EE for every call participant.
6. Export existing user history into verified local device stores.
7. Disable new plaintext writes, observe delivery health, then delete legacy server content.
8. Remove legacy plaintext APIs and enforce automatic ciphertext expiry.

Each stage must be independently deployable and reversible until stage 7. Production plaintext
deletion requires a verified migration report and an explicit backup/rollback window.

## Recovery Model

The initial privacy release has no cloud message backup. Losing every registered device means
losing conversation history. A later device-to-device transfer may copy encrypted local history
after both devices verify each other. Any future cloud backup must be optional, end-to-end
encrypted, and protected by a key unavailable to Nexochat infrastructure.
