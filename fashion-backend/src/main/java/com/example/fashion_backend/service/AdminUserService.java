package com.example.fashion_backend.service;

import com.example.fashion_backend.dto.admin.UpdateUserStatusRequest;
import com.example.fashion_backend.dto.admin.UserAdminDetailResponse;
import com.example.fashion_backend.dto.admin.UserAdminResponse;
import com.example.fashion_backend.entity.RoleEntity;
import com.example.fashion_backend.entity.UserEntity;
import com.example.fashion_backend.repository.UserRepository;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AdminUserService {
    private final UserRepository userRepository;
    public AdminUserService(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    @Transactional(readOnly = true)
    public List<UserAdminResponse> listUsers() {
        return userRepository.findAll().stream()
                .map(user -> mapToResponse(user, new UserAdminResponse()))
                .toList();
    }

    @Transactional(readOnly = true)
    public UserAdminDetailResponse getUser(UUID userId) {
        UserEntity user = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Không tìm thấy tài khoản."));
        var response = mapToResponse(user, new UserAdminDetailResponse());
        var savedTypes = user.getPreferredProductTypes();
        response.setPreferredProductTypes(savedTypes == null ? List.of() : savedTypes.stream()
                .filter(type -> type != null && CatalogProductTypes.VISIBLE_TYPES.contains(type))
                .distinct().toList());
        response.setPriceMin(user.getPriceMin());
        response.setPriceMax(user.getPriceMax());
        return response;
    }

    @Transactional
    public UserAdminResponse updateStatus(UUID userId, UpdateUserStatusRequest request) {
        UserEntity user = userRepository.findById(userId)
                .orElseThrow(() -> new IllegalArgumentException("User not found"));
        if (Boolean.FALSE.equals(request.getEnabled()) && user.getRoles() != null
                && user.getRoles().stream().anyMatch(role -> "ADMIN".equals(role.getName()))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Không thể khóa tài khoản quản trị.");
        }
        user.setEnabled(request.getEnabled());
        userRepository.save(user);
        return mapToResponse(user, new UserAdminResponse());
    }

    private <T extends UserAdminResponse> T mapToResponse(UserEntity user, T response) {
        response.setId(user.getId().toString());
        response.setEmail(user.getEmail());
        response.setFullName(user.getFullName());
        response.setEnabled(user.getEnabled());
        response.setRoles(user.getRoles() == null ? List.of() : user.getRoles().stream()
                .map(RoleEntity::getName)
                .toList());
        response.setPhone(user.getPhone());
        response.setGender(user.getGender());
        response.setCreatedAt(user.getCreatedAt());
        return response;
    }
}
