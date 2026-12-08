package vn.smarttravel.identity.auth.domain;

import java.util.Locale;

public enum AccountType {
    USER,
    BUSINESS;

    public static AccountType fromNullable(String raw) {
        if (raw == null || raw.isBlank()) {
            return USER;
        }
        return switch (raw.trim().toUpperCase(Locale.ROOT)) {
            case "BUSINESS", "ROLE_BUSINESS" -> BUSINESS;
            case "USER", "ROLE_USER" -> USER;
            default -> throw new IllegalArgumentException("Unsupported accountType: " + raw);
        };
    }
}
