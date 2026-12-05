package com.example.fashion_backend.service;

import java.sql.ResultSet;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentMatchers;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.PreparedStatementCreator;
import org.springframework.jdbc.core.ResultSetExtractor;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CatalogSearchTextTest {
    private static final String TITLE = "Quần Nỉ Nam S-WARM 5S Thêu Họa Tiết Phom Slimfit MBQNI25013";

    @Test
    void matchesCompleteWordsIgnoringAccentsAndOrderAndAllowsProductCodePrefixes() {
        assertTrue(matches(TITLE, "nam ni quan"));
        assertTrue(matches(TITLE, "MBQNI250"));
        assertFalse(matches(TITLE, "MBQNI"));
        assertFalse(matches(TITLE, "quần thun"));
        assertFalse(matches(TITLE, "cotton"));
        assertFalse(matches("Quần Dài Thể Thao Áo Phao", "á"));
        assertFalse(matches("Quần Dài Thể Thao Phom Cao", "áo"));
    }

    @Test
    void searchesOnlyTheTitleForCatalogAndImageResults() throws Exception {
        var rows = mock(ResultSet.class);
        when(rows.next()).thenReturn(true, false, true, false, true, false);
        when(rows.getString("id")).thenReturn("product-1");
        when(rows.getString("category_code")).thenReturn("AO");
        when(rows.getString("outfit_role")).thenReturn("OUTERWEAR");
        when(rows.getString("title")).thenReturn("Áo blazer");
        when(rows.getString("description")).thenReturn("Phối cùng quần tây trong các dịp quan trọng.");

        var query = catalogWithRows(rows, () -> {});
        var pants = new CatalogSearchCriteria("quần", null, null, "AO", null, null);
        assertEquals(List.of(), query.searchIds(pants, null, false, 0, 12));
        assertEquals(List.of(), query.searchIds(pants, List.of("product-1"), false, 0, 12));
        var coat = new CatalogSearchCriteria("áo khoác", null, null, "AO", null, null);
        assertEquals(List.of(), query.searchIds(coat, null, false, 0, 12));
        verify(rows, never()).getString("description");
    }

    @Test
    void categoryFilteringRequiresTheOfficialCodeForCatalogAndImageResults() throws Exception {
        var rows = mock(ResultSet.class);
        when(rows.next()).thenReturn(true, false, true, false);
        when(rows.getString("id")).thenReturn("product-1");
        when(rows.getString("title")).thenReturn("Áo polo nam");
        when(rows.getString("category_text")).thenReturn("Áo polo nam");
        var query = catalogWithRows(rows, () -> {});
        var criteria = new CatalogSearchCriteria("polo", null, null, "AO", List.of(), null);

        assertEquals(List.of(), query.searchIds(criteria, null, false, 0, 12));
        when(rows.getString("category_code")).thenReturn("AO");
        assertEquals(List.of("product-1"), query.searchIds(criteria, List.of("product-1"), false, 0, 12));
        verify(rows, never()).getString("category_text");
    }

    @Test
    void matchesKeywordsPresentInTheTitle() {
        assertTrue(matches("Quần Thun Nam", "quan thun"));
        assertTrue(matches("Áo khoác gió nam", "khoac ao"));
        assertFalse(matches("Áo blazer", "áo khoác"));
    }

    @Test
    void usesTheCompleteNormalizedPhraseForFallbackAndPaginatesTheMatches() throws Exception {
        var query = catalogWithTitles("Áo Blazer Slimfit", "Áo khoác Blazer", "Áo Blazer Dệt Kẻ");
        var criteria = new CatalogSearchCriteria("Áo blaze", null, null, null, null, null);

        assertEquals(List.of("product-0"), query.searchIds(criteria, null, false, 0, 1));
        assertEquals(List.of("product-2"), query.searchIds(criteria, null, false, 1, 1));
        assertEquals(List.of("product-0", "product-2"),
                query.searchIds(criteria, List.of("product-0", "product-1", "product-2"), false, 0, 3));
    }

    @Test
    void exactMatchesSuppressFallbackEvenBeyondTheLastExactPage() throws Exception {
        var query = catalogWithTitles("Áo Poloshirt Nam", "Áo polo Nam", "Áo Poloshirt Nữ");
        var criteria = new CatalogSearchCriteria("Áo polo", null, null, null, null, null);

        assertEquals(List.of("product-1"), query.searchIds(criteria, null, false, 0, 3));
        assertEquals(List.of(), query.searchIds(criteria, null, false, 1, 3));
    }

    private static CatalogQueryService catalogWithTitles(String... titles) throws Exception {
        var rows = mock(ResultSet.class);
        var rowIndex = new AtomicInteger(-1);
        when(rows.next()).thenAnswer(call -> rowIndex.incrementAndGet() < titles.length);
        when(rows.getString("title")).thenAnswer(call -> titles[rowIndex.get()]);
        when(rows.getString("id")).thenAnswer(call -> "product-" + rowIndex.get());
        return catalogWithRows(rows, () -> rowIndex.set(-1));
    }

    private static CatalogQueryService catalogWithRows(ResultSet rows, Runnable beforeQuery) {
        var jdbc = mock(JdbcTemplate.class);
        when(jdbc.query(any(PreparedStatementCreator.class), ArgumentMatchers.<ResultSetExtractor<List<String>>>any()))
                .thenAnswer(call -> {
                    beforeQuery.run();
                    return call.<ResultSetExtractor<List<String>>>getArgument(1).extractData(rows);
                });
        return new CatalogQueryService(jdbc);
    }

    private static boolean matches(String text, String query) {
        return CatalogSearchText.matches(CatalogSearchText.normalize(text),
                CatalogSearchText.words(CatalogSearchText.normalize(query)));
    }
}
