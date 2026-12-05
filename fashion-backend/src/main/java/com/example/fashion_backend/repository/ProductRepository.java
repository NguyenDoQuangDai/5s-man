package com.example.fashion_backend.repository;

import com.example.fashion_backend.entity.ProductEntity;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import java.util.List;

public interface ProductRepository extends JpaRepository<ProductEntity, String> {
    interface SimilarityProduct {
        String getId();
        String getProductType();
        String getTitle();
        String getGender();
        String getGenderCode();
        String getCategorySlug();
    }

    @Query("""
            select p.id as id, p.type as productType, p.title as title,
                p.gender as gender, p.genderCode as genderCode, p.categorySlug as categorySlug
            from ProductEntity p where p.catalogEligible and p.published and p.purchasable
            """)
    List<SimilarityProduct> findSimilarityProducts();

    @Override
    @EntityGraph(attributePaths = {"colors", "colors.images", "colors.sizes"})
    List<ProductEntity> findAllById(Iterable<String> ids);
    @Override
    @EntityGraph(attributePaths = {"colors", "colors.images", "colors.sizes"})
    List<ProductEntity> findAll();

    @Override
    @EntityGraph(attributePaths = {"colors", "colors.images", "colors.sizes"})
    java.util.Optional<ProductEntity> findById(String id);
}
