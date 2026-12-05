package com.example.fashion_backend.service;

import com.example.fashion_backend.entity.ProductColorImageEntity;
import com.example.fashion_backend.entity.ProductColorVariantEntity;
import com.example.fashion_backend.entity.ProductEntity;
import com.example.fashion_backend.entity.ProductSizeVariantEntity;
import com.example.fashion_backend.model.Product;
import com.example.fashion_backend.model.ProductColorVariant;
import com.example.fashion_backend.model.ProductSizeVariant;
import com.example.fashion_backend.repository.ProductRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import jakarta.annotation.PostConstruct;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.stream.Collectors;

@Service
public class ProductService {
    @org.springframework.beans.factory.annotation.Value("${catalog.preview-enabled:false}") private boolean preview;
    @org.springframework.beans.factory.annotation.Autowired(required=false) private CatalogQueryService catalogQuery;
    private final ProductRepository productRepository;

    public ProductService(ProductRepository productRepository) {
        this.productRepository = productRepository;
    }

    @PostConstruct
    public void init() {
        try {
            System.out.println("ProductService initialized with live database access");
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    public List<Product> list(Integer page, Integer size, String gender, String category, String type) {
        if (catalogQuery!=null) {
            List<String> ids=catalogQuery.ids(page,size,gender,category,type,preview);
            return productsInOrder(ids);
        }
        List<Product> source = getAllProducts().stream()
                .filter(p -> matchesGender(p, gender))
                .filter(p -> matchesCategory(p, category, null) && matchesCategory(p, null, type))
                .collect(Collectors.toList());
        if (page != null && size != null) {
            int from = page * size;
            if (from >= source.size()) return new ArrayList<>();
            int to = Math.min(from + size, source.size());
            return source.subList(from, to);
        }
        return new ArrayList<>(source);
    }

    public Product findById(String id) {
        return productRepository.findById(id).filter(p -> p.getCatalogEligible() && (preview || p.getPublished())).map(this::mapToDto).orElse(null);
    }

    public record SearchPage(List<Product> items, boolean hasMore) {}

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public SearchPage searchPage(CatalogSearchCriteria criteria, int offset, int limit) {
        if (offset < 0 || limit < 1 || limit > 200) {
            throw new IllegalArgumentException("Vị trí hoặc kích thước trang không hợp lệ.");
        }
        List<String> ids = catalogQuery.searchIds(criteria, null, preview, offset, limit + 1);
        boolean hasMore = ids.size() > limit;
        return new SearchPage(productsInOrder(hasMore ? ids.subList(0, limit) : ids), hasMore);
    }

    public List<String> filterImageResults(List<String> ids, CatalogSearchCriteria criteria) {
        if (ids == null || ids.size() > 72 ||
                ids.stream().anyMatch(id -> id == null || id.isBlank() || id.length() > 255) || criteria == null) {
            throw new IllegalArgumentException("Kết quả tìm kiếm bằng ảnh không hợp lệ.");
        }
        List<String> rankedIds = ids.stream().distinct().toList();
        return catalogQuery.searchIds(criteria, rankedIds, false, 0, rankedIds.size());
    }

    public record SearchTypeOption(String code, String categoryCode) {}

    public List<SearchTypeOption> searchTypeOptions() {
        return CatalogProductTypes.VISIBLE_TYPES.stream()
                .map(type -> new SearchTypeOption(type, CatalogProductTypes.TYPES.get(type).categoryCode()))
                .toList();
    }

    private List<Product> productsInOrder(List<String> ids) {
        if (ids.isEmpty()) return List.of();
        Map<String, ProductEntity> found = productRepository.findAllById(ids).stream()
                .collect(Collectors.toMap(ProductEntity::getId, product -> product));
        return ids.stream().map(found::get).filter(Objects::nonNull).map(this::mapToDto).toList();
    }

    public List<Product> suggested(int size) {
        List<Product> all = getAllProducts();
        int take = Math.min(Math.max(size, 1), all.size());
        return new ArrayList<>(all.subList(0, take));
    }

    public List<Product> getAllProducts() {
        List<ProductEntity> entities = productRepository.findAll();
        return entities.stream().filter(p -> p.getCatalogEligible() && (preview || p.getPublished())).map(this::mapToDto).collect(Collectors.toList());
    }

    public Product mapToDto(ProductEntity entity) {
        Product dto = new Product();
        dto.setId(entity.getId());
        dto.setCatalogEligible(entity.getCatalogEligible());
        dto.setPublished(entity.getPublished());
        dto.setPurchasable(entity.getPurchasable());
        dto.setOutfitEligible(entity.getOutfitEligible());
        dto.setTaxonomyVersion(entity.getTaxonomyVersion());
        dto.setCategoryCode(entity.getCategoryCode());
        dto.setGenderCode(entity.getGenderCode());
        dto.setAgeGroup(entity.getAgeGroup());
        dto.setOutfitRole(entity.getOutfitRole());

        dto.setSlug(entity.getSlug());
        dto.setTitle(entity.getTitle());
        dto.setBrand(entity.getBrand());
        dto.setGender(entity.getGender());
        dto.setCategoryName(entity.getCategoryName());
        dto.setCategorySlug(entity.getCategorySlug());
        dto.setType(entity.getType());
        dto.setShortDescription(entity.getShortDescription());
        dto.setDescription(entity.getDescription());
        dto.setCanonicalUrl(entity.getCanonicalUrl());
        dto.setPrice(entity.getPrice());
        dto.setCoverImage(entity.getCoverImage());
        dto.setGeneralImages(entity.getGeneralImages());
        dto.setSoldCount(entity.getSoldCount() == null ? 0 : entity.getSoldCount());
        dto.setUrl(entity.getUrl());

        List<ProductColorVariant> colors = mapColors(entity.getColors(), entity.getPrice());
        dto.setColors(colors);
        return dto;
    }

    private List<ProductColorVariant> mapColors(Collection<ProductColorVariantEntity> colorEntities, BigDecimal price) {
        if (colorEntities == null || colorEntities.isEmpty()) return new ArrayList<>();
        Map<String, ProductColorVariantEntity> unique = new LinkedHashMap<>();
        int index = 0;
        for (ProductColorVariantEntity colorEntity : colorEntities) {
            String key = colorEntity.getId() != null ? "id:" + colorEntity.getId() : "cid:" + Objects.toString(colorEntity.getColorId(), "");
            if ("cid:".equals(key)) {
                key = "idx:" + index;
            }
            unique.putIfAbsent(key, colorEntity);
            index++;
        }
        return unique.values().stream().map(color -> mapColor(color, price)).collect(Collectors.toList());
    }

    private ProductColorVariant mapColor(ProductColorVariantEntity colorEntity, BigDecimal price) {
        ProductColorVariant color = new ProductColorVariant();
        color.setColorId(colorEntity.getColorId());
        color.setColorName(colorEntity.getColorName());
        color.setCoverImage(colorEntity.getCoverImage());
        color.setImages(mapImages(colorEntity.getImages()));
        color.setSizes(mapSizes(colorEntity.getSizes(), price));
        return color;
    }

    private List<String> mapImages(Collection<ProductColorImageEntity> imageEntities) {
        if (imageEntities == null) return new ArrayList<>();
        return imageEntities.stream().map(ProductColorImageEntity::getImageUrl).collect(Collectors.toList());
    }

    private List<ProductSizeVariant> mapSizes(Collection<ProductSizeVariantEntity> sizeEntities, BigDecimal price) {
        if (sizeEntities == null) return new ArrayList<>();
        List<ProductSizeVariant> sizes = new ArrayList<>();
        for (ProductSizeVariantEntity entity : sizeEntities) {
            ProductSizeVariant size = new ProductSizeVariant();
            size.setSizeId(entity.getSizeId());
            size.setSize(entity.getSizeName());
            size.setInventory(entity.getInventory());
            size.setInventoryRevision(entity.getInventoryRevision());
            size.setSku(entity.getSku());
            size.setPrice(price);
            size.setAvailable(entity.getInventory() != null && entity.getInventory() > 0);
            sizes.add(size);
        }
        return sizes;
    }

    private boolean matchesGender(Product p, String gender) {
        if (gender == null || gender.isBlank()) return true;
        String target=normalize(gender);
        if (target.equals("nam")) target="male"; if (target.equals("nu")) target="female";
        String actual=normalize(Objects.requireNonNullElse(p.getGenderCode(), Objects.requireNonNullElse(p.getGender(),"")));
        if(actual.equals("nam")) actual="male"; if(actual.equals("nu")) actual="female";
        return actual.equals(target) || actual.equals("unisex");
    }

    private boolean matchesCategory(Product p, String category, String type) {
        if ("OUTERWEAR".equalsIgnoreCase(type)) return "OUTERWEAR".equals(p.getOutfitRole());
        String effective = Optional.ofNullable(category).filter(s -> !s.isBlank()).orElse(type);
        if (effective == null || effective.isBlank()) return true;
        String normalized = normalize(effective);
        return normalize(Objects.requireNonNullElse(p.getCategoryCode(), "")).contains(normalized) || normalize(Objects.requireNonNullElse(p.getType(), "")).equals(normalized) || normalize(Objects.requireNonNullElse(p.getCategoryName(), "")).contains(normalized)
                || normalize(Objects.requireNonNullElse(p.getCategorySlug(), "")).contains(normalized)
                || normalize(Objects.requireNonNullElse(p.getTitle(), "")).contains(normalized);
    }

    private String normalize(String value) {
        return CatalogSearchText.stripDiacritics(value.toLowerCase(Locale.ROOT));
    }
}
