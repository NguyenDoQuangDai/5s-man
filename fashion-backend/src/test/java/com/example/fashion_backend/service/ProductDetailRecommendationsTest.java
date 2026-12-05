package com.example.fashion_backend.service;

import com.example.fashion_backend.entity.ProductEntity;
import com.example.fashion_backend.model.Product;
import com.example.fashion_backend.model.ProductColorVariant;
import com.example.fashion_backend.model.ProductSizeVariant;
import com.example.fashion_backend.repository.ProductRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.zip.GZIPOutputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ProductDetailRecommendationsTest {
    @TempDir Path directory;

    @Test
    void similarRequiresModaAndFiltersGenderAndGroupBeforeRanking() throws Exception {
        var repository = mock(ProductRepository.class);
        var products = mock(ProductService.class);
        var ids = List.of("jeans", "weakJeans", "strongJeans", "trousers", "skirt", "femaleJeans", "unisexJeans",
                "jacket");
        var candidates = List.of(
                similarityProduct("jeans", "JEANS", null, "nam"),
                similarityProduct("weakJeans", "JEANS", "MALE", null),
                similarityProduct("strongJeans", "JEANS", "MALE", null),
                similarityProduct("trousers", "TROUSERS", "MALE", null),
                similarityProduct("skirt", "SKIRT", "MALE", null),
                similarityProduct("femaleJeans", "JEANS", "FEMALE", null),
                similarityProduct("unisexJeans", "JEANS", "UNISEX", null),
                similarityProduct("jacket", "JACKET", "MALE", null));
        when(repository.findSimilarityProducts()).thenReturn(candidates);
        var entities = ids.stream().map(ProductDetailRecommendationsTest::entity).toList();
        for (var entity : entities) {
            entity.setPublished(true);
            entity.setCatalogEligible(true);
            when(products.mapToDto(entity)).thenReturn(product(entity.getId(), null, null));
        }
        when(repository.findAllById(any())).thenAnswer(call -> {
            Iterable<String> wanted = call.getArgument(0);
            var matches = new java.util.ArrayList<ProductEntity>();
            for (String id : wanted) {
                matches.add(entities.get(ids.indexOf(id)));
            }
            return matches;
        });
        var scores = new double[ids.size()][ids.size()];
        for (int i = 0; i < ids.size(); i++) {
            scores[i][i] = 1;
            if (i > 0) scores[0][i] = scores[i][0] = i / 10.0;
        }
        var mapper = new ObjectMapper();
        var matrix = mapper.writeValueAsBytes(Map.of("productIds", ids, "scores", scores));
        Files.write(directory.resolve("matrix.json"), matrix);
        mapper.writeValue(directory.resolve("manifest.json").toFile(), Map.of(
                "formatVersion", 1, "modelId", "HopitAI/moda-fashion-crossdomain",
                "modelRevision", "acab047ed01de9bcb6d5bf6136f8668c4becf938",
                "similarity", "signed_cosine_max_image_pairs", "indexVersion", "a".repeat(64),
                "productCount", ids.size(), "matrixSha256",
                HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(matrix))));
        var indexed = new ProductDetailRecommendations(repository, products, mapper,
                directory.toString(), directory.resolve("no-cp").toString());
        var fallback = new ProductDetailRecommendations(repository, products, mapper,
                directory.resolve("no-moda").toString(), directory.resolve("no-cp").toString());
        assertEquals(List.of("strongJeans", "weakJeans", "trousers"),
                indexed.similar("jeans", 24).stream().map(Product::getId).toList());
        assertEquals(List.of(), fallback.similar("jeans", 24));
    }

    private static ProductRepository.SimilarityProduct similarityProduct(String id, String type, String code, String gender) {
        var product = mock(ProductRepository.SimilarityProduct.class);
        when(product.getId()).thenReturn(id);
        when(product.getProductType()).thenReturn(type);
        when(product.getGenderCode()).thenReturn(code);
        when(product.getGender()).thenReturn(gender);
        return product;
    }

    @Test
    void preservesCpOrderWhileSkippingUnavailableColorsAndIncompatibleProducts() throws Exception {
        Files.writeString(directory.resolve("manifest.json"), """
                {"formatVersion":1,"model":"outfit-transformer-cp","encodedColors":5,"catalogProducts":4}
                """);
        Files.writeString(directory.resolve("taxonomy-audit.json"), """
                {
                  "a":{"role":"TOP","gender":"FEMALE","eligible":true},
                  "b":{"role":"BOTTOM","gender":"FEMALE","eligible":true},
                  "c":{"role":"BOTTOM","gender":"FEMALE","eligible":true},
                  "d":{"role":"BOTTOM","gender":"MALE","eligible":true}
                }
                """);
        Files.writeString(directory.resolve("variants.json"), """
                [
                  {"productId":"b","colorId":"red","image":"red","role":"BOTTOM","gender":"FEMALE"},
                  {"productId":"c","colorId":"blue","image":"blue","role":"BOTTOM","gender":"FEMALE"},
                  {"productId":"b","colorId":"green","image":"green","role":"BOTTOM","gender":"FEMALE"},
                  {"productId":"b","colorId":"grey","image":"grey","role":"BOTTOM","gender":"FEMALE"},
                  {"productId":"d","colorId":"red","image":"red","role":"BOTTOM","gender":"MALE"}
                ]
                """);
        try (var zip = new GZIPOutputStream(Files.newOutputStream(directory.resolve(
                "ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb.json.gz")))) {
            new ObjectMapper().writeValue(zip, java.util.Map.of("black", List.of(4, 0, 1, 2, 3)));
        }

        var repository = mock(ProductRepository.class);
        var products = mock(ProductService.class);
        var source = product("a", null, null, color("black", true));
        when(products.findById("a")).thenReturn(source);
        var bottomB = entity("b");
        var bottomC = entity("c");
        var bottomD = entity("d");
        when(repository.findAllById(any())).thenReturn(List.of(bottomB, bottomC, bottomD));
        when(products.mapToDto(bottomB)).thenReturn(product("b", "BOTTOM", "FEMALE",
                color("red", false), color("green", true), color("grey", true)));
        when(products.mapToDto(bottomC)).thenReturn(product("c", "BOTTOM", "FEMALE", color("blue", true)));
        when(products.mapToDto(bottomD)).thenReturn(product("d", "BOTTOM", "MALE", color("red", true)));

        var recommendations = new ProductDetailRecommendations(repository, products, new ObjectMapper(),
                directory.resolve("no-moda").toString(), directory.toString());
        var result = recommendations.outfit("a", "black");
        assertEquals(List.of("c", "b"), result.stream().map(row -> row.product().getId()).toList());
        assertEquals(List.of("blue", "green"), result.stream().map(row -> row.colorId()).toList());
        assertEquals(List.of(), recommendations.outfit("a", "missing"));
    }

    private static ProductEntity entity(String id) {
        var entity = new ProductEntity();
        entity.setId(id);
        return entity;
    }

    private static Product product(String id, String role, String gender, ProductColorVariant... colors) {
        var product = new Product();
        product.setId(id);
        product.setOutfitRole(role);
        product.setGenderCode(gender);
        product.setPublished(true);
        product.setPurchasable(true);
        product.setCatalogEligible(true);
        product.setColors(List.of(colors));
        return product;
    }

    private static ProductColorVariant color(String name, boolean available) {
        var variant = new ProductColorVariant();
        variant.setColorId(name);
        variant.setCoverImage(name);
        var size = new ProductSizeVariant();
        size.setAvailable(available);
        variant.setSizes(List.of(size));
        return variant;
    }
}
