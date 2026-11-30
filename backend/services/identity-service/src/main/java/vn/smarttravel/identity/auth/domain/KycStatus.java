package vn.smarttravel.identity.auth.domain;

import java.util.Locale;

public enum KycStatus {
    NONE,
    PENDING,
    APPROVED,
    REJECTED;

    public static KycStatus fromNullable(String raw) {
        if (raw == null || raw.isBlank()) {
            return NONE;
        }
        return KycStatus.valueOf(raw.trim().toUpperCase(Locale.ROOT));
    }
}
