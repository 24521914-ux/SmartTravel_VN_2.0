package vn.smarttravel.catalog.contribute.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

@JsonIgnoreProperties(ignoreUnknown = true)
public record AdminPlaceStatusPatchRequest(
        @NotBlank
        @JsonAlias({"status", "action"})
        @Size(max = 32)
        String status,

        @JsonAlias({"rejectionReason", "rejection_reason", "reason"})
        @Size(max = 1024)
        String rejectionReason
) {}
