package vn.smarttravel.catalog.contribute.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

@JsonIgnoreProperties(ignoreUnknown = true)
public record PlaceContributeRequest(
        @JsonAlias({"name", "branchName", "branch_name", "placeName", "place_name"})
        @Size(max = 240)
        String name,

        @JsonAlias({"address", "branchAddress", "branch_address"})
        @Size(max = 1024)
        String address,

        @JsonAlias({"googleMapsUrl", "google_maps_url"})
        @Size(max = 2048)
        String googleMapsUrl,

        @JsonAlias({"latitude", "lat"})
        Double latitude,

        @JsonAlias({"longitude", "lng", "lon"})
        Double longitude,

        @JsonAlias({"geographicUnitId", "geographic_unit_id"})
        UUID geographicUnitId,

        @JsonAlias({"businessCategory", "business_category"})
        @Size(max = 160)
        String businessCategory,

        @JsonAlias({"categoryIds", "category_ids"})
        @Size(max = 20)
        List<UUID> categoryIds,

        @JsonAlias({"services", "offeredServices", "offered_services"})
        @Size(max = 50)
        List<@Size(max = 120) String> services,

        @Size(max = 10000)
        String description,

        @JsonAlias({"branchLicenseUrl", "branch_license_url"})
        @Size(max = 2048)
        String branchLicenseUrl,

        @JsonAlias({"imageUrls", "image_urls", "images"})
        @Size(max = 10, message = "Chỉ được phép tải lên tối đa 10 hình ảnh.")
        List<@Size(max = 2048) String> imageUrls,

        @JsonAlias({"price", "priceMin", "price_min"})
        BigDecimal price
) {}
