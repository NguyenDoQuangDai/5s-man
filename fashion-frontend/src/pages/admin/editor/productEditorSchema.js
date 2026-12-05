import { z } from 'zod'

const requiredText = z.string().trim().min(1, 'Trường bắt buộc')
const optionalText = z.string().trim().optional().or(z.literal(''))

const nonNegativeIntField = z.coerce
  .number({ error: 'Phải nhập số' })
  .int('Phải là số nguyên')
  .min(0, 'Không được âm')

const priceField = z.preprocess(
  value => value === '' || value == null ? undefined : Number(value),
  z.number({ error: 'Vui lòng nhập giá bán' })
    .int('Giá bán phải là số nguyên VND')
    .min(1, 'Giá bán phải lớn hơn 0')
    .max(9_999_999_999, 'Giá bán không được vượt quá 9.999.999.999 đ')
)

export const sizeSchema = z.object({
  sizeId: requiredText,
  size: requiredText,
  inventory: z.number({ error: 'Vui lòng nhập tồn kho' })
    .int('Tồn kho phải là số nguyên').min(0, 'Tồn kho không được âm')
    .max(2_147_483_647, 'Tồn kho vượt quá giới hạn'),
  inventoryRevision: z.number().int().nonnegative().nullable().optional(),
  sku: optionalText
})

export const colorSchema = z.object({
  colorId: requiredText,
  colorName: requiredText,
  coverImage: optionalText,
  images: z.array(z.string().trim()).default([]),
  sizes: z.array(sizeSchema).min(1, 'Mỗi màu cần ít nhất 1 kích cỡ')
})

export const productEditorSchema = z.object({
  catalogEligible: z.boolean().optional(), published: z.boolean().optional(), purchasable: z.boolean().optional(), outfitEligible: z.boolean().optional(),
  type: z.string().trim().min(1, 'Vui lòng chọn loại sản phẩm'),
  id: requiredText,
  slug: optionalText,
  title: requiredText,
  brand: optionalText,
  gender: optionalText,
  categoryName: optionalText,
  categorySlug: optionalText,
  shortDescription: optionalText,
  description: optionalText,
  canonicalUrl: optionalText,
  price: priceField,
  coverImage: optionalText,
  generalImages: z.array(z.string().trim()).default([]),
  soldCount: nonNegativeIntField,
  url: optionalText,
  colors: z.array(colorSchema).min(1, 'Sản phẩm cần ít nhất một màu')
})
