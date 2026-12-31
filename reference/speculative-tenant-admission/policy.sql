-- Reference SQLite migration; trusted authority only.
-- Signature, canonical encoding, authorization and time checks precede writes.
PRAGMA foreign_keys = ON;
CREATE TABLE tenant_policy_revision (
    tenant_id TEXT NOT NULL CHECK(length(tenant_id) BETWEEN 1 AND 128),
    revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
    digest BLOB NOT NULL CHECK(length(digest) = 32),
    signed_envelope BLOB NOT NULL CHECK(length(signed_envelope) > 0),
    PRIMARY KEY (tenant_id, revision)
) STRICT;
CREATE TRIGGER policy_monotonic BEFORE INSERT ON tenant_policy_revision
WHEN EXISTS (
    SELECT 1 FROM tenant_policy_revision
    WHERE tenant_id = NEW.tenant_id AND revision >= NEW.revision
)
BEGIN
    SELECT RAISE(ABORT, 'stale or duplicate revision');
END;
CREATE TRIGGER policy_no_update BEFORE UPDATE ON tenant_policy_revision
BEGIN SELECT RAISE(ABORT, 'immutable policy history'); END;
CREATE TRIGGER policy_no_delete BEFORE DELETE ON tenant_policy_revision
BEGIN SELECT RAISE(ABORT, 'immutable policy history'); END;
CREATE VIEW current_tenant_policy AS
SELECT p.* FROM tenant_policy_revision p
WHERE p.revision = (SELECT MAX(q.revision) FROM tenant_policy_revision q
                    WHERE q.tenant_id = p.tenant_id);
-- Writers must use BEGIN IMMEDIATE and plain INSERT, never REPLACE.
-- Revocation requires a newer authenticated policy; this schema alone does
-- not implement revocation, protect against database restoration, or prove
-- the supplied digest matches the envelope.
