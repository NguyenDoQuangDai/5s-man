package com.example.fashion_backend.service;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.regex.Pattern;

final class CatalogSearchText {
    private static final Pattern MARKS = Pattern.compile("\\p{M}");
    private static final Pattern WORD = Pattern.compile("[\\p{L}\\p{N}]+");
    private static final Pattern CODE = Pattern.compile("(?=.*[0-9])(?=.*[a-z]).+");

    private CatalogSearchText() {}

    static String normalize(String value) {
        String lower = Objects.toString(value, "").toLowerCase(Locale.ROOT);
        return stripDiacritics(lower).replace('đ', 'd');
    }

    static String stripDiacritics(String text) {
        return MARKS.matcher(Normalizer.normalize(text, Normalizer.Form.NFD)).replaceAll("");
    }

    static List<String> words(String normalizedText) {
        return WORD.matcher(normalizedText).results().map(match -> match.group()).toList();
    }

    static boolean matches(String normalizedText, List<String> terms) {
        List<String> words = words(normalizedText);
        return terms.stream().allMatch(term -> words.contains(term) ||
                (CODE.matcher(term).matches() && words.stream().anyMatch(word -> word.startsWith(term))));
    }
}
