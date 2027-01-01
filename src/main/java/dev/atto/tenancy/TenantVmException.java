package dev.atto.tenancy;

/** The core refused to open a tenant or to start an actor. */
public final class TenantVmException extends RuntimeException {
    private static final long serialVersionUID = 1;
    private final TenantVmStatus status;

    TenantVmException(String action, TenantVmStatus status) {
        super(action + ": " + status);
        this.status = status;
    }

    public TenantVmStatus status() {
        return status;
    }
}
