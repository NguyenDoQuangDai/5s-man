package com.example.fashion_backend.dto.admin;

import java.math.BigDecimal;
import java.util.List;

public record AdminDashboardResponse(Counts counts, Totals last30Days, List<Day> last7Days) {
    public record Counts(long products, long orders, long users) {}
    public record Totals(BigDecimal revenue, long paidOrders) {}
    public record Day(String date, BigDecimal revenue, long paidOrders) {}
}
