package com.example.fashion_backend.service;

import com.example.fashion_backend.dto.auth.GoogleAuthRequest;
import com.example.fashion_backend.dto.auth.RegisterRequest;
import com.example.fashion_backend.entity.RoleEntity;
import com.example.fashion_backend.entity.UserEntity;
import com.example.fashion_backend.repository.EmailVerificationTokenRepository;
import com.example.fashion_backend.repository.PasswordResetTokenRepository;
import com.example.fashion_backend.repository.RefreshTokenRepository;
import com.example.fashion_backend.repository.RoleRepository;
import com.example.fashion_backend.repository.UserIdentityRepository;
import com.example.fashion_backend.repository.UserRepository;
import com.example.fashion_backend.security.JwtService;
import com.google.api.client.googleapis.auth.oauth2.GoogleIdToken;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.password.PasswordEncoder;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;

class AuthServiceRegistrationTest {
    private final UserRepository users = mock(UserRepository.class);
    private final RoleRepository roles = mock(RoleRepository.class);
    private final GoogleIdTokenService google = mock(GoogleIdTokenService.class);
    private final AuthService auth = new AuthService(users, mock(UserIdentityRepository.class), roles,
            mock(RefreshTokenRepository.class), mock(EmailVerificationTokenRepository.class),
            mock(PasswordResetTokenRepository.class), mock(PasswordEncoder.class), mock(JwtService.class),
            mock(MailService.class), mock(CartService.class), google, 7, "http://localhost:8080", "http://localhost:5173");

    @BeforeEach
    void stubRegistration() {
        var role = new RoleEntity();
        role.setName("USER");
        when(roles.findByName("USER")).thenReturn(Optional.of(role));
        when(users.save(any(UserEntity.class))).thenAnswer(invocation -> {
            UserEntity user = invocation.getArgument(0);
            user.setId(UUID.randomUUID());
            return user;
        });
    }

    @Test
    void emailRegistrationStartsWithOnlyUser() {
        var request = new RegisterRequest();
        request.setEmail("new-user@example.test");
        request.setPassword("fixture-password");
        assertEquals(List.of("USER"), auth.register(request).getUser().getRoles());
    }

    @Test
    void firstGoogleLoginStartsWithOnlyUser() {
        var request = new GoogleAuthRequest();
        request.setCredential("fixture-credential");
        var payload = new GoogleIdToken.Payload();
        payload.setSubject("fixture-subject");
        payload.setEmail("google-user@example.test");
        when(google.verify(request.getCredential())).thenReturn(payload);

        assertEquals(List.of("USER"), auth.googleLogin(request).getUser().getRoles());
    }
}
