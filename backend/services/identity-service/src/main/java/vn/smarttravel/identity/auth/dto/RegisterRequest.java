package vn.smarttravel.identity.auth.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record RegisterRequest(
        @NotBlank @Email @Size(max = 254) String email,
        @NotBlank @Size(min = 12, max = 128) String password,
        @JsonAlias({"displayName", "display_name"}) @Size(max = 240) String displayName,
        @JsonAlias({"accountType", "account_type", "role"}) @Size(max = 32) String accountType,
        @JsonAlias({"phoneNumber", "phone_number", "phone", "contactPhone", "contact_phone"}) @Size(max = 32) String phoneNumber,
        @JsonAlias({"companyName", "company_name"}) @Size(max = 240) String companyName,
        @JsonAlias({"taxCode", "tax_code"}) @Size(max = 16) String taxCode,
        @JsonAlias({"headquartersAddress", "headquarters_address"}) @Size(max = 1024) String headquartersAddress,
        @JsonAlias({"businessLicenseUrl", "business_license_url"}) @Size(max = 2048) String businessLicenseUrl,
        @JsonAlias({"bankName", "bank_name"}) @Size(max = 160) String bankName,
        @JsonAlias({"bankBranch", "bank_branch"}) @Size(max = 160) String bankBranch,
        @JsonAlias({"bankAccountNumber", "bank_account_number"}) @Size(max = 64) String bankAccountNumber,
        @JsonAlias({"bankAccountHolder", "bank_account_holder"}) @Size(max = 160) String bankAccountHolder
) {
    public RegisterRequest(String email, String password, String displayName) {
        this(email, password, displayName, null, null, null, null, null, null, null, null, null, null);
    }
}
