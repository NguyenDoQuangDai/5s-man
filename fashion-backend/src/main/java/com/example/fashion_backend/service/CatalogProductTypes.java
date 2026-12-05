package com.example.fashion_backend.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import org.springframework.core.io.ClassPathResource;

final class CatalogProductTypes {
    record Classification(String categoryCode, String outfitRole) {}

    static final Map<String, Classification> TYPES = load();

    private static final Set<String> HIDDEN_TYPES = Set.of("BRA", "JUMPSUIT", "SOCKS");
    static final List<String> VISIBLE_TYPES = TYPES.keySet().stream()
            .filter(type -> !HIDDEN_TYPES.contains(type)).toList();

    private CatalogProductTypes() {}

    private static Map<String, Classification> load() {
        try (var input = new ClassPathResource("product-types.json").getInputStream()) {
            TreeMap<String, Classification> types = new ObjectMapper().readValue(input, new TypeReference<>() {});
            return Collections.unmodifiableMap(types);
        } catch (IOException ex) {
            throw new ExceptionInInitializerError(ex);
        }
    }
}
