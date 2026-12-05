package com.example.fashion_backend.model;

import com.fasterxml.jackson.annotation.JsonAlias;
import java.math.BigDecimal;
import java.util.List;

public class Product {
    private Boolean catalogEligible;
    private Boolean published;
    private Boolean purchasable;
    private Boolean outfitEligible;
    private String taxonomyVersion;
    private String categoryCode;
    private String genderCode;
    private String ageGroup;
    private String outfitRole;
    public Boolean getCatalogEligible() { return catalogEligible; }
    public void setCatalogEligible(Boolean value) { this.catalogEligible=value; }
    public Boolean getPublished() { return published; }
    public void setPublished(Boolean value) { this.published=value; }
    public Boolean getPurchasable() { return purchasable; }
    public void setPurchasable(Boolean value) { this.purchasable=value; }
    public Boolean getOutfitEligible() { return outfitEligible; }
    public void setOutfitEligible(Boolean value) { this.outfitEligible=value; }
    public String getTaxonomyVersion() {return taxonomyVersion;}
    public void setTaxonomyVersion(String v) {this.taxonomyVersion=v;}
    public String getCategoryCode() {return categoryCode;}
    public void setCategoryCode(String v) {this.categoryCode=v;}
    public String getGenderCode() {return genderCode;}
    public void setGenderCode(String v) {this.genderCode=v;}
    public String getAgeGroup() {return ageGroup;}
    public void setAgeGroup(String v) {this.ageGroup=v;}
    public String getOutfitRole() {return outfitRole;}
    public void setOutfitRole(String v) {this.outfitRole=v;}

    private String id;
    private Long productRevision;
    public Long getProductRevision() { return productRevision; }
    public void setProductRevision(Long revision) { productRevision = revision; }
    private String slug;
    private String title;
    private String brand;
    private String gender;
    private String categoryName;
    private String categorySlug;
    private String type;
    private String shortDescription;
    private String description;
    private String canonicalUrl;
    private BigDecimal price;
    private String coverImage;
    @JsonAlias("images")
    private List<String> generalImages;
    private List<ProductColorVariant> colors;
    private int soldCount;
    private String url;

    public Product() {}

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }

    public String getSlug() { return slug; }
    public void setSlug(String slug) { this.slug = slug; }

    public String getTitle() {
        if (title != null && title.toLowerCase().contains("fashion")) {
            return title.replaceAll("(?i)Fashion", "").trim();
        }
        return title;
    }
    public void setTitle(String title) { this.title = title; }

    public String getBrand() { return brand; }
    public void setBrand(String brand) { this.brand = brand; }

    public String getGender() { return gender; }
    public void setGender(String gender) { this.gender = gender; }

    public String getCategoryName() { return categoryName; }
    public void setCategoryName(String categoryName) { this.categoryName = categoryName; }

    public String getCategorySlug() { return categorySlug; }
    public void setCategorySlug(String categorySlug) { this.categorySlug = categorySlug; }
    public String getType() { return type; }
    public void setType(String type) { this.type = type; }

    public String getShortDescription() { return shortDescription; }
    public void setShortDescription(String shortDescription) { this.shortDescription = shortDescription; }

    public String getDescription() {
        if (description != null) {
            String result = description.replace("Fashion", "Man");  
            result = result.replace("5S Man", "").trim();
            // Thêm xuống dòng sau mỗi dấu chấm
            result = result.replaceAll("\\.\\s*", ".\n");
            return result.trim();
        }
        return description;
    }
    public void setDescription(String description) { this.description = description; }

    public String getCanonicalUrl() { return canonicalUrl; }
    public void setCanonicalUrl(String canonicalUrl) { this.canonicalUrl = canonicalUrl; }

    public BigDecimal getPrice() { return price; }
    public void setPrice(BigDecimal price) { this.price = price; }


    public String getCoverImage() { return coverImage; }
    public void setCoverImage(String coverImage) { this.coverImage = coverImage; }

    public List<String> getGeneralImages() { return generalImages; }
    public void setGeneralImages(List<String> generalImages) { this.generalImages = generalImages; }

    public List<ProductColorVariant> getColors() { return colors; }
    public void setColors(List<ProductColorVariant> colors) { this.colors = colors; }

    public int getSoldCount() { return soldCount; }
    public void setSoldCount(int soldCount) { this.soldCount = soldCount; }

    public String getUrl() { return url; }
    public void setUrl(String url) { this.url = url; }
}
