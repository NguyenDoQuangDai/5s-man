package com.example.fashion_backend.repository;

import com.example.fashion_backend.entity.OrderEntity;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface OrderRepository extends JpaRepository<OrderEntity, UUID> {
    interface DailyPaidOrders {
        String getDate();
        BigDecimal getRevenue();
        long getPaidOrders();
    }

    @Query(value = """
            SELECT to_char(o.paid_at AT TIME ZONE :zoneId, 'YYYY-MM-DD') AS date,
                   SUM(o.total) AS revenue, COUNT(*) AS "paidOrders"
            FROM orders o
            LEFT JOIN vnpay_payments p ON p.order_id = o.id
            WHERE o.payment_status = 'PAID'
              AND lower(trim(o.status)) <> 'cancelled'
              AND NOT COALESCE(p.requires_review, false)
              AND o.paid_at >= :from AND o.paid_at <= :through
              AND o.total >= 0 AND o.total < CAST('Infinity' AS numeric)
            GROUP BY 1
            """, nativeQuery = true)
    List<DailyPaidOrders> summarizePaidOrdersByDate(@Param("zoneId") String zoneId,
            @Param("from") OffsetDateTime from, @Param("through") OffsetDateTime through);

    // No collection fetch join: PostgreSQL cannot lock the nullable side of an outer join.
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select o from OrderEntity o where o.id = :id")
    java.util.Optional<OrderEntity> findLockedById(@org.springframework.data.repository.query.Param("id") UUID id);

    @EntityGraph(attributePaths = {"items"})
    java.util.Optional<OrderEntity> findByIdAndUserId(UUID id, UUID userId);
	@EntityGraph(attributePaths = {"items"})
	List<OrderEntity> findByUserId(UUID userId);

	@Override
	@EntityGraph(attributePaths = {"items"})
	java.util.Optional<OrderEntity> findById(UUID id);
}
