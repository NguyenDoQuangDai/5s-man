export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const TYPES = ['image/jpeg', 'image/png', 'image/webp']

export async function validateSearchImage(file) {
  if (!file || !TYPES.includes(file.type)) throw new Error('Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.')
  if (!file.size || file.size > MAX_IMAGE_BYTES) throw new Error('Ảnh phải có dung lượng từ 1 byte đến 5 MB.')
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    await new Promise((resolve, reject) => {
      image.onload = resolve
      image.onerror = () => reject(new Error('Không thể đọc ảnh. Vui lòng chọn ảnh khác.'))
      image.src = url
    })
    if (image.naturalWidth * image.naturalHeight > 25000000) throw new Error('Ảnh không được vượt quá 25 megapixel.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export const OUTFIT_IMAGE_MODEL = 'outfit-transformer-cir'
export const OUTFIT_SOURCE_LABELS = { TOP: 'Áo', OUTERWEAR: 'Áo khoác', PANTS: 'Quần', SKIRT: 'Chân váy' }

export async function fetchOutfitOptions(signal) {
  const response = await fetch('/api/search/image/outfit/options', { signal })
  if (!response.ok) throw new Error('Không thể tải loại sản phẩm phối cùng.')
  const data = await response.json()
  if (!Array.isArray(data) || !data.length || data.some(item => !item?.code || !['TOP', 'OUTERWEAR', 'BOTTOM'].includes(item.role))) {
    throw new Error('Danh sách loại sản phẩm phối cùng không hợp lệ.')
  }
  return data
}

export async function requestImageSearch(file, signal, mode, { gender, sourceType, targetTypes } = {}) {
  const body = new FormData()
  body.append('image', file)
  const outfit = mode === 'outfit'
  if (outfit && gender) body.append('gender', gender)
  if (outfit && sourceType) body.append('sourceTypes', sourceType)
  if (outfit && targetTypes) body.append('targetTypes', targetTypes.join(','))
  const response = await fetch(outfit ? '/api/search/image/outfit' : '/api/search/image', { method: 'POST', body, signal })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.message || (response.status === 413 ? 'Ảnh vượt quá 5 MB.' : 'Không thể tìm kiếm bằng ảnh. Vui lòng thử lại.'))
  if (!data || !Array.isArray(data.items) || data.model !== (outfit ? OUTFIT_IMAGE_MODEL : 'moda') ||
      (outfit && (!['UPPER', 'BOTTOM'].includes(data.sourceGroup) ||
        data.sourceTypes?.length !== 1 || data.sourceTypes[0] !== sourceType ||
        !Array.isArray(data.targetTypes) || !data.targetTypes.length || !data.indexVersion)) ||
      data.items.some(item => !item?.product?.id || (outfit
        ? !Number.isInteger(item.rank) || item.rank < 1 || !item.matchedImage?.colorId || !item.matchedImage?.url
        : !Number.isFinite(item.similarity)))) {
    throw new Error('Dịch vụ tìm ảnh trả về dữ liệu không hợp lệ.')
  }
  return data
}
