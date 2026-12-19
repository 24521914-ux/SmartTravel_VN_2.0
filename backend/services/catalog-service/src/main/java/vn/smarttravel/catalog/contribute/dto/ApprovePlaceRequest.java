package vn.smarttravel.catalog.contribute.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;

public record ApprovePlaceRequest(
        @Size(max = 240, message = "Tên địa điểm tối đa 240 ký tự")
        String name,

        @Size(max = 8000, message = "Mô tả địa điểm tối đa 8000 ký tự")
        String description,

        @Size(max = 200, message = "Loại hình tối đa 200 ký tự")
        @JsonAlias({"businessCategory", "business_category"})
        String category,

        @Size(max = 50, message = "Danh sách dịch vụ tối đa 50 mục")
        List<String> services,

        @JsonAlias({"geographicUnitId", "geographic_unit_id"})
        UUID geographicUnitId,

        @DecimalMin(value = "-90.0", message = "Vĩ độ phải từ -90 đến 90")
        @DecimalMax(value = "90.0", message = "Vĩ độ phải từ -90 đến 90")
        Double latitude,

        @DecimalMin(value = "-180.0", message = "Kinh độ phải từ -180 đến 180")
        @DecimalMax(value = "180.0", message = "Kinh độ phải từ -180 đến 180")
        Double longitude,

        @Size(max = 10, message = "Tối đa 10 hình ảnh được giữ lại")
        @JsonAlias({"retainedImageUrls", "retained_image_urls"})
        List<String> retainedImageUrls
) {}
