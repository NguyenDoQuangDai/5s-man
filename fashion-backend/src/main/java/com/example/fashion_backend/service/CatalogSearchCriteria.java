package com.example.fashion_backend.service;

import java.util.List;
import java.util.Set;

public record CatalogSearchCriteria(String q, String price, String gender, String category, List<String> types,
                                    String sort) {
    public CatalogSearchCriteria {
        if (types == null) types = List.of();
        if (types.size() > CatalogProductTypes.TYPES.size() ||
                types.stream().anyMatch(type -> type == null || !CatalogProductTypes.TYPES.containsKey(type))) {
            throw new IllegalArgumentException("Loại sản phẩm không hợp lệ.");
        }
        if (gender != null && !Set.of("MALE", "FEMALE").contains(gender)) {
            throw new IllegalArgumentException("Giới tính không hợp lệ.");
        }
        if (category != null && !Set.of("AO", "QUAN", "VAY", "BO", "DO_LOT").contains(category)) {
            throw new IllegalArgumentException("Nhóm sản phẩm không hợp lệ.");
        }
        if (sort != null && !Set.of("asc", "desc").contains(sort)) {
            throw new IllegalArgumentException("Thứ tự sắp xếp không hợp lệ.");
        }
    }
}
