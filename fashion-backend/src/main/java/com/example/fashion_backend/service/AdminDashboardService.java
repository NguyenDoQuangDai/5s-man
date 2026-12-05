package com.example.fashion_backend.service;

import com.example.fashion_backend.dto.admin.AdminDashboardResponse;
import com.example.fashion_backend.dto.admin.AdminDashboardResponse.Counts;
import com.example.fashion_backend.dto.admin.AdminDashboardResponse.Day;
import com.example.fashion_backend.dto.admin.AdminDashboardResponse.Totals;
import com.example.fashion_backend.repository.OrderRepository;
import com.example.fashion_backend.repository.ProductRepository;
import com.example.fashion_backend.repository.UserRepository;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AdminDashboardService {
    private static final ZoneId VIETNAM = ZoneId.of("Asia/Ho_Chi_Minh");

    private final ProductRepository products;
    private final OrderRepository orders;
    private final UserRepository users;
    private final Clock clock;

    public AdminDashboardService(ProductRepository products, OrderRepository orders, UserRepository users, Clock clock) {
        this.products = products;
        this.orders = orders;
        this.users = users;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public AdminDashboardResponse getDashboard() {
        var now = clock.instant().atZone(VIETNAM);
        var today = now.toLocalDate();
        var startOfPeriod = today.minusDays(29).atStartOfDay(VIETNAM).toOffsetDateTime();
        var dailyTotals = orders.summarizePaidOrdersByDate(VIETNAM.getId(), startOfPeriod, now.toOffsetDateTime());

        var daysByDate = new HashMap<String, Day>();
        var revenue = BigDecimal.ZERO;
        long paidOrders = 0;
        for (var day : dailyTotals) {
            daysByDate.put(day.getDate(), new Day(day.getDate(), day.getRevenue(), day.getPaidOrders()));
            revenue = revenue.add(day.getRevenue());
            paidOrders += day.getPaidOrders();
        }

        var last7Days = today.minusDays(6).datesUntil(today.plusDays(1))
                .map(LocalDate::toString)
                .map(date -> daysByDate.getOrDefault(date, new Day(date, BigDecimal.ZERO, 0)))
                .toList();
        var counts = new Counts(products.count(), orders.count(), users.count());
        return new AdminDashboardResponse(counts, new Totals(revenue, paidOrders), last7Days);
    }
}
