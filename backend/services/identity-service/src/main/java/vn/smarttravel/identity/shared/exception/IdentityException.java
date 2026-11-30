package vn.smarttravel.identity.shared.exception;

public final class IdentityException extends RuntimeException {
    private final int status;
    private final String code;
    private final String detail;

    public IdentityException(int status, String code) {
        this(status, code, null);
    }

    public IdentityException(int status, String code, String detail) {
        super(code);
        this.status = status;
        this.code = code;
        this.detail = detail;
    }

    public int status() { return status; }
    public String code() { return code; }
    public String detail() { return detail; }
    public static IdentityException unauthorized() { return new IdentityException(401, "UNAUTHORIZED"); }
}
