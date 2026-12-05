package com.example.fashion_backend.service;

import com.example.fashion_backend.dto.chat.ChatCriteria;
import com.example.fashion_backend.dto.chat.ChatSuggestedProduct;
import com.example.fashion_backend.model.Product;
import com.example.fashion_backend.model.ProductColorVariant;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.stereotype.Service;

@Service
public class ChatProductSearchService {
    private final ProductService products;

    public ChatProductSearchService(ProductService products) { this.products = products; }

    public enum NoMatch { NO_TYPE, NO_STOCK, ABOVE_BUDGET, OTHER }

    public record Match(ChatSuggestedProduct product, Map<String, String> facts, int soldCount) {}
    public record Result(List<Match> candidates, NoMatch noMatch) {}

    public Result search(ChatCriteria criteria) {
        String type = "OUTERWEAR".equals(criteria.type()) ? null : criteria.type();
        return search(criteria, products.list(null, null, null, null, type));
    }

    Result search(ChatCriteria c, List<Product> catalog) {
        var matches = new ArrayList<Match>();
        boolean hasProduct = false;
        boolean hasDesiredVariant = false;
        boolean hasStock = false;
        boolean allPricesAboveBudget = c.budget() != null && c.budget().max() != null;
        Comparator<Match> byPrice = Comparator.comparing(result -> result.product().getPrice());
        Comparator<Match> rank = switch (c.sort()) {
            case "price_asc" -> byPrice;
            case "price_desc" -> byPrice.reversed();
            default -> Comparator.comparingInt(Match::soldCount).reversed().thenComparing(byPrice);
        };
        for (Product product : catalog) {
            if (!matchesProduct(product, c)) continue;
            hasProduct = true;
            String catalogText = Objects.toString(product.getDescription(), "") + " "
                    + Objects.toString(product.getShortDescription(), "");
            var materials = c.materials().stream().filter(v -> ChatText.contains(catalogText, v)).toList();
            if ((!c.materials().isEmpty() && materials.isEmpty())
                    || (c.occasion() != null && !ChatText.contains(catalogText, c.occasion()))) continue;
            BigDecimal bestPrice = null;
            ProductColorVariant bestColor = null;
            String bestSize = null;
            for (var color : safe(product.getColors())) {
                if (!c.colors().isEmpty() && c.colors().stream().noneMatch(v -> ChatText.contains(color.getColorName(), v))) continue;
                if (c.excludedColors().stream().anyMatch(v -> ChatText.contains(color.getColorName(), v))) continue;
                for (var size : safe(color.getSizes())) {
                    if (c.size() != null && !c.size().equalsIgnoreCase(size.getSize())) continue;
                    hasDesiredVariant = true;
                    if (size.getInventory() == null || size.getInventory() < c.units()) continue;
                    hasStock = true;
                    BigDecimal price = product.getPrice();
                    if (price == null || price.signum() < 0) {
                        allPricesAboveBudget = false;
                        continue;
                    }
                    BigDecimal comparable = c.budget() != null && c.budget().total()
                            ? price.multiply(BigDecimal.valueOf(c.units())) : price;
                    if (allPricesAboveBudget && !aboveMaximum(comparable, c.budget())) allPricesAboveBudget = false;
                    if (!inBudget(comparable, c.budget())) continue;
                    int comparison = bestPrice == null ? 0 : price.compareTo(bestPrice);
                    if (bestPrice == null || ("price_desc".equals(c.sort()) ? comparison > 0 : comparison < 0)) {
                        bestPrice = price;
                        bestColor = color;
                        bestSize = size.getSize();
                    }
                }
            }
            if (bestColor != null) matches.add(toMatch(product, bestColor, bestSize, bestPrice, materials));
        }
        var candidates = matches.stream().sorted(rank.thenComparing(m -> m.product().getId())).limit(10).toList();
        if (!candidates.isEmpty()) return new Result(candidates, null);
        NoMatch reason = !hasProduct && c.type() != null ? NoMatch.NO_TYPE
                : hasDesiredVariant && !hasStock ? NoMatch.NO_STOCK
                : hasStock && allPricesAboveBudget ? NoMatch.ABOVE_BUDGET : NoMatch.OTHER;
        return new Result(List.of(), reason);
    }

    private boolean matchesProduct(Product p, ChatCriteria c) {
        if (p == null || p.getId() == null || p.getSlug() == null || p.getTitle() == null
                || !Boolean.TRUE.equals(p.getPublished()) || !Boolean.TRUE.equals(p.getCatalogEligible())
                || !Boolean.TRUE.equals(p.getPurchasable())) return false;
        if (c.category() != null && !c.category().equals(p.getCategoryCode())
                && !("PHU_KIEN".equals(c.category()) && "SOCKS".equals(p.getType()))) return false;
        if (c.type() != null && !matchesType(p, c.type())) return false;
        if (c.excludedTypes().stream().anyMatch(type -> matchesType(p, type))) return false;
        String gender = p.getGenderCode();
        if (gender == null) gender = switch (ChatText.normalize(p.getGender())) {
            case "nam", "male" -> "MALE";
            case "nu", "female" -> "FEMALE";
            case "unisex" -> "UNISEX";
            default -> "";
        };
        return (c.gender() == null || c.gender().equals(gender) || "UNISEX".equals(gender))
                && !c.excludedGenders().contains(gender);
    }

    private static boolean matchesType(Product product, String type) {
        return "OUTERWEAR".equals(type) ? "OUTERWEAR".equals(product.getOutfitRole()) : type.equals(product.getType());
    }

    private Match toMatch(Product p, ProductColorVariant color, String size,
            BigDecimal price, List<String> materials) {
        var card = new ChatSuggestedProduct();
        card.setId(p.getId());
        card.setSlug(p.getSlug());
        card.setTitle(p.getTitle());
        card.setPrice(price);
        card.setCoverImage(image(p, color));
        card.setMatchedColor(color.getColorName());
        card.setMatchedSize(size);
        Map<String, String> facts = new LinkedHashMap<>();
        facts.put("price", java.text.NumberFormat.getNumberInstance(Locale.forLanguageTag("vi-VN")).format(price) + " đ");
        if (card.getMatchedColor() != null) facts.put("color", card.getMatchedColor());
        if (size != null) facts.put("size", size);
        if (!materials.isEmpty()) facts.put("material", String.join(", ", materials));
        return new Match(card, facts, p.getSoldCount());
    }

    private static boolean aboveMaximum(BigDecimal price, ChatCriteria.Budget budget) {
        int cmp = price.compareTo(BigDecimal.valueOf(budget.max()));
        return cmp > 0 || (cmp == 0 && !budget.maxInclusive());
    }

    private static boolean inBudget(BigDecimal price, ChatCriteria.Budget budget) {
        if (budget == null) return true;
        if (budget.min() != null) {
            int cmp = price.compareTo(BigDecimal.valueOf(budget.min()));
            if (cmp < 0 || (cmp == 0 && !budget.minInclusive())) return false;
        }
        return budget.max() == null || !aboveMaximum(price, budget);
    }

    private String image(Product p, ProductColorVariant c) {
        if (c.getCoverImage() != null && !c.getCoverImage().isBlank()) return c.getCoverImage();
        if (!safe(c.getImages()).isEmpty()) return c.getImages().get(0);
        if (p.getCoverImage() != null) return p.getCoverImage();
        return safe(p.getGeneralImages()).isEmpty() ? null : p.getGeneralImages().get(0);
    }

    private static <T> List<T> safe(List<T> value) { return value == null ? List.of() : value; }
}
