package com.example.fashion_backend.service;

import com.example.fashion_backend.entity.ProductEntity;
import com.example.fashion_backend.model.Product;
import com.example.fashion_backend.model.ProductColorVariant;
import com.example.fashion_backend.repository.ProductRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.zip.GZIPInputStream;

@Service
public class ProductDetailRecommendations {
    private static final int LIMIT = 24;
    private static final int LOOKUP_BATCH = 48;
    private static final Set<String> UPPER_ROLES = Set.of("TOP", "OUTERWEAR");
    private static final Set<String> GENDERS = Set.of("MALE", "FEMALE", "UNISEX");

    private final ProductRepository repository;
    private final ProductService products;
    private final ObjectMapper json;
    private ProductSimilarityIndex moda;
    private Path cpDirectory;
    private CpCatalog cp;

    public ProductDetailRecommendations(ProductRepository repository, ProductService products, ObjectMapper json,
            @Value("${app.product-detail.moda-index:../fashion-ai/artifacts/recommendations/catalog-1682-product-detail}") String modaPath,
            @Value("${app.product-detail.cp-index:../fashion-ai/artifacts/outfit-compatibility/catalog-1682-cp}") String cpPath) {
        this.repository = repository;
        this.products = products;
        this.json = json;
        this.moda = new ProductSimilarityIndex(Path.of(modaPath));
        this.cpDirectory = Path.of(cpPath);
        this.cp = loadCpCatalog(cpDirectory);
        if (moda.isAvailable()) {
            LoggerFactory.getLogger(getClass()).info("Product detail MODA index loaded for {} products", moda.productCount());
        }
    }

    public synchronized List<Product> similar(String id, int size) {
        int limit = Math.max(0, Math.min(LIMIT, size));
        if (limit == 0 || !moda.contains(id)) return List.of();
        var keys = new HashMap<String, SimilarityKey>();
        for (var product : repository.findSimilarityProducts()) {
            var key = similarityKey(product);
            if (key != null) keys.put(product.getId(), key);
        }
        var source = keys.remove(id);
        if (source == null) return List.of();
        keys.values().removeIf(candidate -> !source.gender().equals(candidate.gender())
                || !source.group().equals(candidate.group()));
        if (keys.isEmpty()) return List.of();
        var exactTypeFirst = Comparator.<String, Boolean>comparing(candidate -> source.type().equals(keys.get(candidate).type()))
                .reversed();
        var ranked = moda.rankBySimilarity(id).stream().filter(keys::containsKey).sorted(exactTypeFirst).toList();
        var rankedIds = ranked.subList(0, Math.min(limit, ranked.size()));
        var found = findProducts(rankedIds);
        return rankedIds.stream().map(found::get).filter(Objects::nonNull)
                .filter(product -> product.getCatalogEligible() && product.getPublished() && product.getPurchasable())
                .map(products::mapToDto).toList();
    }

    private SimilarityKey similarityKey(ProductRepository.SimilarityProduct product) {
        var type = Objects.toString(product.getProductType(), "").strip().toUpperCase(Locale.ROOT);
        var gender = switch (normalized(Objects.toString(product.getGenderCode(), product.getGender()))) {
            case "nam", "male" -> "MALE";
            case "nu", "female" -> "FEMALE";
            case "unisex" -> "UNISEX";
            default -> "";
        };
        var review = cp == null ? null : cp.taxonomy().get(product.getId());
        if (review != null && Objects.equals(product.getCategorySlug(), review.categorySlug())
                && matchesReview(product.getGenderCode(), review.previousGender(), review.gender())) {
            gender = Objects.requireNonNullElse(review.gender(), gender);
        } else if (Objects.toString(product.getTitle(), "").toLowerCase(Locale.ROOT).matches(".*\\bunisex\\b.*")) {
            gender = "UNISEX";
        }
        type = correctedType(type, product.getTitle());
        var group = garmentGroup(type);
        return gender.isEmpty() || group.isEmpty() ? null : new SimilarityKey(gender, group, type);
    }

    static String correctedType(String type, String titleText) {
        type = Objects.toString(type, "").strip().toUpperCase(Locale.ROOT);
        // Correct the two known cases where a color description put a shirt or jeans in the dress taxonomy.
        if ("DRESS".equals(type)) {
            var title = normalized(titleText);
            if (title.startsWith("ao so mi ")) type = "SHIRT";
            if (title.startsWith("quan jean ") || title.startsWith("quan jeans ")) type = "JEANS";
        }
        return type;
    }

    static String garmentGroup(String type) {
        return switch (type) {
            case "TROUSERS", "JEANS", "SHORTS" -> "PANTS";
            case "SHIRT", "TSHIRT", "POLO", "TANK", "KNIT", "THERMAL", "SWEATSHIRT" -> "TOP";
            case "JACKET", "BOMBER", "PUFFER", "BLAZER", "SUN_PROTECTION", "WINDBREAKER", "COAT" -> "OUTERWEAR";
            case "SKIRT", "DRESS", "JUMPSUIT", "SET", "UNDERWEAR", "BRA", "SOCKS" -> type;
            default -> "";
        };
    }

    private static String normalized(String value) {
        return Normalizer.normalize(Objects.toString(value, "").strip().toLowerCase(Locale.ROOT), Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "").replace('đ', 'd');
    }

    public synchronized List<OutfitSuggestion> outfit(String id, String colorId) {
        if (cp == null || colorId == null || colorId.isBlank()) return List.of();
        return outfit(products.findById(id), colorId);
    }

    synchronized List<OutfitSuggestion> outfit(Product source, String colorId) {
        if (cp == null || source == null || colorId == null || colorId.isBlank()) return List.of();
        var id = source.getId();
        var sourceTaxonomy = cp.taxonomy().get(id);
        if (!eligible(source, sourceTaxonomy) || findColor(source, colorId) == null) return List.of();
        var ranking = readRanking(id, colorId);
        var result = new ArrayList<OutfitSuggestion>();
        var displayed = new HashSet<String>();
        for (int start = 0; start < ranking.size(); start += LOOKUP_BATCH) {
            var batch = ranking.subList(start, Math.min(start + LOOKUP_BATCH, ranking.size()));
            var ids = new LinkedHashSet<String>();
            for (int row : batch) {
                var candidate = cp.variants().get(row);
                if (!id.equals(candidate.productId()) && !displayed.contains(candidate.productId())) {
                    ids.add(candidate.productId());
                }
            }
            if (ids.isEmpty()) continue;
            var found = findProducts(ids).values().stream().map(products::mapToDto)
                    .collect(Collectors.toMap(Product::getId, Function.identity()));
            for (int row : batch) {
                var candidate = cp.variants().get(row);
                if (displayed.contains(candidate.productId())) continue;
                var product = found.get(candidate.productId());
                var taxonomy = cp.taxonomy().get(candidate.productId());
                if (!eligible(product, taxonomy) || !sourceTaxonomy.gender().equals(taxonomy.gender())
                        || !canPair(sourceTaxonomy.role(), taxonomy.role())) continue;
                var color = findColor(product, candidate.colorId());
                if (color == null || color.getSizes().stream().noneMatch(size -> size.isAvailable())
                        || !(candidate.image().equals(color.getCoverImage()) || color.getImages().contains(candidate.image()))) {
                    continue;
                }
                displayed.add(product.getId());
                result.add(new OutfitSuggestion(product, color.getColorId(), candidate.image()));
                if (result.size() == LIMIT) return result;
            }
        }
        return result;
    }

    synchronized boolean outfitIndexReady() {
        return cp != null;
    }

    private Map<String, ProductEntity> findProducts(Iterable<String> ids) {
        return repository.findAllById(ids).stream().collect(Collectors.toMap(ProductEntity::getId, Function.identity()));
    }

    private static boolean eligible(Product product, Taxonomy taxonomy) {
        return product != null && Boolean.TRUE.equals(product.getPublished())
                && Boolean.TRUE.equals(product.getPurchasable()) && Boolean.TRUE.equals(product.getCatalogEligible())
                && taxonomy != null && taxonomy.eligible() && taxonomy.gender() != null && GENDERS.contains(taxonomy.gender())
                && (Boolean.TRUE.equals(product.getOutfitEligible()) || !taxonomy.previousEligible())
                && Objects.equals(product.getCategorySlug(), taxonomy.categorySlug())
                && matchesReview(product.getOutfitRole(), taxonomy.previousRole(), taxonomy.role())
                && matchesReview(product.getGenderCode(), taxonomy.previousGender(), taxonomy.gender());
    }

    private static boolean matchesReview(String live, String original, String reviewed) {
        return Objects.equals(live, original) || Objects.equals(live, reviewed);
    }

    private static boolean canPair(String first, String second) {
        return first != null && second != null && ("BOTTOM".equals(first) && UPPER_ROLES.contains(second)
                || UPPER_ROLES.contains(first) && "BOTTOM".equals(second));
    }

    private static ProductColorVariant findColor(Product product, String colorId) {
        return product.getColors().stream().filter(color -> colorId.equals(color.getColorId())).findFirst().orElse(null);
    }

    public synchronized Map<String,String> inspectProductIndexes(String id) {
        var taxonomy = cp == null ? null : cp.taxonomy().get(id);
        return Map.of("Sản phẩm tương tự", !moda.isAvailable() ? "Chưa nạp chỉ mục" :
                        moda.contains(id) ? "Có trong chỉ mục" : "Chưa có trong chỉ mục",
                "Smart Outfit", cp == null ? "Chưa nạp chỉ mục" : taxonomy == null ? "Chưa có trong chỉ mục" :
                        taxonomy.eligible() ? "Có phân loại phối đồ" : "Ngoài phạm vi phối đồ");
    }

    record AiBundle(ProductSimilarityIndex matrix, Path cpDirectory, CpCatalog cp) {}

    synchronized AiBundle activeBundle() {
        return new AiBundle(moda, cpDirectory, cp);
    }

    synchronized ProductSimilarityIndex similarityIndex() {
        return moda;
    }

    AiBundle prepareAdminBundle(Path matrixDirectory, Path outfitDirectory, String modaVersion) {
        var nextModa = new ProductSimilarityIndex(matrixDirectory);
        var nextCp = loadCpCatalog(outfitDirectory);
        if (!nextModa.isAvailable() || nextCp == null) throw new IllegalStateException("Chỉ mục gợi ý chưa sẵn sàng");
        if (!modaVersion.equals(nextModa.version())) throw new IllegalStateException("Ma trận không khớp chỉ mục MODA");
        return new AiBundle(nextModa, outfitDirectory, nextCp);
    }

    synchronized void activateAdminBundle(AiBundle bundle) {
        moda = bundle.matrix();
        cpDirectory = bundle.cpDirectory();
        cp = bundle.cp();
    }

    private CpCatalog loadCpCatalog(Path cpDirectory) {
        if (!Files.isRegularFile(cpDirectory.resolve("manifest.json"))) return null;
        try {
            var manifest = json.readTree(cpDirectory.resolve("manifest.json").toFile());
            var variants = json.readValue(cpDirectory.resolve("variants.json").toFile(), new TypeReference<List<Variant>>() {});
            var taxonomy = json.readValue(cpDirectory.resolve("taxonomy-audit.json").toFile(),
                    new TypeReference<Map<String, Taxonomy>>() {});
            if (manifest.path("formatVersion").asInt() != 1 || !manifest.path("model").asText().equals("outfit-transformer-cp")
                    || manifest.path("encodedColors").asInt() != variants.size()
                    || manifest.path("catalogProducts").asInt() != taxonomy.size()) {
                throw new IOException("Unexpected CP catalog format");
            }
            LoggerFactory.getLogger(getClass()).info("Outfit compatibility index loaded: {} colors, {} pairs",
                    variants.size(), manifest.path("scoredPairs").asLong());
            return new CpCatalog(variants, taxonomy);
        } catch (IOException failure) {
            LoggerFactory.getLogger(getClass()).warn("Outfit compatibility index unavailable", failure);
            return null;
        }
    }

    private List<Integer> readRanking(String productId, String colorId) {
        var file = cpDirectory.resolve(productHash(productId) + ".json.gz");
        if (!Files.isRegularFile(file)) return List.of();
        try (var stream = new GZIPInputStream(Files.newInputStream(file))) {
            var colors = json.readValue(stream, new TypeReference<Map<String, List<Integer>>>() {});
            var rows = colors.getOrDefault(colorId, List.of());
            if (rows.stream().anyMatch(row -> row == null || row < 0 || row >= cp.variants().size())) {
                throw new IOException("Invalid CP variant index");
            }
            return rows;
        } catch (IOException failure) {
            LoggerFactory.getLogger(getClass()).warn("Outfit compatibility unavailable for {}", productId, failure);
            return List.of();
        }
    }

    private static String productHash(String id) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(id.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    private record CpCatalog(List<Variant> variants, Map<String, Taxonomy> taxonomy) {}
    private record SimilarityKey(String gender, String group, String type) {}
    private record Variant(String productId, String colorId, String image, String role, String gender) {}
    private record Taxonomy(String role, String gender, boolean eligible, String previousRole,
                            String previousGender, boolean previousEligible, String categorySlug) {}
    public record OutfitSuggestion(Product product, String colorId, String image) {}
}
