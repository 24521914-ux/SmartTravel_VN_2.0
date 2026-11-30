package vn.smarttravel.identity.kyc.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record UpdateKycStatusRequest(
        @NotBlank
        @JsonAlias({"kycStatus", "kyc_status", "status"})
        @Size(max = 32)
        String kycStatus,

        @JsonAlias({"rejectionReason", "rejection_reason", "reason"})
        @Size(max = 1024)
        String rejectionReason
) {}
