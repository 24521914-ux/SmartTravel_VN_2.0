package vn.smarttravel.identity.shared.web;

import java.util.List;
import java.util.Map;
import org.slf4j.MDC;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import vn.smarttravel.identity.shared.exception.IdentityException;

@RestControllerAdvice
public class IdentityErrorAdvice {
    @ExceptionHandler(IdentityException.class)
    ResponseEntity<?> domain(IdentityException e) { return error(e.status(), e.code(), e.detail()); }

    @ExceptionHandler({org.springframework.web.bind.MethodArgumentNotValidException.class,
            org.springframework.http.converter.HttpMessageNotReadableException.class,
            org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class,
            org.springframework.web.multipart.MaxUploadSizeExceededException.class})
    ResponseEntity<?> invalid(Exception e) {
        if (e instanceof org.springframework.web.multipart.MaxUploadSizeExceededException) {
            return error(413, "REQUEST_TOO_LARGE", "File upload exceeds the 10MB maximum limit");
        }
        return error(400, "INVALID_INPUT", null);
    }

    private ResponseEntity<?> error(int status, String code, String customMessage) {
        var response = ResponseEntity.status(status);
        if (status == 401) response.header("WWW-Authenticate", "Bearer");
        if (status == 429) response.header("Retry-After", "60");
        String msg = (customMessage != null && !customMessage.isBlank()) ? customMessage : "Request could not be completed";
        return response.body(Map.of("code", code, "message", msg,
                "traceId", MDC.get("traceId") == null ? "unavailable" : MDC.get("traceId"), "fieldErrors", List.of()));
    }
}
