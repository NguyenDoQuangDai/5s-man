package com.example.fashion_backend.service;

import com.example.fashion_backend.dto.search.ImageSearchDtos.AiResponse;
import com.example.fashion_backend.dto.search.ImageSearchDtos.CirRanking;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class ModaClient {
    private final URI endpoint;
    private final URI outfitEndpoint;
    private final Duration timeout;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    private final ObjectMapper json = new ObjectMapper();

    public ModaClient(String url, int seconds) {
        this(url, seconds, "http://127.0.0.1:8093");
    }

    @Autowired
    public ModaClient(@Value("${app.image-search.ai-url:http://127.0.0.1:8092}") String url,
                      @Value("${app.image-search.timeout-seconds:30}") int seconds,
                      @Value("${app.image-search.cir-url:http://127.0.0.1:8093}") String cirUrl) {
        endpoint = URI.create(url.replaceAll("/+$", "") + "/v1/search/image");
        outfitEndpoint = URI.create(cirUrl.replaceAll("/+$", "") + "/v1/search/image/outfit");
        timeout = Duration.ofSeconds(seconds);
    }

    public AiResponse search(byte[] image, String contentType, String requestId) {
        return post(endpoint, AiResponse.class, image, contentType, requestId, Map.of());
    }

    CirRanking searchOutfit(byte[] image, String contentType, String requestId, String sourceType, String gender) {
        return post(outfitEndpoint, CirRanking.class, image, contentType, requestId,
                gender == null ? Map.of("sourceType", sourceType) : Map.of("sourceType", sourceType, "gender", gender));
    }

    private <T> T post(URI target, Class<T> type, byte[] image, String contentType, String requestId, Map<String, String> fields) {
        String boundary = "fashion-image-" + UUID.randomUUID();
        try {
            var body = new ByteArrayOutputStream();
            for (var field : fields.entrySet()) {
                body.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + field.getKey()
                        + "\"\r\n\r\n" + field.getValue() + "\r\n").getBytes(StandardCharsets.UTF_8));
            }
            body.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"image\"; filename=\"query\"\r\n"
                    + "Content-Type: " + contentType + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            body.write(image);
            body.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
            var request = HttpRequest.newBuilder(target).timeout(timeout)
                    .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                    .header("X-Request-ID", requestId)
                    .POST(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray())).build();
            var response = http.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() == 400 || response.statusCode() == 415 || response.statusCode() == 422)
                throw new ImageSearchException(400, "INVALID_IMAGE", "Ảnh không hợp lệ. Vui lòng chọn ảnh khác.");
            if (response.statusCode() == 413)
                throw new ImageSearchException(413, "IMAGE_TOO_LARGE", "Ảnh vượt quá 5 MB.");
            if (response.statusCode() != 200)
                throw new ImageSearchException(503, "AI_UNAVAILABLE", "Dịch vụ tìm ảnh đang bận hoặc chưa sẵn sàng. Vui lòng thử lại.");
            try {
                return json.readValue(response.body(), type);
            } catch (IOException ex) {
                throw new ImageSearchException(502, "AI_INVALID_RESPONSE", "Dịch vụ tìm ảnh trả về dữ liệu không hợp lệ.");
            }
        } catch (HttpTimeoutException ex) {
            throw new ImageSearchException(504, "AI_TIMEOUT", "Tìm kiếm bằng ảnh mất quá nhiều thời gian. Vui lòng thử lại.");
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new ImageSearchException(503, "AI_UNAVAILABLE", "Tìm kiếm bằng ảnh đã bị gián đoạn.");
        } catch (IOException ex) {
            throw new ImageSearchException(503, "AI_UNAVAILABLE", "Không thể kết nối dịch vụ tìm ảnh. Vui lòng thử lại.");
        }
    }
}
