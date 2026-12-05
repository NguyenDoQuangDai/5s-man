package com.example.fashion_backend.service;

import com.example.fashion_backend.dto.chat.ChatCriteria;
import com.example.fashion_backend.dto.chat.ChatRequest;
import com.example.fashion_backend.dto.chat.ChatResponse;
import com.example.fashion_backend.dto.chat.ChatSuggestedProduct;
import com.fasterxml.jackson.databind.node.MissingNode;
import java.util.List;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class ChatService {
    private static final Logger log = LoggerFactory.getLogger(ChatService.class);
    private static final String CLARIFY = "Bạn có thể nói rõ hơn loại sản phẩm hoặc điều kiện bạn muốn tìm không?";
    private static final Set<String> INVALID_RESULTS = Set.of("schema_error", "invalid_criteria", "blocked",
            "request_too_large", "response_too_large", "invalid_content", "truncated");
    private final ChatCriteriaParser parser;
    private final ChatProductSearchService search;
    private final ChatReplyService replies;
    private final ChatContext contexts;
    private final long budgetMs;

    public ChatService(ChatCriteriaParser parser, ChatProductSearchService search, ChatReplyService replies,
            ChatContext contexts, @Value("${app.chat.timeout-seconds:15}") int seconds) {
        this.parser = parser;
        this.search = search;
        this.replies = replies;
        this.contexts = contexts;
        this.budgetMs = seconds * 1000L;
    }

    public ChatResponse chat(ChatRequest request) {
        request.validateInput();
        long start = System.nanoTime();
        ChatResponse result = process(request, start);
        log.info("chat completed cards={} elapsedMs={}", result.getSuggestedProducts().size(), elapsed(start));
        return result;
    }

    private ChatResponse process(ChatRequest request, long start) {
        var token = request.getContext();
        ChatCriteria previous;
        try {
            previous = contexts.read(token);
        } catch (IllegalArgumentException ex) {
            return response("Phiên tư vấn đã hết hạn hoặc không hợp lệ. Bạn muốn tìm sản phẩm nào?", List.of(), null);
        }

        ChatCriteriaParser.Parsed parsed;
        try {
            parsed = parser.parse(request, previous, budgetMs - elapsed(start));
        } catch (ChatModelClient.Unavailable ex) {
            log.info("chat stage=criteria failed={}", ex.reasonCode());
            String message = INVALID_RESULTS.contains(ex.reasonCode()) ? CLARIFY
                    : "Chatbot tạm thời không khả dụng. Vui lòng thử lại sau.";
            return response(message, List.of(), token);
        }

        return switch (parsed.intent()) {
            case "clarify" -> response(parsed.question(), List.of(),
                    parsed.criteria() == null ? token : contexts.issue(parsed.criteria()));
            case "greeting" -> response("Xin chào! Bạn muốn tìm sản phẩm thời trang nào?", List.of(), token);
            case "unsupported", "out_of_scope" -> response("Tôi có thể tư vấn sản phẩm thời trang đang bán tại cửa hàng. Bạn muốn tìm sản phẩm nào?", List.of(), token);
            default -> searchAndAdvise(parsed, budgetMs - elapsed(start));
        };
    }

    private ChatResponse searchAndAdvise(ChatCriteriaParser.Parsed parsed, long remainingMs) {
        long start = System.nanoTime();
        var criteria = parsed.criteria();
        var token = contexts.issue(criteria);
        ChatProductSearchService.Result result;
        try {
            result = search.search(criteria);
        } catch (RuntimeException ex) {
            log.warn("chat stage=catalog unavailable={}", ex.getClass().getSimpleName());
            return response("Tạm thời tôi chưa tra cứu được sản phẩm. Vui lòng thử lại sau.", List.of(), token);
        }
        log.info("chat stage=catalog candidates={} elapsedMs={}", result.candidates().size(), elapsed(start));
        if (result.candidates().isEmpty()) {
            return response(switch (result.noMatch()) {
                case NO_TYPE -> "Mình chưa tìm thấy mẫu nào đúng loại bạn đang tìm.";
                case NO_STOCK -> "Hiện chưa đủ hàng theo số lượng bạn cần.";
                case ABOVE_BUDGET -> "Các mẫu còn hàng đều ngoài mức giá bạn muốn.";
                case OTHER -> "Mình chưa tìm thấy mẫu nào đáp ứng đủ các yêu cầu của bạn.";
            }, List.of(), token);
        }
        var matches = result.candidates().stream().limit(criteria.limit()).toList();
        var cards = matches.stream().map(ChatProductSearchService.Match::product).toList();
        var advice = replies.reply(criteria, matches, remainingMs - elapsed(start));
        return response(advice, cards, token);
    }

    static void logModel(String stage, ChatModelClient.Completion completion) {
        var usage = completion.usage() == null ? MissingNode.getInstance() : completion.usage();
        log.info("chat stage={} elapsedMs={} inputTokens={} outputTokens={} thinkingTokens={} totalTokens={}",
                stage, completion.elapsedMs(), usage.path("promptTokenCount").asText("-"),
                usage.path("candidatesTokenCount").asText("-"), usage.path("thoughtsTokenCount").asText("0"),
                usage.path("totalTokenCount").asText("-"));
    }

    private static long elapsed(long start) { return (System.nanoTime() - start) / 1_000_000; }

    private static ChatResponse response(String reply, List<ChatSuggestedProduct> products, String context) {
        var response = new ChatResponse();
        response.setReply(reply);
        response.setSuggestedProducts(products);
        response.setContext(context);
        return response;
    }
}
