import { z } from 'zod'

export const todoSchema = z.object({
  text: z.string().trim().min(1).max(200),
  done: z.boolean(),
  created: z.number().int().min(0).max(8.64e15),
}).strict()
export type TodoItem = z.infer<typeof todoSchema>
export const isValidTodoItem = (value: unknown): value is TodoItem => todoSchema.safeParse(value).success
