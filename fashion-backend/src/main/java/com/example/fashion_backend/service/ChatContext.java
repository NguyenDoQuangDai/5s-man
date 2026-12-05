package com.example.fashion_backend.service;

import com.example.fashion_backend.dto.chat.ChatCriteria;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.util.Date;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Short-lived signed catalog criteria, with a key separate from access tokens. */
@Component
public class ChatContext {
    private static final String AUDIENCE = "fashion-chat-context-v1";
    private static final Duration LIFETIME = Duration.ofMinutes(30);
    private final ObjectMapper json = new ObjectMapper();
    private final SecretKey key;
    private final Clock clock;

    @Autowired
    public ChatContext(@Value("${app.jwt.secret}") String secret) {
        this(secret, Clock.systemUTC());
    }

    ChatContext(String secret, Clock clock) {
        this.clock = clock;
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            this.key = Keys.hmacShaKeyFor(mac.doFinal(AUDIENCE.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.GeneralSecurityException ex) {
            throw new IllegalStateException("Cannot initialize chat context", ex);
        }
    }

    String issue(ChatCriteria criteria) {
        try {
            return Jwts.builder().audience().add(AUDIENCE).and()
                    .expiration(Date.from(clock.instant().plus(LIFETIME)))
                    .claim("criteria", json.writeValueAsString(criteria)).signWith(key).compact();
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Cannot encode chat context", ex);
        }
    }

    ChatCriteria read(String token) {
        if (token == null || token.isBlank()) return null;
        try {
            var claims = Jwts.parser().verifyWith(key).requireAudience(AUDIENCE)
                    .clock(() -> Date.from(clock.instant())).build().parseSignedClaims(token).getPayload();
            if (claims.getExpiration() == null) throw new IllegalArgumentException("Missing context expiry");
            return json.readValue(claims.get("criteria", String.class), ChatCriteria.class);
        } catch (io.jsonwebtoken.JwtException | JsonProcessingException | IllegalArgumentException ex) {
            throw new IllegalArgumentException("Invalid chat context");
        }
    }
}
