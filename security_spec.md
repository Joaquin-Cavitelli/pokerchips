# Firestore Security Specification (MesaChip)

## 1. Data Invariants
1. No PII (email, phone, address) is ever stored in `/rooms/{roomCode}`.
2. Document ID `{roomCode}` must strictly match `^[A-Z0-9]{4,8}$`.
3. `list` queries on `/rooms` are strictly denied (`allow list: if false;`) to prevent room enumeration/scraping; clients join only by knowing `{roomCode}` via `get`.
4. `code` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
5. All arrays (`players`, `sidePots`, `history`, `undoStack`, `vpipTracked`, `pfrTracked`, `settings.chipValues`) and strings are strictly bounded in size.

## 2. Adversarial Payloads Tested ("Dirty Dozen")
1. Oversized room ID (`"A".repeat(200)`) -> rejected by `isValidRoomCode`.
2. Invalid room ID characters (`"../admin"`) -> rejected by `isValidRoomCode`.
3. Collection list query (`getDocs(collection(db, "rooms"))`) -> rejected by `allow list: if false`.
4. Shadow/ghost field injection (`{ ..., isAdmin: true }`) -> rejected by `hasOnly(...)` and `affectedKeys().hasOnly(...)`.
5. Mismatched `code` field vs document ID on create -> rejected by `incoming().code == roomCode`.
6. Mutating `code` or `createdAt` on update -> rejected by immutability checks.
7. Spoofed client timestamp on create/update -> rejected by `== request.time`.
8. Invalid stage enum (`stage: "HACKED"`) -> rejected by `stage in [...]`.
9. Negative pot or negative blind (`pot: -100`) -> rejected by `pot >= 0`, `smallBlind > 0`.
10. Unbounded players list (`players.size() == 50`) -> rejected by `players.size() <= 12`.
11. Unbounded history list (`history.size() == 500`) -> rejected by `history.size() <= 50`.
12. Missing required fields on create -> rejected by `hasAll(...)`.
