package com.example.fashion_backend.dto.chat;

import java.util.List;

/** Validated catalog criteria for a conversation. Prices are integer VND. */
public record ChatCriteria(String category, String type, String gender, List<String> excludedTypes,
        List<String> excludedGenders, Budget budget, List<String> colors, List<String> excludedColors,
        String size, int limit, int units, List<String> materials, String occasion, String sort) {

    public record Budget(Long min, Long max, boolean minInclusive, boolean maxInclusive, boolean total) {}

    public static ChatCriteria empty() {
        return new ChatCriteria(null, null, null, List.of(), List.of(), null, List.of(), List.of(),
                null, 5, 1, List.of(), null, "relevance");
    }

    public boolean hasCriteria() {
        return category != null || type != null || gender != null || budget != null || size != null
                || !colors.isEmpty() || !excludedColors.isEmpty() || !excludedTypes.isEmpty()
                || !excludedGenders.isEmpty() || !materials.isEmpty() || occasion != null;
    }
}
