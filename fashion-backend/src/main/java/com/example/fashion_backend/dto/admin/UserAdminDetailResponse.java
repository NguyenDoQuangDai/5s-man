package com.example.fashion_backend.dto.admin;

import java.math.BigDecimal;
import java.util.List;

public class UserAdminDetailResponse extends UserAdminResponse {
    private List<String> preferredProductTypes;
    private BigDecimal priceMin;
    private BigDecimal priceMax;

    public List<String> getPreferredProductTypes() { return preferredProductTypes; }
    public void setPreferredProductTypes(List<String> preferredProductTypes) { this.preferredProductTypes = preferredProductTypes; }

    public BigDecimal getPriceMin() { return priceMin; }
    public void setPriceMin(BigDecimal priceMin) { this.priceMin = priceMin; }

    public BigDecimal getPriceMax() { return priceMax; }
    public void setPriceMax(BigDecimal priceMax) { this.priceMax = priceMax; }
}
