package com.example.fashion_backend.service;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.concurrent.locks.Lock;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/** Keep each website AI request on one release during catalog publication. */
@Component
public class AiCatalogTraffic extends OncePerRequestFilter {
    private final ReentrantReadWriteLock gate = new ReentrantReadWriteLock(true);

    Lock publicationLock() {
        return gate.writeLock();
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return !path.startsWith("/api/search/image") && !path.equals("/api/recommendations")
                && !path.matches("/api/products/[^/]+/(similar|outfit-suggestions)")
                && !path.matches("/api/admin/products/[^/]+/ai-sync/.*");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain next)
            throws ServletException, IOException {
        var lock = gate.readLock();
        lock.lock();
        try {
            next.doFilter(request, response);
        } finally {
            lock.unlock();
        }
    }
}
