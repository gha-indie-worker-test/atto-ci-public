-- Trusted host writer only. Apply with foreign_keys and recursive_triggers ON.
-- Plain INSERT only; no REPLACE, DDL, or guest SQL access.
CREATE TABLE trusted_key (
    key_id TEXT PRIMARY KEY NOT NULL CHECK(length(key_id) BETWEEN 1 AND 128),
    issuer TEXT NOT NULL CHECK(length(issuer) > 0),
    tenant_id TEXT NOT NULL CHECK(length(tenant_id) BETWEEN 1 AND 128),
    public_key BLOB NOT NULL UNIQUE CHECK(length(public_key) = 32)
) STRICT;
CREATE TABLE revoked_key (
    key_id TEXT PRIMARY KEY NOT NULL REFERENCES trusted_key(key_id),
    revoked_at INTEGER NOT NULL CHECK(revoked_at >= 0)
) STRICT;
CREATE TRIGGER key_no_replace BEFORE INSERT ON trusted_key
WHEN EXISTS (SELECT 1 FROM trusted_key WHERE key_id = NEW.key_id OR public_key = NEW.public_key)
BEGIN SELECT RAISE(ABORT, 'key identifier or material already used'); END;
CREATE TRIGGER key_no_update BEFORE UPDATE ON trusted_key
BEGIN SELECT RAISE(ABORT, 'immutable key'); END;
CREATE TRIGGER key_no_delete BEFORE DELETE ON trusted_key
BEGIN SELECT RAISE(ABORT, 'immutable key'); END;
CREATE TRIGGER revocation_no_replace BEFORE INSERT ON revoked_key
WHEN EXISTS (SELECT 1 FROM revoked_key WHERE key_id = NEW.key_id)
BEGIN SELECT RAISE(ABORT, 'already revoked'); END;
CREATE TRIGGER revocation_no_update BEFORE UPDATE ON revoked_key
BEGIN SELECT RAISE(ABORT, 'immutable revocation'); END;
CREATE TRIGGER revocation_no_delete BEFORE DELETE ON revoked_key
BEGIN SELECT RAISE(ABORT, 'immutable revocation'); END;
CREATE VIEW active_trusted_key AS SELECT k.* FROM trusted_key k
WHERE NOT EXISTS (SELECT 1 FROM revoked_key r WHERE r.key_id = k.key_id);
-- This is not an independent rollback anchor. Key validation, authenticated
-- administration, transaction integration and live lease invalidation remain required.
