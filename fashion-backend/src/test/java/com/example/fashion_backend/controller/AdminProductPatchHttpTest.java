package com.example.fashion_backend.controller;

import com.example.fashion_backend.controller.admin.AdminProductController;
import com.example.fashion_backend.model.Product;
import com.example.fashion_backend.service.AdminProductService;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class AdminProductPatchHttpTest {
    @Test
    void acceptsPartialProductUpdateThroughMvc() throws Exception {
        var service = mock(AdminProductService.class);
        var updated = new Product();
        updated.setId("shorts");
        var body = Map.<String, Object>of("productRevision", 3,
                "changes", Map.of("published", false, "purchasable", false));
        when(service.patch("shorts", body)).thenReturn(updated);

        MockMvcBuilders.standaloneSetup(new AdminProductController(service)).build()
                .perform(patch("/api/admin/products/shorts")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"productRevision":3,"changes":{"published":false,"purchasable":false}}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value("shorts"));
        verify(service).patch("shorts", body);
    }
}
