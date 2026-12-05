import { z } from 'zod'

const statusText = z.string().trim().min(1, 'Trạng thái là bắt buộc').refine(
  (value) => ['processing', 'shipping', 'completed', 'cancelled'].includes(value),
  'Trạng thái không hợp lệ'
)

export const orderEditorSchema = z.object({
  status: statusText,
  note: z.string().trim().max(255, 'Ghi chú không được vượt quá 255 ký tự')
})
