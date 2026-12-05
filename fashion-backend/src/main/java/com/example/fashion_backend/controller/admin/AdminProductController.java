package com.example.fashion_backend.controller.admin;

import com.example.fashion_backend.model.Product;
import com.example.fashion_backend.service.AdminProductService;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/products")
@PreAuthorize("hasRole('ADMIN')")
public class AdminProductController {
    private final AdminProductService adminProductService;

    public AdminProductController(AdminProductService adminProductService) {
        this.adminProductService = adminProductService;
    }

    @GetMapping
    public ResponseEntity<List<Product>> list() {
        return ResponseEntity.ok(adminProductService.listProducts());
    }

    @GetMapping("/options/types")
    public java.util.Set<String> productTypes() { return adminProductService.productTypes(); }

    @GetMapping("/{id}")
    public ResponseEntity<Product> get(@PathVariable String id) {
        Product product = adminProductService.getProduct(id);
        if (product == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(product);
    }

    @PostMapping
    public ResponseEntity<Product> create(@RequestBody Map<String, Object> product) {
        return ResponseEntity.status(HttpStatus.CREATED).body(adminProductService.createFromRequest(product));
    }

    @PutMapping("/{id}")
    public ResponseEntity<Product> update(@PathVariable String id, @RequestBody Map<String, Object> product) {
        return ResponseEntity.ok(adminProductService.updateFromRequest(id, product));
    }

    @PatchMapping("/{id}")
    public Product patch(@PathVariable String id, @RequestBody Map<String, Object> changes) {
        return adminProductService.patch(id,changes);
    }

    @org.springframework.beans.factory.annotation.Autowired
    private com.example.fashion_backend.service.AdminCatalogSyncWorker syncWorker;

    @GetMapping("/{id}/ai-sync/check")
    public java.util.Map<String,String> checkIndexes(@PathVariable String id) {
        return syncWorker.inspect(id);
    }

    @GetMapping("/{id}/ai-sync")
    public java.util.Map<String,Object> syncStatus(@PathVariable String id) {
        return adminProductService.syncStatus(id);
    }

    @PostMapping("/{id}/ai-sync")
    public java.util.Map<String,Object> retry(@PathVariable String id) {
        return adminProductService.retrySync(id);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable String id) {
        adminProductService.delete(id);
        return ResponseEntity.noContent().build();
    }
}
