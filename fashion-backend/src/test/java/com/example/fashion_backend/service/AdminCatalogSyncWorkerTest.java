package com.example.fashion_backend.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.core.JdbcTemplate;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AdminCatalogSyncWorkerTest {
    @TempDir Path root;
    private final ObjectMapper json = new ObjectMapper();
    private final ProductDetailRecommendations details = mock(ProductDetailRecommendations.class);
    private final AtomicBoolean rejectPreparation = new AtomicBoolean();
    private final AtomicBoolean rejectCommit = new AtomicBoolean();

    private HttpServer service(String component, Path selection) throws IOException {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            try (exchange) {
                boolean prepare = exchange.getRequestMethod().equals("POST");
                boolean next = Files.exists(selection) && json.readTree(selection.toFile()).path("releaseId").asText().equals("next");
                if (component.equals("cir") && (prepare && rejectPreparation.get() || !prepare && next && rejectCommit.get())) {
                    exchange.sendResponseHeaders(503, -1);
                    return;
                }
                var response = json.createObjectNode().put("ready", true)
                        .put("indexVersion", component + (prepare || next ? "-new" : "-old"));
                byte[] data = json.writeValueAsBytes(response);
                exchange.sendResponseHeaders(200, data.length);
                exchange.getResponseBody().write(data);
            }
        });
        server.start();
        return server;
    }

    @Test void failedPreparationAndConfirmationKeepPreviousBundleAndSuccessfulSelectionSurvivesRestart() throws Exception {
        var selection = Files.createDirectories(root.resolve("configs")).resolve("admin-serving.json");
        var original = json.createObjectNode().put("releaseId", "previous");
        json.writeValue(selection.toFile(), original);
        var moda = service("moda", selection);
        var cir = service("cir", selection);
        try {
            var worker = spy(new AdminCatalogSyncWorker(mock(JdbcTemplate.class), mock(DataSource.class), details, json,
                    new AiCatalogTraffic(), root.toString(), "",
                    "http://127.0.0.1:" + moda.getAddress().getPort(),
                    "http://127.0.0.1:" + cir.getAddress().getPort(), "cpu"));
            var previous = mock(ProductDetailRecommendations.AiBundle.class);
            var next = mock(ProductDetailRecommendations.AiBundle.class);
            when(details.activeBundle()).thenReturn(previous);
            var candidate = json.createObjectNode().put("releaseId", "next").put("indexVersion", "moda-new").put("cirVersion", "cir-new");

            rejectPreparation.set(true);
            assertThrows(IOException.class, () -> worker.prepareRemote("next", candidate));
            assertEquals(original, json.readTree(selection.toFile()));
            verify(details, never()).activateAdminBundle(any());

            rejectPreparation.set(false);
            worker.prepareRemote("next", candidate);
            rejectCommit.set(true);
            var failure = assertThrows(IOException.class, () -> worker.publish(candidate, next));
            assertEquals(0, failure.getSuppressed().length);
            assertEquals(original, json.readTree(selection.toFile()));
            verify(details).activateAdminBundle(previous);
            verify(details, never()).activateAdminBundle(next);

            rejectCommit.set(false);
            worker.publish(candidate, next);
            var committed = (com.fasterxml.jackson.databind.node.ObjectNode) json.readTree(selection.toFile());
            assertEquals(original, committed.remove("previousSelection"));
            assertEquals(candidate, committed);
            verify(details).activateAdminBundle(next);

            doReturn(next).when(worker).prepareLocal(json.readTree(selection.toFile()));
            worker.restoreLocalBundle();
            verify(details, times(2)).activateAdminBundle(next);
        } finally {
            moda.stop(0);
            cir.stop(0);
        }
    }

    @Test void catalogChangingDuringConfirmationRestoresThePreviousSelection() throws Exception {
        var selection = Files.createDirectories(root.resolve("configs")).resolve("admin-serving.json");
        var original = json.createObjectNode().put("releaseId", "previous");
        json.writeValue(selection.toFile(), original);
        var snapshot = Files.createDirectories(root.resolve("artifacts")).resolve("catalog.json");
        Files.writeString(snapshot, "[{\"id\":\"coat\",\"title\":\"Before\",\"tags\":[\"before\"]}]");
        var moda = service("moda", selection);
        var cir = service("cir", selection);
        var catalog = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        catalog.createContext("/catalog", exchange -> {
            try (exchange) {
                boolean selected = json.readTree(selection.toFile()).path("releaseId").asText().equals("next");
                var payload = selected ? "[{\"id\":\"coat\",\"title\":\"After\"}]" : "[{\"id\":\"coat\",\"title\":\"Before\"}]";
                var bytes = payload.getBytes(java.nio.charset.StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(200, bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        catalog.start();
        try {
            var worker = new AdminCatalogSyncWorker(mock(JdbcTemplate.class), mock(DataSource.class), details, json,
                    new AiCatalogTraffic(), root.toString(), "http://127.0.0.1:" + catalog.getAddress().getPort() + "/catalog",
                    "http://127.0.0.1:" + moda.getAddress().getPort(),
                    "http://127.0.0.1:" + cir.getAddress().getPort(), "cpu");
            var previous = mock(ProductDetailRecommendations.AiBundle.class);
            var next = mock(ProductDetailRecommendations.AiBundle.class);
            when(details.activeBundle()).thenReturn(previous);
            var candidate = json.createObjectNode().put("releaseId", "next").put("indexVersion", "moda-new")
                    .put("cirVersion", "cir-new").put("catalogFile", "artifacts/catalog.json");
            candidate.putArray("snapshotFields").add("title").add("tags");
            candidate.putArray("snapshotColorFields").add("images");
            var stale = assertThrows(IOException.class, () -> worker.publish(candidate, next));
            assertEquals("Catalog changed during publication", stale.getMessage());
            assertEquals(original, json.readTree(selection.toFile()));
            verify(details).activateAdminBundle(previous);
            verify(details, never()).activateAdminBundle(next);
        } finally {
            catalog.stop(0);
            moda.stop(0);
            cir.stop(0);
        }
    }
}
