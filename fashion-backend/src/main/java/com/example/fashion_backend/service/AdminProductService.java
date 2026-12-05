package com.example.fashion_backend.service;

import com.example.fashion_backend.entity.ProductColorImageEntity;
import com.example.fashion_backend.entity.ProductColorVariantEntity;
import com.example.fashion_backend.entity.ProductEntity;
import com.example.fashion_backend.entity.ProductSizeVariantEntity;
import com.example.fashion_backend.model.Product;
import com.example.fashion_backend.model.ProductColorVariant;
import com.example.fashion_backend.model.ProductSizeVariant;
import com.example.fashion_backend.repository.ProductRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AdminProductService {
    private static final BigDecimal MAX_PRICE = BigDecimal.valueOf(9_999_999_999L);
    private final ProductRepository productRepository;
    @org.springframework.beans.factory.annotation.Autowired private InventoryService inventory;

    public AdminProductService(ProductRepository productRepository) {
        this.productRepository = productRepository;
    }

    @org.springframework.beans.factory.annotation.Autowired private org.springframework.jdbc.core.JdbcTemplate jdbc;
    @org.springframework.beans.factory.annotation.Autowired private com.fasterxml.jackson.databind.ObjectMapper mapper;

    public Set<String> productTypes() { return CatalogProductTypes.TYPES.keySet(); }

    private void classify(ProductEntity entity,String type) {
        var info = CatalogProductTypes.TYPES.get(type == null ? "" : type);
        if (info == null) throw new IllegalArgumentException("Loại sản phẩm không hợp lệ");
        entity.setType(type);
        entity.setCategoryCode(info.categoryCode());
        entity.setOutfitRole(info.outfitRole());
    }

    private void syncTaxonomyMetadata(ProductEntity entity, String previousType) {
        String type = entity.getType();
        if (type != null) {
            String name = entity.getCategoryName();
            if (name == null || name.isBlank() || name.equals(previousType)) entity.setCategoryName(type);
            String slug = entity.getCategorySlug();
            String gender = entity.getGenderCode();
            if (gender != null && (slug == null || slug.isBlank() || slug.startsWith("taxonomy-v1-"))) {
                entity.setCategorySlug("taxonomy-v1-" + type.toLowerCase(java.util.Locale.ROOT).replace('_', '-')
                        + "-" + gender.toLowerCase(java.util.Locale.ROOT));
            }
        }
        if (entity.getAgeGroup() == null) entity.setAgeGroup("ADULT");
    }

    private void enqueue(String id) {
        jdbc.update("insert into product_ai_sync(product_id,state) values (?, 'PENDING') on conflict(product_id) do update set generation=product_ai_sync.generation+1,state='PENDING',detail=null,updated_at=now()",id);
    }

    @Transactional
    public Map<String,Object> retrySync(String id) {
        inventory.lockProducts(List.of(id));
        var product=productRepository.findById(id).orElseThrow();
        var status=syncStatus(id);
        if ("RUNNING".equals(status.get("state")) || "PENDING".equals(status.get("state"))) return status;
        if (!product.getPublished() && "UNTRACKED".equals(status.get("state")))
            throw new IllegalArgumentException("HÃ£y phÃ¡t hÃ nh sáº£n pháº©m trÆ°á»›c khi Ä‘á»“ng bá»™ AI.");
        enqueue(id);
        return syncStatus(id);
    }

    public Map<String,Object> syncStatus(String id) {
        return jdbc.queryForList("select state,detail,updated_at,generation from product_ai_sync where product_id=?",id)
                .stream().findFirst().orElse(Map.of("state","UNTRACKED"));
    }

    @Transactional
    public Product patch(String id, Map<String, Object> request) {
        return patch(id, mapper.<com.fasterxml.jackson.databind.node.ObjectNode>valueToTree(request));
    }

    @Transactional
    public Product patch(String id, com.fasterxml.jackson.databind.node.ObjectNode request) {
        inventory.lockProducts(List.of(id));
        var existing = productRepository.findById(id).orElseThrow();
        var changes = request.path("changes");
        if (!changes.isObject()) throw new IllegalArgumentException("Dữ liệu chỉnh sửa sản phẩm không hợp lệ.");
        var allowed = Set.of("slug","title","brand","gender","categoryName","categorySlug","type","shortDescription","description","canonicalUrl","price","coverImage","generalImages","url","colors","published","purchasable","catalogEligible","outfitEligible");
        changes.fieldNames().forEachRemaining(field -> {
            if (!allowed.contains(field)) throw new IllegalArgumentException("Không thể cập nhật trường sản phẩm: " + field);
        });
        if (!changes.isEmpty()) {
            if (request.path("productRevision").asLong(-1)!=existing.getProductRevision()) throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT,"Thông tin sản phẩm đã thay đổi. Hãy đối chiếu lại bản đang lưu.");
            Product incoming = readProduct((ObjectNode) changes);
            validatePrice(changes.has("price") ? incoming.getPrice() : existing.getPrice());
            if (changes.has("colors")) {
                if (incoming.getColors()==null) throw new IllegalArgumentException("Thiếu biến thể");
                updateVariants(existing,incoming,false);
            }
            applyFields(existing,incoming,changes::has);
            existing.setProductRevision(existing.getProductRevision()+1);
        } else {
            validatePrice(existing.getPrice());
        }
        if (request.has("stock") && !request.get("stock").isArray()) throw new IllegalArgumentException("Danh sách tồn kho không hợp lệ.");
        for (var stock:request.path("stock")) {
            var variant=existing.getColors().stream().filter(c->Objects.equals(c.getColorId(),stock.path("colorId").asText())).flatMap(c->c.getSizes().stream()).filter(s->Objects.equals(s.getSizeId(),stock.path("sizeId").asText())).findFirst().orElseThrow(() -> new IllegalArgumentException("Không tìm thấy kích cỡ cần cập nhật."));
            var locked=inventory.lockSizes(List.of(variant.getId())).get(variant.getId());
            int target=readStock(stock.path("inventory"));
            if(stock.path("inventoryRevision").asLong(-1)!=locked.getInventoryRevision()) throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT,"Tồn kho đã thay đổi: "+stock.path("colorId").asText()+" / "+stock.path("sizeId").asText());
            if(locked.getInventory()==null) inventory.initializeUnknown(locked,"admin-init:"+locked.getId(),target);
            else inventory.adminSet(locked,target,locked.getInventoryRevision());
        }
        productRepository.flush();
        return mapToDto(existing);
    }

    @Transactional(readOnly = true)
    public List<Product> listProducts() {
        return productRepository.findAll().stream().map(this::mapToDto).toList();
    }

    @Transactional(readOnly = true)
    public Product getProduct(String id) {
        return productRepository.findById(id).map(this::mapToDto).orElse(null);
    }

    @Transactional
    public Product createFromRequest(Map<String, Object> request) {
        return create(readProduct(mapper.valueToTree(request)));
    }

    @Transactional
    public Product create(Product product) {
        if (product.getId() == null || product.getId().isBlank()) throw new IllegalArgumentException("Vui lòng nhập mã sản phẩm.");
        if (productRepository.existsById(product.getId())) throw new IllegalArgumentException("Mã sản phẩm đã tồn tại.");
        validatePrice(product.getPrice());
        ProductEntity entity = mapToEntity(product);
        entity.setSlug(entity.getId());
        classify(entity,product.getType());
        syncTaxonomyMetadata(entity, null);
        validateVariants(entity); entity.setSoldCount(0);
        entity.setCatalogEligible(false); entity.setPublished(false); entity.setPurchasable(false); entity.setOutfitEligible(false);
        java.util.Map<ProductSizeVariantEntity,Integer> initial = new java.util.LinkedHashMap<>();
        entity.getColors().forEach(color -> color.getSizes().forEach(size -> stageStock(size, initial)));
        inventory.persistNew(entity);
        inventory.lockProducts(List.of(entity.getId()));
        var sizes = inventory.lockSizes(initial.keySet().stream().map(ProductSizeVariantEntity::getId).toList());
        initial.forEach((v,q) -> inventory.change(sizes.get(v.getId()), "admin-init:" + v.getId(), "INITIALIZE", q));
        productRepository.flush();
        // Drafts enter the public indexes when published.
        return mapToDto(entity);
    }

    @Transactional
    public Product updateFromRequest(String id, Map<String, Object> request) {
        return update(id, readProduct(mapper.valueToTree(request)), request.containsKey("price"));
    }

    @Transactional
    public Product update(String id, Product product) {
        return update(id, product, product.getPrice() != null);
    }

    private Product update(String id, Product product, boolean hasPrice) {
        inventory.lockProducts(List.of(id));
        ProductEntity existing = productRepository.findById(id).orElseThrow();
        if (!Objects.equals(product.getProductRevision(), existing.getProductRevision())) throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT,"Thông tin sản phẩm đã thay đổi. Hãy tải lại sản phẩm.");
        validatePrice(hasPrice ? product.getPrice() : existing.getPrice());
        updateVariants(existing,product,true);
        applyFields(existing, product, key -> !"slug".equals(key) && (!"price".equals(key) || hasPrice));
        existing.setProductRevision(existing.getProductRevision()+1);
        productRepository.flush();
        return mapToDto(existing);
    }

    private void updateVariants(ProductEntity existing, Product product, boolean includeStock) {
        ProductEntity input = mapToEntity(product);
        validateVariants(input);
        Map<ProductSizeVariantEntity,Integer> added = new LinkedHashMap<>();
        var locked = inventory.lockSizes(existing.getColors().stream().flatMap(c -> c.getSizes().stream()).map(ProductSizeVariantEntity::getId).toList());

        for (var c : existing.getColors()) {
            var incoming = input.getColors().stream().filter(v -> Objects.equals(v.getColorId(),c.getColorId())).toList();
            if (incoming.size()!=1 || incoming.get(0).getSizes().size()<c.getSizes().size()) throw new IllegalArgumentException("Không thể đổi mã hoặc xóa màu đã lưu.");
            var ci = incoming.get(0);
            for (var v : c.getSizes()) {
                var matches = ci.getSizes().stream().filter(x -> Objects.equals(x.getSizeId(),v.getSizeId())).toList();
                if(matches.size()!=1) throw new IllegalArgumentException("Không thể đổi mã hoặc xóa kích cỡ đã lưu.");
                var vi = matches.get(0);
                var dto = product.getColors().stream().filter(x -> Objects.equals(x.getColorId(),c.getColorId())).findFirst().orElseThrow()
                    .getSizes().stream().filter(x -> Objects.equals(x.getSizeId(),v.getSizeId())).findFirst().orElseThrow();
                if (includeStock && vi.getInventory()!=null) inventory.adminSet(locked.get(v.getId()),vi.getInventory(),dto.getInventoryRevision());
                v.setSizeName(vi.getSizeName()); v.setSku(vi.getSku());
            }
            for (var v:ci.getSizes()) if(c.getSizes().stream().noneMatch(old -> Objects.equals(old.getSizeId(),v.getSizeId()))) {
                v.setColorVariant(c);
                stageStock(v,added);
                c.getSizes().add(v);
            }
            c.setColorName(ci.getColorName()); c.setCoverImage(ci.getCoverImage());
            if (!c.getImages().stream().map(ProductColorImageEntity::getImageUrl).toList()
                    .equals(ci.getImages().stream().map(ProductColorImageEntity::getImageUrl).toList())) {
                c.getImages().clear();
                ci.getImages().forEach(image -> { image.setColorVariant(c); c.getImages().add(image); });
            }
        }
        for(var color:input.getColors()) if(existing.getColors().stream().noneMatch(old -> Objects.equals(old.getColorId(),color.getColorId()))) {
            color.setProduct(existing);
            color.setSortOrder(existing.getColors().size());
            color.getSizes().forEach(v -> stageStock(v,added));
            existing.getColors().add(color);
        }
        productRepository.flush();
        if(!added.isEmpty()) {
            var sizes=inventory.lockSizes(added.keySet().stream().map(ProductSizeVariantEntity::getId).toList());
            added.forEach((v,q)->inventory.change(sizes.get(v.getId()),"admin-init:"+v.getId(),"INITIALIZE",q));
        }
    }

    private void applyFields(ProductEntity existing, Product product, java.util.function.Predicate<String> changed) {
        String previousType = existing.getType();
        if (changed.test("slug") && !Objects.equals(product.getSlug(), existing.getSlug())) {
            throw new IllegalArgumentException("Slug của sản phẩm đã lưu chỉ được xem.");
        }
        if (changed.test("title")) existing.setTitle(product.getTitle());
        if (changed.test("brand")) existing.setBrand(product.getBrand());
        if (changed.test("gender")) {
            existing.setGender(product.getGender());
            existing.setGenderCode(genderCode(product.getGender()));
        }
        if (changed.test("categoryName")) existing.setCategoryName(product.getCategoryName());
        if (changed.test("categorySlug")) existing.setCategorySlug(product.getCategorySlug());
        if (changed.test("type") || changed.test("gender") || changed.test("categoryName") || changed.test("categorySlug")) {
            String type = changed.test("type") ? product.getType() : previousType;
            if (type != null || previousType != null) classify(existing, type);
            syncTaxonomyMetadata(existing, previousType);
        }
        if (changed.test("shortDescription")) existing.setShortDescription(product.getShortDescription());
        if (changed.test("description")) existing.setDescription(product.getDescription());
        if (changed.test("canonicalUrl")) existing.setCanonicalUrl(product.getCanonicalUrl());
        if (changed.test("price")) existing.setPrice(product.getPrice());
        if (changed.test("coverImage")) existing.setCoverImage(product.getCoverImage());
        if (changed.test("generalImages")) existing.setGeneralImages(product.getGeneralImages());
        if (changed.test("url")) existing.setUrl(product.getUrl());
        if (changed.test("published") && product.getPublished()!=null) existing.setPublished(product.getPublished());
        if (changed.test("purchasable") && product.getPurchasable()!=null) existing.setPurchasable(product.getPurchasable());
        if (changed.test("catalogEligible") && product.getCatalogEligible()!=null) existing.setCatalogEligible(product.getCatalogEligible());
        if (changed.test("outfitEligible") && product.getOutfitEligible()!=null) existing.setOutfitEligible(product.getOutfitEligible());
    }

    private void stageStock(ProductSizeVariantEntity size, Map<ProductSizeVariantEntity,Integer> added) {
        if (size.getInventory() == null || size.getInventory() < 0) {
            throw new IllegalArgumentException("Vui lòng nhập tồn kho là số nguyên không âm cho từng kích cỡ mới.");
        }
        added.put(size, size.getInventory());
        size.setInventory(0);
    }

    private Product readProduct(ObjectNode request) {
        var input = request.deepCopy();
        if (input.hasNonNull("price") && !input.get("price").isNumber()) {
            throw new IllegalArgumentException("Giá bán phải là số nguyên VND lớn hơn 0.");
        }
        for (var color : input.path("colors")) {
            for (var size : color.path("sizes")) {
                if (size instanceof ObjectNode fields) {
                    if (fields.has("inventory")) readStock(fields.get("inventory"));
                    // The shared catalog model defaults to zero. Admin must distinguish omitted stock.
                    else fields.putNull("inventory");
                }
            }
        }
        return mapper.convertValue(input, Product.class);
    }

    private void validatePrice(BigDecimal price) {
        if (price == null || price.signum() <= 0 || price.stripTrailingZeros().scale() > 0
                || price.compareTo(MAX_PRICE) > 0) {
            throw new IllegalArgumentException("Giá bán phải là số nguyên VND từ 1 đến 9.999.999.999.");
        }
    }

    private int readStock(JsonNode stock) {
        if (!stock.isIntegralNumber() || !stock.canConvertToInt() || stock.intValue() < 0) {
            throw new IllegalArgumentException("Tồn kho phải là số nguyên không âm.");
        }
        return stock.intValue();
    }

    private void validateVariants(ProductEntity product) {
        var colors=new java.util.HashSet<String>();
        for(var color:product.getColors()) {
            if(color.getColorId()==null || color.getColorId().isBlank() || !colors.add(color.getColorId())) throw new IllegalArgumentException("Mã màu thiếu hoặc bị trùng");
            var sizes=new java.util.HashSet<String>();
            for(var size:color.getSizes()) if(size.getSizeId()==null || size.getSizeId().isBlank() || !sizes.add(size.getSizeId())) throw new IllegalArgumentException("Mã kích cỡ thiếu hoặc bị trùng");
        }
    }

    @Transactional
    public void delete(String id) {
        inventory.lockProducts(List.of(id));
        throw new IllegalArgumentException("Physical product deletion requires historical-reference review");
    }

    static String genderCode(String gender) {
        if (gender == null) return null;
        String normalized = java.text.Normalizer.normalize(gender.strip(), java.text.Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "").toLowerCase(java.util.Locale.ROOT);
        return switch (normalized) {
            case "nam", "male" -> "MALE";
            case "nu", "female" -> "FEMALE";
            case "unisex" -> "UNISEX";
            default -> null;
        };
    }

    private ProductEntity mapToEntity(Product product) {
        ProductEntity entity = new ProductEntity();
        entity.setCreatedAt(java.time.OffsetDateTime.now());
        entity.setId(product.getId());
        entity.setSlug(product.getSlug());
        entity.setTitle(product.getTitle());
        entity.setBrand(product.getBrand());
        entity.setGender(product.getGender());
        entity.setGenderCode(genderCode(product.getGender()));
        entity.setCategoryName(product.getCategoryName());
        entity.setCategorySlug(product.getCategorySlug());
        entity.setType(product.getType());
        entity.setShortDescription(product.getShortDescription());
        entity.setDescription(product.getDescription());
        entity.setCanonicalUrl(product.getCanonicalUrl());
        entity.setPrice(product.getPrice());
        entity.setPricePromotion(null);
        entity.setCoverImage(product.getCoverImage());
        entity.setGeneralImages(product.getGeneralImages());
        entity.setSoldCount(product.getSoldCount());
        entity.setUrl(product.getUrl());

        List<ProductColorVariantEntity> colors = new ArrayList<>();
        if (product.getColors() != null) {
            int colorIndex = 0;
            for (ProductColorVariant color : product.getColors()) {
                ProductColorVariantEntity colorEntity = new ProductColorVariantEntity();
                colorEntity.setProduct(entity);
                colorEntity.setColorId(color.getColorId());
                colorEntity.setColorName(color.getColorName());
                colorEntity.setCoverImage(color.getCoverImage());
                colorEntity.setSortOrder(colorIndex++);

                Set<ProductColorImageEntity> images = new LinkedHashSet<>();
                if (color.getImages() != null) {
                    int imageIndex = 0;
                    for (String imageUrl : color.getImages()) {
                        ProductColorImageEntity imageEntity = new ProductColorImageEntity();
                        imageEntity.setColorVariant(colorEntity);
                        imageEntity.setImageUrl(imageUrl);
                        imageEntity.setSortOrder(imageIndex++);
                        images.add(imageEntity);
                    }
                }
                colorEntity.setImages(images);

                Set<ProductSizeVariantEntity> sizes = new LinkedHashSet<>();
                if (color.getSizes() != null) {
                    for (ProductSizeVariant size : color.getSizes()) {
                        ProductSizeVariantEntity sizeEntity = new ProductSizeVariantEntity();
                        sizeEntity.setColorVariant(colorEntity);
                        sizeEntity.setSizeId(size.getSizeId());
                        sizeEntity.setSizeName(size.getSize());
                        sizeEntity.setSku(size.getSku());
                        sizeEntity.setInventory(size.getInventory());
                        sizeEntity.setPricePromotion(null);
                        sizes.add(sizeEntity);
                    }
                }
                colorEntity.setSizes(sizes);
                colors.add(colorEntity);
            }
        }
        entity.setColors(colors);
        return entity;
    }

    private Product mapToDto(ProductEntity entity) {
        Product dto = new Product();
        dto.setId(entity.getId());
        dto.setProductRevision(entity.getProductRevision());
        dto.setType(entity.getType());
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
        dto.setShortDescription(entity.getShortDescription());
        dto.setDescription(entity.getDescription());
        dto.setCanonicalUrl(entity.getCanonicalUrl());
        dto.setPrice(entity.getPrice());
        dto.setCoverImage(entity.getCoverImage());
        dto.setGeneralImages(entity.getGeneralImages());
        dto.setSoldCount(entity.getSoldCount() == null ? 0 : entity.getSoldCount());
        dto.setUrl(entity.getUrl());

        List<ProductColorVariant> colors = mapColors(entity.getColors());
        dto.setColors(colors);
        return dto;
    }

    private List<ProductColorVariant> mapColors(List<ProductColorVariantEntity> colorEntities) {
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
        return unique.values().stream().map(this::mapColor).toList();
    }

    private ProductColorVariant mapColor(ProductColorVariantEntity colorEntity) {
        ProductColorVariant color = new ProductColorVariant();
        color.setColorId(colorEntity.getColorId());
        color.setColorName(colorEntity.getColorName());
        color.setCoverImage(colorEntity.getCoverImage());
        color.setImages(colorEntity.getImages() == null ? List.of() : colorEntity.getImages().stream()
                .map(ProductColorImageEntity::getImageUrl)
                .toList());
        if (colorEntity.getSizes() != null) {
            color.setSizes(colorEntity.getSizes().stream().map(size -> {
                ProductSizeVariant dto = new ProductSizeVariant();
                dto.setSizeId(size.getSizeId());
                dto.setSize(size.getSizeName());
                dto.setInventory(size.getInventory());
                dto.setInventoryRevision(size.getInventoryRevision());
                dto.setSku(size.getSku());
                dto.setPrice(size.getPrice());
                dto.setAvailable(size.getInventory() != null && size.getInventory() > 0);
                return dto;
            }).toList());
        } else {
            color.setSizes(List.of());
        }
        return color;
    }
}
