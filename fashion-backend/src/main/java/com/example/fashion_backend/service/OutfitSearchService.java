package com.example.fashion_backend.service;

import com.example.fashion_backend.dto.search.ImageSearchDtos.CirResponse;
import com.example.fashion_backend.dto.search.ImageSearchDtos.OutfitTargetType;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

@Service
public class OutfitSearchService {
    private static final Set<String> UPPER = Set.of("TOP", "OUTERWEAR");
    private static final Set<String> LOWER = Set.of("PANTS", "SKIRT");
    private static final Set<String> TARGET_ROLES = Set.of("TOP", "OUTERWEAR", "BOTTOM");
    private static final List<OutfitTargetType> OPTIONS = CatalogProductTypes.TYPES.entrySet().stream()
            .filter(entry -> entry.getValue().outfitRole() != null && TARGET_ROLES.contains(entry.getValue().outfitRole()))
            .map(entry -> new OutfitTargetType(entry.getKey(), entry.getValue().outfitRole()))
            .toList();

    private final ImageSearchService images;
    private final int minResults;
    private final int maxResults;

    public OutfitSearchService(ImageSearchService images,
            @Value("${app.image-search.outfit.min-results}") int minResults,
            @Value("${app.image-search.outfit.max-results}") int maxResults) {
        if (minResults < 1 || maxResults < minResults) {
            throw new IllegalArgumentException("Invalid outfit result limits");
        }
        this.images = images;
        this.minResults = minResults;
        this.maxResults = maxResults;
    }

    public List<OutfitTargetType> targetOptions() {
        return OPTIONS;
    }

    @Transactional(readOnly = true)
    public CirResponse search(MultipartFile file, String gender, List<String> sourceTypes,
            List<String> targetTypes, String requestId) {
        if (sourceTypes == null || sourceTypes.size() != 1 || sourceTypes.get(0) == null
                || !(UPPER.contains(sourceTypes.get(0)) || LOWER.contains(sourceTypes.get(0)))) {
            throw new ImageSearchException(400, "INVALID_GROUP", "Vui lòng chọn đúng một loại trang phục trong ảnh.");
        }
        if (gender != null && !Set.of("MALE", "FEMALE").contains(gender)) {
            throw new ImageSearchException(400, "INVALID_GENDER", "Bộ lọc giới tính không hợp lệ.");
        }
        String source = sourceTypes.get(0);
        boolean upper = UPPER.contains(source);
        Set<String> roles = upper ? Set.of("BOTTOM") : UPPER;
        var allowed = OPTIONS.stream().filter(option -> roles.contains(option.role()))
                .map(OutfitTargetType::code).toList();
        if (targetTypes != null && (targetTypes.isEmpty() || !allowed.containsAll(targetTypes))) {
            throw new ImageSearchException(400, "INVALID_TARGET_TYPES", "Vui lòng chọn loại sản phẩm thuộc nhóm phối cùng.");
        }
        var targets = targetTypes == null ? allowed : List.copyOf(new LinkedHashSet<>(targetTypes));
        byte[] bytes = ImageSearchService.validate(file);
        return images.retrieveOutfit(bytes, file.getContentType(), requestId, source,
                upper ? "UPPER" : "BOTTOM", roles, targets, gender, maxResults, minResults);
    }
}
