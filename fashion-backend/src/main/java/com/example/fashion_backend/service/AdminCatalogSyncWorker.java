package com.example.fashion_backend.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import java.io.BufferedReader;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

@Service
@EnableScheduling
public class AdminCatalogSyncWorker {
    private static final long LOCK = 732649201L;
    private static final String QUEUED = "select count(*) from product_ai_sync where state in ('PENDING','RUNNING')";
    private static final org.slf4j.Logger log = LoggerFactory.getLogger(AdminCatalogSyncWorker.class);
    private final JdbcTemplate jdbc;
    private final DataSource source;
    private final ProductDetailRecommendations recommendations;
    private final ObjectMapper json;
    private final AiCatalogTraffic traffic;
    private final Path root;
    private final Path pointer;
    private final String catalogUrl, modaUrl, cirUrl, device;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    @Value("${app.admin-sync.prebuilt-release-id:}")
    private String prebuiltReleaseId = "";

    private static class StaleCatalog extends IOException {
        StaleCatalog() { super("Catalog changed during publication"); }
    }

    public AdminCatalogSyncWorker(JdbcTemplate jdbc, DataSource source, ProductDetailRecommendations recommendations,
            ObjectMapper json, AiCatalogTraffic traffic, @Value("${app.admin-sync.root:../fashion-ai}") String root,
            @Value("${app.admin-sync.catalog-url:http://127.0.0.1:${server.port:8080}/api/products/ai-catalog}") String catalogUrl,
            @Value("${app.image-search.ai-url:http://127.0.0.1:8092}") String modaUrl,
            @Value("${app.image-search.cir-url:http://127.0.0.1:8093}") String cirUrl,
            @Value("${app.admin-sync.device:cpu}") String device) {
        this.jdbc = jdbc;
        this.source = source;
        this.recommendations = recommendations;
        this.json = json;
        this.traffic = traffic;
        this.root = Path.of(root).toAbsolutePath().normalize();
        this.pointer = this.root.resolve("configs/admin-serving.json");
        this.catalogUrl = catalogUrl;
        this.modaUrl = modaUrl.replaceAll("/+$", "");
        this.cirUrl = cirUrl.replaceAll("/+$", "");
        this.device = device;
    }

    @PostConstruct
    void restoreLocalBundle() {
        if (!Files.isRegularFile(pointer)) return;
        try {
            var active = json.readTree(pointer.toFile());
            if (active.hasNonNull("releaseId")) {
                recommendations.activateAdminBundle(prepareLocal(active));
            } else {
                var index = artifact(active.path("indexDirectory").asText());
                recommendations.activateAdminBundle(recommendations.prepareAdminBundle(
                        root.resolve("artifacts/recommendations").resolve(index.getFileName()),
                        index.resolve("outfit"), active.path("indexVersion").asText()));
            }
        } catch (Exception error) {
            log.error("Cannot restore selected AI release", error);
            throw new IllegalStateException("Cannot restore selected AI release", error);
        }
    }

    public Map<String, String> inspect(String id) {
        var indexes = new LinkedHashMap<>(recommendations.inspectProductIndexes(id));
        String query = "/health/ready?productId=" + URLEncoder.encode(id, StandardCharsets.UTF_8);
        addCoverage(indexes, "Tìm kiếm ảnh", modaUrl + query, "productImages", " ảnh trong chỉ mục đang phục vụ");
        addCoverage(indexes, "Tìm đồ phối bằng ảnh", cirUrl + query, "productVariants", " biến thể trong chỉ mục đang phục vụ");
        return indexes;
    }

    private void addCoverage(Map<String, String> indexes, String label, String url, String field, String description) {
        try {
            var health = call(url, false, Duration.ofSeconds(10));
            indexes.put(label, health.has(field) ? health.path(field).asInt() + description : "Chưa xác nhận độ phủ");
        } catch (Exception error) {
            if (error instanceof InterruptedException) Thread.currentThread().interrupt();
            indexes.put(label, "Chưa liên lạc được với dịch vụ");
        }
    }

    @Scheduled(fixedDelayString = "${app.admin-sync.poll-ms:15000}")
    public void poll() throws Exception {
        if (jdbc.queryForObject(QUEUED, Long.class) == 0) return;
        try (var connection = source.getConnection(); var statement = connection.createStatement()) {
            try (var result = statement.executeQuery("select pg_try_advisory_lock(" + LOCK + ")")) {
                result.next();
                if (!result.getBoolean(1)) return;
            }
            try {
                var batch = jdbc.queryForList("""
                        update product_ai_sync set state='RUNNING',detail='Đang chuẩn bị',updated_at=now()
                        where state in ('PENDING','RUNNING') returning product_id,generation
                        """);
                if (!batch.isEmpty()) run(batch);
            } finally {
                statement.execute("select pg_advisory_unlock(" + LOCK + ")");
            }
        }
    }

    private void mark(List<Map<String, Object>> batch, String state, String detail) {
        jdbc.batchUpdate("update product_ai_sync set state=?,detail=?,updated_at=now() where product_id=? and generation=?",
                batch.stream().map(row -> new Object[]{state, detail, row.get("product_id"), row.get("generation")}).toList());
    }

    private void run(List<Map<String, Object>> batch) {
        String stage = "Khởi động tiến trình";
        String matched = null;
        boolean stale = false;
        String imageError = null;
        Process process = null;
        Path changedProducts = null;
        try {
            String selected = Files.isRegularFile(pointer) ? json.readTree(pointer.toFile()).path("releaseId").asText() : "";
            boolean usePrebuilt = !prebuiltReleaseId.isBlank() && !prebuiltReleaseId.equals(selected);
            String release = usePrebuilt ? prebuiltReleaseId : "admin-" + UUID.randomUUID();
            Path python = root.resolve(System.getProperty("os.name").startsWith("Windows")
                    ? ".venv/Scripts/python.exe" : ".venv/bin/python");
            changedProducts = Files.createTempFile("admin-catalog-", ".json");
            json.writeValue(changedProducts.toFile(), batch.stream().map(row -> row.get("product_id")).toList());
            var builder = new ProcessBuilder(python.toString(), "-u", "-B", "tools/build_admin_catalog.py",
                    release, catalogUrl, device, changedProducts.toString()).directory(root.toFile()).redirectErrorStream(true);
            if (usePrebuilt) builder.command().add("--reuse-existing");
            builder.environment().put("PYTHONIOENCODING", "utf-8");
            process = builder.start();
            try (BufferedReader output = process.inputReader(StandardCharsets.UTF_8)) {
                String line;
                while ((line = output.readLine()) != null) {
                    if (line.startsWith("MATCH ")) matched = line.substring(6).trim();
                    if (line.equals("STALE")) stale = true;
                    if (line.startsWith("RuntimeError: HTTP ")) imageError = line.substring(14);
                    if (line.startsWith("STAGE ")) {
                        stage = switch (line) {
                            case "STAGE IMAGE" -> "Tìm kiếm ảnh";
                            case "STAGE SIMILAR" -> "Sản phẩm tương tự và cá nhân hóa";
                            case "STAGE OUTFIT" -> "Smart Outfit";
                            case "STAGE CIR" -> "Tìm đồ phối bằng ảnh";
                            default -> "Kiểm tra chỉ mục";
                        };
                        mark(batch, "RUNNING", stage);
                    }
                    log.info("Catalog sync {}: {}", release, line);
                }
            }
            if (process.waitFor() != 0) {
                throw new IllegalStateException(imageError != null ? imageError : "Dựng chỉ mục thất bại");
            }
            if (stale) {
                mark(batch, "PENDING", null);
                return;
            }
            stage = "Nạp chỉ mục vào dịch vụ";
            mark(batch, "RUNNING", stage);
            if (matched != null) {
                var current = json.readTree(pointer.toFile());
                if (!matched.equals(current.path("releaseId").asText())) throw new IllegalStateException("Phiên bản đã thay đổi");
                requireCurrentSnapshot(current);
                confirm(current);
                mark(batch, "READY", matched);
            } else {
                var candidate = json.readTree(root.resolve("artifacts/releases").resolve(release).resolve("manifest.json").toFile());
                if (!release.equals(candidate.path("releaseId").asText())) throw new IllegalStateException("Sai phiên bản ứng viên");
                var bundle = prepareLocal(candidate);
                prepareRemote(release, candidate);
                if (jdbc.queryForObject("select count(*) from product_ai_sync where state='PENDING'", Long.class) > 0) {
                    mark(batch, "PENDING", null);
                    return;
                }
                publish(candidate, bundle);
                mark(batch, "READY", release);
            }
            // The catalog advisory lock still excludes all other Admin builds.
            try {
                var collector = new ProcessBuilder(python.toString(), "-B", "tools/prune_admin_releases.py")
                        .directory(root.toFile()).redirectErrorStream(true).start();
                String result = new String(collector.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
                if (collector.waitFor() != 0) log.warn("AI release cleanup deferred: {}", result);
            } catch (IOException failure) {
                log.warn("Could not start AI release cleanup", failure);
            }
        } catch (StaleCatalog staleCatalog) {
            if (staleCatalog.getSuppressed().length == 0) mark(batch, "PENDING", null);
            else {
                log.error("Catalog changed and release rollback did not complete", staleCatalog);
                mark(batch, "FAILED", "Release rollback failed");
            }
        } catch (Exception failure) {
            if (process != null && process.isAlive()) process.destroyForcibly();
            log.warn("Admin catalog sync failed at {}", stage, failure);
            mark(batch, "FAILED", stage + " — " + failure.getMessage());
            if (failure instanceof InterruptedException) Thread.currentThread().interrupt();
        } finally {
            if (changedProducts != null) try {
                Files.deleteIfExists(changedProducts);
            } catch (IOException failure) {
                log.warn("Could not remove temporary catalog selection", failure);
            }
        }
    }

    ProductDetailRecommendations.AiBundle prepareLocal(JsonNode manifest) throws Exception {
        checkedBundle(manifest, "index");
        checkedBundle(manifest, "cir");
        Path matrix = checkedBundle(manifest, "similarity");
        Path outfit = checkedBundle(manifest, "cp");
        var cpManifest = json.readTree(outfit.resolve("manifest.json").toFile());
        var files = cpManifest.path("files");
        if (files.isObject()) {
            var entries = files.fields();
            while (entries.hasNext()) {
                var entry = entries.next();
                var file = outfit.resolve(entry.getKey()).normalize();
                if (!outfit.equals(file.getParent()) || !entry.getValue().asText().equals(sha256(file))) {
                    throw new IOException("Sai checksum tệp CP");
                }
            }
        }
        if (!manifest.path("catalogSnapshotSha256").asText().equals(
                sha256(artifact(manifest.path("catalogFile").asText())))) {
            throw new IOException("Sai checksum catalog");
        }
        return recommendations.prepareAdminBundle(matrix, outfit, manifest.path("indexVersion").asText());
    }

    private Path artifact(String relative) throws IOException {
        var path = root.resolve(relative).toRealPath();
        if (!path.startsWith(root.resolve("artifacts").toRealPath())) throw new IOException("Đường dẫn chỉ mục không hợp lệ");
        return path;
    }

    private Path checkedBundle(JsonNode manifest, String name) throws Exception {
        var directory = artifact(manifest.path(name + "Directory").asText());
        if (!manifest.path(name + "Version").asText().equals(sha256(directory.resolve("manifest.json")))) {
            throw new IOException("Sai checksum manifest " + name);
        }
        return directory;
    }

    private static String sha256(Path path) throws Exception {
        var hash = MessageDigest.getInstance("SHA-256");
        try (var input = new java.security.DigestInputStream(Files.newInputStream(path), hash)) {
            input.transferTo(java.io.OutputStream.nullOutputStream());
        }
        return HexFormat.of().formatHex(hash.digest());
    }

    private void requireCurrentSnapshot(JsonNode manifest) throws Exception {
        JsonNode fields = manifest.path("snapshotFields");
        JsonNode colorFields = manifest.path("snapshotColorFields");
        // Releases created before snapshot projection was introduced remain readable.
        if (fields.isMissingNode() && colorFields.isMissingNode()) return;
        if (!fields.isArray() || fields.isEmpty() || !colorFields.isArray() || colorFields.isEmpty())
            throw new IOException("Invalid catalog snapshot projection");
        var activeFields = json.createArrayNode();
        for (JsonNode field : fields) {
            // Legacy catalog snapshots include tags; the live catalog no longer exposes them.
            if (!"tags".equals(field.asText())) activeFields.add(field);
        }
        if (activeFields.isEmpty()) throw new IOException("Invalid catalog snapshot projection");
        var request = HttpRequest.newBuilder(URI.create(catalogUrl)).timeout(Duration.ofSeconds(30)).build();
        var response = http.send(request, HttpResponse.BodyHandlers.ofByteArray());
        if (response.statusCode() != 200) throw new IOException("Cannot read current catalog");
        var snapshot = json.readTree(artifact(manifest.path("catalogFile").asText()).toFile());
        if (!project(snapshot, activeFields, colorFields).equals(project(json.readTree(response.body()), activeFields, colorFields)))
            throw new StaleCatalog();
    }

    private JsonNode project(JsonNode products, JsonNode fields, JsonNode colorFields) throws IOException {
        if (!products.isArray()) throw new IOException("Catalog snapshot must be an array");
        var indexed = json.createObjectNode();
        for (JsonNode product : products) {
            var entry = selectFields(product, fields);
            var colors = json.createObjectNode();
            for (JsonNode color : product.path("colors")) {
                var id = color.path("colorId").asText();
                if (colors.has(id)) throw new IOException("Duplicate color ID in catalog");
                colors.set(id, selectFields(color, colorFields));
            }
            entry.set("colors", colors);
            var id = product.path("id").asText();
            if (id.isBlank() || indexed.has(id)) throw new IOException("Invalid product ID in catalog");
            indexed.set(id, entry);
        }
        return indexed;
    }

    private com.fasterxml.jackson.databind.node.ObjectNode selectFields(JsonNode source, JsonNode fields) {
        var projected = json.createObjectNode();
        for (JsonNode field : fields) projected.set(field.asText(), source.get(field.asText()));
        return projected;
    }

    void prepareRemote(String release, JsonNode manifest) throws Exception {
        String path = "/internal/releases/" + release;
        requireVersion(modaUrl + path, true, manifest.path("indexVersion").asText());
        requireVersion(cirUrl + path, true, manifest.path("cirVersion").asText());
    }

    private void confirm(JsonNode manifest) throws Exception {
        requireVersion(modaUrl + "/health/ready", false, manifest.path("indexVersion").asText());
        requireVersion(cirUrl + "/health/ready", false, manifest.path("cirVersion").asText());
    }

    private void requireVersion(String url, boolean prepare, String expected) throws Exception {
        var response = call(url, prepare, Duration.ofMinutes(2));
        if (expected.isBlank() || !expected.equals(response.path("indexVersion").asText())) {
            throw new IOException("Dịch vụ báo phiên bản chỉ mục khác");
        }
    }

    private JsonNode call(String url, boolean prepare, Duration timeout) throws Exception {
        var request = HttpRequest.newBuilder(URI.create(url)).timeout(timeout);
        if (prepare) request.POST(HttpRequest.BodyPublishers.noBody());
        var response = http.send(request.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (response.statusCode() != 200) throw new IOException("Dịch vụ AI trả HTTP " + response.statusCode());
        var body = json.readTree(response.body());
        if (!body.path("ready").asBoolean()) throw new IOException("Dịch vụ AI chưa sẵn sàng");
        return body;
    }

    void publish(JsonNode candidate, ProductDetailRecommendations.AiBundle bundle) throws Exception {
        var lock = traffic.publicationLock();
        lock.lock();
        try {
            requireCurrentSnapshot(candidate);
            var previousBundle = recommendations.activeBundle();
            byte[] previous = Files.exists(pointer) ? Files.readAllBytes(pointer) : null;
            String previousModa = call(modaUrl + "/health/ready", false, Duration.ofSeconds(10)).path("indexVersion").asText();
            String previousCir = call(cirUrl + "/health/ready", false, Duration.ofSeconds(10)).path("indexVersion").asText();
            var committed = (com.fasterxml.jackson.databind.node.ObjectNode) candidate.deepCopy();
            var rollback = (com.fasterxml.jackson.databind.node.ObjectNode) (previous == null
                    ? json.readTree(root.resolve("configs/serving.json").toFile()) : json.readTree(previous));
            rollback.remove("previousSelection");
            committed.set("previousSelection", rollback);
            writeSelection(json.writeValueAsBytes(committed));
            try {
                confirm(candidate);
                requireCurrentSnapshot(candidate);
                recommendations.activateAdminBundle(bundle);
            } catch (Exception failure) {
                try {
                    writeSelection(previous);
                    recommendations.activateAdminBundle(previousBundle);
                    requireVersion(modaUrl + "/health/ready", false, previousModa);
                    requireVersion(cirUrl + "/health/ready", false, previousCir);
                } catch (Exception rollbackFailure) {
                    failure.addSuppressed(rollbackFailure);
                }
                throw failure;
            }
        } finally {
            lock.unlock();
        }
    }

    private void writeSelection(byte[] content) throws IOException {
        if (content == null) {
            Files.deleteIfExists(pointer);
            return;
        }
        Path temporary = Files.createTempFile(pointer.getParent(), "admin-serving-", ".tmp");
        try {
            Files.write(temporary, content);
            Files.move(temporary, pointer, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(temporary);
        }
    }
}
