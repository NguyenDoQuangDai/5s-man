package com.example.fashion_backend.service;

import com.example.fashion_backend.controller.ImageSearchController;
import com.example.fashion_backend.dto.search.ImageSearchDtos.*;
import com.example.fashion_backend.entity.*;
import com.example.fashion_backend.repository.ProductRepository;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Set;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class ImageSearchServiceTest {
    @Test void publicOutfitContractUsesExplicitSourceAndComplementaryTaxonomy() throws Exception {
        var moda = mock(ModaClient.class);
        var repository = mock(ProductRepository.class);
        var images = new ImageSearchService(moda, repository, new ProductService(repository), new ImageMappingResolver(), .5, 6, 36);
        var outfits = new OutfitSearchService(images, 12, 72);
        var mvc = MockMvcBuilders.standaloneSetup(new ImageSearchController(images, outfits)).build();
        String url = "/api/search/image/outfit";
        mvc.perform(get(url + "/options")).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(17));
        for (var request : List.of(
                multipart(url).file(png()),
                multipart(url).file(png()).param("sourceTypes", "TOP,PANTS"),
                multipart(url).file(png()).param("sourceTypes", "PANTS").param("targetTypes", "JEANS"),
                multipart(url).file(png()).param("sourceTypes", "TOP").param("targetTypes", ""))) {
            mvc.perform(request).andExpect(status().isBadRequest());
        }
        verifyNoInteractions(moda);
        for (String type : List.of("TOP", "OUTERWEAR", "PANTS", "SKIRT")) {
            when(moda.searchOutfit(any(), anyString(), anyString(), eq(type), isNull()))
                    .thenReturn(new CirRanking("outfit-transformer-cir", "cir-v1", 0, List.of()));
            boolean upper = type.equals("TOP") || type.equals("OUTERWEAR");
            mvc.perform(multipart(url).file(png()).param("sourceTypes", type))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.indexVersion").value("cir-v1"))
                    .andExpect(jsonPath("$.sourceTypes[0]").value(type))
                    .andExpect(jsonPath("$.sourceGroup").value(upper ? "UPPER" : "BOTTOM"))
                    .andExpect(jsonPath("$.targetTypes.length()").value(upper ? 4 : 13));
            verify(moda).searchOutfit(any(), anyString(), anyString(), eq(type), isNull());
        }
        mvc.perform(multipart(url).file(png()).param("sourceTypes", "TOP").param("targetTypes", "JEANS,SKIRT,JEANS"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.targetTypes.length()").value(2));
        verify(moda, never()).search(any(), anyString(), anyString());
    }

    @Test void cirScansLaterBatchesAndColorsBeforeDeduplicationAndCap() throws Exception {
        var repo = mock(ProductRepository.class);
        var moda = mock(ModaClient.class);
        var skirt = product("A", "https://cdn.test/red.png", "red");
        skirt.setType("SKIRT");
        var blueSize = new ProductSizeVariantEntity();
        blueSize.setInventory(5);
        var blue = product("temp", "https://cdn.test/blue.png", "blue").getColors().get(0);
        blue.setSizes(Set.of(blueSize));
        blue.setProduct(skirt);
        skirt.setColors(List.of(skirt.getColors().get(0), blue));

        var entities = new HashMap<String, ProductEntity>();
        var rows = new ArrayList<CirCandidate>();
        for (int rank = 1; rank <= 96; rank++) {
            String id = "pants-" + rank;
            var pants = product(id, "https://cdn.test/red.png", "red");
            pants.setType("TROUSERS");
            var availableSize = new ProductSizeVariantEntity();
            availableSize.setInventory(5);
            pants.getColors().get(0).setSizes(Set.of(availableSize));
            entities.put(id, pants);
            rows.add(cir(id, rank, "BOTTOM", "red", "red"));
        }
        entities.put("A", skirt);
        rows.set(20, cir("A", 21, "BOTTOM", "red", "red"));
        rows.add(cir("A", 97, "BOTTOM", "blue", "blue"));
        when(repo.findAllById(any())).thenAnswer(invocation -> invocation.<List<String>>getArgument(0)
                .stream().map(entities::get).toList());
        when(moda.searchOutfit(any(), anyString(), anyString(), eq("TOP"), eq("FEMALE")))
                .thenReturn(new CirRanking("outfit-transformer-cir", "cir-v1", 97, rows));

        var images = new ImageSearchService(moda, repo, new ProductService(repo), new ImageMappingResolver(), .5, 6, 24);
        var search = new OutfitSearchService(images, 1, 1);
        var result = search.search(png(), "FEMALE", List.of("TOP"), List.of("SKIRT"), "req");
        assertEquals(1, result.returnedProductCount());
        assertEquals("A", result.items().get(0).product().getId());
        assertEquals("blue", result.items().get(0).matchedImage().colorId());
        assertEquals(1, result.items().get(0).rank());
        verify(repo).findAllById(List.of("A"));

        when(moda.searchOutfit(any(), anyString(), anyString(), eq("TOP"), eq("FEMALE")))
                .thenReturn(new CirRanking("outfit-transformer-cir", "cir-v1", 1, List.of(cir("A", 1, "TOP", "red", "red"))));
        assertEquals(502, assertThrows(ImageSearchException.class,
                () -> search.search(png(), "FEMALE", List.of("TOP"), List.of("SKIRT"), "req")).getStatus());
    }

    private CirCandidate cir(String productId, int rank, String role, String color, String imageName) {
        return new CirCandidate(productId, role, "FEMALE", null, null, null, false, rank, rank,
                new AiImage("key", "https://cdn.test/" + imageName + ".png", color));
    }

    @Test void skipsStaleCandidatesAcrossBatchesAndStopsOnceEnoughResultsAreFound() throws Exception {
        var repo = mock(ProductRepository.class); var moda = mock(ModaClient.class);
        var ranking = java.util.stream.IntStream.range(0, 144)
                .mapToObj(i -> new AiItem("p" + i, .49, i + 1, null)).toList();
        var firstBatch = ranking.subList(0, 48).stream().map(AiItem::productId).toList();
        var secondBatch = ranking.subList(48, 96).stream().map(AiItem::productId).toList();
        when(repo.findAllById(firstBatch)).thenReturn(List.of());
        when(repo.findAllById(secondBatch)).thenReturn(secondBatch.subList(0, 6).stream()
                .map(id -> product(id, "https://cdn.test/" + id + ".png", "red")).toList());
        when(moda.search(any(), anyString(), anyString())).thenReturn(new AiResponse("moda", "v", 144, ranking));
        var response = new ImageSearchService(moda, repo, new ProductService(repo), new ImageMappingResolver(), .5, 6, 24)
                .search(png(), "req");
        assertEquals(secondBatch.subList(0, 6), response.items().stream().map(i -> i.product().getId()).toList());
        verify(repo).findAllById(firstBatch);
        verify(repo).findAllById(secondBatch);
        verifyNoMoreInteractions(repo);
    }
    @Test void fillsSixBelowThresholdAfterEligibilityAndCapsAtTwentyFour() throws Exception {
        for (int above : new int[]{0, 1, 5, 6, 12, 24, 30}) {
            var repo = mock(ProductRepository.class); var moda = mock(ModaClient.class);
            var entities = new java.util.ArrayList<ProductEntity>();
            var items = new java.util.ArrayList<AiItem>();
            items.add(new AiItem("missing", 1, 1, null));
            var hidden = product("hidden", "https://cdn.test/h.png", "red"); hidden.setPublished(false);
            entities.add(hidden); items.add(new AiItem("hidden", .99, 2, null));
            for (int i=0; i<30; i++) {
                entities.add(product("p"+i, "https://cdn.test/"+i+".png", "red"));
                items.add(new AiItem("p"+i, i<above ? .5 : .49-i*.001, i+3, null));
            }
            when(repo.findAllById(any())).thenReturn(entities);
            when(moda.search(any(),anyString(),anyString())).thenReturn(new AiResponse("moda","v",items.size(),items));
            var result = new ImageSearchService(moda,repo,new ProductService(repo),new ImageMappingResolver(),.5,6,24).search(png(),"req");
            assertEquals(Math.min(24,Math.max(6,above)),result.items().size());
            assertEquals("p0",result.items().get(0).product().getId());
            assertEquals(3,result.items().get(0).rank());
            if (above==0) assertEquals(.49,result.items().get(0).similarity());
        }
    }
    @Test void validatesResultLimits() {
        assertThrows(IllegalArgumentException.class, () -> new ImageSearchService(null,null,null,null,.5,0,24));
        assertThrows(IllegalArgumentException.class, () -> new ImageSearchService(null,null,null,null,.5,6,5));
    }
    @Test void unpublishedAndNotPurchasableAreExcludedFromPublicAi() throws Exception {
        var repo=mock(ProductRepository.class);var moda=mock(ModaClient.class);
        var a=product("A","https://cdn.test/a.png","red");a.setPublished(false);
        var b=product("B","https://cdn.test/b.png","red");b.setPurchasable(false);
        when(repo.findAllById(any())).thenReturn(List.of(a,b));
        when(moda.search(any(),anyString(),anyString())).thenReturn(new AiResponse("moda","v",2,List.of(new AiItem("A",.9,1,null),new AiItem("B",.8,2,null))));
        assertTrue(new ImageSearchService(moda,repo,new ProductService(repo),new ImageMappingResolver(),.5,6,24).search(png(),"req").items().isEmpty());
    }
    private ProductEntity product(String id, String image, String colorId) {
        var product = new ProductEntity(); product.setId(id); product.setTitle(id); product.setSlug(id);
        product.setCoverImage("https://cdn.test/default.png");
        var color = new ProductColorVariantEntity(); color.setProduct(product); color.setColorId(colorId);
        var gallery = new ProductColorImageEntity(); gallery.setId(23L); gallery.setColorVariant(color); gallery.setImageUrl(image);
        color.setImages(Set.of(gallery)); color.setSizes(Set.of()); product.setColors(List.of(color));
        return product;
    }
    @Test void mappingChecksProductColorAndImageOwnership() {
        var resolver = new ImageMappingResolver();
        var a = product("A", "https://cdn.test/a-blue.png", "blue");
        var b = product("B", "https://cdn.test/b-blue.png", "blue");
        var winner = new AiImage("key", "https://cdn.test/a-blue.png", "blue");
        assertEquals(23L, resolver.resolve(a, winner, "req", "v").imageId());
        assertNull(resolver.resolve(b, winner, "req", "v"));
        assertNull(resolver.resolve(a, new AiImage("key", winner.sourceUrl(), "red"), "req", "v"));
        assertNull(resolver.resolve(a, new AiImage("key", "file:///local.png", "blue"), "req", "v"));
        assertEquals("https://cdn.test/default.png", a.getCoverImage());
    }
    @Test void databaseOrderCannotSwapRankingOrWinningImagesAndDeletedProductsAreExcluded() throws Exception {
        var repository = mock(ProductRepository.class); var moda = mock(ModaClient.class);
        var a = product("A", "https://cdn.test/a.png", "red");
        var b = product("B", "https://cdn.test/b.png", "red");
        when(repository.findAllById(any())).thenReturn(List.of(b, a));
        when(moda.search(any(), anyString(), anyString())).thenReturn(new AiResponse("moda", "v", 3, List.of(
                new AiItem("A", .9, 1, new AiImage("a", "https://cdn.test/a.png", "red")),
                new AiItem("missing", .8, 2, null),
                new AiItem("B", .7, 3, new AiImage("b", "https://cdn.test/stale.png", "red")))));
        var service = new ImageSearchService(moda, repository, new ProductService(repository), new ImageMappingResolver(), .5, 6, 24);
        var result = service.search(png(), "req");
        assertEquals(List.of("A", "B"), result.items().stream().map(i -> i.product().getId()).toList());
        assertEquals("https://cdn.test/a.png", result.items().get(0).matchedImage().url());
        assertNull(result.items().get(1).matchedImage());
        assertEquals(.7, result.items().get(1).similarity());
        assertEquals(3, result.items().get(1).rank());
        verify(moda, times(1)).search(any(), anyString(), anyString());
    }
    @Test void filtersBelowThresholdIncludesBoundaryAndCapsAfterDeletedProducts() throws Exception {
        var repository = mock(ProductRepository.class); var moda = mock(ModaClient.class);
        var a = product("A", "https://cdn.test/a.png", "red");
        var b = product("B", "https://cdn.test/b.png", "red");
        when(repository.findAllById(any())).thenReturn(List.of(b, a));
        when(moda.search(any(), anyString(), anyString())).thenReturn(new AiResponse("moda", "v", 4, List.of(
                new AiItem("missing", .9, 1, null), new AiItem("A", .7, 2, null),
                new AiItem("B", .55, 3, null), new AiItem("low", .549999, 4, null))));
        var service = new ImageSearchService(moda, repository, new ProductService(repository), new ImageMappingResolver(), .5, 1, 2);
        var result = service.search(png(), "req");
        assertEquals(List.of("A", "B"), result.items().stream().map(i -> i.product().getId()).toList());
        assertEquals(4, result.indexedProductCount());
        assertEquals(2, result.returnedProductCount());
        verify(repository).findAllById(List.of("missing", "A", "B", "low"));
        var capped = new ImageSearchService(moda, repository, new ProductService(repository), new ImageMappingResolver(), .5, 1, 1)
                .search(png(), "req");
        assertEquals(List.of("A"), capped.items().stream().map(i -> i.product().getId()).toList());
    }
    @Test void noMatchesReturnsEmptyWithoutCatalogFallback() throws Exception {
        var repository = mock(ProductRepository.class); var moda = mock(ModaClient.class);
        when(moda.search(any(), anyString(), anyString())).thenReturn(new AiResponse("moda", "v", 1,
                List.of(new AiItem("low", .54, 1, null))));
        var result = new ImageSearchService(moda, repository, new ProductService(repository), new ImageMappingResolver(), .5, 6, 24)
                .search(png(), "req");
        assertTrue(result.items().isEmpty());
        assertEquals(0, result.returnedProductCount());
        verify(repository).findAllById(List.of("low"));
    }
    @Test void rejectsCorruptMislabeledAndOversizeImagesBeforeAi() throws Exception {
        assertNotNull(ImageSearchService.validate(png()));
        assertEquals(400, assertThrows(ImageSearchException.class, () -> ImageSearchService.validate(
                new MockMultipartFile("image", "q.png", "image/png", new byte[]{1, 2}))).getStatus());
        assertEquals(415, assertThrows(ImageSearchException.class, () -> ImageSearchService.validate(
                new MockMultipartFile("image", "q.svg", "image/svg+xml", new byte[]{1}))).getStatus());
        assertEquals(413, assertThrows(ImageSearchException.class, () -> ImageSearchService.validate(
                new MockMultipartFile("image", "q.png", "image/png", new byte[5 * 1024 * 1024 + 1]))).getStatus());
    }
    @Test void rejectsIncompleteDuplicateAndUnorderedRankings() {
        for (var response : List.of(
                new AiResponse("moda", "v", 2, List.of(new AiItem("A", .9, 1, null))),
                new AiResponse("moda", "v", 2, List.of(new AiItem("A", .9, 1, null), new AiItem("A", .8, 2, null))),
                new AiResponse("moda", "v", 2, List.of(new AiItem("A", .1, 1, null), new AiItem("B", .8, 2, null))))) {
            assertEquals(502, assertThrows(ImageSearchException.class, () -> ImageSearchService.validateRanking(response)).getStatus());
        }
    }
    private MockMultipartFile png() throws Exception {
        var bytes = new ByteArrayOutputStream(); ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), "png", bytes);
        return new MockMultipartFile("image", "q.png", "image/png", bytes.toByteArray());
    }
}
