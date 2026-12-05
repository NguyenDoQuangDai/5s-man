package com.example.fashion_backend.dto.user;

import java.math.BigDecimal;
import java.util.List;

public class UserProfileUpdateRequest {
    private String fullName;
    private String phone;
    private String gender;
    private List<String> preferredProductTypes;
    private BigDecimal priceMin;
    private BigDecimal priceMax;

    public String getFullName() { return fullName; }
    public void setFullName(String fullName) { this.fullName = fullName; }

    public String getPhone() { return phone; }
    public void setPhone(String phone) { this.phone = phone; }

    public String getGender() { return gender; }
    public void setGender(String gender) { this.gender = gender; }

    public List<String> getPreferredProductTypes() { return preferredProductTypes; }
    public void setPreferredProductTypes(List<String> preferredProductTypes) { this.preferredProductTypes = preferredProductTypes; }

    public BigDecimal getPriceMin() { return priceMin; }
    public void setPriceMin(BigDecimal priceMin) { this.priceMin = priceMin; }

    public BigDecimal getPriceMax() { return priceMax; }
    public void setPriceMax(BigDecimal priceMax) { this.priceMax = priceMax; }
}
