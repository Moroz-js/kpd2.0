import { z } from "zod";
import { validCompanySlug } from "./company-slug.mjs";

export const companyInput = z.object({
  name: z.string().trim().min(1, "Укажите название компании").max(200),
  slug: z.string().trim().toLowerCase().refine(validCompanySlug, "Укажите свободный адрес из латинских букв, цифр и дефисов"),
});
