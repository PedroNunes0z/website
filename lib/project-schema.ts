import { z } from "zod";

const optionalUrl = z
  .string()
  .trim()
  .refine((value) => value === "" || URL.canParse(value), "Informe uma URL válida.");

export const projectSchema = z.object({
  id: z.string().trim().optional(),
  title: z.string().trim().min(3).max(120),
  summary: z.string().trim().min(10).max(400),
  url: optionalUrl,
  image: optionalUrl,
  featured: z.boolean(),
});

export type ProjectPayload = z.infer<typeof projectSchema>;
