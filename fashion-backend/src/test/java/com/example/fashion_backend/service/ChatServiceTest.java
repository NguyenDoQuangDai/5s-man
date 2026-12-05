package com.example.fashion_backend.service;

import com.example.fashion_backend.dto.chat.ChatRequest;
import com.example.fashion_backend.dto.chat.ChatSuggestedProduct;
import com.example.fashion_backend.model.Product;
import com.example.fashion_backend.model.ProductColorVariant;
import com.example.fashion_backend.model.ProductSizeVariant;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ChatServiceTest {
    private final ChatModelClient gemini = mock(ChatModelClient.class);
    private final ProductService catalog = mock(ProductService.class);
    private final ChatContext context = new ChatContext("chat-unit-test-secret");
    private final ChatService service = new ChatService(new ChatCriteriaParser(gemini), new ChatProductSearchService(catalog),
            new ChatReplyService(gemini), context, 15);

    @Test void advisesFromVerifiedCatalogAndKeepsBudgetAndNegationAcrossTurns() throws Exception {
        when(catalog.list(null, null, null, null, "POLO")).thenReturn(List.of(
                product("white", "POLO", "Trắng", 200_000, 2, true),
                product("black", "POLO", "Đen", 240_000, 2, true),
                product("red", "POLO", "Đỏ", 190_000, 2, true),
                product("over", "POLO", "Đen", 400_000, 4, true)));
        when(gemini.complete(anyString(), anyString(), any(), eq(650), anyLong(), eq(true))).thenReturn(
                completion("""
                    {"intent":"search","question":null,"changes":[
                        {"field":"type","values":["POLO"],"quote":"polo"},
                        {"field":"budget","values":["lt","300k"],"quote":"dưới 300k"},
                        {"field":"limit","values":["1"],"quote":"1 mẫu"},
                        {"field":"excludedColors","values":["do"],"quote":"không đỏ"}]}
                    """),
                completion("""
                    {"intent":"refine","question":null,"changes":[{"field":"colors","values":["den"],"quote":"màu đen"}]}
                    """));
        advice("{\"reply\":\"Mẫu đầu tiên có giá {{P1.price}}.\"}");

        var first = service.chat(request("1 mẫu polo dưới 300k, không đỏ", null));
        assertEquals(List.of("white"), first.getSuggestedProducts().stream().map(ChatSuggestedProduct::getId).toList());
        assertTrue(first.getReply().contains("200.000 đ"));
        var second = service.chat(request("Đổi sang màu đen", first.getContext()));
        assertEquals("black", second.getSuggestedProducts().get(0).getId());
        assertEquals(300_000L, context.read(second.getContext()).budget().max());
        assertEquals(List.of("do"), context.read(second.getContext()).excludedColors());

        var data = ArgumentCaptor.forClass(String.class);
        verify(gemini, times(2)).complete(anyString(), data.capture(), any(), eq(350), anyLong());
        var json = new ObjectMapper();
        assertEquals(1, json.readTree(data.getAllValues().get(0)).path("products").size());
        assertEquals(1, json.readTree(data.getAllValues().get(1)).path("products").size());
        assertFalse(data.getValue().contains("Đổi sang"));
    }

    @Test void zeroMatchesAndClarificationDoNotUseSecondCall() {
        when(catalog.list(null, null, null, null, "JACKET"))
                .thenReturn(List.of(product("jacket", "JACKET", "Đen", 590_000, 2, true)));
        when(gemini.complete(anyString(), anyString(), any(), eq(650), anyLong(), eq(true))).thenReturn(
                completion("""
                    {"intent":"search","question":null,"changes":[{"field":"type","values":["JACKET"],"quote":"áo khoác"},
                      {"field":"budget","values":["around","400k"],"quote":"khỏng 400k"}]}
                    """),
                completion("""
                    {"intent":"clarify","changes":[],"question":"Bạn muốn đổi màu hay ngân sách?"}
                    """));
        var first = service.chat(request("áo khoác khỏng 400k", null));
        assertTrue(first.getSuggestedProducts().isEmpty());
        assertEquals("Các mẫu còn hàng đều ngoài mức giá bạn muốn.", first.getReply());
        var second = service.chat(request("Đổi đi", first.getContext()));
        assertEquals("Bạn muốn đổi màu hay ngân sách?", second.getReply());
        assertNotNull(second.getContext());
        verify(catalog, times(1)).list(null, null, null, null, "JACKET");
        verify(gemini, never()).complete(anyString(), anyString(), any(), eq(350), anyLong());
    }

    @Test void backendKeepsAllFiveCardsWhenAdviceMentionsOnlyOneAndStartsNewSearch() throws Exception {
        when(catalog.list(null, null, null, null, "POLO")).thenReturn(IntStream.range(0, 12)
                .mapToObj(i -> product("polo-" + i, "POLO", "Đen", 320_000 + i, 1, true)).toList());
        var jeans = product("jeans", "JEANS", "Xanh", 670_000, 1, true);
        jeans.setCategoryCode("QUAN");
        when(catalog.list(null, null, null, null, "JEANS")).thenReturn(List.of(jeans));
        when(gemini.complete(anyString(), anyString(), any(), eq(650), anyLong(), eq(true))).thenReturn(
                completion("""
                    {"intent":"search","question":null,"changes":[
                      {"field":"type","values":["POLO"],"quote":"áo polo"},
                      {"field":"budget","values":["lt","500k"],"quote":"dưới 500k"},
                      {"field":"limit","values":["1"],"quote":"1 áo polo"}]}
                    """),
                completion("""
                    {"intent":"refine","question":null,"changes":[{"field":"limit","values":["5"],"quote":"5"}]}
                    """),
                completion("""
                    {"intent":"search","question":null,"changes":[
                      {"field":"type","values":["JEANS"],"quote":"quần jeans"},
                      {"field":"gender","values":["MALE"],"quote":"nam"}]}
                    """));
        advice("{\"reply\":\"Bạn có thể xem mẫu đầu tiên với giá {{P1.price}}.\"}");

        var first = service.chat(request("Tư vấn cho tôi 1 áo polo nam dưới 500k", null));
        var second = service.chat(request("Tìm cho tôi 5 áo polo nam dưới 500k.", first.getContext()));
        var third = service.chat(request("Thôi, tìm quần jeans nam cho tôi.", second.getContext()));

        assertEquals(1, first.getSuggestedProducts().size());
        assertEquals(List.of("polo-0", "polo-1", "polo-2", "polo-3", "polo-4"),
                second.getSuggestedProducts().stream().map(ChatSuggestedProduct::getId).toList());
        assertEquals("jeans", third.getSuggestedProducts().get(0).getId());
        assertNull(context.read(third.getContext()).budget());
        var data = ArgumentCaptor.forClass(String.class);
        verify(gemini, times(3)).complete(anyString(), data.capture(), any(), eq(350), anyLong());
        var json = new ObjectMapper();
        var sentCounts = new java.util.ArrayList<Integer>();
        for (var input : data.getAllValues()) sentCounts.add(json.readTree(input).path("products").size());
        assertEquals(List.of(1, 5, 1), sentCounts);
        var poloPreferences = json.readTree(data.getAllValues().get(1)).path("criteria");
        assertTrue(poloPreferences.path("withinBudget").asBoolean());
        assertFalse(poloPreferences.has("budget"));
        assertFalse(poloPreferences.has("limit"));
    }

    @Test void adviceFailureDoesNotDiscardCardsWhenFewerProductsAreAvailable() {
        when(catalog.list(null, null, null, null, "POLO")).thenReturn(List.of(
                product("one", "POLO", "Trắng", 200_000, 1, true),
                product("two", "POLO", "Đen", 220_000, 1, true)));
        when(gemini.complete(anyString(), anyString(), any(), eq(650), anyLong(), eq(true))).thenReturn(
                completion("""
                    {"intent":"search","question":null,"changes":[
                      {"field":"type","values":["POLO"],"quote":"áo polo"},
                      {"field":"limit","values":["5"],"quote":"5 mẫu"}]}
                    """));
        advice("{\"reply\":\"{{P3.price}}\"}");
        var found = service.chat(request("Cho xem 5 mẫu áo polo", null));
        assertEquals("Bạn có thể xem các mẫu phù hợp ở bên dưới.", found.getReply());
        assertEquals(List.of("one", "two"), found.getSuggestedProducts().stream().map(ChatSuggestedProduct::getId).toList());
    }

    @Test void invalidOrExpiredContextCannotChangeSearchCriteria() {
        var early = Clock.fixed(Instant.parse("2025-01-01T00:00:00Z"), ZoneOffset.UTC);
        String expired = new ChatContext("chat-unit-test-secret", early).issue(com.example.fashion_backend.dto.chat.ChatCriteria.empty());
        String other = new ChatContext("different").issue(com.example.fashion_backend.dto.chat.ChatCriteria.empty());
        for (String invalid : List.of(expired, other, "invalid-token")) {
            var reply = service.chat(request("Đổi màu đen", invalid));
            assertNull(reply.getContext());
            assertTrue(reply.getSuggestedProducts().isEmpty());
        }
        verifyNoInteractions(gemini, catalog);
    }

    @ParameterizedTest
    @ValueSource(strings = {"model_timeout", "provider_unavailable", "quota_exhausted", "not_configured", "blocked"})
    void modelFailureNeverSearchesAndPreservesState(String failure) {
        when(gemini.complete(anyString(), anyString(), any(), eq(650), anyLong(), eq(true)))
                .thenThrow(new ChatModelClient.Unavailable(failure));
        String token = context.issue(com.example.fashion_backend.dto.chat.ChatCriteria.empty());
        var reply = service.chat(request("Áo polo", token));
        assertTrue(reply.getSuggestedProducts().isEmpty());
        assertEquals(token, reply.getContext());
        verifyNoInteractions(catalog);
        verify(gemini, never()).complete(anyString(), anyString(), any(), eq(350), anyLong());
    }

    private void advice(String text) {
        when(gemini.complete(anyString(), anyString(), any(), eq(350), anyLong())).thenReturn(completion(text));
    }

    private ChatRequest request(String message, String token) {
        var request = new ChatRequest();
        request.setMessage(message);
        request.setContext(token);
        return request;
    }

    private static ChatModelClient.Completion completion(String json) {
        return new ChatModelClient.Completion(json, null, null, 1);
    }

    private static Product product(String id, String type, String colorName, long amount, int stock, boolean active) {
        var product = new Product();
        product.setId(id);
        product.setSlug(id);
        product.setTitle("Mẫu " + id);
        product.setCategoryCode("AO");
        product.setType(type);
        product.setOutfitRole(type.equals("POLO") ? "TOP" : "OUTERWEAR");
        product.setGenderCode("MALE");
        product.setPrice(BigDecimal.valueOf(amount));
        product.setPublished(active);
        product.setCatalogEligible(true);
        product.setPurchasable(true);
        var size = new ProductSizeVariant();
        size.setSize("M");
        size.setInventory(stock);
        var color = new ProductColorVariant();
        color.setColorName(colorName);
        color.setSizes(List.of(size));
        product.setColors(List.of(color));
        return product;
    }
}
