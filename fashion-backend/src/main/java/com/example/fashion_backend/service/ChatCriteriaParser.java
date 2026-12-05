package com.example.fashion_backend.service;

import com.example.fashion_backend.dto.chat.ChatCriteria;
import com.example.fashion_backend.dto.chat.ChatRequest;
import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;

@Component
public class ChatCriteriaParser {
    private static final Set<String> INTENTS = Set.of("search", "refine", "clarify", "greeting", "unsupported", "out_of_scope");
    private static final Set<String> CATEGORIES = Set.of("AO", "QUAN", "VAY", "BO", "DO_LOT", "PHU_KIEN");
    private static final Set<String> GENDERS = Set.of("MALE", "FEMALE", "UNISEX");
    private static final Set<String> SORTS = Set.of("relevance", "price_asc", "price_desc");
    private static final Pattern NUMERAL = Pattern.compile("[0-9]+");
    private static final Pattern MONEY = Pattern.compile("([0-9]{1,3}(?:\\.[0-9]{3})+|[0-9]+(?:[.,][0-9]+)?)\\s*(trieu|tr|nghin|ngan|k|dong|d|vnd)?");
    private final ChatModelClient client;
    private final ObjectMapper json = new ObjectMapper()
            .enable(com.fasterxml.jackson.core.JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    private final JsonNode schema;
    private final JsonNode taxonomy;
    private final String prompt;

    public ChatCriteriaParser(ChatModelClient client) {
        this.client = client;
        try (var schemaInput = getClass().getResourceAsStream("/chat/criteria.schema.json");
             var taxonomyInput = getClass().getResourceAsStream("/product-types.json");
             var promptInput = getClass().getResourceAsStream("/chat/extraction.txt")) {
            schema = json.readTree(schemaInput);
            taxonomy = json.readTree(taxonomyInput);
            var types = new ArrayList<String>();
            taxonomy.fieldNames().forEachRemaining(types::add);
            types.add("OUTERWEAR");
            prompt = new String(promptInput.readAllBytes(), StandardCharsets.UTF_8)
                    + "\nCác mã type hợp lệ: " + String.join(", ", types);
        } catch (IOException ex) {
            throw new IllegalStateException("Cannot load chat resources", ex);
        }
    }

    public record Parsed(String intent, ChatCriteria criteria, String question, ChatModelClient.Completion completion) {}

    Parsed parse(ChatRequest request, ChatCriteria previous, long remainingMs) {
        try {
            var input = json.createObjectNode().put("message", request.getMessage());
            input.set("history", json.valueToTree(request.getHistory()));
            input.set("currentCriteria", json.valueToTree(previous));
            var completion = client.complete(prompt, json.writeValueAsString(input), schema, 650, remainingMs, true);
            ChatService.logModel("criteria", completion);
            return validate(json.readTree(completion.content()), request.getMessage(), previous, completion);
        } catch (IOException | IllegalArgumentException | ArithmeticException ex) {
            throw new ChatModelClient.Unavailable("invalid_criteria");
        }
    }

    Parsed validate(JsonNode node, String message, ChatCriteria previous, ChatModelClient.Completion completion) throws IOException {
        require(fields(node, "intent", "changes", "question"));
        require(node.path("intent").isTextual() && INTENTS.contains(node.path("intent").asText()));
        String intent = node.path("intent").asText();
        var changes = node.path("changes");
        var question = node.path("question");
        require(changes.isArray() && changes.size() <= 14);
        boolean clarification = intent.equals("clarify");
        require(clarification ? plainQuestion(question) : question.isNull());
        if (intent.equals("refine") && previous == null) {
            return new Parsed("clarify", null, "Bạn muốn tìm sản phẩm nào và có yêu cầu gì về giá, màu hoặc size?", completion);
        }
        if (!intent.equals("search") && !intent.equals("refine") && !clarification) {
            require(changes.isEmpty());
            return new Parsed(intent, previous, null, completion);
        }
        ObjectNode defaults = json.valueToTree(ChatCriteria.empty());
        ObjectNode state = !intent.equals("search") && previous != null ? json.valueToTree(previous) : defaults.deepCopy();
        var seen = new HashSet<String>();
        for (JsonNode change : changes) {
            require(fields(change, "field", "values", "quote"));
            String field = change.path("field").asText();
            String quote = change.path("quote").asText();
            require(defaults.has(field) && seen.add(field) && change.path("quote").isTextual()
                    && !quote.isBlank() && quote.length() <= 180 && message.contains(quote));
            var values = values(change.path("values"));
            state.set(field, values.isEmpty() ? defaults.get(field) : value(field, values, quote));
        }

        if (intent.equals("search") && previous != null) require(seen.contains("category") || seen.contains("type"));
        var criteria = json.treeToValue(state, ChatCriteria.class);
        validateCombination(criteria);
        if (!criteria.hasCriteria() || (intent.equals("refine") && changes.isEmpty()))
            return new Parsed("clarify", previous, clarification ? question.asText() : "Bạn muốn thay đổi điều kiện nào?", completion);
        return new Parsed(intent, criteria, clarification ? question.asText() : null, completion);
    }

    private JsonNode value(String field, List<String> values, String quote) {
        String first = values.get(0);
        return switch (field) {
            case "category" -> scalar(values, CATEGORIES.contains(first), first);
            case "type" -> scalar(values, validType(first), first);
            case "gender" -> scalar(values, GENDERS.contains(first), first);
            case "sort" -> scalar(values, SORTS.contains(first), first);
            case "size" -> scalar(values, first.matches("[A-Za-z0-9./-]{1,10}"), first.toUpperCase(Locale.ROOT));
            case "occasion" -> scalar(values, !ChatText.normalize(first).isBlank(), ChatText.normalize(first));
            case "colors", "excludedColors", "materials" -> list(values.stream().map(ChatText::normalize).toList());
            case "excludedTypes" -> {
                require(values.stream().allMatch(this::validType));
                yield list(values);
            }
            case "excludedGenders" -> {
                require(values.stream().allMatch(GENDERS::contains));
                yield list(values);
            }
            case "budget" -> json.valueToTree(budget(values, quote));
            case "limit", "units" -> {
                require(values.size() == 1 && first.matches("[0-9]{1,2}"));
                int count = Integer.parseInt(first);
                var numbers = NUMERAL.matcher(quote).results().map(r -> r.group()).toList();
                require(count >= 1 && (numbers.isEmpty() || numbers.contains(first)));
                require(!field.equals("units") || count <= 99);
                yield json.getNodeFactory().numberNode(field.equals("limit") ? Math.min(10, count) : count);
            }
            default -> throw new IllegalArgumentException("Unknown criterion");
        };
    }

    private boolean validType(String type) {
        return "OUTERWEAR".equals(type) || taxonomy.has(type);
    }

    private void validateCombination(ChatCriteria c) {
        require(c.type() == null || !c.excludedTypes().contains(c.type()));
        require(c.gender() == null || !c.excludedGenders().contains(c.gender()));
        if (c.type() != null && c.category() != null) {
            String category = "OUTERWEAR".equals(c.type()) ? "AO" : taxonomy.path(c.type()).path("categoryCode").asText("PHU_KIEN");
            require(c.category().equals(category));
        }
        if (c.type() != null && "OUTERWEAR".equals(taxonomy.path(c.type()).path("outfitRole").asText()))
            require(!c.excludedTypes().contains("OUTERWEAR"));
        for (String color : c.colors())
            require(c.excludedColors().stream().noneMatch(excluded -> ChatText.contains(color, excluded)
                    || ChatText.contains(excluded, color)));
    }

    private ChatCriteria.Budget budget(List<String> values, String quote) {
        String op = values.get(0);
        int expected = "between".equals(op) ? 3 : 2;
        boolean total = values.size() == expected + 1 && values.get(expected).equals("total");
        require(total || values.size() == expected);
        long amount = amount(values.get(1), quote);
        return switch (op) {
            case "lt" -> new ChatCriteria.Budget(null, amount, true, false, total);
            case "lte" -> new ChatCriteria.Budget(null, amount, true, true, total);
            case "gt" -> new ChatCriteria.Budget(amount, null, false, true, total);
            case "gte" -> new ChatCriteria.Budget(amount, null, true, true, total);
            case "exact" -> new ChatCriteria.Budget(amount, amount, true, true, total);
            case "around" -> new ChatCriteria.Budget(Math.max(0, amount - 50_000), Math.min(1_000_000_000, amount + 50_000), true, true, total);
            case "between" -> {
                long upper = amount(values.get(2), quote);
                require(amount <= upper);
                yield new ChatCriteria.Budget(amount, upper, true, true, total);
            }
            default -> throw new IllegalArgumentException("Unknown price operator");
        };
    }

    private long amount(String literal, String quote) {
        require(Pattern.compile("(?<![\\p{L}\\p{N}.,])" + Pattern.quote(literal)
                + "(?![\\p{L}\\p{N}]|[.,][0-9])").matcher(quote).find());
        String normal = java.text.Normalizer.normalize(literal, java.text.Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "").toLowerCase(Locale.ROOT).replace('đ', 'd');
        var match = MONEY.matcher(normal);
        require(match.matches());
        String number = match.group(1);
        if (number.matches("[0-9]{1,3}(?:\\.[0-9]{3})+")) number = number.replace(".", "");
        long factor = switch (Objects.toString(match.group(2), "")) {
            case "k", "nghin", "ngan" -> 1000;
            case "tr", "trieu" -> 1_000_000;
            default -> 1;
        };
        long result = new BigDecimal(number.replace(',', '.')).multiply(BigDecimal.valueOf(factor)).longValueExact();
        require(result <= 1_000_000_000L);
        return result;
    }

    private static boolean plainQuestion(JsonNode node) {
        return node.isTextual() && !node.asText().isBlank() && node.asText().length() <= 240
                && node.asText().endsWith("?") && !node.asText().contains("://");
    }

    private JsonNode scalar(List<String> values, boolean allowed, String value) {
        require(values.size() == 1 && allowed);
        return json.getNodeFactory().textNode(value);
    }

    private JsonNode list(List<String> values) {
        require(values.stream().noneMatch(String::isBlank) && new HashSet<>(values).size() == values.size());
        return json.valueToTree(values);
    }

    private static List<String> values(JsonNode node) {
        require(node.isArray() && node.size() <= 5);
        var values = new ArrayList<String>();
        for (var item : node) {
            require(item.isTextual() && !item.asText().isBlank() && item.asText().length() <= 50);
            values.add(item.asText());
        }
        return values;
    }

    static boolean fields(JsonNode node, String... names) {
        return node != null && node.isObject() && node.size() == names.length && Arrays.stream(names).allMatch(node::has);
    }

    static void require(boolean condition) {
        if (!condition) throw new IllegalArgumentException("Invalid chat response");
    }
}
