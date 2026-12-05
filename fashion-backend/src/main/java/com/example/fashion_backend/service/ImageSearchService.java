package com.example.fashion_backend.service;

import com.example.fashion_backend.dto.search.ImageSearchDtos.*;
import com.example.fashion_backend.repository.ProductRepository;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import javax.imageio.ImageIO;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

@Service
public class ImageSearchService {
    private static final long MAX_BYTES = 5L * 1024 * 1024;
    private static final int LOOKUP_BATCH_SIZE = 48;
    private static final String CIR_MODEL = "outfit-transformer-cir";
    private final ModaClient moda;
    private final ProductRepository products;
    private final ProductService productService;
    private final ImageMappingResolver mapping;
    private final double minSimilarity;
    private final int maxResults;
    private final int minResults;
    public ImageSearchService(ModaClient moda, ProductRepository products, ProductService productService, ImageMappingResolver mapping,
                              @Value("${app.image-search.min-similarity:0.5}") double minSimilarity,
                              @Value("${app.image-search.min-results:6}") int minResults,
                              @Value("${app.image-search.max-results:24}") int maxResults) {
        if (!Double.isFinite(minSimilarity) || minSimilarity < -1 || minSimilarity > 1 || minResults < 1 || maxResults < minResults)
            throw new IllegalArgumentException("Invalid image search similarity threshold or result limit");
        this.moda = moda; this.products = products; this.productService = productService; this.mapping = mapping;
        this.minSimilarity = minSimilarity; this.maxResults = maxResults;
        this.minResults = minResults;
    }

    @Transactional(readOnly = true)
    public Response search(MultipartFile file, String requestId) {
        byte[] bytes = validate(file);
        AiResponse ranked = moda.search(bytes, file.getContentType(), requestId);
        validateRanking(ranked);
        var candidates = ranked.items();
        var result = new ArrayList<Item>();
        ranking:
        for (int start = 0; start < candidates.size(); start += LOOKUP_BATCH_SIZE) {
            if (candidates.get(start).similarity() < minSimilarity && result.size() >= minResults) break;
            var batch = candidates.subList(start, Math.min(start + LOOKUP_BATCH_SIZE, candidates.size()));
            var byId = products.findAllById(batch.stream().map(AiItem::productId).toList()).stream()
                    .collect(Collectors.toMap(p -> p.getId(), Function.identity()));
            for (var item : batch) {
                if (item.similarity() < minSimilarity && result.size() >= minResults) break ranking;
                var product = byId.get(item.productId());
                // Public AI endpoints never inherit the local catalog preview's draft bypass.
                if (product == null || !product.getCatalogEligible() || !product.getPublished() || !product.getPurchasable()) continue;
                result.add(new Item(productService.mapToDto(product), item.similarity(), item.rank(),
                        mapping.resolve(product, item.matchedImage(), requestId, ranked.indexVersion())));
                if (result.size() >= maxResults) break ranking;
            }
        }
        return new Response(requestId, "moda", ranked.indexVersion(), ranked.indexedProductCount(), result.size(), result);
    }

    CirResponse retrieveOutfit(byte[] bytes, String mime, String requestId, String sourceType, String sourceGroup,
            Set<String> targetRoles, List<String> targetTypes, String gender, int limit, int floor) {
        var ranking = moda.searchOutfit(bytes, mime, requestId, sourceType, gender);
        validateCirRanking(ranking, targetRoles, gender);
        var allowedTypes = Set.copyOf(targetTypes);
        var result = new ArrayList<CirItem>();
        var displayed = new HashSet<String>();
        rankingLoop: for (int start = 0; start < ranking.items().size(); start += LOOKUP_BATCH_SIZE) {
            var batch = ranking.items().subList(start, Math.min(start + LOOKUP_BATCH_SIZE, ranking.items().size()));
            var ids = batch.stream().map(CirCandidate::productId).filter(id -> !displayed.contains(id)).distinct().toList();
            if (ids.isEmpty()) continue;
            var byId = products.findAllById(ids).stream().collect(Collectors.toMap(p -> p.getId(), Function.identity()));
            for (var item : batch) {
                boolean passes = ranking.cutoff() == null || item.distance() <= ranking.cutoff();
                if (!passes && result.size() >= floor) break rankingLoop;
                if (displayed.contains(item.productId())) continue;
                var product = byId.get(item.productId());
                if (product == null || !product.getCatalogEligible() || !product.getPublished() || !product.getPurchasable()
                        || product.getType() == null || !allowedTypes.contains(product.getType())
                        || !item.role().equals(CatalogProductTypes.TYPES.get(product.getType()).outfitRole())
                        || !Objects.equals(product.getCategorySlug(), item.categorySlug())
                        || !(product.getOutfitEligible() || !item.previousEligible())
                        || !matchesReview(product.getGenderCode(), item.previousGender(), item.gender())
                        || !matchesReview(product.getOutfitRole(), item.previousRole(), item.role())
                        || product.getColors().stream().noneMatch(color -> item.matchedImage().colorId().equals(color.getColorId())
                            && color.getSizes().stream().anyMatch(size -> size.getInventory() != null && size.getInventory() > 0))) {
                    continue;
                }
                var image = mapping.resolve(product, item.matchedImage(), requestId, ranking.indexVersion());
                if (image == null) continue;
                displayed.add(item.productId());
                result.add(new CirItem(productService.mapToDto(product), result.size() + 1, image));
                if (result.size() == limit) break rankingLoop;
            }
        }
        return new CirResponse(requestId, CIR_MODEL, ranking.indexVersion(), ranking.indexedProductCount(),
                sourceGroup, List.of(sourceType), targetTypes, result.size(), result);
    }

    private static boolean matchesReview(String live, String previous, String reviewed) {
        return Objects.equals(live, previous) || Objects.equals(live, reviewed);
    }

    private record VariantKey(String productId, String colorId) {}

    private static void validateCirRanking(CirRanking ranking, Set<String> targetRoles, String gender) {
        if (ranking == null || !CIR_MODEL.equals(ranking.model()) || ranking.indexVersion() == null
                || ranking.indexVersion().isBlank() || ranking.indexedProductCount() < 0 || ranking.items() == null
                || (ranking.cutoff() != null && (!Double.isFinite(ranking.cutoff()) || ranking.cutoff() < 0))) {
            invalidResponse();
        }
        var variants = new HashSet<VariantKey>();
        double previous = 0;
        int rank = 1;
        for (var item : ranking.items()) {
            if (item == null || item.productId() == null || item.productId().isBlank() || item.role() == null
                    || !targetRoles.contains(item.role()) || (gender != null && !gender.equals(item.gender())) || item.matchedImage() == null
                    || item.matchedImage().colorId() == null || item.matchedImage().colorId().isBlank()
                    || !variants.add(new VariantKey(item.productId(), item.matchedImage().colorId()))
                    || !Double.isFinite(item.distance()) || item.distance() < previous || item.rank() != rank++) {
                invalidResponse();
            }
            previous = item.distance();
        }
    }

    static void validateRanking(AiResponse ranked) {
        if (ranked == null || !"moda".equals(ranked.model()) || ranked.indexVersion() == null
                || ranked.indexVersion().isBlank() || ranked.items() == null
                || ranked.indexedProductCount() != ranked.items().size()) invalidResponse();
        Set<String> ids = new HashSet<>();
        double previous = Double.POSITIVE_INFINITY;
        int rank = 1;
        for (var item : ranked.items()) {
            if (item == null || item.productId() == null || item.productId().isBlank() || !ids.add(item.productId())
                    || !Double.isFinite(item.similarity()) || item.similarity() < -1 || item.similarity() > 1
                    || item.similarity() > previous || item.rank() != rank++) invalidResponse();
            previous = item.similarity();
        }
    }

    private static void invalidResponse() {
        throw new ImageSearchException(502, "AI_INVALID_RESPONSE", "Dịch vụ tìm ảnh trả về thứ hạng không hợp lệ.");
    }

    static byte[] validate(MultipartFile file) {
        if (file == null || file.isEmpty()) throw new ImageSearchException(400, "INVALID_IMAGE", "Vui lòng chọn một ảnh.");
        if (file.getSize() > MAX_BYTES) throw new ImageSearchException(413, "IMAGE_TOO_LARGE", "Ảnh vượt quá 5 MB.");
        if (!Set.of("image/jpeg", "image/png", "image/webp").contains(file.getContentType() == null ? "" : file.getContentType()))
            throw new ImageSearchException(415, "UNSUPPORTED_IMAGE", "Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.");
        try {
            byte[] data = file.getBytes();
            try (var stream = ImageIO.createImageInputStream(new ByteArrayInputStream(data))) {
                var readers = ImageIO.getImageReaders(stream);
                if (!readers.hasNext()) throw new IOException("Unsupported image");
                var reader = readers.next();
                try {
                    reader.setInput(stream);
                    String format = reader.getFormatName().toLowerCase(Locale.ROOT);
                    String mime = switch (format) { case "jpeg", "jpg" -> "image/jpeg"; case "png" -> "image/png"; case "webp" -> "image/webp"; default -> ""; };
                    if (!mime.equals(file.getContentType()) || (long) reader.getWidth(0) * reader.getHeight(0) > 25_000_000)
                        throw new IOException("Invalid image dimensions or signature");
                    reader.read(0);
                } finally { reader.dispose(); }
            }
            return data;
        } catch (IOException | RuntimeException ex) {
            throw new ImageSearchException(400, "INVALID_IMAGE", "Ảnh bị lỗi hoặc vượt quá 25 megapixel. Vui lòng chọn ảnh khác.");
        }
    }
}
