package com.example.fashion_backend.service;

import com.example.fashion_backend.dto.chat.ChatCriteria;
import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

@Component
public class ChatReplyService {
    private static final Logger log = LoggerFactory.getLogger(ChatReplyService.class);
    private static final Pattern FACT = Pattern.compile("\\{\\{(P[0-9]{1,2})\\.([a-z]+)}}");
    private final ChatModelClient client;
    private final ObjectMapper json = new ObjectMapper()
            .enable(com.fasterxml.jackson.core.JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    private final String prompt;
    private final JsonNode schema;

    public ChatReplyService(ChatModelClient client) {
        this.client = client;
        try (var promptInput = getClass().getResourceAsStream("/chat/reply.txt");
             var schemaInput = getClass().getResourceAsStream("/chat/reply.schema.json")) {
            prompt = new String(promptInput.readAllBytes(), StandardCharsets.UTF_8);
            schema = json.readTree(schemaInput);
        } catch (IOException ex) {
            throw new IllegalStateException("Cannot load chat reply resources", ex);
        }
    }

    String reply(ChatCriteria criteria, List<ChatProductSearchService.Match> matches, long remainingMs) {
        if (remainingMs > 0) {
            var facts = new LinkedHashMap<String, Map<String, String>>();
            for (int i = 0; i < matches.size(); i++) facts.put("P" + (i + 1), matches.get(i).facts());
            try {
                ObjectNode preferences = json.valueToTree(criteria);
                preferences.remove(List.of("budget", "limit", "units"));
                preferences.put("withinBudget", criteria.budget() != null);
                var input = Map.of("criteria", preferences, "products", facts);
                var completion = client.complete(prompt, json.writeValueAsString(input), schema, 350, remainingMs);
                ChatService.logModel("advice", completion);
                return render(json.readTree(completion.content()), facts);
            } catch (ChatModelClient.Unavailable ex) {
                log.info("chat stage=advice fallback={}", ex.reasonCode());
            } catch (IOException | IllegalArgumentException ex) {
                log.info("chat stage=advice fallback=invalid_advice");
            }
        }
        return "Bạn có thể xem các mẫu phù hợp ở bên dưới.";
    }

    private String render(JsonNode node, Map<String, Map<String, String>> facts) {
        ChatCriteriaParser.require(ChatCriteriaParser.fields(node, "reply"));
        var reply = node.path("reply");
        ChatCriteriaParser.require(reply.isTextual() && !reply.asText().isBlank() && reply.asText().length() <= 1000);
        var matcher = FACT.matcher(reply.asText());
        var rendered = new StringBuilder();
        int start = 0;
        while (matcher.find()) {
            appendProse(rendered, reply.asText().substring(start, matcher.start()));
            var product = facts.get(matcher.group(1));
            ChatCriteriaParser.require(product != null && product.containsKey(matcher.group(2)));
            rendered.append(product.get(matcher.group(2)));
            start = matcher.end();
        }
        appendProse(rendered, reply.asText().substring(start));
        return rendered.toString();
    }

    private static void appendProse(StringBuilder reply, String text) {
        ChatCriteriaParser.require(!text.contains("{") && !text.contains("}") && !text.contains("://")
                && !text.contains("<") && text.codePoints().noneMatch(Character::isDigit));
        reply.append(text);
    }
}
