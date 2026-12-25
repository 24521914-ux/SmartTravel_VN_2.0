package vn.smarttravel.trip.shared.web;

import java.util.List;
import java.util.Map;

public class DomainValidationException extends RuntimeException {
    private final int status;
    private final String code;
    private final List<Map<String, String>> fieldErrors;

    public DomainValidationException(int status, String code, List<Map<String, String>> fieldErrors) {
        super(status + " " + code);
        this.status = status;
        this.code = code;
        this.fieldErrors = fieldErrors == null ? List.of() : List.copyOf(fieldErrors);
    }

    public int getStatus() {
        return status;
    }

    public String getCode() {
        return code;
    }

    public List<Map<String, String>> getFieldErrors() {
        return fieldErrors;
    }
}
