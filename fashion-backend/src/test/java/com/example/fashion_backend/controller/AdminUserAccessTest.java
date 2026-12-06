package com.example.fashion_backend.controller;

import com.example.fashion_backend.config.GlobalExceptionHandler;
import com.example.fashion_backend.controller.admin.AdminUserController;
import com.example.fashion_backend.entity.RoleEntity;
import com.example.fashion_backend.entity.UserEntity;
import com.example.fashion_backend.repository.UserRepository;
import com.example.fashion_backend.security.JwtAuthenticationFilter;
import com.example.fashion_backend.security.JwtService;
import com.example.fashion_backend.security.SecurityConfig;
import com.example.fashion_backend.security.UserDetailsServiceImpl;
import com.example.fashion_backend.security.UserPrincipal;
import com.example.fashion_backend.service.AdminUserService;
import io.jsonwebtoken.Claims;
import jakarta.servlet.Filter;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockServletContext;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class AdminUserAccessTest {
    @Configuration
    @EnableWebMvc
    @EnableWebSecurity
    @Import({SecurityConfig.class, GlobalExceptionHandler.class})
    static class Fixture {
        @Bean JwtService jwtService() { return mock(JwtService.class); }
        @Bean UserDetailsServiceImpl userDetails() { return mock(UserDetailsServiceImpl.class); }
        @Bean JwtAuthenticationFilter jwtFilter(JwtService jwt, UserDetailsServiceImpl details) {
            return new JwtAuthenticationFilter(jwt, details);
        }
        @Bean UserRepository userRepository() { return mock(UserRepository.class); }
        @Bean AdminUserController adminUserController(UserRepository users) {
            return new AdminUserController(new AdminUserService(users));
        }
    }

    private AnnotationConfigWebApplicationContext context;
    private MockMvc mvc;
    private UserRepository users;
    private UserEntity target;
    private String path;

    @BeforeEach
    void setUp() {
        context = new AnnotationConfigWebApplicationContext();
        context.setServletContext(new MockServletContext());
        context.register(Fixture.class);
        context.refresh();
        mvc = MockMvcBuilders.webAppContextSetup(context)
                .addFilters(context.getBean("springSecurityFilterChain", Filter.class)).build();
        users = context.getBean(UserRepository.class);
        target = user("USER");
        target.setEmail("target@example.test");
        path = "/api/admin/users/" + target.getId();
        when(users.findById(target.getId())).thenReturn(Optional.of(target));
        grantTestToken("ADMIN");
        grantTestToken("USER");
    }

    @AfterEach
    void close() {
        context.close();
    }

    @Test
    void adminReadsTargetPreferencesWithoutAddingThemToTheListResponse() throws Exception {
        target.setPreferredProductTypes(List.of("POLO", "TSHIRT", "POLO", "UNKNOWN"));
        target.setPriceMin(BigDecimal.ZERO);
        target.setPriceMax(new BigDecimal("450000"));
        when(users.findAll()).thenReturn(List.of(target));

        mvc.perform(get(path).header("Authorization", "Bearer ADMIN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(target.getId().toString()))
                .andExpect(jsonPath("$.roles[0]").value("USER"))
                .andExpect(jsonPath("$.preferredProductTypes[0]").value("POLO"))
                .andExpect(jsonPath("$.preferredProductTypes[1]").value("TSHIRT"))
                .andExpect(jsonPath("$.preferredProductTypes.length()").value(2))
                .andExpect(jsonPath("$.priceMin").value(0))
                .andExpect(jsonPath("$.priceMax").value(450000));
        mvc.perform(get("/api/admin/users").header("Authorization", "Bearer ADMIN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].preferredProductTypes").doesNotExist())
                .andExpect(jsonPath("$[0].priceMin").doesNotExist())
                .andExpect(jsonPath("$[0].priceMax").doesNotExist());
        verify(users, never()).save(any());
    }

    @Test
    void detailRejectsNonAdminAndReturnsNotFoundForUnknownAccount() throws Exception {
        mvc.perform(get(path).header("Authorization", "Bearer USER"))
                .andExpect(status().isForbidden());
        verifyNoInteractions(users);
        mvc.perform(get("/api/admin/users/" + UUID.randomUUID()).header("Authorization", "Bearer ADMIN"))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/admin/users/not-a-uuid").header("Authorization", "Bearer ADMIN"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void obsoleteRoleUpdateCannotWriteEvenAsAdmin() throws Exception {
        mvc.perform(put(path + "/roles").header("Authorization", "Bearer ADMIN")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"roles\":[\"ADMIN\"]}"))
                .andExpect(status().isGone());
        verifyNoInteractions(users);
    }

    @Test
    void adminCanStillLockAndUnlockTheAccount() throws Exception {
        for (boolean enabled : List.of(false, true)) {
            mvc.perform(put(path + "/status").header("Authorization", "Bearer ADMIN")
                            .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":" + enabled + "}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.enabled").value(enabled))
                    .andExpect(jsonPath("$.roles[0]").value("USER"));
        }
        verify(users, times(2)).save(target);
    }

    @Test
    void adminCannotLockAnAdminButCanUnlockOne() throws Exception {
        var adminRole = new RoleEntity();
        adminRole.setName("ADMIN");
        target.setRoles(List.of(target.getRoles().get(0), adminRole));

        mvc.perform(put(path + "/status").header("Authorization", "Bearer ADMIN")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":false}"))
                .andExpect(status().isConflict());
        verify(users, never()).save(any());
        mvc.perform(get(path).header("Authorization", "Bearer ADMIN"))
                .andExpect(jsonPath("$.enabled").value(true));

        target.setEnabled(false);
        mvc.perform(put(path + "/status").header("Authorization", "Bearer ADMIN")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.enabled").value(true));
        verify(users).save(target);
    }

    private void grantTestToken(String role) {
        UserEntity account = user(role);
        Claims claims = mock(Claims.class);
        when(claims.getSubject()).thenReturn(account.getId().toString());
        when(context.getBean(JwtService.class).parseClaims(role)).thenReturn(claims);
        when(context.getBean(UserDetailsServiceImpl.class).loadUserById(account.getId()))
                .thenReturn(new UserPrincipal(account));
    }

    private static UserEntity user(String roleName) {
        var role = new RoleEntity();
        role.setName(roleName);
        var user = new UserEntity();
        user.setId(UUID.randomUUID());
        user.setEnabled(true);
        user.setRoles(List.of(role));
        return user;
    }
}
