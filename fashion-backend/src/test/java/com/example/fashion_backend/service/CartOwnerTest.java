package com.example.fashion_backend.service;

import com.example.fashion_backend.entity.*;
import com.example.fashion_backend.repository.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class CartOwnerTest {
    final CartRepository carts = mock(CartRepository.class);
    final ProductRepository products = mock(ProductRepository.class);
    final CartService service = new CartService(carts, products);

    private com.example.fashion_backend.model.CartItem item(String productId, int quantity) {
        var item = new com.example.fashion_backend.model.CartItem(productId, quantity);
        item.setColorId("black");
        item.setSizeId("M");
        return item;
    }

    private void stockProduct(String productId) {
        var size = new ProductSizeVariantEntity();
        size.setId(1L); size.setSizeId("M"); size.setInventory(10);
        var color = new ProductColorVariantEntity();
        color.setId(1L); color.setColorId("black"); color.setSizes(Set.of(size));
        var product = new ProductEntity();
        product.setColors(List.of(color));
        when(products.findById(productId)).thenReturn(Optional.of(product));
    }

    @Test void guestLookupCannotReadCartAfterLoginMerge() {
        UUID userId = UUID.randomUUID();
        CartEntity guest = new CartEntity();
        guest.setGuestId("browser");
        CartItemEntity item = new CartItemEntity();
        item.setProductId("p1"); item.setQuantity(2);
        guest.setItems(new ArrayList<>(List.of(item)));
        CartEntity user = new CartEntity(); user.setItems(new ArrayList<>());
        when(carts.findByGuestId("browser")).thenReturn(Optional.of(guest), Optional.empty());
        when(carts.findByUserId(userId)).thenReturn(Optional.of(user));

        service.mergeGuestCartToUser(userId, "browser");

        assertEquals("p1", user.getItems().get(0).getProductId());
        verify(carts).delete(guest);
        // This is the lookup used by the original CartController even after login.
        assertTrue(service.getCartItems("browser").isEmpty());
        assertEquals("p1", service.getCartItems(userId, "browser").get(0).getProductId());
        assertEquals(2, service.getCartItems(userId, "browser").get(0).getQuantity());
    }

    @Test void authenticatedMutationsIgnoreClientIdAndStayWithUserAcrossDevices() {
        stockProduct("p1");
        UUID userId = UUID.randomUUID();
        CartEntity user = new CartEntity(); user.setItems(new ArrayList<>());
        when(carts.findByUserId(userId)).thenReturn(Optional.of(user));
        service.addToCart(userId, "device-a", item("p1", 2));
        service.updateQuantity(userId, "device-b", item("p1", 3));
        assertEquals(3, service.getCartItems(userId, "device-c").get(0).getQuantity());
        verify(carts, never()).findByGuestId(anyString());
        service.removeItem(userId, "other", "p1");
        assertTrue(user.getItems().isEmpty());
    }

    @Test void checkoutConsumesOnlyPurchasedItemsAndDoesNotTouchOtherUser() {
        stockProduct("p1");
        stockProduct("p2");
        UUID userId = UUID.randomUUID(), otherId = UUID.randomUUID();
        CartEntity user = new CartEntity(); user.setItems(new ArrayList<>());
        CartEntity other = new CartEntity(); other.setItems(new ArrayList<>());
        when(carts.findByUserId(userId)).thenReturn(Optional.of(user));
        when(carts.findByUserId(otherId)).thenReturn(Optional.of(other));
        service.addToCart(userId, null, item("p1", 3));
        service.addToCart(userId, null, item("p2", 1));
        service.addToCart(otherId, null, item("p1", 5));
        service.removePurchasedItems(userId, null, List.of(item("p1", 2)));
        assertEquals(1, user.getItems().get(0).getQuantity());
        assertEquals(2, user.getItems().size());
        assertEquals(5, other.getItems().get(0).getQuantity());
    }

    @Test void cumulativeAddCannotExceedInventory() {
        stockProduct("p1");
        var cart = new CartEntity(); cart.setItems(new ArrayList<>());
        when(carts.findByGuestId("browser")).thenReturn(Optional.of(cart));
        service.addToCart("browser", item("p1", 9));
        service.addToCart("browser", item("p1", 1));
        assertThrows(IllegalArgumentException.class, () -> service.addToCart("browser", item("p1", 1)));
        assertEquals(10, service.getCartItems("browser").get(0).getQuantity());
        verify(carts, times(2)).save(cart);
    }
}
