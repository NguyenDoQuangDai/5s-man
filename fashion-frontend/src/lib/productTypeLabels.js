const labels = {
  BLAZER: 'Áo blazer – Blazer',
  BOMBER: 'Áo khoác bomber – Bomber jacket',
  BRA: 'Áo ngực – Bra',
  DRESS: 'Đầm liền – Dress',
  JACKET: 'Áo khoác – Jacket',
  JEANS: 'Quần jean – Jeans',
  JUMPSUIT: 'Đồ liền thân – Jumpsuit',
  KNIT: 'Áo dệt kim – Knitwear',
  POLO: 'Áo polo – Polo shirt',
  PUFFER: 'Áo khoác phao – Puffer jacket',
  SET: 'Bộ trang phục – Clothing set',
  SHIRT: 'Áo sơ mi – Shirt',
  SHORTS: 'Quần short – Shorts',
  SKIRT: 'Chân váy – Skirt',
  SOCKS: 'Tất – Socks',
  SUN_PROTECTION: 'Áo chống nắng – Sun protection jacket',
  SWEATSHIRT: 'Áo nỉ – Sweatshirt',
  TANK: 'Áo ba lỗ – Tank top',
  THERMAL: 'Áo giữ nhiệt – Thermal top',
  TROUSERS: 'Quần dài – Trousers',
  TSHIRT: 'Áo thun – T-shirt',
  UNDERWEAR: 'Đồ lót – Underwear',
  WINDBREAKER: 'Áo gió – Windbreaker'
}

export function productTypeLabel(type) {
  return labels[type] || type
}

export function storefrontProductTypeLabel(type) {
  return productTypeLabel(type).split(' – ')[0]
}
