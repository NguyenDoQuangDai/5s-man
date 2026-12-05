package com.example.fashion_backend.controller.admin;

import com.example.fashion_backend.dto.admin.UpdateUserStatusRequest;
import com.example.fashion_backend.dto.admin.UserAdminDetailResponse;
import com.example.fashion_backend.dto.admin.UserAdminResponse;
import com.example.fashion_backend.service.AdminUserService;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/users")
@PreAuthorize("hasRole('ADMIN')")
public class AdminUserController {
    private final AdminUserService adminUserService;

    public AdminUserController(AdminUserService adminUserService) {
        this.adminUserService = adminUserService;
    }

    @GetMapping
    public ResponseEntity<List<UserAdminResponse>> list() {
        return ResponseEntity.ok(adminUserService.listUsers());
    }

    @GetMapping("/{id}")
    public ResponseEntity<UserAdminDetailResponse> detail(@PathVariable String id) {
        return ResponseEntity.ok(adminUserService.getUser(UUID.fromString(id)));
    }

    @PutMapping("/{id}/roles")
    public ResponseEntity<Void> retiredRoleUpdate() {
        return ResponseEntity.status(HttpStatus.GONE).build();
    }

    @PutMapping("/{id}/status")
    public ResponseEntity<UserAdminResponse> updateStatus(
            @PathVariable String id,
            @Valid @RequestBody UpdateUserStatusRequest request) {
        return ResponseEntity.ok(adminUserService.updateStatus(UUID.fromString(id), request));
    }
}
