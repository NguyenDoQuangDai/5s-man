package com.example.fashion_backend.controller;

import com.example.fashion_backend.dto.search.ImageSearchDtos.Response;
import com.example.fashion_backend.dto.search.ImageSearchDtos.OutfitTargetType;
import com.example.fashion_backend.service.ImageSearchException;
import com.example.fashion_backend.service.ImageSearchService;
import com.example.fashion_backend.service.OutfitSearchService;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/search/image")
public class ImageSearchController {
    private final ImageSearchService service;
    private final OutfitSearchService outfits;

    public ImageSearchController(ImageSearchService service, OutfitSearchService outfits) {
        this.service = service;
        this.outfits = outfits;
    }

    @PostMapping(consumes = "multipart/form-data")
    public ResponseEntity<?> search(@RequestPart("image") MultipartFile image) {
        String requestId = UUID.randomUUID().toString();
        try {
            Response result = service.search(image, requestId);
            return ResponseEntity.ok().header("Cache-Control", "no-store").body(result);
        } catch (ImageSearchException ex) {
            return ResponseEntity.status(ex.getStatus()).body(Map.of(
                    "code", ex.getCode(), "message", ex.getMessage(), "requestId", requestId));
        }
    }

    @GetMapping("/outfit/options")
    public List<OutfitTargetType> outfitOptions() {
        return outfits.targetOptions();
    }

    @PostMapping(path = "/outfit", consumes = "multipart/form-data")
    public ResponseEntity<?> outfit(@RequestPart(value = "image", required = false) MultipartFile image,
                                    @RequestParam(required = false) String gender,
                                    @RequestParam(required = false) List<String> sourceTypes,
                                    @RequestParam(required = false) List<String> targetTypes) {
        String requestId = UUID.randomUUID().toString();
        try {
            return ResponseEntity.ok().header("Cache-Control", "no-store")
                    .body(outfits.search(image, gender, sourceTypes, targetTypes, requestId));
        } catch (ImageSearchException ex) {
            return ResponseEntity.status(ex.getStatus()).body(Map.of(
                    "code", ex.getCode(), "message", ex.getMessage(), "requestId", requestId));
        }
    }
}
