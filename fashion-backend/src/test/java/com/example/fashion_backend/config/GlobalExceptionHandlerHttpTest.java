package com.example.fashion_backend.config;

import com.example.fashion_backend.service.AddressException;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class GlobalExceptionHandlerHttpTest {
    @RestController static class Failures {
        @GetMapping("/invalid-page") void invalidPage() {throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Invalid page/size");}
        @GetMapping("/stale-stock") void staleStock() {throw new ResponseStatusException(HttpStatus.CONFLICT,"Inventory changed; reload product");}
        @GetMapping("/address-limited") void addressLimited() {throw new AddressException(429,"ADDRESS_RATE_LIMITED","Try later",60);}
        @GetMapping("/internal") void internal() {throw new IllegalStateException("private implementation details");}
        @GetMapping("/payment-conflict") void paymentConflict() {throw new com.example.fashion_backend.service.PaymentException(409,"PAYMENT_FINAL","Payment already final");}
        @GetMapping("/review-access-denied") void reviewAccessDenied() { throw new AccessDeniedException("Access denied"); }
        @GetMapping("/review-upload-limit") void reviewUploadLimit() { throw new MaxUploadSizeExceededException(5 * 1024 * 1024L); }
    }
    @Test void intendedStatusesAndRetryAfterSurviveTheGenericAdvice() throws Exception {
        var http=MockMvcBuilders.standaloneSetup(new Failures()).setControllerAdvice(new GlobalExceptionHandler()).build();
        http.perform(get("/invalid-page")).andExpect(status().isBadRequest());
        http.perform(get("/stale-stock")).andExpect(status().isConflict());
        http.perform(get("/address-limited")).andExpect(status().isTooManyRequests()).andExpect(header().string("Retry-After","60"));
        http.perform(get("/payment-conflict")).andExpect(status().isConflict());
        http.perform(get("/internal")).andExpect(status().isInternalServerError()).andExpect(content().json("{\"message\":\"Internal server error\"}"));
    }

    @Test void deniedActionsAndOversizedUploadsKeepTheirClientErrorStatuses() throws Exception {
        var http = MockMvcBuilders.standaloneSetup(new Failures()).setControllerAdvice(new GlobalExceptionHandler()).build();
        http.perform(get("/review-access-denied")).andExpect(status().isForbidden());
        http.perform(get("/review-upload-limit")).andExpect(status().is(413));
    }
}
