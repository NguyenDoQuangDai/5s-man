export function getProductCover(product) {
  const color = product?.colors?.[0]
  return color?.coverImage || color?.images?.[0] || product?.coverImage || product?.generalImages?.[0] || ''
}

export function preferVerifiedOriginal(image, cover) {
  const original = /^https:\/\/static\.5sfashion\.vn(\/storage\/[^?#]+)$/.exec(cover)
  if (!original) return image
  const thumbnail = /^https:\/\/[^/]+\.e\.cdneverest\.net\/fast\/69x0\/[^/]+\/static\.5sfashion\.vn(\/storage\/[^?#]+)$/.exec(image)
  return thumbnail?.[1] === original[1] ? cover : image
}
