package com.example.fashion_backend.controller;

import com.example.fashion_backend.model.Product;
import com.example.fashion_backend.service.CatalogSearchCriteria;
import com.example.fashion_backend.service.ProductService;
import com.example.fashion_backend.service.ProductDetailRecommendations;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api")
public class ProductController {

    private final ProductService productService;
    private final ProductDetailRecommendations detailRecommendations;

    public ProductController(ProductService productService, ProductDetailRecommendations detailRecommendations) {
        this.productService = productService;
        this.detailRecommendations = detailRecommendations;
    }

    @GetMapping("/products")
    public List<Product> list(@RequestParam(value = "page", required = false) Integer page,
                              @RequestParam(value = "size", required = false) Integer size,
                              @RequestParam(value = "gender", required = false) String gender,
                              @RequestParam(value = "category", required = false) String category,
                              @RequestParam(value = "type", required = false) String type) {
        return productService.list(page, size, gender, category, type);
    }

    @GetMapping("/products/ai-catalog")
    public List<Product> aiCatalog() {
        return productService.getAllProducts().stream()
                .filter(product -> Boolean.TRUE.equals(product.getCatalogEligible())
                        && Boolean.TRUE.equals(product.getPublished())
                        && Boolean.TRUE.equals(product.getPurchasable()))
                .toList();
    }

    @GetMapping("/products/{id}")
    public Product get(@PathVariable String id) {
        return productService.findById(id);
    }

    @GetMapping("/search")
    public ProductService.SearchPage searchPage(@RequestParam(required = false) Integer offset,
                                                @RequestParam(required = false) Integer limit,
                                                @RequestParam(required = false) String q,
                                                @RequestParam(required = false) String price,
                                                @RequestParam(required = false) String gender,
                                                @RequestParam(required = false) String category,
                                                @RequestParam(required = false) List<String> types,
                                                @RequestParam(required = false) String sort) {
        if (offset == null || limit == null) {
            throw new IllegalArgumentException("Cần cung cấp offset và limit.");
        }
        return productService.searchPage(new CatalogSearchCriteria(q, price, gender, category, types, sort),
                offset, limit);
    }

    @GetMapping("/search/options")
    public List<ProductService.SearchTypeOption> searchOptions() {
        return productService.searchTypeOptions();
    }

    public record ImageResultFilter(List<String> ids, CatalogSearchCriteria criteria) {}

    @PostMapping("/search/filter")
    public List<String> filterImageResults(@RequestBody ImageResultFilter filter) {
        return productService.filterImageResults(filter.ids(), filter.criteria());
    }

    @GetMapping("/products/suggested")
    public List<Product> suggested(@RequestParam(value = "size", required = false, defaultValue = "8") Integer size) {
        return productService.suggested(size);
    }

    @GetMapping("/products/{id}/similar")
    public List<Product> similar(@PathVariable String id,
                                 @RequestParam(value = "size", required = false, defaultValue = "6") Integer size) {
        return detailRecommendations.similar(id, size);
    }

    @GetMapping("/products/{id}/outfit-suggestions")
    public List<ProductDetailRecommendations.OutfitSuggestion> outfitSuggestions(
            @PathVariable String id, @RequestParam String colorId) {
        return detailRecommendations.outfit(id, colorId);
    }
}
